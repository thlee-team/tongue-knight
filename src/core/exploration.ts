// 이동·탐사 상태 전이 (RULES.md 8절)
// - 그래프 인접 기반 양방향 이동, 역방향 허용
// - 노드 진입 시: 발견 표시 + 스냅샷 저장 (9절 세이브/로드)
// - 해소된 인카운터는 재발동 없음 (전투는 이탈만 해도 해소 — 4절)
// 상태 전이는 원본을 건드리지 않고 새 GameState를 반환한다.

import type { FloorMap, GameState, TriggeredEncounter } from './types'
import { captureState } from './snapshot'

export type { TriggeredEncounter } from './types'

export type MoveError = 'unknown-node' | 'not-adjacent' | 'encounter-unresolved'

export interface MoveResult {
  ok: boolean
  error?: MoveError
  state: GameState
  /** 이번 진입으로 발동한 인카운터 (해소된 노드는 재발동 없음) */
  triggered?: TriggeredEncounter
}

export function currentFloorMap(state: GameState): FloorMap {
  return state.map[state.currentFloor - 1]
}

export function isEncounterResolved(state: GameState, nodeId: string): boolean {
  return state.resolvedNodeIds.includes(nodeId)
}

/**
 * 활성 인카운터 해소 — 소환(pending.spawned)은 **pending 소멸이 곧 해소**이고 노드의
 * 해소 상태(resolvedNodeIds)는 건드리지 않는다 (RULES.md 10절 소환 독립 — 소환을 해결해도
 * 노드에 원래 배치된 조우는 남아서, 미해소였다면 다음 진입·장면에서 그대로 이어진다).
 * 소환이 아니면 기존 markEncounterResolved와 동일하다.
 */
export function resolveActiveEncounter(state: GameState): GameState {
  const pending = state.pendingFollowUpEncounter
  if (pending && pending.kind !== 'boss' && pending.spawned) {
    const next = structuredClone(state)
    next.pendingFollowUpEncounter = null
    return next
  }
  return markEncounterResolved(state, pending?.nodeId ?? state.currentNodeId)
}

/** 소환 인카운터 해소 — 해당 하위 id의 pending만 걷어낸다 (전투 승리·도망 경로용) */
export function resolveSpawnedEncounter(state: GameState, spawnId: string): GameState {
  const pending = state.pendingFollowUpEncounter
  if (!pending || pending.kind === 'boss' || pending.spawned?.id !== spawnId) return state
  const next = structuredClone(state)
  next.pendingFollowUpEncounter = null
  return next
}

/** 인카운터 해소 표시 (전투 승리·도망, 함정 통과, 교섭 종결 등). 후속 인카운터 대기도 푼다 */
export function markEncounterResolved(state: GameState, nodeId: string): GameState {
  const alreadyResolved = state.resolvedNodeIds.includes(nodeId)
  const pendingHere = state.pendingFollowUpEncounter?.nodeId === nodeId
  if (alreadyResolved && !pendingHere) return state
  const next = structuredClone(state)
  if (!alreadyResolved) next.resolvedNodeIds.push(nodeId)
  if (pendingHere) next.pendingFollowUpEncounter = null
  return next
}

/** 현재 노드에서 인접 노드로 이동. 진입 처리(발견·스냅샷·인카운터 발동)까지 수행 */
export function moveToNode(state: GameState, nodeId: string): MoveResult {
  const floor = currentFloorMap(state)
  const current = floor.nodes.find((n) => n.id === state.currentNodeId)!
  // 미해결 인카운터 위에서는 이동 불가 — 해소 경로(전투 종결·도망, 함정 적용, 교섭 종결)를
  // 거쳐야 한다. 묘사 후속으로 발동한 인카운터(pending)도 동일. UI가 아니라 core가 강제한다.
  if (
    state.pendingFollowUpEncounter !== null ||
    ((current.content.type === 'encounter' || current.content.type === 'boss') &&
      !isEncounterResolved(state, current.id))
  ) {
    return { ok: false, error: 'encounter-unresolved', state }
  }

  const target = floor.nodes.find((n) => n.id === nodeId)
  if (!target) return { ok: false, error: 'unknown-node', state }
  if (!current.adjacent.includes(nodeId)) return { ok: false, error: 'not-adjacent', state }

  return { ok: true, ...enterNode(state, nodeId) }
}

/** 교섭 물러서기 가능 여부 — pending 후속 교섭 또는 현재 노드의 미해결 교섭 (RULES.md 3·6절) */
export function canAbandonNegotiation(state: GameState): boolean {
  const pending = state.pendingFollowUpEncounter
  if (pending) return pending.kind === 'negotiation'
  const node = currentFloorMap(state).nodes.find((n) => n.id === state.currentNodeId)!
  return (
    node.content.type === 'encounter' &&
    node.content.kind === 'negotiation' &&
    !state.resolvedNodeIds.includes(node.id)
  )
}

