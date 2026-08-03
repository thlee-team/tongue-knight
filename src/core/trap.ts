// 함정 (RULES.md 5절)
// 발동 순서:
//   지각 → (지각 실패 시) → 회피 판정
//   지각 → (지각 성공 시) → (해제 시도) → (해제 실패 시) → 회피 판정
// - 지각: 말빨 (말빨=지각 간주), 해제: 말빨, 회피: 운 — DC는 함정별 고유
// - 지각 성공 후 해제를 시도하지 않으면 회피 판정으로 진행한다 (해제 성공만이 무피해 확정)
// - 실패 결과는 함정 정의의 피해(damage)로 적용 (mock — 피해 외 결과는 추후 인카운터 정의에서)

import type { GameState, TrapDef } from './types'
import { performCheck, type CheckResult } from './dice'
import { markEncounterResolved } from './exploration'
import type { Rng } from './rng'

export type TrapResult = 'disarmed' | 'evaded' | 'hit'

export interface TrapOutcome {
  trapId: string
  perception: CheckResult
  /** 지각 성공 + 해제 시도 시에만 존재 */
  disarm?: CheckResult
  /** 해제 성공이 아니면 항상 수행 */
  evade?: CheckResult
  result: TrapResult
  /** 최종 피해 (disarmed/evaded면 0) */
  damage: number
}

/** 함정 발동을 한 번에 해소한다. attemptDisarm은 지각 성공 시 해제를 시도할지 여부 (플레이어 선택) */
export function resolveTrap(
  rng: Rng,
  state: GameState,
  trap: TrapDef,
  options: { attemptDisarm: boolean },
): TrapOutcome {
  const stats = state.player.stats
  const perception = performCheck(rng, 'perception', stats, trap.perceptionDc)

  if (perception.success && options.attemptDisarm) {
    const disarm = performCheck(rng, 'trapDisarm', stats, trap.disarmDc)
    if (disarm.success) {
      return { trapId: trap.id, perception, disarm, result: 'disarmed', damage: 0 }
    }
    const evade = performCheck(rng, 'trapEvade', stats, trap.evadeDc)
    return finishWithEvade(trap, { perception, disarm }, evade)
  }

  // 지각 실패, 또는 지각 성공 후 해제 미시도 → 회피 판정
  const evade = performCheck(rng, 'trapEvade', stats, trap.evadeDc)
  return finishWithEvade(trap, { perception }, evade)
}

function finishWithEvade(
  trap: TrapDef,
  checks: { perception: CheckResult; disarm?: CheckResult },
  evade: CheckResult,
): TrapOutcome {
  return {
    trapId: trap.id,
    ...checks,
    evade,
    result: evade.success ? 'evaded' : 'hit',
    damage: evade.success ? 0 : trap.damage,
  }
}

/**
 * 함정 결과를 상태에 적용 — 피해 반영(HP 0 하한) + 인카운터 해소 표시.
 * (함정 재발동 여부는 규칙 미정 — 1회 발동 후 해소로 처리, 변경 시 여기만 수정)
 */
export function applyTrapOutcome(state: GameState, nodeId: string, outcome: TrapOutcome): GameState {
  const next = structuredClone(state)
  next.player.hp = Math.max(0, next.player.hp - outcome.damage)
  return markEncounterResolved(next, nodeId)
}

/** 지금 발동 중인 함정 — pending 후속 함정 우선, 없으면 현재 노드의 미해결 함정. 없으면 null */
export function activeTrap(state: GameState): TrapDef | null {
  const pending = state.pendingFollowUpEncounter
  if (pending && pending.kind === 'trap') return pending.trapId ? (state.traps[pending.trapId] ?? null) : null
  if (pending) return null // 함정 아닌 후속 인카운터 진행 중
  const node = state.map[state.currentFloor - 1].nodes.find((n) => n.id === state.currentNodeId)!
  if (
    node.content.type === 'encounter' &&
    node.content.kind === 'trap' &&
    node.content.trapId &&
    !state.resolvedNodeIds.includes(node.id)
  ) {
    return state.traps[node.content.trapId] ?? null
  }
  return null
}

/**
 * 발동 중인 함정을 판정·적용까지 한 번에 해소한다.
 * 활성 함정이 없으면(이미 해소 포함) 아무것도 하지 않는다 — 재호출 피해 반복 방지.
 */
export function resolveActiveTrap(
  rng: Rng,
  state: GameState,
  options: { attemptDisarm: boolean },
): { ok: boolean; state: GameState; outcome?: TrapOutcome } {
  const trap = activeTrap(state)
  if (!trap) return { ok: false, state }
  const outcome = resolveTrap(rng, state, trap, options)
  return { ok: true, state: applyTrapOutcome(state, state.currentNodeId, outcome), outcome }
}
