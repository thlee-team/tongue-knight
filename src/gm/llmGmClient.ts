// LLM GmClient — 프롬프트 엔진을 `GmClient` 계약에 맞춘 어댑터.
//
// 이 파일이 하는 일은 **번역뿐**이다:
//   GM 계약(src/gm/types.ts)  ⇄  프롬프트 엔진(packages/prompt-engine)
// 게임 규칙 판정·상태 전이는 core, 폴백·재판단 정책은 session.ts, 프롬프트 조립·검증·
// 재요청은 엔진이 한다. 여기서 규칙을 새로 만들지 않는다.
//
// 연동 스펙: docs/GM-ENGINE-INTEGRATION.md
//
// **실패하면 던진다.** session.ts의 폴백 계층(준비 폴백 → 하드코딩 안전망)이 받아야 하는데,
// 여기서 임의의 응답을 만들어 돌려주면 그 계층이 건너뛰어진다 (RULES.md 10절).

import type { PromptEngine, PromptSession } from '@tongue-knight/prompt-engine'
import {
  adjudicationSchema,
  buildWorld,
  d20ResultValidators,
  d20RichValidators,
  diceResultSchema,
  epilogueSchema,
  normalizeAdjudication,
  scenarioSections,
  trimSentences,
  type D20Ruleset,
  type QualityLevel,
  type ScenarioBrief,
  type WorldSkeleton,
} from '@tongue-knight/prompt-engine/presets/d20'
import type { Persona, Stats } from '@/core/types'
import { DC_MAX, DC_MIN } from '@/core/dice'
import type {
  EpilogueRequest,
  EpilogueResponse,
  GenerateWorldRequest,
  GenerateWorldResponse,
  GMResponse,
  GMTurnRequest,
  GMTurnResponse,
  GmClient,
  EncounterDetail,
} from './types'
import { FALLBACK_PROLOGUE } from './fallbackContent'
import { createMockGm } from './mockGm'

export interface LlmGmClientOptions {
  engine: PromptEngine
  ruleset: D20Ruleset
  /** 이번 판의 시나리오 원문 — 커스텀 시나리오가 없으면 기본 시나리오 텍스트 */
  scenario: string
  /** 세이브 슬롯별 대화 맥락 분리 (RULES.md 9절 — 세이브/로드 시 snapshot/restore) */
  sessionId?: string
  /**
   * 정확도 레벨 — 속도와 품질의 손잡이. 기본 'balanced'.
   *
   * 여기서는 **시작 생성**에만 걸린다. 판정 턴의 effort·확장 사고는 엔진 라우팅이
   * 정하므로(`d20Routes({ quality })`), 엔진을 만들 때 같은 레벨을 함께 넘겨야
   * 손잡이가 양쪽에 걸린다.
   */
  quality?: QualityLevel
  /** 월드빌드 배치 크기. 작을수록 호출이 늘고 응답이 짧아진다. 레벨보다 우선한다 */
  chunkSize?: number
  /**
   * 판정 응답의 성공·실패 서술을 굴림 결과 통보에 재사용한다. 기본 true.
   *
   * 끄면 결과 통보마다 GM을 다시 부른다 — 굴림 눈금(간발의 차 등)을 반영한 서술을
   * 얻지만 **턴당 왕복이 2회로 늘어난다**(실측 +7~29초). 기본값은 속도 쪽이다.
   */
  useOutcomes?: boolean
  onProgress?: (stage: string, detail: string) => void
}

/** 엔진 리치 응답 — 계약(GMResponse)보다 필드가 많다. 필요한 것만 추려 넘긴다 */
interface RichAdjudication {
  verdict?: unknown
  narration?: unknown
  diceRoll?: { required?: unknown; stat?: unknown; dc?: unknown }
  outcomes?: { success?: unknown; failure?: unknown }
  stateChanges?: Record<string, unknown>
}

