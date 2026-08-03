// GM 세션 오케스트레이션 — core 순수 함수와 GmClient를 엮는 비동기 프로토콜 계층.
// React·Zustand 의존 없음. 스토어는 이 함수들을 호출만 한다 (액션 본문에 게임 로직 금지).
//
// 프로토콜 (RULES.md 3·6·10절):
//   설득 시도 = GM verdict → (approve) core 주사위 → dice-result 통보 →
//   stateChanges 검증 → (위반 시) 재판단 1회 → (재실패 시) 미적용
// 폴백 계층 (RULES.md 10절): GM 실패 → 사전 생성 fallback → 하드코딩 최종 안전망

import type { GameState, Verdict } from '@/core/types'
import type { Rng } from '@/core/rng'
import { isValidDc, modifier, rollD20, type CheckResult } from '@/core/dice'
import { initializeGame, type InitLogger } from '@/core/initializeGame'
import { markEncounterResolved } from '@/core/exploration'
import { applyStateChanges, validateStateChanges } from '@/core/stateChanges'
import { recordApprovedAction, recordPersuadedMonster, recordPersuasion } from '@/core/notes'
import {
  applyVerdict,
  completeDiceRoll,
  submitAttempt,
  submitRetry,
  type FreeActionState,
} from '@/core/freeAction'
import { checkEnding, type Ending } from '@/core/ending'
import { applyPersonas, buildGenerateWorldRequest, createMockGm } from './mockGm'
import type { EpilogueRequest, GenerateWorldResponse, GmClient, GMTurnRequest, GMTurnResponse } from './types'

/** GM diceRoll 누락·범위 밖 DC일 때 쓰는 보정 DC (폴백) */
export const FALLBACK_DC = 12

/** 에필로그 최종 안전망 — 고정 문구 (PROJECT.md 엔딩 시점 생성) */
export const FIXED_EPILOGUE: Record<Ending, string> = {
  clear: '혓바닥 전사는 광산의 몬스터 문제를 해결했다. 광산에는 다시 곡괭이 소리가 울린다.',
  death: '혓바닥 전사는 광산 어딘가에서 혀를 깨물고 말았다. 다음 모험가는 말주변이 더 낫기를.',
}

/** 시작 생성 결과 중 core 상태 밖에 두는 서사 데이터 (스토어가 보관) */
export type WorldNarrative = Omit<GenerateWorldResponse, 'personas'>

export interface NewGameResult {
  state: GameState
  narrative: WorldNarrative
}

/** 새 게임: 절차 생성 → GM 시작 생성 → 페르소나 반영. GM 실패 시 mock GM이 최종 안전망 */
export async function startNewGame(gm: GmClient, rng: Rng, log?: InitLogger): Promise<NewGameResult> {
  const state = initializeGame({ rng, log: log ?? (() => {}) })
  const request = buildGenerateWorldRequest(state)
  let world: GenerateWorldResponse
  try {
    world = await gm.generateWorld(request)
  } catch {
    world = await createMockGm().generateWorld(request)
  }
  return {
    state: applyPersonas(state, world.personas),
    narrative: {
      encounterDetails: world.encounterDetails,
      descriptionDetails: world.descriptionDetails,
      clueTexts: world.clueTexts,
    },
  }
}

export type PersuasionTurnType = 'free-action' | 'negotiation' | 'combat-persuasion'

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
  /** 대상 몬스터 (교섭·전투 설득·보스) */
  monsterId?: string
}

export interface PersuasionResult {
  state: GameState
  freeAction: FreeActionState
  verdict: Verdict
  /** 이번 시도에서 GM이 낸 서술들 (순서대로) */
  narrations: string[]
  /** approve 시 core가 굴린 판정 */
  check?: CheckResult
  /** 최종 설득 성공 (approve + 주사위 성공) */
  success: boolean
  ending: Ending | null
}

/** 설득 시도 1회 전체 사이클 (자유행동 사용 1회 또는 재시도 1회 소비) */
export async function runPersuasion(args: PersuasionArgs): Promise<PersuasionResult> {
  const { gm, rng } = args
  let state = args.state
  let fa = args.freeAction.phase === 'rejected' ? submitRetry(args.freeAction) : submitAttempt(args.freeAction)
  const narrations: string[] = []
  const base = buildTurnBase(state, args)

  const verdictResponse = await turnWithFallback(
    gm,
    { ...base, turnId: args.turnId, turnType: args.turnType, userInput: args.userInput },
    args.narrative,
  )
  narrations.push(verdictResponse.narration)

  if (verdictResponse.verdict === 'reject') {
    fa = applyVerdict(fa, 'reject')
    return { state, freeAction: fa, verdict: 'reject', narrations, success: false, ending: null }
  }
  fa = applyVerdict(fa, 'approve')

  // approve → diceRoll 필수 (RULES.md 3절). 누락·범위 밖 DC는 폴백 DC로 보정
  const dice = verdictResponse.diceRoll
  const dc = dice && isValidDc(dice.dc) ? dice.dc : FALLBACK_DC
  const statKey = dice?.stat ?? 'tongue'
  const roll = rollD20(rng)
  const mod = modifier(state.player.stats[statKey])
  const check: CheckResult = {
    kind: 'negotiation',
    roll,
    modifier: mod,
    total: roll + mod,
    dc,
    success: roll + mod >= dc,
  }

  // 주사위는 core가 굴리고 GM에는 결과만 통보 (조작 불가 보장 — 10절)
  const resultResponse = await turnWithFallback(
    gm,
    { ...base, turnId: `${args.turnId}:dice`, turnType: 'dice-result', diceResult: { ...check, checkKind: 'negotiation' } },
    args.narrative,
  )
  narrations.push(resultResponse.narration)

  state = await applyChangesWithRejudge(gm, state, resultResponse, base, `${args.turnId}:rejudge`)

  state = recordPersuasion(state, check.success)
  if (check.success) state = recordApprovedAction(state, args.userInput)
  fa = completeDiceRoll(fa)

  // 교섭·전투 설득 성공 = 해당 인카운터 해소 + 설득 몬스터 기록 (RULES.md 6절, 9절)
  if (check.success && args.turnType !== 'free-action') {
    state = markEncounterResolved(state, state.currentNodeId)
    if (args.monsterId) state = recordPersuadedMonster(state, args.monsterId)
  }

  return { state, freeAction: fa, verdict: 'approve', narrations, check, success: check.success, ending: checkEnding(state) }
}

