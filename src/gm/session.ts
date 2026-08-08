// GM 세션 오케스트레이션 — core 순수 함수와 GmClient를 엮는 비동기 프로토콜 계층.
// React·Zustand 의존 없음. 스토어는 이 함수들을 호출만 한다 (액션 본문에 게임 로직 금지).
//
// 프로토콜 (RULES.md 3·6·10절, decisions/0013):
//   설득 시도 = GM verdict + 양 갈래 결과 번들(outcomes) → (approve) core 주사위 →
//   core가 갈래 선택(GM 재호출 없음) → 갈래 effects 검증 → (위반 시) 재판단 1회 →
//   (재실패 시) 미적용
// 폴백 계층 (RULES.md 10절): GM 실패 → 사전 생성 fallback → 하드코딩 최종 안전망

import type { GameState, TriggeredEncounter, Verdict } from '@/core/types'
import type { Rng } from '@/core/rng'
import { isValidDc, performCheck, type CheckResult } from '@/core/dice'
import { initializeGame, type InitLogger } from '@/core/initializeGame'
import { markEncounterResolved, resolveActiveEncounter } from '@/core/exploration'
import {
  applyEffects,
  effectsFromStateChanges,
  validateEffects,
  type EffectContext,
  type GMEffect,
} from '@/core/gmEffects'
import { recordApprovedAction, recordPersuadedMonster, recordPersuasion } from '@/core/notes'
import {
  applyVerdict,
  completeDiceRoll,
  recordFreeActionUse,
  submitAttempt,
  submitRetry,
  type FreeActionState,
} from '@/core/freeAction'
import { checkEnding, type EndingInfo } from '@/core/ending'
import { activeTrap } from '@/core/trap'
import { applyPersonas, buildGenerateWorldRequest, createMockGm } from './mockGm'
import { FALLBACK_EXPLORE_NARRATION, pickFallbackEpilogue } from './fallbackContent'
import { PROLOGUE } from './prologue'
import type {
  DialogueEntry,
  EpilogueRequest,
  GenerateWorldResponse,
  GmClient,
  GMOutcome,
  GMOutcomes,
  GMResponse,
  GMTurnRequest,
  GMTurnResponse,
} from './types'

/** GM diceRoll 누락·범위 밖 DC일 때 쓰는 보정 DC (폴백) */
export const FALLBACK_DC = 12

/** 보스 설득 하드코딩 폴백 DC — 장애 판에서만 난이도가 낮아지지 않도록 유지 (RULES.md 9절) */
export const FALLBACK_BOSS_DC = 18

/**
 * GM 호출 제한 시간 — 초과 시 거절로 취급해 폴백 계층으로 넘어간다 (RULES.md 10절).
 *
 * 이 예산 안에 **최초 호출 + 재판단 1회**가 모두 들어가야 한다. `withTimeout`이 감싸는 것은
 * `gm.turn()` 전체이고, 규칙 위반 시의 재요청은 엔진 내부에서 일어나기 때문이다
 * (`policy.maxRetries: 1` — llmGmSetup). 한 번 치의 여유만 잡으면 재판단이 도는 턴은
 * 반드시 타임아웃한다.
 *
 * 실측(중계 경유, 2026-08-07 CloudWatch): 턴 왕복 중앙값 13.5초, 최대 19.1초.
 * 20초로는 재판단 없이도 아슬아슬했고, 재판단이 붙으면 확정적으로 초과했다.
 * 19.1 × 2 + 여유로 45초를 잡는다.
 *
 * 예전 값(20초)은 턴 9.9초 실측(PR #31) 위에 잡힌 것이라 지금 지연과 자릿수가 맞지 않는다.
 * 재판단 자체를 줄이는 것은 프롬프트 쪽 과제로 남아 있다 — 이 상수는 증상 완화다.
 */
export const GM_TIMEOUT_MS = 45_000

/**
 * 시작 생성 전용 제한 시간 — 월드빌드는 실측 40.4초(Sonnet 5, PR #31)로 턴과 자릿수가
 * 다르다. 턴 타임아웃을 그대로 쓰면 LLM 생성이 매번 mock 안전망으로 떨어진다
 */
export const GM_WORLD_TIMEOUT_MS = 180_000

