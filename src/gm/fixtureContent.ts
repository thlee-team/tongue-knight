// 실호출 캡처 → 목업 콘텐츠 팩 증류 (순수 TS — 캡처 스크립트와 fixtureGm이 공유).
//
// 캡처 원본(CaptureLog)은 실제 LLM 플레이의 요청·응답 페어 그대로다. 그 안의
// 노드 id·몬스터 id는 캡처 당시 시드의 맵에만 유효하므로, 재생용 팩(MockContentPack)은
// id 참조를 전부 벗겨낸 **콘텐츠 풀**로 변환한다 — 어떤 맵에서도 종류(kind)·상황으로
// 매칭해 재생할 수 있다. id를 참조하는 effects는 재생 맵에서 무효라 버린다
// (버린 내용은 원본 JSON으로 문서화).
//
// outcomes 계약 적응 (decisions/0013-outcome-bundle): dice-result 턴이 폐지되고
// 갈래 서술·정산이 승인 응답의 outcomes 번들에 사전 확정된다. 갈래 서술도 유저 입력
// 종속이라 재생하지 않는다 — 턴에서 소비하는 건 여전히 DC뿐이고, 준비 폴백의
// outcomes(입력 무관 사전 생성물)만 서술 한정으로 보존한다.

import { extractEmbeddedEffects } from '@tongue-knight/prompt-engine/presets/d20'
import type { EncounterKind, MonsterTraits, Persona, Verdict } from '@/core/types'
import type { GMEffect } from '@/core/gmEffects'
import type {
  EpilogueRequest,
  EpilogueResponse,
  GenerateWorldRequest,
  GenerateWorldResponse,
  GMOutcome,
  GMResponse,
  GMTurnRequest,
  GMTurnResponse,
} from './types'

// ── 캡처 원본 ────────────────────────────────────────────────────────────────

export interface CaptureLog {
  meta: { model: string; capturedAt: string; scenario: string; seed: number }
  generateWorld: { request: GenerateWorldRequest; response: GenerateWorldResponse }[]
  turns: { request: GMTurnRequest; response: GMTurnResponse }[]
  epilogues: { request: EpilogueRequest; response: EpilogueResponse }[]
}

// ── 재생용 콘텐츠 팩 ─────────────────────────────────────────────────────────

export type JudgeTurnType = 'free-action' | 'combat-persuasion'

/**
 * 턴 샘플의 narration은 **재생하지 않는다** — 캡처 당시 유저 입력이 문장에 박혀 있어
 * 다른 입력과 만나면 어긋난다 (실플레이 리허설 확인, decisions/0014). 증류에 남기는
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

export interface EpilogueSample {
  endingType: 'clear' | 'gameover'
  cause: string
  epilogue: string
}

/**
 * 캡처된 페르소나 — traits 도입(decisions/0017) 이전 캡처에는 수치가 없으므로 선택
 * 필드로 둔다. 재생 시 fixtureGm이 sanitizeTraits로 보정해 core Persona로 만든다
 */
export type CapturedPersona = Omit<Persona, 'traits'> & { traits?: Partial<MonsterTraits> }

export interface MockContentPack {
  meta: { model: string; capturedAt: string; scenario: string }
  /** 보스 제외 페르소나 풀 — 재생 시 몬스터 id 해시로 결정적 배정 */
  personas: CapturedPersona[]
  bossPersona: CapturedPersona | null
  encounterIntros: Partial<Record<EncounterKind, string[]>>
  /**
   * 인카운터 준비 폴백 — verdict·narration·diceRoll·outcomes 서술만 보존
   * (RULES.md 10절 경로 유지. outcomes 누락 캡처는 session의 중립 번들 보정에 맡긴다)
   */
  encounterFallbacks: Partial<Record<EncounterKind, GMResponse[]>>
  bossIntro: string | null
  bossFallback: GMResponse | null
  /** 묘사 체인 서술 — 배열 길이(체인 길이)로 매칭 */
  descriptionChains: string[][]
  clueTexts: string[]
  judgeTurns: JudgeSample[]
  epilogues: EpilogueSample[]
}

// ── 증류 ─────────────────────────────────────────────────────────────────────

/** 재생 맵에서도 유효한 정산형 effect — id를 참조하지 않는 부류 (그 외는 캡처 시드 종속) */
const REPLAY_SAFE_EFFECTS = new Set(['stats', 'items', 'flags', 'note'])

/**
 * id 참조 effects·stateChanges를 벗겨낸 안전한 GMResponse — 폴백 보존용.
 *
 * - 갈래 effects 중 **정산형(stats/items/flags/note)은 보존**한다 — id를 참조하지
 *   않아 어떤 재생 맵에서도 유효하고, 버리면 함정 폴백의 피해 정산이 사라진다
 *   (Codex 리뷰 P1 PR #44). id 참조형(몬스터·노드 대상)은 캡처 시드 종속이라 버린다
 * - narration에 박힌 effect JSON도 같은 리뷰에서 실증된 오염이다 — 회수해서
 *   위와 같은 잣대로 보존한다 (extractEmbeddedEffects). 정제 없이 재생하면
 *   원시 JSON이 화면 서술로 노출된다
 */
export function sanitizeResponse(response: GMResponse): GMResponse {
  const branch = (o: GMOutcome): GMOutcome => {
    const cut = extractEmbeddedEffects(o.narration)
    const effects = [...(o.effects ?? []), ...(cut.effects as GMEffect[])].filter((e) =>
      REPLAY_SAFE_EFFECTS.has(e.type),
    )
    return effects.length > 0 ? { narration: cut.text, effects } : { narration: cut.text }
  }
  const safe: GMResponse = { verdict: response.verdict, narration: extractEmbeddedEffects(response.narration).text }
  if (response.diceRoll) safe.diceRoll = { ...response.diceRoll }
  if (response.outcomes) {
    safe.outcomes = {
      success: branch(response.outcomes.success),
      failure: branch(response.outcomes.failure),
    }
  }
  return safe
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
    judgeTurns: [],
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
    // 프롤로그는 증류하지 않는다 — 고정 텍스트가 단일 출처이고(src/gm/prologue.ts,
    // khai 2026-08-08) 재생 경로도 없앴다. 팩에 남겨 두면 "있으니 써도 되겠지"로
    // 되살아나고, 그 순간 프롤로그 화면이 읽는 도중 글을 갈아끼운다
  }

  for (const { request, response } of log.turns) {
    if (request.turnType === 'rejudge') continue // 재판단은 상황 종속 — 재생 불가
    pack.judgeTurns.push({
      turnType: request.turnType,
      solo: !request.monster,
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
