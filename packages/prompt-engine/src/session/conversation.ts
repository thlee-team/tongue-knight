// 대화 세션 — 게임 세션이 아니라 **LLM 대화 맥락**이다.
// 게임 상태는 여전히 호출자(core/GM)가 소유하고, 여기는 주고받은 말만 들고 있다.

import type { Driver, DriverMessage, DriverRequest, DriverUsage } from '../provider/driver'
import { DriverError } from '../provider/driver'
import type { PromptSection, StableLayers } from '../prompt/layers'
import { renderSections, stableFingerprint } from '../prompt/layers'
import { parseJsonResponse } from '../prompt/parse'
import { checkSchema } from '../prompt/schema'
import type { Validator, Violation } from '../validate/types'
import { runValidators, toRejudgeReason } from '../validate/types'
import type { AskInput, AskResult, ConversationSnapshot } from './types'

export interface ConversationDeps {
  driver: Driver
  stable: StableLayers
  policy: ResolvedPolicy
}

export interface ResolvedPolicy {
  maxRetries: number
  /** 유지할 최대 턴 수(user+assistant 쌍 기준). 초과분은 오래된 것부터 버린다. */
  historyTurns: number
  maxTokens?: number
  model?: string
  effort?: string
  cache: boolean
  /**
   * 호출 하나의 제한 시간. 넘기면 중단하고 **정상적인 실패**로 만든다.
   *
   * 없으면 매달린 호출이 끝없이 기다린다 — 실측에서 시작 생성 한 판이 16분(968초)
   * 걸렸다. 헤지는 배치에만 걸리므로 `ask()` 한 건이 멈추면 그 뒤가 통째로 멈춘다.
   * 중단하면 재요청이나 폴백 계층이 받는다. 0 이하면 끄는 것으로 본다.
   */
  requestTimeoutMs?: number
  now: () => number
}

/**
 * 제한 시간 안에 끝나지 않으면 중단한다.
 *
 * 호출자가 준 signal이 있으면 그쪽 취소도 그대로 전달한다 — 둘 중 먼저 오는 쪽이 이긴다.
 */
function withDeadline(
  ms: number | undefined,
  outer: AbortSignal | undefined,
): { signal: AbortSignal | undefined; done: () => void; timedOut: () => boolean } {
  if (!ms || ms <= 0) return { signal: outer, done: () => {}, timedOut: () => false }
  const ctl = new AbortController()
  let fired = false
  const timer = setTimeout(() => {
    fired = true
    ctl.abort()
  }, ms)
  const onOuter = () => ctl.abort()
  outer?.addEventListener('abort', onOuter, { once: true })
  if (outer?.aborted) ctl.abort()
  return {
    signal: ctl.signal,
    done: () => {
      clearTimeout(timer)
      outer?.removeEventListener('abort', onOuter)
    },
    timedOut: () => fired,
  }
}

function toSections(context: AskInput['context']): PromptSection[] {
  if (!context) return []
  if (typeof context === 'string') return [{ id: 'context', body: context }]
  const arr = context as readonly unknown[]
  if (arr.length === 0) return []
  if (typeof arr[0] === 'string') {
    return (arr as readonly string[]).map((body, i) => ({ id: `context-${i}`, body }))
  }
  return [...(arr as readonly PromptSection[])]
}

export class Conversation {
  readonly id: string
  readonly meta: Record<string, unknown>

  private turns: DriverMessage[] = []
  private turnSeq = 0
  private readonly stable: StableLayers
  private readonly driver: Driver
  private readonly policy: ResolvedPolicy

  constructor(id: string, deps: ConversationDeps, meta: Record<string, unknown> = {}) {
    this.id = id
    this.driver = deps.driver
    this.stable = deps.stable
    this.policy = deps.policy
    this.meta = meta
  }

  /** 안정 구간 지문 — 같은 값이면 캐시 프리픽스가 같다 */
  get fingerprint(): string {
    return stableFingerprint(this.stable)
  }

  /** 현재 대화 이력 (복사본) */
  history(): DriverMessage[] {
    return this.turns.map((t) => ({ ...t }))
  }

  snapshot(): ConversationSnapshot {
    return {
      sessionId: this.id,
      turns: this.history(),
      turnSeq: this.turnSeq,
      meta: structuredClone(this.meta),
      stableFingerprint: this.fingerprint,
    }
  }

