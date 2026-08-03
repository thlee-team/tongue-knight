import { describe, expect, it } from 'vitest'
import { activeTrap, applyTrapOutcome, resolveActiveTrap, resolveTrap } from './trap'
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
  return { id: 't-test', perceptionDc: 10, disarmDc: 10, evadeDc: 10, damage: 5, ...overrides }
}

describe('resolveTrap — 발동 순서 (RULES.md 5절)', () => {
  it('지각 성공 → 해제 성공: 무피해, 회피 판정 없음', () => {
    const outcome = resolveTrap(createSeededRng(1), newGame(), trapDef({ perceptionDc: EASY, disarmDc: EASY }), {
      attemptDisarm: true,
    })
    expect(outcome.perception.success).toBe(true)
    expect(outcome.disarm!.success).toBe(true)
    expect(outcome.evade).toBeUndefined()
    expect(outcome.result).toBe('disarmed')
    expect(outcome.damage).toBe(0)
  })

  it('지각 성공 → 해제 실패 → 회피 판정으로 진행', () => {
    const outcome = resolveTrap(
      createSeededRng(2),
      newGame(),
      trapDef({ perceptionDc: EASY, disarmDc: IMPOSSIBLE, evadeDc: EASY }),
      { attemptDisarm: true },
    )
    expect(outcome.disarm!.success).toBe(false)
    expect(outcome.evade).toBeDefined()
    expect(outcome.result).toBe('evaded')
    expect(outcome.damage).toBe(0)
  })

  it('지각 실패 → 해제 시도 없이 바로 회피 판정', () => {
    const outcome = resolveTrap(
      createSeededRng(3),
      newGame(),
      trapDef({ perceptionDc: IMPOSSIBLE, evadeDc: IMPOSSIBLE, damage: 7 }),
      { attemptDisarm: true },
    )
    expect(outcome.perception.success).toBe(false)
    expect(outcome.disarm).toBeUndefined()
    expect(outcome.evade!.success).toBe(false)
    expect(outcome.result).toBe('hit')
    expect(outcome.damage).toBe(7)
  })

  it('지각 성공 후 해제를 시도하지 않으면 회피 판정으로 진행', () => {
    const outcome = resolveTrap(createSeededRng(4), newGame(), trapDef({ perceptionDc: EASY, evadeDc: EASY }), {
      attemptDisarm: false,
    })
    expect(outcome.perception.success).toBe(true)
    expect(outcome.disarm).toBeUndefined()
    expect(outcome.evade).toBeDefined()
    expect(outcome.result).toBe('evaded')
  })

  it('판정 스탯: 지각·해제 = 말빨, 회피 = 운', () => {
    const outcome = resolveTrap(createSeededRng(5), newGame(), trapDef({ disarmDc: IMPOSSIBLE }), {
      attemptDisarm: true,
    })
    expect(outcome.perception.kind).toBe('perception')
    if (outcome.disarm) expect(outcome.disarm.kind).toBe('trapDisarm')
    if (outcome.evade) expect(outcome.evade.kind).toBe('trapEvade')
  })
})

describe('applyTrapOutcome', () => {
  it('피해를 반영하고(HP 0 하한) 인카운터를 해소한다', () => {
    const state = newGame()
    const nodeId = state.map[0].nodes[1].id
    const outcome = resolveTrap(
      createSeededRng(6),
      state,
      trapDef({ perceptionDc: IMPOSSIBLE, evadeDc: IMPOSSIBLE, damage: 999 }),
      { attemptDisarm: false },
    )
    const after = applyTrapOutcome(state, nodeId, outcome)
    expect(after.player.hp).toBe(0) // 999 피해 → 0 하한
    expect(isEncounterResolved(after, nodeId)).toBe(true)
    expect(state.player.hp).toBe(30) // 원본 불변
  })

  it('무피해 결과는 HP를 유지한다', () => {
    const state = newGame()
    const nodeId = state.map[0].nodes[1].id
    const outcome = resolveTrap(createSeededRng(7), state, trapDef({ perceptionDc: EASY, disarmDc: EASY }), {
      attemptDisarm: true,
    })
    const after = applyTrapOutcome(state, nodeId, outcome)
    expect(after.player.hp).toBe(30)
  })
})