export function createLlmGmClient(options: LlmGmClientOptions): GmClient {
  const { engine, ruleset, scenario } = options
  const sessionId = options.sessionId ?? 'game'
  const useOutcomes = options.useOutcomes !== false
  let session: PromptSession | null = null

  /** 시작 생성이 해석한 이번 판의 세계 — 판정 턴의 안정 구간에 얹는다 */
  let worldBrief: ScenarioBrief | null = null

  /** 세션마다 붙는 시나리오 원문 — 이 게임이 어느 세계인지 */
  const scenarioSection = { id: 'scenario-raw', title: '시나리오', body: scenario.trim() }

  /**
   * 턴 세션은 게임 한 판 내내 유지된다 — 맥락 연속성이 여기에 쌓인다.
   *
   * 안정 구간에 **시나리오와 해석 결과를 얹는다.** 안 얹으면 GM이 세계를 모른 채
   * 판정한다 — 마법이 없는 세계에서 "손끝에 불꽃을 피운다"를 승인하고 불꽃이 피어오르는
   * 서술까지 붙였다(전 구간 품질 체크로 확인). 층 테마·보스·소품도 여기서 온다.
   *
   * 첫 턴에 만든다. 정상 플로우에서는 그 전에 generateWorld가 끝나 있다 — 그래서
   * 해석 결과가 들어간다. 세이브 로드처럼 생성 없이 턴부터 시작하면 원문만 들어가고,
   * 어느 쪽이든 세션 수명 동안 바이트가 고정되므로 캐시 프리픽스는 안전하다.
   */
  const turnSession = (): PromptSession =>
    (session ??= engine.session({
      sessionId: `${sessionId}-turn`,
      stable: [scenarioSection, ...(worldBrief ? scenarioSections(worldBrief) : [])],
    }))

  /**
   * 판정 턴에서 미리 받아둔 성공·실패 서술.
   *
   * d20 GM은 굴리기 **전에** "성공하면 A, 실패하면 B"를 정한다. 우리 판정 응답도 그렇게
   * 받으므로, 굴림 결과 통보는 그중 하나를 고르는 일일 뿐 새 판단이 아니다.
   * 여기서 answering하면 **턴당 LLM 왕복이 2회 → 1회**가 된다 (실측 7~29초 절감).
   */
  const pendingOutcomes = new Map<string, { success: string; failure: string }>()

  /** session.ts가 결과 통보에 `${turnId}:dice`를 쓴다 — 판정 턴 키로 되돌린다 */
  const baseTurnId = (turnId: string) => turnId.replace(/:dice$/, '')

  return {
    async generateWorld(request: GenerateWorldRequest): Promise<GenerateWorldResponse> {
      const world = await buildWorld({
        engine,
        ruleset,
        scenario,
        skeleton: toSkeleton(request),
        quality: options.quality,
        chunkSize: options.chunkSize,
        onProgress: options.onProgress,
      })

      // 판정 턴이 이 세계를 알고 판정하도록 붙들어 둔다 (turnSession 참고)
      worldBrief = world.brief

      const generated: GenerateWorldResponse = {
        personas: Object.fromEntries(world.personas.map((p) => [p.monsterId, toPersona(p)])),
        encounterDetails: Object.fromEntries(
          world.encounters.map((e) => [e.nodeId, toEncounterDetail(e.intro, e.fallback)]),
        ),
        descriptionDetails: Object.fromEntries(world.descriptions.map((d) => [d.nodeId, d.steps])),
        clueTexts: Object.fromEntries(world.clues.map((c) => [c.clueId, c.text])),
        prologue: world.brief
          ? { title: world.brief.title, paragraphs: world.brief.prologue, objective: world.brief.goal }
          : structuredClone(FALLBACK_PROLOGUE),
      }

      // 조각이 비어도 게임은 시작시킨다. 빠진 자리를 그대로 두면 그 노드는 게임 내내
      // 하드코딩 안전망으로 돌아가므로, **빠진 것만** mock GM 생성물로 메운다
      // (실호출에서 인카운터 8개 중 7개만 생성되는 것을 확인 — 재요청해도 남을 수 있다).
      const gaps = missingOf(request, generated)
      if (gaps.length > 0) {
        options.onProgress?.('fill', `생성 누락 ${gaps.length}건을 mock으로 메움: ${gaps.join(', ')}`)
        fillGaps(generated, await createMockGm().generateWorld(request))
      }
      if (world.issues.length > 0) {
        options.onProgress?.('issues', world.issues.map((i) => `${i.code} ${i.field ?? ''}`.trim()).join(' · '))
      }
      return generated
    },

    async turn(request: GMTurnRequest): Promise<GMTurnResponse> {
      // 굴림 결과 통보는 판정 턴이 아니다 — 주사위는 이미 굴렸고 GM은 서술만 한다.
      // 판정 스키마·검증기를 그대로 보내면 정상 응답이 매번 반려되어 폴백으로 떨어진다.
      const isResult = request.turnType === 'dice-result'

      // 미리 받아둔 서술이 있으면 **호출하지 않는다.** 턴당 왕복 2→1회.
      if (isResult && useOutcomes) {
        const key = baseTurnId(request.turnId)
        const ready = pendingOutcomes.get(key)
        if (ready) {
          pendingOutcomes.delete(key)
          const narration = request.diceResult.success ? ready.success : ready.failure
          options.onProgress?.('turn-cached', `${key}: 결과 서술을 판정 응답에서 재사용 (호출 0회)`)
          return { turnId: request.turnId, verdict: 'approve', narration }
        }
      }
      const r = await turnSession().ask<RichAdjudication>({
        kind: routeKind(request),
        prompt: turnPrompt(request, ruleset.narration.maxSentences, ruleset.narration.maxSentencesEvent),
        context: request.history.length > 0 ? contextFrom(request.history) : undefined,
        aux: turnAux(request),
        schema: isResult ? diceResultSchema(ruleset) : adjudicationSchema(ruleset),
        validators: isResult ? d20ResultValidators(ruleset) : d20RichValidators(ruleset),
        // 길이 초과는 **반려가 아니라 잘라낸다.**
        //
        // 판정 턴에서 재요청은 약 8초를 더 쓴다 — session.ts의 GM_TIMEOUT_MS(10초)를
        // 넘겨 폴백이 나가고, 플레이어는 GM 서술 대신 준비된 문구를 본다. 길이 하나로
        // 그 대가를 치를 이유가 없다. 서술은 뒤 문장을 덜어내도 앞이 성립한다.
        //
        // 자르기로 규칙 위반이 덮이지는 않는다 — 성패를 확정했거나 없는 개념을 쓴
        // 문장은 짧아져도 그대로 남고, 검증기가 자른 뒤에도 돈다.
        transform: (v) => {
          const value = normalizeAdjudication(v) as RichAdjudication
          const limit = isResult ? ruleset.narration.maxSentencesEvent : ruleset.narration.maxSentences
          if (typeof value.narration === 'string') {
            const cut = trimSentences(value.narration, limit)
            if (cut !== value.narration) {
              options.onProgress?.('turn-trim', `${request.turnId}: 서술을 ${limit}문장으로 줄임`)
              value.narration = cut
            }
          }
          // 성공·실패 서술도 그대로 화면에 나간다 (굴림 결과 통보에 재사용된다)
          const out = value.outcomes
          if (out) {
            for (const key of ['success', 'failure'] as const) {
              if (typeof out[key] === 'string') out[key] = trimSentences(out[key], limit)
            }
          }
          return value
        },
        turnId: request.turnId,
      })

      // 폴백을 여기서 만들지 않는다 — session.ts의 폴백 계층이 받아야 한다.
      // 다만 **왜 실패했는지는 알려준다.** 이걸 안 흘리면 게임에서는 "GM이 밋밋한
      // 문구로 대답한다"로만 보이고 원인을 알 수 없다 (실제로 그렇게 새고 있었다).
      if (!r.ok) {
        const why = r.violations.map((v) => `${v.code}${v.field ? `(${v.field})` : ''}`).join(', ')
        options.onProgress?.('turn-fail', `${request.turnType}: ${why || r.error?.message || '알 수 없음'}`)
        throw new Error(`GM 응답 실패: ${why || r.error?.message}`)
      }

      // 결과 통보 응답에는 verdict가 없다. approve로 채워야 session.ts가 서술을 채택한다.
      if (isResult) {
        return {
          turnId: request.turnId,
          verdict: 'approve',
          narration: typeof r.value.narration === 'string' ? r.value.narration : '',
          ...(r.value.stateChanges && Object.keys(r.value.stateChanges).length > 0
            ? { stateChanges: r.value.stateChanges as GMResponse['stateChanges'] }
            : {}),
        }
      }
      // 승인이면 성공·실패 서술을 쟁여둔다 — 굴림 결과 통보에서 호출 없이 쓴다
      const out = r.value.outcomes
      if (useOutcomes && typeof out?.success === 'string' && typeof out?.failure === 'string') {
        pendingOutcomes.set(request.turnId, { success: out.success, failure: out.failure })
        // 안 굴리고 이탈하는 턴이 쌓이면 메모리가 는다. 한 판에 수십 턴이므로 상한으로 충분
        if (pendingOutcomes.size > 64) {
          pendingOutcomes.delete(pendingOutcomes.keys().next().value as string)
        }
      }
      return { turnId: request.turnId, ...toGmResponse(r.value) }
    },

    async epilogue(request: EpilogueRequest): Promise<EpilogueResponse> {
      // 시나리오를 안 넣으면 모델이 이 세계에 없는 인물·설정을 지어낸다(실호출로 확인 —
      // 소금 광산 이야기에 "돈 키호테"가 등장했다). 에필로그도 같은 세계여야 한다.
      const r = await engine
        .session({
          sessionId: `${sessionId}-epilogue`,
          stable: [scenarioSection, ...(worldBrief ? scenarioSections(worldBrief) : [])],
        })
        .ask<{ epilogue: string }>({
        kind: 'epilogue',
        // ending은 통합 EndingInfo — type은 삽화 구분, cause가 실제 종료 사유다 (RULES.md 9절)
        prompt:
          request.ending.type === 'clear'
            ? '이 모험의 마무리를 써라. 플레이어가 이 시나리오의 목표를 이뤘다. 시나리오에 실제로 등장한 인물·장소만 쓴다.'
            : `이 모험의 마무리를 써라. 플레이어의 모험은 실패로 끝났다 (사유: ${request.ending.cause}). 시나리오에 실제로 등장한 인물·장소만 쓴다.`,
        aux: { task: 'epilogue', ending: request.ending, ...request.history, death: request.deathContext },
        schema: epilogueSchema(),
        remember: false,
      })
      if (!r.ok) throw new Error('에필로그 생성 실패')
      return { epilogue: r.value.epilogue }
    },
  }
}

