import { describe, expect, it } from 'vitest'
import { advanceFollowUp } from './followUp'
import { addItem } from './inventory'
import { initializeGame } from './initializeGame'
import { createSeededRng } from './rng'
import type { FollowUpContent, GameState, Item, MapNode } from './types'

function newGame(seed = 42): GameState {
  return initializeGame({ rng: createSeededRng(seed), log: () => {} })
}

/** 시드를 훑어 특정 타입의 후속을 가진 묘사 노드에 서 있는 상태를 찾는다 */
function stateAtFollowUp(
  type: FollowUpContent['type'],
  startSeed = 0,
): { state: GameState; followUp: FollowUpContent } {
  for (let seed = startSeed; seed < startSeed + 100; seed++) {
    const state = newGame(seed)
    for (const floor of state.map) {
      for (const node of floor.nodes) {
        if (node.content.type !== 'description') continue
        let followUp: FollowUpContent | null = node.content.followUp
        while (followUp) {
          if (followUp.type === type) {
            return { state: { ...state, currentFloor: floor.floor, currentNodeId: node.id }, followUp }
          }
          followUp = followUp.type === 'description' ? followUp.followUp : null
        }
      }
    }
  }
  throw new Error(`${type} 후속을 가진 시드를 찾지 못함`)
}

describe('advanceFollowUp — 스펙 게이트 (RULES.md 0절)', () => {
  it('묘사 후속: 다음 리액션으로 이어진다 (상태 변화 없음)', () => {
    const { state, followUp } = stateAtFollowUp('description')
    const result = advanceFollowUp(state, followUp)
    expect(result.outcome.type).toBe('description')
    if (result.outcome.type === 'description') {
      expect(result.outcome.next).toBeDefined()
    }
    expect(result.state).toBe(state) // 상태 변화 없음
  })

  it('이벤트 후속: 확정 보상이 인벤토리에 지급된다 (판정 없음)', () => {
    const { state, followUp } = stateAtFollowUp('event')
    const result = advanceFollowUp(state, followUp)
    expect(result.outcome.type).toBe('event')
    if (result.outcome.type === 'event') {
      expect(result.outcome.delivered).toBe('inventory')
      expect(result.state.player.inventory.filter(Boolean).map((i) => i!.id)).toContain(result.outcome.reward.id)
    }
    expect(state.player.inventory.every((s) => s === null)).toBe(true) // 원본 불변
  })

  it('이벤트 후속: 인벤토리가 가득 차면 보상이 현재 노드에 남는다 (7절 6칸 상한)', () => {
    const fixture = stateAtFollowUp('event')
    const followUp = fixture.followUp
    let state = fixture.state
    for (let i = 0; i < 6; i++) {
      const filler: Item = { id: `fill${i}`, name: `채움${i}` }
      state = addItem(state, filler).state
    }
    const result = advanceFollowUp(state, followUp)
    expect(result.outcome.type).toBe('event')
    if (result.outcome.type === 'event') {
      expect(result.outcome.delivered).toBe('node')
      const node = result.state.map[result.state.currentFloor - 1].nodes.find(
        (n: MapNode) => n.id === result.state.currentNodeId,
      )!
      expect(node.treasure.map((t) => t.id)).toContain(result.outcome.reward.id)
    }
  })

  it('인카운터 후속: 현재 노드 기준 발동 정보를 반환한다 (해소는 각 모듈 몫)', () => {
    const { state, followUp } = stateAtFollowUp('encounter')
    const result = advanceFollowUp(state, followUp)
    expect(result.outcome.type).toBe('encounter')
    if (result.outcome.type === 'encounter' && followUp.type === 'encounter') {
      const triggered = result.outcome.triggered
      expect(triggered.nodeId).toBe(state.currentNodeId)
      expect(triggered.kind).toBe(followUp.kind)
      expect(triggered.kind).not.toBe('boss') // 후속 인카운터에 보스는 없다
      if (triggered.kind === 'boss') return
      if (followUp.kind === 'combat') {
        expect(triggered.monsterId).toBe(followUp.monsterId)
        expect(state.monsters[followUp.monsterId!]).toBeDefined()
      }
      if (followUp.kind === 'trap') {
        expect(triggered.trapId).toBe(followUp.trapId)
        expect(state.traps[followUp.trapId!]).toBeDefined()
      }
    }
  })

  it('꽝 후속: 아무 일도 일어나지 않는다 (종결 분기)', () => {
    const { state, followUp } = stateAtFollowUp('none')
    const result = advanceFollowUp(state, followUp)
    expect(result.outcome).toEqual({ type: 'none' })
    expect(result.state).toBe(state)
  })

  it('시드 30개: 모든 묘사 후속 체인을 끝까지 진행해도 던지지 않고 타입이 일치한다', () => {
    for (let seed = 0; seed < 30; seed++) {
      const state = newGame(seed)
      for (const floor of state.map) {
        for (const node of floor.nodes) {
          if (node.content.type !== 'description') continue
          const ctx = `seed=${seed} node=${node.id}`
          let current: GameState = { ...state, currentFloor: floor.floor, currentNodeId: node.id }
          let followUp: FollowUpContent | null = node.content.followUp
          let guard = 10
          while (followUp && guard-- > 0) {
            const result = advanceFollowUp(current, followUp)
            expect(result.outcome.type, ctx).toBe(followUp.type)
            current = result.state
            followUp = result.outcome.type === 'description' ? result.outcome.next : null
          }
          expect(guard, ctx).toBeGreaterThan(0) // 체인 유한 종결 (0절)
        }
      }
    }
  })
})