  /**
   * 스냅샷 복원. 세이브/로드로 게임이 되돌아갈 때 대화 맥락도 함께 되돌린다.
   * 안정 구간이 그 사이 바뀌었으면 경고 문자열을 반환한다(던지지 않음).
   */
  restore(snap: ConversationSnapshot): string | null {
    this.turns = snap.turns.map((t) => ({ ...t }))
    this.turnSeq = snap.turnSeq
    Object.keys(this.meta).forEach((k) => delete this.meta[k])
    Object.assign(this.meta, structuredClone(snap.meta))
    if (snap.stableFingerprint !== this.fingerprint) {
      return (
        `안정 구간이 스냅샷과 다름 (snapshot=${snap.stableFingerprint}, ` +
        `current=${this.fingerprint}) — 룰·세계관이 바뀌었는지 확인 필요`
      )
    }
    return null
  }

  clear(): void {
    this.turns = []
    this.turnSeq = 0
  }

  nextTurnId(): string {
    return `${this.id}-t${++this.turnSeq}`
  }

  private trimHistory(): void {
    const max = this.policy.historyTurns * 2
    if (this.turns.length > max) this.turns = this.turns.slice(this.turns.length - max)
  }

  private buildSystem(extraStable: readonly PromptSection[] | undefined): string {
    const sections = extraStable && extraStable.length > 0 ? [...this.stable, ...extraStable] : this.stable
    return renderSections(sections)
  }

  private buildTurnMessage(input: AskInput<unknown>): string {
    const parts: PromptSection[] = []
    parts.push(...toSections(input.context))
    if (input.aux && Object.keys(input.aux).length > 0) {
      parts.push({ id: 'aux', title: '보조 맥락', body: JSON.stringify(input.aux, null, 2) })
    }
    parts.push({ id: 'prompt', body: input.prompt })
    return renderSections(parts)
  }