// ── 생성 누락 메우기 ────────────────────────────────────────────────────────

/** 요청한 것 중 생성물에 없는 것 (보스 노드 포함 — 보스도 인카운터 디테일 대상이다) */
function missingOf(request: GenerateWorldRequest, got: GenerateWorldResponse): string[] {
  const out: string[] = []
  for (const m of request.monsters) if (!got.personas[m.id]) out.push(m.id)
  if (!got.personas[request.boss.monsterId]) out.push(request.boss.monsterId)
  for (const e of request.encounters) if (!got.encounterDetails[e.nodeId]) out.push(e.nodeId)
  if (!got.encounterDetails[request.boss.nodeId]) out.push(request.boss.nodeId)
  for (const d of request.descriptions) {
    const steps = got.descriptionDetails[d.nodeId]
    // 개수가 어긋나도 core가 체인을 못 채운다 — 없는 것과 같다
    if (!steps || steps.length !== d.chain.length) out.push(d.nodeId)
  }
  for (const c of request.clues) if (!got.clueTexts[c.id]) out.push(c.id)
  return out
}

/** 빠진 키만 채운다 — 이미 생성된 것은 덮어쓰지 않는다 */
function fillGaps(target: GenerateWorldResponse, from: GenerateWorldResponse): void {
  for (const [k, v] of Object.entries(from.personas)) target.personas[k] ??= v
  for (const [k, v] of Object.entries(from.encounterDetails)) target.encounterDetails[k] ??= v
  for (const [k, v] of Object.entries(from.descriptionDetails)) {
    if (!target.descriptionDetails[k] || target.descriptionDetails[k].length !== v.length) {
      target.descriptionDetails[k] = v
    }
  }
  for (const [k, v] of Object.entries(from.clueTexts)) target.clueTexts[k] ??= v
}