/**
 * 에필로그 전용 제한 시간 — craft 경로(effort medium·maxTokens 8000, llmGmSetup 라우팅)라
 * 턴(effort low)과 소요 자릿수가 다를 수 있다 (실측 10초 — GM-ENGINE-INTEGRATION 5절).
 * 엔딩 화면은 ready 게이트로 대기하므로 여유 있게 잡는다
 */
export const GM_EPILOGUE_TIMEOUT_MS = 60_000

/** pending인 채 매달리는 GM 호출을 시간 초과로 거절시킨다 (연결 끊김 등 — 영구 busy 방지) */
function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`GM 응답 시간 초과 (${ms}ms)`)), ms)
    promise.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (error: unknown) => {
        clearTimeout(timer)
        reject(error instanceof Error ? error : new Error(String(error)))
      },
    )
  })
}


/** 시작 생성 결과 중 core 상태 밖에 두는 서사 데이터 (스토어가 보관) */
export type WorldNarrative = Omit<GenerateWorldResponse, 'personas'>

export interface NewGameResult {
  state: GameState
  narrative: WorldNarrative
}

/** 새 게임: 절차 생성 → GM 시작 생성 → 페르소나 반영. GM 실패·시간 초과 시 mock GM이 최종 안전망 */
export async function startNewGame(
  gm: GmClient,
  rng: Rng,
  log?: InitLogger,
  timeoutMs: number = GM_TIMEOUT_MS,
): Promise<NewGameResult> {
  const state = initializeGame({ rng, log: log ?? (() => {}) })
  const request = buildGenerateWorldRequest(state)
  let world: GenerateWorldResponse
  try {
    world = await withTimeout(gm.generateWorld(request), timeoutMs)
  } catch {
    world = await createMockGm().generateWorld(request)
  }
  return {
    state: applyPersonas(state, world.personas),
    narrative: {
      encounterDetails: world.encounterDetails,
      descriptionDetails: world.descriptionDetails,
      clueTexts: world.clueTexts,
      // 비어 있으면 화면이 층별 고정 문구로 되돌아간다 (decisions/0022)
      ambientTexts: world.ambientTexts ?? [],
      // 실제 GM 응답에 프롤로그가 비어 있어도 화면은 항상 채워진다 (하드코딩 폴백)
      prologue: world.prologue ?? structuredClone(PROLOGUE),
    },
  }
}

/** 설득 턴 2종 — 교섭 인카운터·negotiation 턴 폐지, 보스 설득도 전투 중 설득이다 (decisions/0015) */
export type PersuasionTurnType = 'free-action' | 'combat-persuasion'

/**
 * 설득 턴 유형·대상 결정 — UI/스토어가 아니라 여기서 판정한다.
 * 우선순위: 전투 중 > 후속 인카운터 대기(pending) > 현재 노드 콘텐츠.
 */
export function derivePersuasionTurn(
  state: GameState,
  combatMonsterId: string | null,
): { turnType: PersuasionTurnType; monsterId?: string } {
  if (combatMonsterId) return { turnType: 'combat-persuasion', monsterId: combatMonsterId }
  const pending = state.pendingFollowUpEncounter
  if (pending) return { turnType: 'free-action', monsterId: pending.monsterId }
  const node = state.map[state.currentFloor - 1].nodes.find((n) => n.id === state.currentNodeId)!
  // 해소된 인카운터 노드는 상대가 떠난 탐사 장면 — 교섭으로 재분류하면 떠난 monsterId로
  // GM 요청이 가고, 성공 시 인카운터 해소 흐름을 다시 탄다 (RULES.md 3절 가능 시점, PR #25 리뷰)
  if (state.resolvedNodeIds.includes(node.id)) return { turnType: 'free-action' }
  // 보스 설득도 예외 없이 전투 세션의 combat-persuasion — 미해소 보스 노드에 서면 항상
  // 전투가 발동해 있어(진입·teleport·복원 전 경로) 세션 밖 보스 설득 분기는 존재하지 않는다
  return { turnType: 'free-action' }
}

