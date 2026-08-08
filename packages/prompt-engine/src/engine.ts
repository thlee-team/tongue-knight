// 엔진 진입점.
//
// 이 패키지의 책임은 하나다: **프롬프트가 들어오면, 호출자가 요구한 포맷에 맞는 답변을 낸다.**
// 게임 규칙 판정, GM 프로토콜, 상태 전이는 전부 호출자(GM 엔진) 몫이다.
//
// 속도를 위해 얹은 것: 안정 프리픽스 캐싱 / 스킬 지연 로드 / 요청 성격별 라우팅 /
// 동시성 제한 배치 / 결정론적 요청의 응답 재사용.

import type { Driver, DriverUsage } from './provider/driver'
import type { RouteInput, RouteRule } from './provider/route'
import { resolveRoute } from './provider/route'
import type { PromptSection, StableLayers, StabilityIssue } from './prompt/layers'
import { findStabilityIssues, stableFingerprint } from './prompt/layers'
import type { Skill } from './prompt/skills'
import { alwaysSkillSections, selectSkills, skillIndexSection } from './prompt/skills'
import { Conversation } from './session/conversation'
import type { ResolvedPolicy } from './session/conversation'
import type { AskInput, AskResult } from './session/types'
import type { Validator } from './validate/types'
import { runValidators } from './validate/types'

export interface EnginePolicy {
  /** 검증 위반 시 재요청 횟수. 기본 1 (RULES.md 10절 "재판단 1회"와 같은 정책값) */
  maxRetries?: number
  /** 세션이 유지할 최대 대화 턴 수. 기본 12 */
  historyTurns?: number
  maxTokens?: number
  model?: string
  effort?: string
  /** 안정 구간 캐싱 사용. 기본 true */
  cache?: boolean
  /** 배치 동시 실행 상한. 기본 4 */
  concurrency?: number
  /**
   * 느린 호출 헤지 — 배치의 벽시계를 정하는 **꼬리**를 자른다. 기본 끔.
   *
   * 끝난 호출들의 중앙값 × `factor`(최소 `minMs`)를 넘긴 호출을 복제하고 먼저 오는
   * 쪽을 쓴다. `max`는 배치당 복제 상한 — 그만큼 토큰을 더 쓴다.
   */
  hedge?: { factor?: number; minMs?: number; max?: number }
  /**
   * 호출 하나의 제한 시간. 넘기면 중단하고 정상적인 실패로 만들어 폴백 계층에 넘긴다.
   * 없으면 매달린 호출이 끝없이 기다린다 (실측: 시작 생성 한 판 16분).
   */
  requestTimeoutMs?: number
  /** 시계 주입 — 테스트에서 결정론적으로 만들기 위함 */
  now?: () => number
}

/** 응답 재사용 캐시. 결정론적 생성(같은 시드의 월드 생성 등)에서 재호출을 없앤다. */
export interface ResponseCache {
  get(key: string): string | undefined
  set(key: string, value: string): void
}

export interface EngineOptions {
  /** 기본 드라이버 */
  driver: Driver
  /** 추가 드라이버 — 라우팅으로 선택된다 */
  drivers?: Record<string, Driver>
  /**
   * 모든 세션이 공유하는 공통 컨텍스트. 캐시 프리픽스가 되므로 여기에
   * 타임스탬프·랜덤 ID를 넣으면 안 된다 (assertStable로 검사).
   */
  stable?: readonly PromptSection[]
  skills?: readonly Skill[]
  routes?: readonly RouteRule[]
  policy?: EnginePolicy
  cache?: ResponseCache
  /** 안정 구간에 변동 값이 섞였을 때의 동작. 기본 'warn' */
  onUnstable?: 'warn' | 'throw' | 'ignore'
}

export interface SessionOptions {
  /** 없으면 엔진이 순번으로 만든다 */
  sessionId?: string
  /** 이 세션에만 얹을 공통 컨텍스트 (시나리오·세계관 등) */
  stable?: readonly PromptSection[]
  /** 이 세션에만 얹을 스킬 */
  skills?: readonly Skill[]
  meta?: Record<string, unknown>
}

export interface EngineAskInput<T = unknown> extends AskInput<T> {
  /** 라우팅 분류 태그 */
  kind?: string
  /** 이번 턴에 강제로 로드할 스킬 id */
  skills?: readonly string[]
}

export interface EngineAskResult<T> extends AskResult<T> {
  /** 어떤 스킬이 실제로 주입됐는지 */
  skillsLoaded: string[]
  /** 어떤 라우팅 규칙이 적용됐는지 */
  route?: string
  /** 응답 캐시 적중 여부 */
  cached: boolean
}

