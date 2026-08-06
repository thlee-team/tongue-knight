// 함정 스펙 게이트 (RULES.md 5절, 게이트 방식은 decisions/0004).
//
// 5절이 요구하는 것 (지각 판정 폐지 개정 — decisions/0023):
//   ① 진입 = 발견. 알아채는 판정이 없으므로 **진입에서 굴림도 상태 변화도 일어나지 않는다**
//   ② 선택은 둘 — 해제 시도(말빨) / 조심히 통과(운). 한 번의 선택에 굴림 하나
//   ③ 해제 실패는 **회피 굴림 없이 즉시 피해** (해제 = 고위험 무피해 확정 도전)
//   ④ 결과 적용은 피해(HP 0 하한) + 인카운터 해소

import { describe, expect, it } from 'vitest'
import { activeTrap, applyTrapOutcome, beginTrap, continueTrap, resolveTrap } from './trap'
import { createBalancedTrap } from './contentPlacement'
import { isEncounterResolved } from './exploration'
import { initializeGame } from './initializeGame'
import { createSeededRng } from './rng'
import type { GameState, TrapDef } from './types'

function newGame(seed = 42): GameState {
  return initializeGame({ rng: createSeededRng(seed), log: () => {} })
}

const EASY = 1
const IMPOSSIBLE = 30 // 말빨/운 10(수정치 0)이면 d20 최대 20 < 30 — 항상 실패

function trapDef(overrides: Partial<TrapDef>): TrapDef {
  return { id: 't-test', disarmDc: 10, evadeDc: 10, damage: 5, ...overrides }
}

describe('resolveTrap — 발동 순서 (RULES.md 5절)', () => {
  it('해제 성공: 무피해, 회피 판정 없음', () => {
    const outcome = resolveTrap(createSeededRng(1), newGame(), trapDef({ disarmDc: EASY }), {
      attemptDisarm: true,
    })
    expect(outcome.disarm!.success).toBe(true)
    expect(outcome.evade).toBeUndefined()
    expect(outcome.result).toBe('disarmed')
    expect(outcome.damage).toBe(0)
  })

  it('해제 실패 → 회피 굴림 없이 즉시 피해 (khai 결정 2026-08-05)', () => {
    const outcome = resolveTrap(
      createSeededRng(2),
      newGame(),
      trapDef({ disarmDc: IMPOSSIBLE, evadeDc: EASY, damage: 6 }),
      { attemptDisarm: true },
    )
    expect(outcome.disarm!.success).toBe(false)
    expect(outcome.evade).toBeUndefined() // 회피 기회 없음 — 함정을 건드린 것
    expect(outcome.result).toBe('hit')
    expect(outcome.damage).toBe(6)
  })

  it('조심히 통과: 해제 판정 없이 회피 판정으로 진행', () => {
    const outcome = resolveTrap(createSeededRng(4), newGame(), trapDef({ evadeDc: EASY }), {
      attemptDisarm: false,
    })
    expect(outcome.disarm).toBeUndefined()
    expect(outcome.evade).toBeDefined()
    expect(outcome.result).toBe('evaded')
  })

  it('회피 실패는 피해로 끝난다 — 통과는 회피 굴림 하나에 맡기는 선택', () => {
    const outcome = resolveTrap(createSeededRng(3), newGame(), trapDef({ evadeDc: IMPOSSIBLE, damage: 7 }), {
      attemptDisarm: false,
    })
    expect(outcome.evade!.success).toBe(false)
    expect(outcome.result).toBe('hit')
    expect(outcome.damage).toBe(7)
  })

  it('판정 스탯: 해제 = 말빨, 회피 = 운 — 지각 판정은 존재하지 않는다', () => {
    const disarmed = resolveTrap(createSeededRng(5), newGame(), trapDef({ disarmDc: IMPOSSIBLE }), {
      attemptDisarm: true,
    })
    expect(disarmed.disarm!.kind).toBe('trapDisarm')
    const passed = resolveTrap(createSeededRng(5), newGame(), trapDef({}), { attemptDisarm: false })
    expect(passed.evade!.kind).toBe('trapEvade')
  })
})