export interface PersuasionArgs {
  gm: GmClient
  rng: Rng
  state: GameState
  narrative: WorldNarrative | null
  freeAction: FreeActionState
  turnType: PersuasionTurnType
  userInput: string
  /** 스토어가 발급하는 턴 식별자 (늦은 응답 폐기용) */
  turnId: string
  /** 최근 로그 (GM 연속성 참고용) */
  history?: string[]
  /** 이 컨텍스트의 대화 이력 (khai-0804a) — 스토어가 컨텍스트 키 단위로 수집한다 */
  dialogue?: DialogueEntry[]
  /** 대상 몬스터 (교섭·전투 설득·보스) */
  monsterId?: string
  /** GM 호출 제한 시간 (기본 GM_TIMEOUT_MS) */
  timeoutMs?: number
}

export interface PersuasionResult {
  state: GameState
  freeAction: FreeActionState
  /** 최종 판정 — 재판단 실패 시 최초 approve가 reject로 뒤집힐 수 있다 */
  verdict: Verdict
  /**
   * 최초 GM verdict — narrations[0](verdict 서술)의 연출 cue는 이 값을 쓴다.
   * verdict와 다르면(승인 후 재판단 최종 거절) 마지막 서술이 거절 안내다 (Codex 리뷰 PR #22)
   */
  gmVerdict: Verdict
  /** 이번 시도에서 GM이 낸 서술들 (순서대로) */
  narrations: string[]
  /** approve 시 core가 굴린 판정 */
  check?: CheckResult
  /** 최종 설득 성공 (approve + 주사위 성공) */
  success: boolean
  ending: EndingInfo | null
  /** GM effects가 발동시킨 인카운터 (spawn-encounter·teleport) */
  triggered: TriggeredEncounter | null
  /** teleport 발생 여부 — 같은 노드 재진입 포함 (스토어의 함정 세션·컨텍스트 정리 기준) */
  teleported: boolean
}

/** approve 시 굴림 대기 정보 — rollPersuasionDice로 완결한다 (굴림 확정은 유저 결정, RULES.md 3절) */
export interface PendingRoll {
  /** 검증·보정된 DC (GM 제시 또는 폴백) */
  dc: number
  /** 이 굴림을 승인한 **판정 턴**의 식별자 (로그·디버그·복원 정합용) */
  turnId: string
  turnType: PersuasionTurnType
  monsterId?: string
  userInput: string
  /**
   * 승인 시점에 확정된 양 갈래 결과 번들 (decisions/0013) — 굴림은 이 중 하나를 고를
   * 뿐이며 GM 재호출이 없다. 세이브에 함께 실려 새로고침 복원 후의 굴림도 LLM 호출 0
   */
  outcomes: GMOutcomes
}

export interface SubmitPersuasionResult {
  state: GameState
  freeAction: FreeActionState
  verdict: Verdict
  narrations: string[]
  /** approve일 때만 존재 — 주사위 대기 */
  pendingRoll?: PendingRoll
}

/**
 * 설득 1단계: 입력 제출 → GM verdict.
 * approve면 사용횟수 즉시 차감(승인 낚시 파밍 방지 — RULES.md 3절) 후 주사위 대기로 멈춘다.
 * awaiting-dice에서 다시 제출하면 기존 대기 굴림은 파기된다 (호출자는 pendingRoll 교체)
 */
export async function submitPersuasion(args: PersuasionArgs): Promise<SubmitPersuasionResult> {
  const { gm } = args
  const timeoutMs = args.timeoutMs ?? GM_TIMEOUT_MS
  let state = args.state
  let fa = args.freeAction.phase === 'rejected' ? submitRetry(args.freeAction) : submitAttempt(args.freeAction)
  const base = buildTurnBase(state, args)

  const verdictResponse = await turnWithFallback(
    gm,
    { ...base, turnId: args.turnId, turnType: args.turnType, userInput: args.userInput },
    args.narrative,
    timeoutMs,
  )
  const narrations = [verdictResponse.narration]

  if (verdictResponse.verdict === 'reject') {
    fa = applyVerdict(fa, 'reject')
    // 재시도 소진으로 사용이 확정되면 영속 기록 (재진입 리필 파밍 방지 — RULES.md 3절)
    if (fa.usesLeft < args.freeAction.usesLeft) state = recordFreeActionUse(state)
    return { state, freeAction: fa, verdict: 'reject', narrations }
  }
  // approve = 사용 확정 — 상태기계 차감 + 소비 이력 영속 (안 굴리고 이탈해도 환불 없음)
  fa = applyVerdict(fa, 'approve')
  state = recordFreeActionUse(state)

  // diceRoll 필수 (RULES.md 3절). 누락·범위 밖 DC는 폴백 DC로 보정.
  const dice = verdictResponse.diceRoll
  const dc = dice && isValidDc(dice.dc) ? dice.dc : FALLBACK_DC
  // 양 갈래 결과 번들 — 누락·형태 불량 갈래는 정산 없는 중립 서술로 보정 (decisions/0013).
  // 갈래 effects 검증은 굴림 후 적용 시점에 한다 (승인~굴림 사이 상태 드리프트 대비)
  const outcomes = normalizeOutcomes(verdictResponse.outcomes, base.monster !== undefined)
  return {
    state,
    freeAction: fa,
    verdict: 'approve',
    narrations,
    pendingRoll: { dc, turnId: args.turnId, turnType: args.turnType, monsterId: args.monsterId, userInput: args.userInput, outcomes },
  }
}

