// 자유행동 상태기계 (RULES.md 3절)
// - 선택 가능한 모든 "내 턴"에 열린다 — 인카운터·묘사만이 아니라 탐사 중(빈 칸·시작·층 사다리)도
// - 컨텍스트(노드 체류/묘사/후속 인카운터 각각)당 사용횟수 3회.
//   사용 1회 = 최초 입력 + reject 시 재시도 최대 2회
// - verdict는 approve/reject 2종 (tell_me_more 없음)
// - approve → 사용횟수 즉시 차감 + 주사위 대기(굴림 확정은 유저의 결정 — ali 기획).
//   주사위까지 성공해야 결과 적용. 대기 중에도 남은 횟수가 있으면 새 제안 제출 가능
//   (기존 대기 굴림 파기 — 이미 차감된 사용은 환불 없음)
// - reject → 재시도 소진 시 해당 사용횟수 차감 후 기존 선택지 복귀
// - 사용횟수 3회 소진 시 자유행동 선택지가 사라진다 (canAttempt = false)
// 인스턴스는 컨텍스트 하나당 하나씩 만든다. GM 통신·결과 적용은 호출자 몫.

import type { GameState, Verdict } from './types'

export const FREE_ACTION_USES = 3
export const FREE_ACTION_RETRIES = 2

export type FreeActionPhase =
  | 'idle' // 활성 사용 없음 (기존 선택지 화면)
  | 'awaiting-verdict' // 입력 제출됨 — GM 판정 대기
  | 'rejected' // reject 수신, 재시도 가능 (retriesLeft > 0)
  | 'awaiting-dice' // approve 수신 — 주사위 굴림 대기 (diceRoll 필수)

export interface FreeActionState {
  phase: FreeActionPhase
  usesLeft: number
  /** 진행 중인 사용의 남은 재시도 (idle이면 null) */
  retriesLeft: number | null
}

export function createFreeActionState(): FreeActionState {
  return { phase: 'idle', usesLeft: FREE_ACTION_USES, retriesLeft: null }
}

/**
 * 자유행동 소비 이력 키 — 컨텍스트별로 분리한다 (RULES.md 3절: 컨텍스트당 각 3회).
 * 같은 노드라도 묘사·묘사 후속 인카운터·노드 체류(인카운터 포함)는 별개 컨텍스트다.
 * 빈 칸·시작·층 사다리 등 비인카운터 노드도 node.id로 키가 잡힌다 (탐사 중 자유행동).
 */
export function freeActionContextKey(state: GameState): string {
  const pending = state.pendingFollowUpEncounter
  if (pending) {
    // GM 소환은 같은 노드라도 매번 독립 인카운터 — 소환 개체 id로 컨텍스트를 구분해
    // 이전 소환 전투의 소비 횟수를 물려받지 않는다 (RULES.md 3절, Codex 리뷰 PR #30)
    if (pending.kind !== 'boss' && pending.spawned) return `${pending.nodeId}#spawn-${pending.spawned.id}`
    return `${pending.nodeId}#follow-up`
  }
  const node = state.map[state.currentFloor - 1].nodes.find((n) => n.id === state.currentNodeId)!
  return node.content.type === 'description' ? `${node.id}#description` : node.id
}

/** 현재 컨텍스트의 남은 자유행동 사용횟수 — 소비 이력(freeActionUsed)이 영속 반영된 값 */
export function remainingFreeActionUses(state: GameState): number {
  return Math.max(0, FREE_ACTION_USES - (state.freeActionUsed[freeActionContextKey(state)] ?? 0))
}

/**
 * 현재 컨텍스트의 자유행동 세션 생성 — 재진입해도 소비 이력만큼 차감된 채 시작한다
 * (왕복 이동 리필 파밍 방지, 세이브/로드 일관)
 */
export function createFreeActionStateFor(state: GameState): FreeActionState {
  return { phase: 'idle', usesLeft: remainingFreeActionUses(state), retriesLeft: null }
}