describe('resolveTrap — 스펙 게이트 (시드 fan-out, RULES.md 5절)', () => {
  it('시드 100개 × 랜덤 함정: 플로우·피해 불변식을 지킨다', () => {
    const state = newGame()
    for (let seed = 0; seed < 100; seed++) {
      const rng = createSeededRng(seed)
      const trap = createBalancedTrap(rng, `t-fan-${seed}`)
      const attemptDisarm = seed % 2 === 0
      const outcome = resolveTrap(rng, state, trap, { attemptDisarm })
      const ctx = `seed=${seed} attemptDisarm=${attemptDisarm}`

      // 판정 스탯 매핑 (2절): 지각·해제=말빨, 회피=운
      expect(outcome.perception.kind, ctx).toBe('perception')

      // 해제 시도는 지각 성공 + 선택 시에만 존재
      if (!outcome.perception.success || !attemptDisarm) expect(outcome.disarm, ctx).toBeUndefined()

      if (outcome.result === 'disarmed') {
        // 해제 성공만이 무피해 확정 — 회피 판정 없음
        expect(outcome.disarm?.success, ctx).toBe(true)
        expect(outcome.evade, ctx).toBeUndefined()
        expect(outcome.damage, ctx).toBe(0)
      } else {
        // 해제 성공이 아니면 항상 회피 판정을 거친다
        expect(outcome.evade, ctx).toBeDefined()
        expect(outcome.evade!.success, ctx).toBe(outcome.result === 'evaded')
        expect(outcome.damage, ctx).toBe(outcome.result === 'hit' ? trap.damage : 0)
      }
    }
  })
})

describe('activeTrap · resolveActiveTrap — 활성 함정 판정 (스토어 위임용)', () => {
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

  it('현재 노드의 미해결 함정을 해소하고, 재호출은 무시된다 (피해 반복 방지)', () => {
    const state = stateAtTrapNode()
    expect(activeTrap(state)).not.toBeNull()

    const first = resolveActiveTrap(createSeededRng(1), state, { attemptDisarm: true })
    expect(first.ok).toBe(true)
    expect(isEncounterResolved(first.state, state.currentNodeId)).toBe(true)

    // 해소된 뒤에는 활성 함정이 없다 — 재호출해도 판정·피해가 반복되지 않는다
    expect(activeTrap(first.state)).toBeNull()
    const second = resolveActiveTrap(createSeededRng(2), first.state, { attemptDisarm: true })
    expect(second.ok).toBe(false)
    expect(second.state).toEqual(first.state)
  })

  it('pending 후속 함정이 노드 콘텐츠보다 우선한다', () => {
    const base = stateAtTrapNode()
    const trapIds = Object.keys(base.traps)
    if (trapIds.length < 2) return // 함정 2개 이상 시드가 아니면 스킵 (다른 시드에서 커버)
    const otherTrapId = trapIds.find((id) => {
      const node = base.map[base.currentFloor - 1].nodes.find((n) => n.id === base.currentNodeId)!
      return node.content.type === 'encounter' && node.content.trapId !== id
    })!
    const withPending = structuredClone(base)
    withPending.pendingFollowUpEncounter = { kind: 'trap', nodeId: base.currentNodeId, trapId: otherTrapId }
    expect(activeTrap(withPending)?.id).toBe(otherTrapId)
  })

  it('함정이 아닌 상황(일반 노드·타 인카운터 pending)에서는 활성 함정이 없다', () => {
    const start = initializeGame({ rng: createSeededRng(42), log: () => {} }) // 시작 노드
    expect(activeTrap(start)).toBeNull()
    expect(resolveActiveTrap(createSeededRng(1), start, { attemptDisarm: true }).ok).toBe(false)

    const pendingNegotiation = structuredClone(stateAtTrapNode())
    pendingNegotiation.pendingFollowUpEncounter = {
      kind: 'negotiation',
      nodeId: pendingNegotiation.currentNodeId,
      monsterId: 'm-x',
    }
    expect(activeTrap(pendingNegotiation)).toBeNull() // 교섭 진행 중 — 노드 함정으로 오인하지 않는다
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