export interface RollPersuasionArgs {
  gm: GmClient
  rng: Rng
  state: GameState
  narrative: WorldNarrative | null
  /** awaiting-dice 상태여야 한다 */
  freeAction: FreeActionState
  pendingRoll: PendingRoll
  turnId: string
  history?: string[]
  /** 이 컨텍스트의 대화 이력 — 재판단(rejudge) 요청에 실린다 */
  dialogue?: DialogueEntry[]
  timeoutMs?: number
}

export interface RollPersuasionResult {
  state: GameState
  freeAction: FreeActionState
  /** 최종 판정 — 재판단 실패 시 reject (사용횟수는 approve 시점에 이미 차감됨) */
  verdict: Verdict
  narrations: string[]
  check: CheckResult
  success: boolean
  ending: EndingInfo | null
  /** GM effects(spawn-encounter·teleport)가 발동시킨 인카운터 — 스토어가 세션 시작으로 소비 */
  triggered: TriggeredEncounter | null
  /** teleport 발생 여부 — 같은 노드 재진입 포함 (스토어의 함정 세션·컨텍스트 정리 기준) */
  teleported: boolean
}

/** 설득 2단계: 유저가 굴림 확정 → 주사위 → core가 갈래 선택(사전 확정 번들) → effects 검증·정산 → 해소 */
export async function rollPersuasionDice(args: RollPersuasionArgs): Promise<RollPersuasionResult> {
  const { gm, rng, pendingRoll } = args
  const timeoutMs = args.timeoutMs ?? GM_TIMEOUT_MS
  let state = args.state
  let fa = args.freeAction
  if (fa.phase !== 'awaiting-dice') throw new Error(`굴림 불가: phase=${fa.phase}`)
  const narrations: string[] = []
  const base = buildTurnBase(state, {
    monsterId: pendingRoll.monsterId,
    freeAction: fa,
    history: args.history,
    dialogue: args.dialogue,
  })
  // 전투 중 여부 — effects 검증 컨텍스트 (spawn/teleport 차단 — RULES.md 10절)
  const effectCtx: EffectContext = {
    engagedMonsterId: pendingRoll.turnType === 'combat-persuasion' ? (pendingRoll.monsterId ?? null) : null,
  }

  // 스탯은 GM 제안과 무관하게 core가 판정 종류로 결정한다 — 설득 판정 = 말빨 (RULES.md 2·6절)
  // 주사위는 core가 굴린다 (조작 불가 보장 — 10절)
  const check: CheckResult = performCheck(rng, 'negotiation', state.player.stats, pendingRoll.dc)
  // 갈래 선택은 core 몫 — 승인 시점에 확정된 번들에서 고른다. GM 재호출 없음 (decisions/0013).
  // 새로고침 복원 후의 굴림도 세이브에 실린 번들로 동일하게 동작한다
  const branch: GMOutcome = check.success ? pendingRoll.outcomes.success : pendingRoll.outcomes.failure
  narrations.push(branch.narration)

  // 갈래 effects는 적용 시점 상태로 검증 — 위반 시 판정 턴을 앵커로 재판단 (RULES.md 10절)
  const settled = await settleEffectsWithRejudge(
    gm,
    state,
    outcomeEffects(branch),
    { verdict: 'approve', narration: branch.narration, ...(branch.effects !== undefined ? { effects: branch.effects } : {}) },
    base,
    effectCtx,
    `${args.turnId}:rejudge`,
    timeoutMs,
  )
  if (settled.rejected) {
    // 재판단조차 실패 → 최종 reject (RULES.md 10절) — 결과 미적용·성공 기록·해소 없음
    narrations.push('GM의 결과가 규칙을 벗어나 승인되지 않았다. 시도는 무효로 처리된다.')
    state = recordPersuasion(state, false)
    fa = completeDiceRoll(fa)
    return { state, freeAction: fa, verdict: 'reject', narrations, check, success: false, ending: checkEnding(state), triggered: null, teleported: false }
  }

  state = recordPersuasion(state, check.success)
  if (check.success) state = recordApprovedAction(state, pendingRoll.userInput)
  fa = completeDiceRoll(fa)

  // 해소는 effects 적용 **전에**, 원래 노드 기준으로 — teleport가 현재 위치를 바꾸고
  // spawn이 새 pending을 세우므로, 뒤에 하면 엉뚱한 노드 해소·pending 소실이 생긴다
  if (check.success) {
    if (pendingRoll.turnType !== 'free-action') {
      // 교섭·전투 설득 성공 = 해당 인카운터 해소 + 설득 몬스터 기록 (RULES.md 6절, 9절).
      // 소환 전투(pending.spawned)는 pending만 걷어내고 노드의 원래 조우는 보존한다
      state = resolveActiveEncounter(state)
      if (pendingRoll.monsterId) state = recordPersuadedMonster(state, pendingRoll.monsterId)
    } else if (activeTrap(state) !== null) {
      // 활성 함정에서의 자유행동 성공("함정을 뛰어넘는다" 등) = 함정 해소 —
      // 승인 + 주사위 성공은 결과가 적용되어야 한다 (RULES.md 3절)
      state = markEncounterResolved(state, state.currentNodeId)
    }
  }

  let triggered: TriggeredEncounter | null = null
  let teleported = false
  // 성공 해소가 이미 활성 인카운터(소환 포함)를 끝낸 턴에는 동봉된 resolve-encounter를
  // 버린다 — 같은 의도의 중복이고, 남겨두면 적용 시점엔 pending이 사라진 뒤라 노드의
  // '원래' 조우로 낙하해 상대하지도 않은 조우가 무단 해소된다 (서브에이전트 리뷰 PR #30)
  const effectsToApply =
    settled.effects && check.success && pendingRoll.turnType !== 'free-action'
      ? settled.effects.filter((e) => e.type !== 'resolve-encounter')
      : settled.effects
  if (effectsToApply && effectsToApply.length > 0) {
    // 해소 반영 후 상태는 검증 시점보다 제약이 느슨해질 뿐이라(pending 해제 등) 재검증은
    // 통과가 보장되지만, 만약을 대비해 실패 시 정산만 조용히 생략한다 (성공·해소는 유지)
    try {
      const applied = applyEffects(state, effectsToApply, effectCtx, rng)
      state = applied.state
      triggered = applied.triggered
      teleported = applied.teleported
    } catch {
      narrations.push('GM의 정산 일부가 규칙을 벗어나 적용되지 않았다.')
    }
  }

  return { state, freeAction: fa, verdict: 'approve', narrations, check, success: check.success, ending: checkEnding(state), triggered, teleported }
}

