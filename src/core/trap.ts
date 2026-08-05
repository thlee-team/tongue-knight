// 함정 (RULES.md 5절)
// 발동 순서:
//   지각 → (지각 실패 시) → 회피 판정
//   지각 → (지각 성공 시) → 해제 시도 → (해제 실패 시) **즉시 피해** (회피 굴림 없음)
//                        └ 조심히 통과 → 회피 판정
// - 지각: 말빨 (말빨=지각 간주), 해제: 말빨, 회피: 운 — DC는 함정별 고유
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
  perception: CheckResult
  /** 지각 성공 + 해제 시도 시에만 존재 */
  disarm?: CheckResult
  /** 해제를 시도하지 않은 경로에서만 수행 — 해제 실패는 굴림 없이 즉시 피해 (5절) */
  evade?: CheckResult
  result: TrapResult
  /** 최종 피해 (disarmed/evaded면 0) */
  damage: number
}

/**
 * 함정 발동을 한 번에 해소한다 (one-shot — attemptDisarm 선지정).
 * 실플레이 흐름은 beginTrap/continueTrap 2단계를 쓴다 (선택은 지각 결과를 본 뒤 — 5절).
 * one-shot은 시뮬레이션·밸런싱용으로 유지.
 */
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
    // 해제 실패 = 함정을 건드린 것 — 회피 굴림 없이 즉시 피해 (5절)
    return { trapId: trap.id, perception, disarm, result: 'hit', damage: trap.damage }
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

/** 지각 성공 후 해제 선택을 기다리는 함정 세션 (RULES.md 5절 — 선택은 지각 결과를 본 뒤) */
export interface TrapSession {
  trapId: string
  nodeId: string
  perception: CheckResult
}

/**
 * 함정 발동 1단계 — 진입 시 지각 판정은 자동 수행 (5절 "진입시 자동발동").
 * - 활성 함정 없음(해소 포함) → ok: false (재호출 피해 반복 방지)
 * - 지각 실패 → 즉시 회피 판정까지 해소·적용 (선택 없음), outcome 반환
 * - 지각 성공 → 해제 선택 대기 세션 반환 (상태 변화 없음, continueTrap으로 이어진다)
 */
export function beginTrap(
  rng: Rng,
  state: GameState,
): { ok: boolean; state: GameState; outcome?: TrapOutcome; session?: TrapSession } {
  const trap = activeTrap(state)
  if (!trap) return { ok: false, state }
  const perception = performCheck(rng, 'perception', state.player.stats, trap.perceptionDc)
  if (!perception.success) {
    const evade = performCheck(rng, 'trapEvade', state.player.stats, trap.evadeDc)
    const outcome = finishWithEvade(trap, { perception }, evade)
    return { ok: true, state: applyTrapOutcome(state, state.currentNodeId, outcome), outcome }
  }
  return { ok: true, state, session: { trapId: trap.id, nodeId: state.currentNodeId, perception } }
}

/** 함정 발동 2단계 — 지각 성공 후 해제 선택 반영 (해제 시도 / 조심히 통과=회피) */
export function continueTrap(
  rng: Rng,
  state: GameState,
  session: TrapSession,
  attemptDisarm: boolean,
): { state: GameState; outcome: TrapOutcome } {
  const trap = state.traps[session.trapId]
  const stats = state.player.stats
  if (attemptDisarm) {
    const disarm = performCheck(rng, 'trapDisarm', stats, trap.disarmDc)
    if (disarm.success) {
      const outcome: TrapOutcome = {
        trapId: trap.id,
        perception: session.perception,
        disarm,
        result: 'disarmed',
        damage: 0,
      }
      return { state: applyTrapOutcome(state, session.nodeId, outcome), outcome }
    }
    // 해제 실패 = 함정을 건드린 것 — 회피 굴림 없이 즉시 피해 (5절)
    const outcome: TrapOutcome = {
      trapId: trap.id,
      perception: session.perception,
      disarm,
      result: 'hit',
      damage: trap.damage,
    }
    return { state: applyTrapOutcome(state, session.nodeId, outcome), outcome }
  }
  const evade = performCheck(rng, 'trapEvade', stats, trap.evadeDc)
  const outcome = finishWithEvade(trap, { perception: session.perception }, evade)
  return { state: applyTrapOutcome(state, session.nodeId, outcome), outcome }
}