export interface PromptSession {
  readonly id: string
  readonly fingerprint: string
  ask<T = unknown>(input: EngineAskInput<T>): Promise<EngineAskResult<T>>
  /** 여러 질의를 동시성 상한 안에서 병렬 실행 */
  batch<T = unknown>(inputs: readonly EngineAskInput<T>[]): Promise<EngineAskResult<T>[]>
  history: Conversation['history']
  snapshot: Conversation['snapshot']
  restore: Conversation['restore']
  clear: Conversation['clear']
}

export interface PromptEngine {
  session(options?: SessionOptions): PromptSession
  /** 세션 없이 1회성 질의 — 맥락을 남기지 않는다 */
  ask<T = unknown>(input: EngineAskInput<T>): Promise<EngineAskResult<T>>
  /** 안정 구간 지문 (기본 레이어 기준) */
  readonly fingerprint: string
  /** 안정 구간 점검 결과 */
  readonly stabilityIssues: StabilityIssue[]
}

interface ResolvedHedge {
  factor: number
  minMs: number
  max: number
}

function resolvePolicy(
  p: EnginePolicy | undefined,
): ResolvedPolicy & { concurrency: number; hedge?: ResolvedHedge } {
  return {
    maxRetries: p?.maxRetries ?? 1,
    historyTurns: p?.historyTurns ?? 12,
    maxTokens: p?.maxTokens,
    model: p?.model,
    effort: p?.effort,
    cache: p?.cache ?? true,
    requestTimeoutMs: p?.requestTimeoutMs,
    concurrency: p?.concurrency ?? 4,
    hedge: p?.hedge
      ? { factor: p.hedge.factor ?? 2, minMs: p.hedge.minMs ?? 8000, max: p.hedge.max ?? 2 }
      : undefined,
    now: p?.now ?? (() => Date.now()),
  }
}

/**
 * 동시성 상한을 지키며 병렬 실행. `hedge`를 주면 **느린 호출을 복제**한다.
 *
 * 배치의 벽시계는 평균이 아니라 **가장 느린 하나**가 정한다. 실측(인카운터 8병렬,
 * claude-sonnet-5)에서 평균 13초짜리 배치에 34.8초 한 건이 섞여 시작 생성 전체를
 * 16초 늘렸다. 같은 요청을 다시 던지고 먼저 오는 쪽을 쓰면 그 꼬리가 잘린다.
 *
 * 이미 끝난 호출들의 중앙값을 기준으로 삼는다 — 절대 시간을 박아두면 모델·시나리오가
 * 바뀔 때마다 다시 재야 한다. 복제 횟수는 상한을 둔다(비용이 그만큼 는다).
 */
async function pooled<I, O>(
  items: readonly I[],
  limit: number,
  fn: (item: I, index: number) => Promise<O>,
  hedge?: ResolvedHedge,
  now: () => number = () => Date.now(),
  /** 성공 판정 — 주면 헤지가 '먼저 온 쪽'이 아니라 '먼저 성공한 쪽'을 고른다 */
  isOk?: (result: O) => boolean,
): Promise<O[]> {
  const out = new Array<O>(items.length)
  const durations: number[] = []
  let hedges = 0
  let cursor = 0

  /**
   * 이 호출을 복제할 시점.
   *
   * 끝난 호출들의 중앙값 × factor를 쓰되 `minMs`를 바닥으로 깐다. 바닥이 필요한 이유:
   * 배치의 첫 파도는 **전부 동시에 출발해서 비교할 중앙값이 없다**. 그때 헤지를
   * 포기하면 정작 가장 흔한 꼬리(첫 파도의 낙오자)를 놓친다 — 실측에서 페르소나
   * 7병렬 중 하나가 37.5초로 튀어 시작 생성 전체를 그 길이로 만들었다.
   */
  const threshold = (): number => {
    if (!hedge) return Number.POSITIVE_INFINITY
    if (durations.length === 0) return hedge.minMs
    const sorted = [...durations].sort((a, b) => a - b)
    return Math.max(hedge.minMs, sorted[Math.floor(sorted.length / 2)] * hedge.factor)
  }

  const runOne = async (item: I, index: number): Promise<O> => {
    const started = now()
    const first = fn(item, index)
    const wait = threshold()

    let result: O
    if (Number.isFinite(wait)) {
      let timer: ReturnType<typeof setTimeout> | undefined
      let copyStarted = false
      const copy = new Promise<O>((resolve, reject) => {
        timer = setTimeout(() => {
          if (hedges >= hedge!.max) return
          hedges++
          copyStarted = true
          fn(item, index).then(resolve, reject)
        }, wait)
      })
      // 원본이 끝나면 복제 타이머는 필요 없다 (거절해도 여기서 처리된다)
      const clear = () => clearTimeout(timer)
      first.then(clear, clear)

      // **먼저 온 쪽이 아니라 먼저 성공한 쪽**이 이긴다.
      //
      // 그냥 race를 걸면 빠른 실패가 느린 성공을 이긴다. 실제로 그랬다 — 원본이 60초
      // 제한 시간에 걸려 실패하자 20초에 띄워둔 복제본을 버리고 그 실패를 채택했다.
      // 꼬리를 자르려고 만든 장치가 꼬리에서만 무력해지는 셈이다.
      try {
        result = await Promise.race([first, copy])
        if (copyStarted && isOk && !isOk(result)) result = await pickBetter(result, copy, isOk)
      } catch (err) {
        if (!copyStarted) throw err
        result = await copy
      }
    } else {
      result = await first
    }
    durations.push(now() - started)
    return result
  }

  const workers = Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, async () => {
    for (;;) {
      const i = cursor++
      if (i >= items.length) return
      out[i] = await runOne(items[i], i)
    }
  })
  await Promise.all(workers)
  return out
}