// ── 번역 ────────────────────────────────────────────────────────────────────

function toSkeleton(request: GenerateWorldRequest): WorldSkeleton {
  const floors = Math.max(
    1,
    ...request.encounters.map((e) => e.floor),
    ...request.descriptions.map((d) => d.floor),
    ...request.monsters.map((m) => m.floor),
  )
  return {
    floors,
    monsters: request.monsters.map((m) => ({ id: m.id, floor: m.floor })),
    boss: { id: request.boss.monsterId, crackCount: request.boss.cracks.length },
    // 보스 노드도 인카운터 디테일 대상이다 (types.ts EncounterDetail 주석). 빼면
    // 클라이맥스인 보스전의 intro·준비 폴백이 매번 mock으로 채워진다(실호출로 확인).
    encounters: [
      ...request.encounters.map((e) => ({ nodeId: e.nodeId, floor: e.floor, kind: e.kind as string })),
      { nodeId: request.boss.nodeId, floor: floors, kind: 'boss' },
    ],
    descriptions: request.descriptions.map((d) => ({
      nodeId: d.nodeId,
      floor: d.floor,
      steps: d.chain.length,
    })),
    clues: request.clues.map((c) => ({ id: c.id, floor: c.floor })),
  }
}

/** 엔진은 quirk, 게임은 habit — 같은 것을 다르게 부른다 */
function toPersona(p: {
  name: string
  role: string
  personality: string
  want: string
  weakness: string
  quirk: string
  flaw: string
}): Persona {
  return {
    name: p.name,
    role: p.role,
    personality: p.personality,
    want: p.want,
    weakness: p.weakness,
    habit: p.quirk,
    flaw: p.flaw,
  }
}