/** 사용 1회 소비를 상태에 영속 기록 (사용 확정 시점: approve 완료 또는 재시도 소진) */
export function recordFreeActionUse(state: GameState): GameState {
  const next = structuredClone(state)
  const key = freeActionContextKey(state)
  next.freeActionUsed[key] = (next.freeActionUsed[key] ?? 0) + 1
  return next
}

/** 자유행동(프롬프트 입력) 선택지 노출 여부 — 주사위 대기 중에도 남은 횟수가 있으면 가능 */
export function canAttempt(fa: FreeActionState): boolean {
  return (fa.phase === 'idle' || fa.phase === 'awaiting-dice') && fa.usesLeft > 0
}

/** 새 사용 시작 — 최초 입력 제출. awaiting-dice에서 제출하면 대기 중 굴림은 파기된다 (RULES.md 3절) */
export function submitAttempt(fa: FreeActionState): FreeActionState {
  if (!canAttempt(fa)) throw new Error(`자유행동 시도 불가: phase=${fa.phase}, usesLeft=${fa.usesLeft}`)
  return { phase: 'awaiting-verdict', usesLeft: fa.usesLeft, retriesLeft: FREE_ACTION_RETRIES }
}

/** reject 후 같은 사용횟수 안에서 재시도 입력 제출 */
export function submitRetry(fa: FreeActionState): FreeActionState {
  if (fa.phase !== 'rejected') throw new Error(`재시도 불가: phase=${fa.phase}`)
  return { phase: 'awaiting-verdict', usesLeft: fa.usesLeft, retriesLeft: fa.retriesLeft! - 1 }
}

/** GM verdict 반영 — approve는 사용횟수를 즉시 차감하고 주사위 대기로 (RULES.md 3절) */
export function applyVerdict(fa: FreeActionState, verdict: Verdict): FreeActionState {
  if (fa.phase !== 'awaiting-verdict') throw new Error(`verdict 반영 불가: phase=${fa.phase}`)
  if (verdict === 'approve') {
    // 승인 = 사용 확정 (안 굴리고 이탈해도 환불 없음 — 승인 낚시 파밍 방지).
    // diceRoll 필수, 굴림 확정은 유저의 결정 (주사위는 core가 굴림, 10절)
    return { phase: 'awaiting-dice', usesLeft: fa.usesLeft - 1, retriesLeft: fa.retriesLeft }
  }
  if (fa.retriesLeft! > 0) {
    return { phase: 'rejected', usesLeft: fa.usesLeft, retriesLeft: fa.retriesLeft }
  }
  // 재시도 소진 → 사용횟수 차감, 기존 선택지 복귀
  return consumeUse(fa)
}

/** approve 후 주사위 판정까지 끝나면 사용 종료 — 차감은 approve 시점에 이미 됨 */
export function completeDiceRoll(fa: FreeActionState): FreeActionState {
  if (fa.phase !== 'awaiting-dice') throw new Error(`주사위 종료 불가: phase=${fa.phase}`)
  return { phase: 'idle', usesLeft: fa.usesLeft, retriesLeft: null }
}

/** reject 상태에서 재시도를 포기하고 기존 선택지로 복귀 (사용횟수는 차감) */
export function abandonUse(fa: FreeActionState): FreeActionState {
  if (fa.phase !== 'rejected') throw new Error(`포기 불가: phase=${fa.phase}`)
  return consumeUse(fa)
}

/**
 * 대기 중인 굴림 파기 — 다른 행동 선택 시 (RULES.md 3절).
 * 사용횟수는 approve 시점에 이미 차감됐으므로 추가 변화 없음 (환불도 없음)
 */
export function abandonPendingDice(fa: FreeActionState): FreeActionState {
  if (fa.phase !== 'awaiting-dice') throw new Error(`굴림 파기 불가: phase=${fa.phase}`)
  return { phase: 'idle', usesLeft: fa.usesLeft, retriesLeft: null }
}

function consumeUse(fa: FreeActionState): FreeActionState {
  return { phase: 'idle', usesLeft: fa.usesLeft - 1, retriesLeft: null }
}