/** 설득 시도 1회 전체 사이클 — 제출 + 즉시 굴림 (시뮬레이션·테스트 편의용 합성) */
export async function runPersuasion(args: PersuasionArgs): Promise<PersuasionResult> {
  const submitted = await submitPersuasion(args)
  if (submitted.verdict === 'reject' || !submitted.pendingRoll) {
    return { ...submitted, gmVerdict: 'reject', success: false, ending: null, triggered: null, teleported: false }
  }
  const rolled = await rollPersuasionDice({
    gm: args.gm,
    rng: args.rng,
    state: submitted.state,
    narrative: args.narrative,
    freeAction: submitted.freeAction,
    pendingRoll: submitted.pendingRoll,
    turnId: args.turnId,
    history: args.history,
    dialogue: args.dialogue,
    timeoutMs: args.timeoutMs,
  })
  return {
    state: rolled.state,
    freeAction: rolled.freeAction,
    verdict: rolled.verdict,
    gmVerdict: 'approve',
    narrations: [...submitted.narrations, ...rolled.narrations],
    check: rolled.check,
    success: rolled.success,
    ending: rolled.ending,
    triggered: rolled.triggered,
    teleported: rolled.teleported,
  }
}

/**
 * 엔딩 에필로그 — GM이 플레이 이력 기반 생성, 실패 시 범용 폴백 변형 출력.
 * 폴백 선택은 플레이 이력 유도 결정적 인덱스 — 게임 RNG를 소비하지 않아
 * GM 성공/실패가 로드 후 판정 결과에 영향을 주지 않는다 (Codex 리뷰 PR #20)
 */
