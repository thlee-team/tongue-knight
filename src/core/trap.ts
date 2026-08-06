// 함정 (RULES.md 5절)
// 발동 순서:
//   진입 = 발견 (판정 없음) → 해제 시도 → (해제 실패 시) **즉시 피해** (회피 굴림 없음)
//                          └ 조심히 통과 → 회피 판정
// - 해제: 말빨, 회피: 운 — DC는 함정별 고유
// - 지각 판정은 없다 (khai·ali 결정 2026-08-06, decisions/0023) — 지각 실패의 자동 회피
//   굴림이 '조심히 통과'의 회피 굴림과 스탯·DC까지 같아 판정의 기계적 가치가 없었다.
//   실패는 선택지를 뺏을 뿐이었으므로, 함정은 항상 발견되고 선택에서 시작한다
// - 해제 실패 = 함정을 건드린 것 — 회피 기회 없이 피해 확정 (khai 결정 2026-08-05:
//   해제(2굴림) vs 통과(1굴림)의 불합리 해소. 해제 = 고위험 무피해 확정 도전)
// - 실패 결과는 함정 정의의 피해(damage)로 적용 (mock — 피해 외 결과는 추후 인카운터 정의에서)

import type { GameState, TrapDef } from './types'
import { performCheck, type CheckResult } from './dice'
import { markEncounterResolved } from './exploration'
import type { Rng } from './rng'

export type TrapResult = 'disarmed' | 'evaded' | 'hit'

export interface TrapOutcome {
  trapId: string
  /** 해제를 시도했을 때만 존재 */
  disarm?: CheckResult
  /** 해제를 시도하지 않은 경로에서만 수행 — 해제 실패는 굴림 없이 즉시 피해 (5절) */
  evade?: CheckResult
  result: TrapResult
  /** 최종 피해 (disarmed/evaded면 0) */
  damage: number
}

/**
 * 함정 발동을 한 번에 해소한다 (one-shot — attemptDisarm 선지정).
 * 실플레이 흐름은 beginTrap/continueTrap 2단계를 쓴다 (선택 화면을 거치므로).
 * one-shot은 시뮬레이션·밸런싱용으로 유지.
 */
export function resolveTrap(
  rng: Rng,
  state: GameState,
  trap: TrapDef,
  options: { attemptDisarm: boolean },
): TrapOutcome {
  const stats = state.player.stats

  if (options.attemptDisarm) {
    const disarm = performCheck(rng, 'trapDisarm', stats, trap.disarmDc)
    if (disarm.success) {
      return { trapId: trap.id, disarm, result: 'disarmed', damage: 0 }
    }
    // 해제 실패 = 함정을 건드린 것 — 회피 굴림 없이 즉시 피해 (5절)
    return { trapId: trap.id, disarm, result: 'hit', damage: trap.damage }
  }

  // 조심히 통과 → 회피 판정
  const evade = performCheck(rng, 'trapEvade', stats, trap.evadeDc)
  return finishWithEvade(trap, evade)
}

function finishWithEvade(trap: TrapDef, evade: CheckResult): TrapOutcome {
  return {
    trapId: trap.id,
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

/** 해제 선택을 기다리는 함정 세션 (RULES.md 5절 — 진입하면 곧바로 선택 국면) */
export interface TrapSession {
  trapId: string
  nodeId: string
}

/**
 * 함정 발동 1단계 — 진입하면 굴림 없이 발견하고 선택 국면으로 넘긴다 (5절).
 * 상태를 바꾸지 않고 RNG도 쓰지 않는다 — 실제 판정은 continueTrap의 선택 뒤에 온다.
 * 활성 함정이 없으면(해소 포함) null — 발견 실패라는 결과는 없다.
 */
export function beginTrap(state: GameState): TrapSession | null {
  const trap = activeTrap(state)
  if (!trap) return null
  return { trapId: trap.id, nodeId: state.currentNodeId }
}

/** 함정 발동 2단계 — 해제 선택 반영 (해제 시도 / 조심히 통과=회피) */
export function continueTrap(
  rng: Rng,
  state: GameState,
  session: TrapSession,
  attemptDisarm: boolean,
): { state: GameState; outcome: TrapOutcome } {
  const trap = state.traps[session.trapId]
  const outcome = resolveTrap(rng, state, trap, { attemptDisarm })
  return { state: applyTrapOutcome(state, session.nodeId, outcome), outcome }
}