/**
 * 교섭 물러서기 — 결렬 종결. 해당 인카운터는 해소되어 재발동 없다 (전투 도망과 동형).
 * 자유행동 소진 후에도 항상 존재하는 탈출 경로 (소프트락 방지).
 */
export function abandonNegotiation(state: GameState): { ok: boolean; state: GameState } {
  if (!canAbandonNegotiation(state)) return { ok: false, state }
  return { ok: true, state: markEncounterResolved(state, state.currentNodeId) }
}

/**
 * GM teleport 행위 — 인접·층을 무시한 강제 이동 (RULES.md 10절, decisions/0010).
 * 진입 시맨틱(발견 표시·스냅샷 저장·인카운터 발동)은 일반 이동과 동일하다.
 * 전투 중·pending 인카운터 존재 시 불가 검증은 gmEffects.validateEffects 몫.
 */
export function teleportToNode(state: GameState, nodeId: string): { state: GameState; triggered?: TriggeredEncounter } {
  const floor = state.map.find((f) => f.nodes.some((n) => n.id === nodeId))
  if (!floor) throw new Error(`teleport 불가: 알 수 없는 노드 ${nodeId}`)
  const next = structuredClone(state)
  next.currentFloor = floor.floor
  next.playHistory.reachedFloor = Math.max(next.playHistory.reachedFloor, floor.floor)
  const entered = enterNode(next, nodeId)
  // 순간이동으로 처음 밟는 층도 "이 층 처음" 로드 지점이 있어야 한다 — 없으면 이 층의
  // gameover 후 floor-start 로드가 예외를 던진다 (Codex 리뷰 PR #30). 이미 있으면 유지 —
  // 재순간이동 지점은 층 처음이 아니다 (사다리 진입의 항상-덮어쓰기와 다른 의미)
  if (!entered.state.saves.floorStart[floor.floor]) {
    entered.state.saves.floorStart[floor.floor] = captureState(entered.state)
  }
  return entered
}

/**
 * 현재 노드가 층의 End Node인가 (다음 층 이동 가능 여부).
 * 미해소 pending 인카운터(GM 소환 포함)가 있으면 불가 — moveToNode와 같은 원칙으로
 * core가 강제한다. 안 막으면 pending이 층을 넘어 floorStart 스냅샷에 박제된다
 * (서브에이전트 리뷰 PR #30)
 */
export function canAdvanceFloor(state: GameState): boolean {
  return (
    state.pendingFollowUpEncounter === null &&
    state.currentNodeId === currentFloorMap(state).endNodeId &&
    state.currentFloor < 3
  )
}

/** End Node에서 다음 층 시작 노드로 이동 */
export function advanceFloor(state: GameState): GameState {
  if (!canAdvanceFloor(state)) {
    throw new Error(`층 이동 불가: ${state.currentFloor}층 ${state.currentNodeId} (End Node 아님 또는 최상층)`)
  }
  const next = structuredClone(state)
  next.currentFloor = (state.currentFloor + 1) as GameState['currentFloor']
  next.playHistory.reachedFloor = Math.max(next.playHistory.reachedFloor, next.currentFloor)
  const startNodeId = currentFloorMap(next).startNodeId
  const entered = enterNode(next, startNodeId).state
  // 층 진입 시점 저장 — "해당 층 처음" 로드 지점 (RULES.md 9절).
  // 로드 후 재진입 시 이전 타임라인 스냅샷이 남지 않도록 항상 덮어쓴다.
  entered.saves.floorStart[entered.currentFloor] = captureState(entered)
  return entered
}

/** 노드 진입 공통 처리 — 발견 표시, 스냅샷 저장, 인카운터 발동 판단 */
function enterNode(state: GameState, nodeId: string): { state: GameState; triggered?: TriggeredEncounter } {
  const next = structuredClone(state)
  next.currentNodeId = nodeId
  if (!next.discoveredNodeIds.includes(nodeId)) next.discoveredNodeIds.push(nodeId)
  // 진입 스냅샷 (RULES.md 9절) — "인카운터 진입 직전" 로드 지점 (발동 전 상태)
  next.saves.lastNodeEntry = captureState(next)

  const node = currentFloorMap(next).nodes.find((n) => n.id === nodeId)!
  if (isEncounterResolved(next, nodeId)) return { state: next }
  if (node.content.type === 'encounter') {
    return {
      state: next,
      triggered: { kind: node.content.kind, nodeId, monsterId: node.content.monsterId, trapId: node.content.trapId },
    }
  }
  if (node.content.type === 'boss') {
    return { state: next, triggered: { kind: 'boss', nodeId, monsterId: node.content.monsterId } }
  }
  return { state: next }
}