export async function runEpilogue(
  gm: GmClient,
  state: GameState,
  ending: EndingInfo,
  deathContext?: EpilogueRequest['deathContext'],
  timeoutMs: number = GM_TIMEOUT_MS,
): Promise<string> {
  try {
    const response = await withTimeout(gm.epilogue({ ending, history: state.playHistory, deathContext }), timeoutMs)
    return response.epilogue
  } catch {
    return pickFallbackEpilogue(ending, state.playHistory)
  }
}

// ── 내부 ────────────────────────────────────────────────────────────────────

function buildTurnBase(state: GameState, args: Pick<PersuasionArgs, 'monsterId' | 'freeAction' | 'history' | 'dialogue'>) {
  const floor = state.map[state.currentFloor - 1]
  const node = floor.nodes.find((n) => n.id === state.currentNodeId)!
  // GM에 전달하는 노드 유형도 pending 후속 인카운터를 우선한다 (derivePersuasionTurn과 동일 순위).
  // 비인카운터 노드는 콘텐츠 유형 그대로 — description/start/end/none (탐사 중 자유행동, RULES.md 3절).
  // 해소된 인카운터·보스 노드는 상대가 떠난 장면이므로 none으로 전달 (derivePersuasionTurn과 동일 기준)
  const resolved = state.resolvedNodeIds.includes(node.id)
  const kind = state.pendingFollowUpEncounter
    ? state.pendingFollowUpEncounter.kind
    : node.content.type === 'encounter'
      ? resolved
        ? ('none' as const)
        : node.content.kind
      : node.content.type === 'boss' && resolved
        ? ('none' as const)
        : node.content.type
  const monster = args.monsterId ? state.monsters[args.monsterId] : undefined
  const isBoss = args.monsterId === state.boss.monsterId
  // GM 소환 장면 표식 — 노드에 준비된 인트로·폴백과 무관한 독립 인카운터임을 알린다
  const spawnedScene =
    state.pendingFollowUpEncounter?.kind !== 'boss' && state.pendingFollowUpEncounter?.spawned !== undefined
  return {
    player: { stats: state.player.stats, hp: state.player.hp, inventory: state.player.inventory },
    node: { id: node.id, floor: floor.floor, kind, ...(spawnedScene ? { spawned: true } : {}) },
    monster: monster ? { id: monster.id, stats: monster.stats, persona: monster.persona } : undefined,
    boss: isBoss ? { cracks: state.boss.cracks, notes: state.notes } : undefined,
    // GM이 새겨 둔 기록의 읽기 통로 — flags(사실)·notes(노트)를 모든 턴에 동봉 (0013 후속)
    ...(Object.keys(state.flags).length > 0 ? { flags: state.flags } : {}),
    ...(state.notes.length > 0 ? { notes: state.notes } : {}),
    freeAction: { usesLeft: args.freeAction.usesLeft, retriesLeft: args.freeAction.retriesLeft },
    // effects 대상 후보 (RULES.md 10절) — GM은 이 안에서만 ID를 고른다 (core가 재검증).
    // monsters는 장면 조작(약화·기절) 대상이라 현재 조우 상대·보스도 포함한다
    // (소환은 목록 무관 — GM이 신규 개체를 창조해 제시)
    candidates: {
      monsters: Object.values(state.monsters)
        .filter((m) => m.hp > 0)
        .map((m) => m.id),
      nodes: state.map.flatMap((f) => f.nodes.map((n) => n.id)),
    },
    // 지도(안정 구간)에 대응하는 변동 구간 — 어디까지 밝혀졌고 무엇이 끝났는지
    // (decisions/0024). 지도는 판 내내 고정이라 캐시에 남고, 이 둘만 매 턴 바뀐다
    discoveredNodeIds: state.discoveredNodeIds,
    resolvedNodeIds: state.resolvedNodeIds,
    history: args.history ?? [],
    // 컨텍스트 내 대화 이력 (khai-0804a) — 역제안 후 재시도가 흐름을 잇는 근거.
    // 재판단(rejudge) 요청에도 base로 함께 실린다
    ...(args.dialogue && args.dialogue.length > 0 ? { dialogue: args.dialogue } : {}),
  }
}