/** 엔딩 에필로그 — GM 실패 시 고정 문구 폴백 */
export async function runEpilogue(
  gm: GmClient,
  state: GameState,
  ending: Ending,
  deathContext?: EpilogueRequest['deathContext'],
): Promise<string> {
  try {
    const response = await gm.epilogue({ ending, history: state.playHistory, deathContext })
    return response.epilogue
  } catch {
    return FIXED_EPILOGUE[ending]
  }
}

// ── 내부 ────────────────────────────────────────────────────────────────────

function buildTurnBase(state: GameState, args: PersuasionArgs) {
  const floor = state.map[state.currentFloor - 1]
  const node = floor.nodes.find((n) => n.id === state.currentNodeId)!
  const kind =
    node.content.type === 'encounter' ? node.content.kind : node.content.type === 'boss' ? ('boss' as const) : ('description' as const)
  const monster = args.monsterId ? state.monsters[args.monsterId] : undefined
  const isBoss = args.monsterId === state.boss.monsterId
  return {
    player: { stats: state.player.stats, hp: state.player.hp, inventory: state.player.inventory },
    node: { id: node.id, floor: floor.floor, kind },
    monster: monster ? { id: monster.id, stats: monster.stats, persona: monster.persona } : undefined,
    boss: isBoss ? { cracks: state.boss.cracks, notes: state.notes } : undefined,
    freeAction: { usesLeft: args.freeAction.usesLeft, retriesLeft: args.freeAction.retriesLeft },
    history: args.history ?? [],
  }
}

/** GM 턴 호출 — 실패·turnId 불일치 시 폴백 계층으로 (RULES.md 10절) */
async function turnWithFallback(
  gm: GmClient,
  request: GMTurnRequest,
  narrative: WorldNarrative | null,
): Promise<GMTurnResponse> {
  try {
    const response = await gm.turn(request)
    if (response.turnId === request.turnId) return response
  } catch {
    // 폴백으로 진행
  }
  return fallbackTurn(request, narrative)
}

function fallbackTurn(request: GMTurnRequest, narrative: WorldNarrative | null): GMTurnResponse {
  if (request.turnType === 'dice-result') {
    return {
      turnId: request.turnId,
      verdict: 'approve',
      narration: request.diceResult.success
        ? `주사위가 ${request.diceResult.total}. 시도가 통했다.`
        : `주사위가 ${request.diceResult.total}. 시도가 빗나갔다.`,
    }
  }
  // 인카운터 생성 시 만들어 둔 fallback 우선 (RULES.md 10절)
  const prepared = narrative?.encounterDetails[request.node.id]?.fallback
  if (prepared) return { turnId: request.turnId, ...structuredClone(prepared) }
  // 최종 안전망 — 하드코딩. verdict는 주사위 결과로 결정되도록 approve + diceRoll
  return {
    turnId: request.turnId,
    verdict: 'approve',
    narration: '상대가 잠시 머뭇거린다. 기회는 있어 보인다.',
    diceRoll: { required: true, stat: 'tongue', dc: FALLBACK_DC },
  }
}

/** stateChanges 검증 → 위반 시 재판단 1회 → 재실패 시 미적용 (RULES.md 10절) */
async function applyChangesWithRejudge(
  gm: GmClient,
  state: GameState,
  response: GMTurnResponse,
  base: ReturnType<typeof buildTurnBase>,
  turnId: string,
): Promise<GameState> {
  const changes = response.stateChanges
  if (!changes) return state
  const validation = validateStateChanges(changes)
  if (validation.ok) return applyStateChanges(state, changes)

  let retry: GMTurnResponse
  try {
    retry = await gm.turn({
      ...base,
      turnId,
      turnType: 'rejudge',
      rejudge: { reason: validation.rejudgeReason, previous: response },
    })
  } catch {
    return state // 재판단 호출 실패 → 미적용
  }
  if (retry.stateChanges && validateStateChanges(retry.stateChanges).ok) {
    return applyStateChanges(state, retry.stateChanges)
  }
  return state // 재판단조차 위반 → reject (미적용)
}