function toEncounterDetail(intro: string, fallback: Record<string, unknown>): EncounterDetail {
  return { intro, fallback: toGmResponse(fallback as RichAdjudication) }
}

/**
 * 리치 응답 → 계약 형태. 계약에 없는 필드(outcomes·difficulty·leverage 등)는 버린다.
 * DC가 룰셋 범위를 벗어나면 diceRoll을 통째로 버린다 — session.ts가 폴백 DC로 보정한다.
 */
function toGmResponse(value: RichAdjudication): GMResponse {
  const out: GMResponse = {
    verdict: value.verdict === 'reject' ? 'reject' : 'approve',
    narration: typeof value.narration === 'string' ? value.narration : '',
  }
  const d = value.diceRoll
  if (d && typeof d.stat === 'string' && typeof d.dc === 'number' && d.dc >= DC_MIN && d.dc <= DC_MAX) {
    out.diceRoll = { required: d.required !== false, stat: d.stat as keyof Stats, dc: Math.round(d.dc) }
  }
  if (value.stateChanges && Object.keys(value.stateChanges).length > 0) {
    out.stateChanges = value.stateChanges as GMResponse['stateChanges']
  }
  return out
}

// ── 프롬프트 ────────────────────────────────────────────────────────────────

function routeKind(request: GMTurnRequest): string {
  if (request.node.kind === 'boss') return 'boss'
  switch (request.turnType) {
    case 'negotiation':
      return 'negotiation'
    case 'combat-persuasion':
      return 'combat'
    default:
      return 'turn'
  }
}

function turnPrompt(request: GMTurnRequest, maxSentences: number, maxResultSentences: number): string {
  switch (request.turnType) {
    case 'free-action':
    case 'negotiation':
    case 'combat-persuasion':
      // 상한은 안정 구간에도 적혀 있지만 그것만으로는 17%가 넘겼다(전 구간 품질 체크).
      // 굴림 결과 턴은 매번 다시 말해주고 100%를 지킨다 — 같은 한 줄을 여기에도 붙인다.
      // 괄호 메모가 아니라 **명령형**으로 쓴다 — 굴림 결과 턴이 그 형태로 100%를 지킨다
      return [request.userInput, '', `narration은 ${maxSentences}문장 이내로 쓴다.`].join('\n')
    case 'dice-result': {
      const { diceResult: r } = request
      return [
        `주사위 결과를 알린다: d20 ${r.roll} + 수정치 ${r.modifier} = ${r.total} (DC ${r.dc}).`,
        r.success ? '성공이다. 성공 서술을 써라.' : '실패다. 실패 서술을 써라.',
        '이번 턴은 결과를 확정해 서술한다. 새 판정을 요구하지 마라.',
        // 상한을 말해주지 않으면 넘겨 쓰고, 검증기가 반려해 재요청 한 번을 더 쓴다.
        `서술은 ${maxResultSentences}문장 이내로 쓴다.`,
      ].join('\n')
    }
    case 'rejudge':
      return [
        '직전 응답이 아래 이유로 승인되지 않았다. 그 부분만 고쳐 다시 판단하라.',
        request.rejudge.reason,
        '',
        `직전 응답: ${JSON.stringify(request.rejudge.previous)}`,
      ].join('\n')
  }
}

function contextFrom(history: string[]): string {
  return ['지금까지의 흐름:', ...history.slice(-6).map((h) => `- ${h}`)].join('\n')
}

function turnAux(request: GMTurnRequest): Record<string, unknown> {
  const aux: Record<string, unknown> = {
    turnType: request.turnType,
    // 서술 상한 완화 판단에 쓰인다 (narrationDiscipline)
    phase: request.turnType === 'dice-result' ? 'narrate' : 'judge',
    // LORE.md 7절 — "새로운 장소, 이벤트, 전투 결과는 최대 5문장". 판정 결과 통보가
    // 바로 그 자리다. 표시하지 않으면 평상시 상한(3문장)으로 재서, 정상 응답을
    // TONE_TOO_LONG으로 반려하고 폴백으로 떨어진다(실호출로 확인).
    event: request.turnType === 'dice-result',
    node: request.node,
    player: { stats: request.player.stats, hp: request.player.hp },
    inventory: request.player.inventory.filter(Boolean).map((i) => i?.name),
  }
  if (request.monster) {
    aux.monster = { id: request.monster.id, stats: request.monster.stats, persona: request.monster.persona }
  }
  if (request.boss) aux.boss = { cracks: request.boss.cracks, notes: request.boss.notes }
  if (request.freeAction) aux.freeAction = request.freeAction
  return aux
}