/** GM 턴 호출 — 실패·시간 초과·turnId 불일치 시 폴백 계층으로 (RULES.md 10절) */
async function turnWithFallback(
  gm: GmClient,
  request: GMTurnRequest,
  narrative: WorldNarrative | null,
  timeoutMs: number,
): Promise<GMTurnResponse> {
  try {
    const response = await withTimeout(gm.turn(request), timeoutMs)
    if (response.turnId === request.turnId) return response
  } catch {
    // 폴백으로 진행
  }
  return fallbackTurn(request, narrative)
}

function fallbackTurn(request: GMTurnRequest, narrative: WorldNarrative | null): GMTurnResponse {
  // 인카운터 생성 시 만들어 둔 fallback 우선 (RULES.md 10절) — 단, 활성 인카운터 장면에서만.
  // 해소된 노드(none)·묘사·빈 칸의 자유행동은 노드 ID가 같아도 상대를 전제한 인카운터
  // 폴백을 쓰지 않는다 (Codex 리뷰 PR #25 — kind는 buildTurnBase가 해소 여부를 반영해 전달)
  const encounterScene =
    request.node.kind === 'combat' || request.node.kind === 'trap' || request.node.kind === 'boss'
  // GM 소환 장면은 독립 인카운터 — 노드에 준비된 폴백은 원래 배치 상대를 전제하므로
  // 재사용하지 않고 최종 안전망으로 간다 (khai 결정 2026-08-05)
  const prepared =
    encounterScene && !request.node.spawned ? narrative?.encounterDetails[request.node.id]?.fallback : undefined
  if (prepared) return { turnId: request.turnId, ...structuredClone(prepared) }
  // 최종 안전망 — 하드코딩. verdict는 주사위 결과로 결정되도록 approve + diceRoll.
  // 보스는 준비 fallback이 없으므로 여기서도 보스 난이도를 유지한다
  return {
    turnId: request.turnId,
    verdict: 'approve',
    narration: request.monster ? '상대가 잠시 머뭇거린다. 기회는 있어 보인다.' : FALLBACK_EXPLORE_NARRATION,
    diceRoll: {
      required: true,
      stat: 'tongue',
      dc: request.node.kind === 'boss' ? FALLBACK_BOSS_DC : FALLBACK_DC,
    },
  }
}

/**
 * 갈래 번들 정규화 — 누락·형태 불량 갈래는 정산 없는 중립 서술로 보정한다 (decisions/0013).
 * effects는 형태를 여기서 거르지 않는다 — 비배열 등 불량은 적용 시점 검증에 태워
 * 재판단으로 반려한다 (조용한 무시로 방어가 약화되지 않게 — responseEffects와 동일 원칙)
 */
function normalizeOutcomes(outcomes: GMOutcomes | undefined, hasMonster: boolean): GMOutcomes {
  const fallback = fallbackOutcomes(hasMonster)
  if (!outcomes || typeof outcomes !== 'object') return fallback
  const pick = (branch: GMOutcome | undefined, safe: GMOutcome): GMOutcome => {
    if (!branch || typeof branch !== 'object' || typeof branch.narration !== 'string' || branch.narration.trim().length === 0) {
      return safe
    }
    return branch.effects !== undefined ? { narration: branch.narration, effects: branch.effects } : { narration: branch.narration }
  }
  return { success: pick(outcomes.success, fallback.success), failure: pick(outcomes.failure, fallback.failure) }
}