/** 실패한 결과를 들고 있을 때, 아직 도는 복제본이 성공하면 그쪽을 쓴다 */
async function pickBetter<O>(failed: O, copy: Promise<O>, isOk: (r: O) => boolean): Promise<O> {
  try {
    const other = await copy
    return isOk(other) ? other : failed
  } catch {
    return failed
  }
}

export function createPromptEngine(options: EngineOptions): PromptEngine {
  const policy = resolvePolicy(options.policy)
  const baseStable = options.stable ?? []
  const baseSkills = options.skills ?? []
  const routes = options.routes ?? []
  const drivers = options.drivers ?? {}
  let sessionSeq = 0

  const issues = findStabilityIssues(baseStable as StableLayers)
  if (issues.length > 0) {
    const msg = `안정 구간에 변동 값이 섞였습니다 (프롬프트 캐시가 매번 무효화됩니다): ${issues
      .map((i) => `${i.sectionId}=${i.label}(${i.sample})`)
      .join(', ')}`
    if (options.onUnstable === 'throw') throw new Error(msg)
    if (options.onUnstable !== 'ignore') console.warn(`[prompt-engine] ${msg}`)
  }

  function buildStable(extra: readonly PromptSection[] | undefined, skills: readonly Skill[]): StableLayers {
    const sections: PromptSection[] = [...baseStable]
    if (extra) sections.push(...extra)
    sections.push(...alwaysSkillSections(skills))
    const index = skillIndexSection(skills)
    if (index) sections.push(index)
    return sections
  }

  function makeSession(opts: SessionOptions | undefined): PromptSession {
    const id = opts?.sessionId ?? `s${++sessionSeq}`
    const skills = [...baseSkills, ...(opts?.skills ?? [])]
    const stable = buildStable(opts?.stable, skills)
    const conv = new Conversation(id, { driver: options.driver, stable, policy }, opts?.meta ?? {})

    async function askOnce<T>(input: EngineAskInput<T>): Promise<EngineAskResult<T>> {
      const routeInput: RouteInput = { kind: input.kind, prompt: input.prompt, aux: input.aux }
      const decision = resolveRoute(routes, routeInput)
      const driver = decision.driver ? (drivers[decision.driver] ?? options.driver) : options.driver

      const picked = selectSkills(skills, {
        prompt: input.prompt,
        aux: input.aux,
        requested: input.skills,
      })

      const merged: AskInput<T> = {
        ...input,
        context: mergeContext(input.context, picked.sections),
        model: input.model ?? decision.model,
        effort: input.effort ?? decision.effort,
        thinking: input.thinking ?? decision.thinking,
        maxTokens: input.maxTokens ?? decision.maxTokens,
        cache: input.cache ?? decision.cache,
      }

      // 응답 캐시 — 맥락을 남기지 않는 결정론적 질의에만 적용한다.
      // 키에는 응답을 바꿀 수 있는 입력을 **전부** 넣는다. 하나라도 빠지면
      // 다른 맥락으로 만든 답이 재사용된다 (Codex 리뷰 PR #18).
      const cacheable = options.cache !== undefined && input.remember === false
      const cacheKey = cacheable ? cacheSignature(conv.fingerprint, driver.id, merged) : null
      if (cacheKey) {
        const hit = options.cache!.get(cacheKey)
        if (hit !== undefined) {
          const parsed = input.schema ? safeJson(hit) : hit
          const value = (input.transform ? input.transform(parsed) : parsed) as T
          const turnId = input.turnId ?? conv.nextTurnId()
          // 캐시된 값도 이번 호출의 검증기를 통과해야 한다 — 저장 시점의 검증기와
          // 다를 수 있으므로, 통과하지 못하면 적중을 버리고 정상 경로로 내려간다.
          const violations = runValidators(value, (input.validators ?? []) as readonly Validator<T>[], {
            sessionId: conv.id,
            turnId,
            aux: input.aux,
          })
          if (violations.length === 0) {
            return {
              ok: true,
              value,
              source: 'llm',
              sessionId: conv.id,
              turnId,
              violations: [],
              attempts: 0,
              usage: {} as DriverUsage,
              elapsedMs: 0,
              raw: hit,
              skillsLoaded: picked.selection.loaded,
              route: decision.rule,
              cached: true,
            }
          }
        }
      }

      const routed = driver !== options.driver
      const sessionForDriver = routed
        ? new Conversation(conv.id, { driver, stable, policy }, opts?.meta ?? {})
        : conv
      if (routed) sessionForDriver.restore(conv.snapshot())

      const res = await sessionForDriver.ask<T>(merged)
      // 라우팅으로 다른 드라이버를 썼어도 그 턴은 이 세션의 대화다 — 이력을 돌려놓지
      // 않으면 다음 턴이 직전 GM 응답을 모른 채 진행된다 (Codex 리뷰 PR #18).
      if (routed && input.remember !== false) conv.restore(sessionForDriver.snapshot())
      if (cacheKey && res.ok && res.raw) options.cache!.set(cacheKey, res.raw)

      return {
        ...res,
        skillsLoaded: picked.selection.loaded,
        route: decision.rule,
        cached: false,
      }
    }

    return {
      id,
      get fingerprint() {
        return conv.fingerprint
      },
      ask: askOnce,
      /**
       * 배치 — **첫 항목은 혼자 돌린다.**
       *
       * 프롬프트 캐시는 첫 요청이 **완료돼야** 선다. 전부 동시에 열면 아무도 캐시를 못
       * 보고 출발해 같은 프리픽스를 각자 새로 쓴다. 실측(2026-08-08 dev): 배치 7·7·8건이
       * 프리픽스를 각각 7·7·8번 썼고, 시작 생성 write 593,756 중 405,751이 그 중복이었다.
       *
       * 캐시 프리픽스에는 **스키마도 들어간다** — 같은 세션·같은 안정 구간이어도 스키마가
       * 다르면 프리픽스가 갈린다. 그래서 더미 요청으로는 못 데운다. 배치의 첫 항목이
       * 유일하게 옳은 워머다: 스키마가 저절로 일치하고, 추가 호출도 없다.
       *
       * 첫 항목에는 헤지를 걸지 않는다. 헤지는 복제 요청이라 둘이 동시에 write해
       * 워밍 자체를 무의미하게 만든다.
       */
      batch: async <T>(inputs: readonly EngineAskInput<T>[]) => {
        const fanOut = (items: readonly EngineAskInput<T>[]) =>
          pooled(items, policy.concurrency, (input) => askOnce<T>(input), policy.hedge, policy.now, (r) => r.ok)

        if (inputs.length <= 1) return fanOut(inputs)
        const [first, ...rest] = inputs
        const head = await askOnce<T>(first)
        return [head, ...(await fanOut(rest))]
      },
      history: conv.history.bind(conv),
      snapshot: conv.snapshot.bind(conv),
      restore: conv.restore.bind(conv),
      clear: conv.clear.bind(conv),
    }
  }

  const defaultStable = buildStable(undefined, baseSkills)

  return {
    session: makeSession,
    ask<T>(input: EngineAskInput<T>) {
      return makeSession({ sessionId: `oneshot-${++sessionSeq}` }).ask<T>({ ...input, remember: false })
    },
    get fingerprint() {
      return stableFingerprint(defaultStable)
    },
    get stabilityIssues() {
      return issues
    },
  }
}

