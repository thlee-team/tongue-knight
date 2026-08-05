// 실호출 캡처 → 목업 콘텐츠 팩 증류 (순수 TS — 캡처 스크립트와 fixtureGm이 공유).
//
// 캡처 원본(CaptureLog)은 실제 LLM 플레이의 요청·응답 페어 그대로다. 그 안의
// 노드 id·몬스터 id는 캡처 당시 시드의 맵에만 유효하므로, 재생용 팩(MockContentPack)은
// id 참조를 전부 벗겨낸 **콘텐츠 풀**로 변환한다 — 어떤 맵에서도 종류(kind)·상황
// (solo/success)으로 매칭해 재생할 수 있다. id를 참조하는 effects는 재생 맵에서
// 무효라서 hp 정산만 남기고 버린다 (버린 내용은 원본 JSON으로 문서화).

import type { EncounterKind, Persona, Verdict } from '@/core/types'
import type {
  EpilogueRequest,
  EpilogueResponse,
  GenerateWorldRequest,
  GenerateWorldResponse,
  GMResponse,
  GMTurnRequest,
  GMTurnResponse,
  WorldPrologue,
} from './types'

// ── 캡처 원본 ────────────────────────────────────────────────────────────────

export interface CaptureLog {
  meta: { model: string; capturedAt: string; scenario: string; seed: number }
  generateWorld: { request: GenerateWorldRequest; response: GenerateWorldResponse }[]
  turns: { request: GMTurnRequest; response: GMTurnResponse }[]
  epilogues: { request: EpilogueRequest; response: EpilogueResponse }[]
}

// ── 재생용 콘텐츠 팩 ─────────────────────────────────────────────────────────

export type JudgeTurnType = 'free-action' | 'negotiation' | 'combat-persuasion'

/**
 * 턴 샘플의 narration은 **재생하지 않는다** — 캡처 당시 유저 입력이 문장에 박혀 있어
 * 다른 입력과 만나면 어긋난다 (실플레이 리허설 확인, decisions/0013). 증류에 남기는
 * 이유는 프롬프트 품질 검토 근거용이고, fixtureGm이 소비하는 필드는 dc뿐이다.
 */
export interface JudgeSample {
  turnType: JudgeTurnType
  /** 상대 없는 장면(탐사 자유행동) 여부 — 문구 톤이 다르다 */
  solo: boolean
  verdict: Verdict
  narration: string
  /** approve일 때 GM이 제시한 DC */
  dc?: number
  /** 캡처 당시 유저 입력 — 재생 매칭에는 쓰지 않는다 (품질 검토 참고용) */
  userInput: string
}

/** 재생 미사용 (JudgeSample과 같은 이유) — 품질 검토 근거용으로만 증류 */
export interface DiceResultSample {
  solo: boolean
  success: boolean
  narration: string
  /** id 참조 없는 hp 정산만 보존 — 그 외 effects는 재생 맵에서 무효 */
  hpDelta?: number
}

export interface EpilogueSample {
  endingType: 'clear' | 'gameover'
  cause: string
  epilogue: string
}

export interface MockContentPack {
  meta: { model: string; capturedAt: string; scenario: string }
  /** 보스 제외 페르소나 풀 — 재생 시 몬스터 id 해시로 결정적 배정 */
  personas: Persona[]
  bossPersona: Persona | null
  encounterIntros: Partial<Record<EncounterKind, string[]>>
  /** 인카운터 준비 폴백 — verdict·narration·diceRoll만 보존 (RULES.md 10절 경로 유지) */
  encounterFallbacks: Partial<Record<EncounterKind, GMResponse[]>>
  bossIntro: string | null
  bossFallback: GMResponse | null
  /** 묘사 체인 서술 — 배열 길이(체인 길이)로 매칭 */
  descriptionChains: string[][]
  clueTexts: string[]
  prologues: WorldPrologue[]
  judgeTurns: JudgeSample[]
  diceResults: DiceResultSample[]
  epilogues: EpilogueSample[]
}

// ── 증류 ─────────────────────────────────────────────────────────────────────

/** effects·stateChanges를 벗겨낸 안전한 GMResponse — 폴백 보존용 */
function sanitizeResponse(response: GMResponse): GMResponse {
  const safe: GMResponse = { verdict: response.verdict, narration: response.narration }
  if (response.diceRoll) safe.diceRoll = { ...response.diceRoll }
  return safe
}

/** 응답의 hp 정산만 추출 (stateChanges.hp 우선, 없으면 effects의 stats.hp) */
function hpDeltaOf(response: GMResponse): number | undefined {
  if (typeof response.stateChanges?.hp === 'number') return response.stateChanges.hp
  for (const effect of response.effects ?? []) {
    if (effect.type === 'stats' && typeof effect.changes.hp === 'number') return effect.changes.hp
  }
  return undefined
}

export function distillCapture(log: CaptureLog): MockContentPack {
  const pack: MockContentPack = {
    meta: { model: log.meta.model, capturedAt: log.meta.capturedAt, scenario: log.meta.scenario },
    personas: [],
    bossPersona: null,
    encounterIntros: {},
    encounterFallbacks: {},
    bossIntro: null,
    bossFallback: null,
    descriptionChains: [],
    clueTexts: [],
    prologues: [],
    judgeTurns: [],
    diceResults: [],
    epilogues: [],
  }

  for (const { request, response } of log.generateWorld) {
    const bossNodeId = request.boss.nodeId
    const kindByNode = new Map<string, EncounterKind>()
    for (const encounter of request.encounters) kindByNode.set(encounter.nodeId, encounter.kind)

    for (const [monsterId, persona] of Object.entries(response.personas)) {
      if (monsterId === request.boss.monsterId) {
        pack.bossPersona = persona
      } else if (!pack.personas.some((p) => p.name === persona.name)) {
        pack.personas.push(persona)
      }
    }

    for (const [nodeId, detail] of Object.entries(response.encounterDetails)) {
      if (nodeId === bossNodeId) {
        pack.bossIntro = detail.intro
        pack.bossFallback = sanitizeResponse(detail.fallback)
        continue
      }
      const kind = kindByNode.get(nodeId)
      if (!kind) continue
      ;(pack.encounterIntros[kind] ??= []).push(detail.intro)
      ;(pack.encounterFallbacks[kind] ??= []).push(sanitizeResponse(detail.fallback))
    }

    pack.descriptionChains.push(...Object.values(response.descriptionDetails))
    pack.clueTexts.push(...Object.values(response.clueTexts))
    pack.prologues.push(response.prologue)
  }

  for (const { request, response } of log.turns) {
    const solo = !request.monster
    if (request.turnType === 'dice-result') {
      pack.diceResults.push({
        solo,
        success: request.diceResult.success,
        narration: response.narration,
        ...(hpDeltaOf(response) !== undefined ? { hpDelta: hpDeltaOf(response) } : {}),
      })
      continue
    }
    if (request.turnType === 'rejudge') continue // 재판단은 상황 종속 — 재생 불가
    pack.judgeTurns.push({
      turnType: request.turnType,
      solo,
      verdict: response.verdict,
      narration: response.narration,
      ...(response.diceRoll ? { dc: response.diceRoll.dc } : {}),
      userInput: request.userInput,
    })
  }

  for (const { request, response } of log.epilogues) {
    pack.epilogues.push({
      endingType: request.ending.type,
      cause: request.ending.cause,
      epilogue: response.epilogue,
    })
  }

  return pack
}