describe('applyTrapOutcome', () => {
  it('피해를 반영하고(HP 0 하한) 인카운터를 해소한다', () => {
    const state = newGame()
    const nodeId = state.map[0].nodes[1].id
    const outcome = resolveTrap(createSeededRng(6), state, trapDef({ evadeDc: IMPOSSIBLE, damage: 999 }), {
      attemptDisarm: false,
    })
    const after = applyTrapOutcome(state, nodeId, outcome)
    expect(after.player.hp).toBe(0) // 999 피해 → 0 하한
    expect(isEncounterResolved(after, nodeId)).toBe(true)
    expect(state.player.hp).toBe(30) // 원본 불변
  })

  it('무피해 결과는 HP를 유지한다', () => {
    const state = newGame()
    const nodeId = state.map[0].nodes[1].id
    const outcome = resolveTrap(createSeededRng(7), state, trapDef({ disarmDc: EASY }), { attemptDisarm: true })
    const after = applyTrapOutcome(state, nodeId, outcome)
    expect(after.player.hp).toBe(30)
  })
})

describe('resolveTrap — 스펙 게이트 (시드 fan-out, RULES.md 5절)', () => {
  it('시드 100개 × 랜덤 함정: 선택 하나에 굴림 하나·피해 불변식을 지킨다', () => {
    const state = newGame()
    for (let seed = 0; seed < 100; seed++) {
      const rng = createSeededRng(seed)
      const trap = createBalancedTrap(rng, `t-fan-${seed}`)
      const attemptDisarm = seed % 2 === 0
      const outcome = resolveTrap(rng, state, trap, { attemptDisarm })
      const ctx = `seed=${seed} attemptDisarm=${attemptDisarm}`

      // ① 선택한 쪽만 굴린다 — 진입 굴림(지각)이 없으므로 굴림은 정확히 하나다
      expect(Boolean(outcome.disarm), ctx).toBe(attemptDisarm)
      expect(Boolean(outcome.evade), ctx).toBe(!attemptDisarm)

      if (outcome.disarm) {
        // ③ 해제는 성공하면 무피해 확정, 실패하면 회피 없이 즉시 피해
        expect(outcome.evade, ctx).toBeUndefined()
        expect(outcome.result, ctx).toBe(outcome.disarm.success ? 'disarmed' : 'hit')
        expect(outcome.damage, ctx).toBe(outcome.disarm.success ? 0 : trap.damage)
      } else {
        expect(outcome.evade!.success, ctx).toBe(outcome.result === 'evaded')
        expect(outcome.damage, ctx).toBe(outcome.result === 'hit' ? trap.damage : 0)
      }
    }
  })
})

/** 함정 인카운터 노드에 서 있는 상태 */
function stateAtTrapNode(): GameState {
  for (let seed = 0; seed < 100; seed++) {
    const state = initializeGame({ rng: createSeededRng(seed), log: () => {} })
    for (const floor of state.map) {
      const node = floor.nodes.find((n) => n.content.type === 'encounter' && n.content.kind === 'trap')
      if (node) return { ...state, currentFloor: floor.floor, currentNodeId: node.id }
    }
  }
  throw new Error('함정 인카운터 시드를 찾지 못함')
}

/** 현재 노드 함정의 DC·피해를 시험용으로 고정한 상태 */
function stateWithTrapDcs(overrides: Partial<TrapDef>): { state: GameState; trapId: string } {
  const state = structuredClone(stateAtTrapNode())
  const node = state.map[state.currentFloor - 1].nodes.find((n) => n.id === state.currentNodeId)!
  const trapId = node.content.type === 'encounter' ? node.content.trapId! : ''
  state.traps[trapId] = { ...state.traps[trapId], ...overrides }
  return { state, trapId }
}