  /** 한 턴 질의. 실패하면 재요청 → 폴백 순으로 내려간다. */
  async ask<T = unknown>(input: AskInput<T>): Promise<AskResult<T>> {
    const started = this.policy.now()
    const turnId = input.turnId ?? this.nextTurnId()
    const maxRetries = input.maxRetries ?? this.policy.maxRetries
    const validators = (input.validators ?? []) as readonly Validator<T>[]
    const vctx = { sessionId: this.id, turnId, aux: input.aux }

    const system = this.buildSystem(input.extraStable)
    const turnMessage: DriverMessage = {
      role: input.role ?? 'user',
      content: this.buildTurnMessage(input as AskInput<unknown>),
    }

    // 재요청은 이 배열에만 쌓는다 — 실패한 응답으로 세션 이력을 오염시키지 않는다.
    const attemptMessages: DriverMessage[] = [turnMessage]
    const usage: DriverUsage = {}
    let lastViolations: Violation[] = []
    // 재요청을 유발한 사유 **전부** — lastViolations는 시도마다 덮어써지므로 여러 번
    // 재요청하면 마지막 사유만 남는다. 관측이 목적인 필드가 앞선 왕복을 잃으면 안 된다
    // (Codex 리뷰 P2 PR #47). maxRetries가 1인 지금은 같지만 정책값은 호출자가 정한다
    const retriedAll: Violation[] = []
    let lastRaw: string | undefined
    let lastError: Error | undefined
    let attempts = 0

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      if (input.signal?.aborted) {
        lastError = new DriverError('요청이 취소됨', 'network')
        break
      }
      const req: DriverRequest = {
        system,
        messages: [...this.turns, ...attemptMessages],
        schema: input.schema,
        schemaName: input.schemaName,
        maxTokens: input.maxTokens ?? this.policy.maxTokens,
        model: input.model ?? this.policy.model,
        effort: input.effort ?? this.policy.effort,
        thinking: input.thinking,
        cache: input.cache ?? this.policy.cache,
      }

      attempts++
      let res
      const deadline = withDeadline(this.policy.requestTimeoutMs, input.signal)
      req.signal = deadline.signal
      try {
        res = await this.driver.send(req)
      } catch (err) {
        lastError = deadline.timedOut()
          ? new DriverError(`요청 제한 시간 초과 (${this.policy.requestTimeoutMs}ms)`, 'network')
          : err instanceof Error
            ? err
            : new Error(String(err))
        break // 드라이버 장애는 재요청해도 같다 — 폴백으로 내려간다
      } finally {
        deadline.done()
      }

      accumulateUsage(usage, res.usage)
      lastRaw = res.text

      if (res.stopReason === 'refusal') {
        lastError = new DriverError('프로바이더가 응답을 거부함', 'refusal')
        break
      }

      // 파싱
      let parsed: unknown = res.text
      if (input.schema) {
        const p = parseJsonResponse(res.text)
        if (!p.ok) {
          lastViolations = [{ code: 'PARSE_FAILED', detail: p.reason, fix: '설명 없이 JSON 객체만 출력하라.' }]
          retriedAll.push(...lastViolations)
          attemptMessages.push({ role: 'assistant', content: res.text })
          attemptMessages.push({ role: 'user', content: toRejudgeReason(lastViolations) })
          continue
        }
        parsed = p.value

        // 구조 검증 — transform 전에 본다. transform은 모델 출력을 게임 형태로 바꾸므로
        // 그 뒤에 검사하면 스키마와 어긋나는 게 정상이다.
        // 네이티브 구조화 출력을 강제하지 않는 드라이버(mock·스텁)에서도 형태가 깨진 응답이
        // 채택되지 않게 한다 (AGENTS.md "mock GM만으로 전체 플로우가 돌아야 함").
        const shape = checkSchema(parsed, input.schema)
        if (shape.length > 0) {
          lastViolations = shape
          retriedAll.push(...shape)
          attemptMessages.push({ role: 'assistant', content: res.text })
          attemptMessages.push({ role: 'user', content: toRejudgeReason(shape) })
          continue
        }
      }

      const value = (input.transform ? input.transform(parsed) : parsed) as T
      const violations = runValidators(value, validators, vctx)

      if (violations.length === 0) {
        if (input.remember !== false) {
          this.turns.push(turnMessage, { role: 'assistant', content: res.text })
          this.trimHistory()
        }
        return {
          ok: true,
          value,
          source: attempt === 0 ? 'llm' : 'llm-retried',
          sessionId: this.id,
          turnId,
          violations: [],
          // 재요청으로 해결된 위반은 여기 남긴다 — 성공하면 사유가 사라져 "왜 8초를
          // 더 썼는지"도, "어떤 규정이 실전에서 새는지"도 알 수 없다 (호출자 진단용)
          retried: retriedAll.length > 0 ? retriedAll : undefined,
          attempts,
          usage,
          elapsedMs: this.policy.now() - started,
          raw: res.text,
        }
      }

      lastViolations = violations
      retriedAll.push(...violations)
      attemptMessages.push({ role: 'assistant', content: res.text })
      attemptMessages.push({ role: 'user', content: toRejudgeReason(violations) })
    }

    // 여기까지 왔으면 재요청 소진 또는 드라이버 장애
    const hasFallback = input.fallback !== undefined
    if (hasFallback && input.remember !== false) {
      // 폴백도 대화 흐름상 GM이 한 말이므로 맥락에 남긴다 — 다음 턴 연속성을 위해
      this.turns.push(turnMessage, { role: 'assistant', content: JSON.stringify(input.fallback) })
      this.trimHistory()
    }
    return {
      ok: false,
      value: (hasFallback ? input.fallback : undefined) as T,
      source: hasFallback ? 'fallback' : 'error',
      sessionId: this.id,
      turnId,
      violations: lastViolations,
      attempts,
      usage,
      elapsedMs: this.policy.now() - started,
      raw: lastRaw,
      error: lastError,
    }
  }
}

function accumulateUsage(target: DriverUsage, src: DriverUsage | undefined): void {
  if (!src) return
  target.inputTokens = (target.inputTokens ?? 0) + (src.inputTokens ?? 0)
  target.outputTokens = (target.outputTokens ?? 0) + (src.outputTokens ?? 0)
  target.cacheReadTokens = (target.cacheReadTokens ?? 0) + (src.cacheReadTokens ?? 0)
  target.cacheWriteTokens = (target.cacheWriteTokens ?? 0) + (src.cacheWriteTokens ?? 0)
}