function mergeContext(
  context: AskInput['context'],
  skillSections: readonly PromptSection[],
): AskInput['context'] {
  if (skillSections.length === 0) return context
  const existing: PromptSection[] = []
  if (typeof context === 'string') existing.push({ id: 'context', body: context })
  else if (Array.isArray(context)) {
    for (const [i, c] of (context as readonly unknown[]).entries()) {
      if (typeof c === 'string') existing.push({ id: `context-${i}`, body: c })
      else existing.push(c as PromptSection)
    }
  }
  return [...skillSections, ...existing]
}

/**
 * 응답 캐시 키. 프롬프트가 같아도 맥락·스키마·모델이 다르면 답이 달라지므로
 * 요청을 결정짓는 값을 모두 담는다. (context에는 선택된 스킬 본문도 병합돼 있다)
 */
function cacheSignature(fingerprint: string, driverId: string, input: AskInput<unknown>): string {
  return JSON.stringify([
    fingerprint,
    driverId,
    input.prompt,
    input.role ?? 'user',
    input.context ?? null,
    input.aux ?? null,
    input.extraStable ?? null,
    input.schema ?? null,
    input.schemaName ?? null,
    input.model ?? null,
    input.effort ?? null,
    input.thinking ?? null,
    input.maxTokens ?? null,
  ])
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return text
  }
}