describe('beginTrap · continueTrap — 2단계 함정 플로우 (RULES.md 5절)', () => {
  // ① 진입에서 굴림이 사라진 것이 이번 개정의 핵심 — 자동 해소 경로 자체가 없다
  it('진입 = 발견: 굴림도 상태 변화도 없이 선택 세션을 반환한다', () => {
    const { state, trapId } = stateWithTrapDcs({})
    expect(beginTrap(state)).toEqual({ trapId, nodeId: state.currentNodeId })
    expect(isEncounterResolved(state, state.currentNodeId)).toBe(false) // 아직 미해소·무피해
  })

  it('진입은 DC와 무관하게 항상 발견이다 — 발견 실패 경로가 없다', () => {
    for (const dcs of [{ disarmDc: 30, evadeDc: 30 }, { disarmDc: 1, evadeDc: 1 }]) {
      const { state } = stateWithTrapDcs(dcs)
      expect(beginTrap(state)).not.toBeNull()
    }
  })

  it('해제 성공 → 무피해 종결, 해제 실패 → 회피 굴림 없이 즉시 피해 (khai 결정 2026-08-05)', () => {
    const ok = stateWithTrapDcs({ disarmDc: 1 })
    const okSession = beginTrap(ok.state)!
    const disarmed = continueTrap(createSeededRng(2), ok.state, okSession, true)
    expect(disarmed.outcome.result).toBe('disarmed')
    expect(disarmed.outcome.damage).toBe(0)
    expect(isEncounterResolved(disarmed.state, ok.state.currentNodeId)).toBe(true)

    // evadeDc 1(회피 확정)로 두어도 즉시 피해 — 회피 굴림 자체가 없음을 실증
    const bad = stateWithTrapDcs({ disarmDc: 30, evadeDc: 1, damage: 7 })
    const badSession = beginTrap(bad.state)!
    const hit = continueTrap(createSeededRng(2), bad.state, badSession, true)
    expect(hit.outcome.disarm!.success).toBe(false)
    expect(hit.outcome.evade).toBeUndefined()
    expect(hit.outcome.result).toBe('hit')
    expect(hit.outcome.damage).toBe(7)
    expect(hit.state.player.hp).toBe(bad.state.player.hp - 7)
  })

  it('해제 미시도(조심히 통과) → 해제 판정 없이 회피 판정으로 진행한다', () => {
    const { state } = stateWithTrapDcs({ evadeDc: 1 })
    const session = beginTrap(state)!
    const passed = continueTrap(createSeededRng(2), state, session, false)
    expect(passed.outcome.disarm).toBeUndefined()
    expect(passed.outcome.result).toBe('evaded')
    expect(isEncounterResolved(passed.state, state.currentNodeId)).toBe(true)
  })

  it('활성 함정이 없으면(해소 후 재호출 포함) begin은 무시된다 — 선택 화면 재진입 방지', () => {
    const start = initializeGame({ rng: createSeededRng(42), log: () => {} }) // 시작 노드
    expect(beginTrap(start)).toBeNull()

    const { state } = stateWithTrapDcs({ evadeDc: 1 })
    const session = beginTrap(state)!
    const resolved = continueTrap(createSeededRng(1), state, session, false).state
    expect(activeTrap(resolved)).toBeNull()
    expect(beginTrap(resolved)).toBeNull()
  })

  it('pending 후속 함정이 노드 콘텐츠보다 우선하고, 타 인카운터 pending 중엔 활성 함정이 없다', () => {
    const base = stateAtTrapNode()
    const trapIds = Object.keys(base.traps)
    if (trapIds.length >= 2) {
      const otherTrapId = trapIds.find((id) => {
        const node = base.map[base.currentFloor - 1].nodes.find((n) => n.id === base.currentNodeId)!
        return node.content.type === 'encounter' && node.content.trapId !== id
      })!
      const withPending = structuredClone(base)
      withPending.pendingFollowUpEncounter = { kind: 'trap', nodeId: base.currentNodeId, trapId: otherTrapId }
      expect(activeTrap(withPending)?.id).toBe(otherTrapId)
    }

    const pendingCombat = structuredClone(base)
    pendingCombat.pendingFollowUpEncounter = {
      kind: 'combat',
      nodeId: pendingCombat.currentNodeId,
      monsterId: 'm-x',
    }
    expect(activeTrap(pendingCombat)).toBeNull() // 전투 진행 중 — 노드 함정으로 오인하지 않는다
  })
})

describe('이니셜라이즈 연동', () => {
  it('함정 인카운터에는 trapId가 있고 traps 레지스트리에 정의가 등록된다', () => {
    let found = false
    for (let seed = 0; seed < 50 && !found; seed++) {
      const state = newGame(seed)
      for (const floor of state.map) {
        for (const node of floor.nodes) {
          if (node.content.type === 'encounter' && node.content.kind === 'trap') {
            expect(node.content.trapId).toBeDefined()
            const trap = state.traps[node.content.trapId!]
            expect(trap).toBeDefined()
            expect(trap.damage).toBeGreaterThan(0)
            found = true
          }
        }
      }
    }
    expect(found).toBe(true)
  })
})