/** 번들 폴백 — 굴림 눈금과 무관한 중립 서술, 정산 없음 (판정 라인이 눈금을 따로 보여준다) */
function fallbackOutcomes(hasMonster: boolean): GMOutcomes {
  return hasMonster
    ? {
        success: { narration: '시도가 먹혀들었다. 상대의 태도가 눈에 띄게 누그러진다.' },
        failure: { narration: '시도가 빗나갔다. 상대의 표정이 굳는다.' },
      }
    : {
        success: { narration: '시도가 먹혀들었다. 기대한 대로 흘러간다.' },
        failure: { narration: '시도가 빗나갔다. 괜한 짓이었나.' },
      }
}

/** 갈래 번들에서 적용할 effects 추출 — 비배열 등 형태 불량은 검증에 태워 재판단으로 반려 */
function outcomeEffects(outcome: GMOutcome): GMEffect[] | null {
  if (outcome.effects === undefined || outcome.effects === null) return null
  if (!Array.isArray(outcome.effects)) return [outcome.effects] as unknown as GMEffect[]
  return outcome.effects.length > 0 ? outcome.effects : null
}

/** 응답에서 적용할 effects 추출 — effects 우선, 구 stateChanges는 어댑터 변환 (decisions/0010) */
function responseEffects(response: GMTurnResponse): GMEffect[] | null {
  // GM 응답은 외부 입력 — null은 "없음"으로, 배열이 아닌 값은 그대로 검증에 태워
  // 재판단으로 반려한다 (.length·for...of 예외로 스토어가 busy에 갇히면 안 된다 —
  // Codex 리뷰 PR #30)
  if (response.effects !== undefined && response.effects !== null) {
    if (!Array.isArray(response.effects)) return [response.effects] as unknown as GMEffect[]
    // effects 필드가 존재하면 빈 배열도 "명시적 정산 철회"다 — 구 stateChanges로
    // 폴백하면 GM이 철회한 변화가 적용된다 (Codex 리뷰 PR #30)
    return response.effects.length > 0 ? response.effects : null
  }
  if (response.stateChanges) {
    const converted = effectsFromStateChanges(response.stateChanges)
    if (converted.length > 0) return converted
  }
  return null
}

/**
 * effects 검증 → 위반 시 재판단 1회 → 재실패 시 미적용 + rejected 플래그 (RULES.md 10절).
 * rejected는 호출자가 최종 reject 흐름(성공 기록·해소 취소)으로 처리한다.
 * 적용은 호출자 몫 — 성공 시 해소를 원래 노드에 먼저 반영해야 하기 때문 (rollPersuasionDice).
 * previous는 재판단 요청에 실을 직전 응답 — 갈래 번들 경로에서는 선택된 갈래로 합성한다
 */
async function settleEffectsWithRejudge(
  gm: GmClient,
  state: GameState,
  effects: GMEffect[] | null,
  previous: GMResponse,
  base: ReturnType<typeof buildTurnBase>,
  ctx: EffectContext,
  turnId: string,
  timeoutMs: number,
): Promise<{ effects: GMEffect[] | null; rejected: boolean }> {
  if (!effects) return { effects: null, rejected: false }
  const validation = validateEffects(state, effects, ctx)
  if (validation.ok) return { effects, rejected: false }

  let retry: GMTurnResponse
  try {
    retry = await withTimeout(
      gm.turn({
        ...base,
        turnId,
        turnType: 'rejudge',
        rejudge: { reason: validation.rejudgeReason, previous },
      }),
      timeoutMs,
    )
  } catch {
    return { effects: null, rejected: true } // 재판단 호출 실패·시간 초과 → reject
  }
  // 재판단 응답도 turnId 에코를 검증한다 — 늦은/오배송 응답의 정산 반영 방지
  if (retry.turnId !== turnId) return { effects: null, rejected: true }
  // GM이 재판단에서 명시적으로 reject하면 최종 거절이다 (effects 유효 여부와 무관)
  if (retry.verdict === 'reject') return { effects: null, rejected: true }
  // approve + 변화 철회(정산 없음) = 변화 없이 승인 유지
  const retryEffects = responseEffects(retry)
  if (!retryEffects) return { effects: null, rejected: false }
  if (validateEffects(state, retryEffects, ctx).ok) return { effects: retryEffects, rejected: false }
  return { effects: null, rejected: true } // 재판단조차 위반 → reject
}
