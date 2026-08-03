import { describe, expect, it } from 'vitest'
import { addItem, dropItem, pickupTreasure, consumeItem } from './inventory'
import { initializeGame } from './initializeGame'
import { createSeededRng } from './rng'
import type { GameState, Item } from './types'

function newGame(seed = 42): GameState {
  return initializeGame({ rng: createSeededRng(seed), log: () => {} })
}

function item(id: string, heal?: number): Item {
  return { id, name: `테스트 아이템 ${id}`, heal }
}

describe('addItem', () => {
  it('첫 빈 칸에 추가되고, 6칸 초과는 실패한다', () => {
    let state = newGame()
    for (let i = 0; i < 6; i++) {
      const result = addItem(state, item(`i${i}`))
      expect(result.ok).toBe(true)
      state = result.state
    }
    expect(state.player.inventory.every((s) => s !== null)).toBe(true)

    const full = addItem(state, item('overflow'))
    expect(full).toMatchObject({ ok: false, reason: 'full' })
    expect(full.state.player.inventory.map((s) => s?.id)).not.toContain('overflow')
  })
})

describe('consumeItem', () => {
  it('회복 아이템은 회복량을 기계 적용하고(상한: 생명력) 슬롯을 비운다', () => {
    let state = newGame()
    state.player.hp = 15
    state = addItem(state, item('potion', 10)).state
    const result = consumeItem(state, 0)
    expect(result.ok).toBe(true)
    expect(result.healed).toBe(10)
    expect(result.state.player.hp).toBe(25)
    expect(result.state.player.inventory[0]).toBeNull()
  })

  it('HP 상한(생명력 30)을 넘지 않는다', () => {
    let state = newGame()
    state.player.hp = 28
    state = addItem(state, item('potion', 10)).state
    const result = consumeItem(state, 0)
    expect(result.healed).toBe(2)
    expect(result.state.player.hp).toBe(30)
  })

  it('heal 필드 없는 아이템은 기계 적용 불가 (Description은 GM 참고용)', () => {
    const state = addItem(newGame(), item('scroll')).state
    expect(consumeItem(state, 0)).toMatchObject({ ok: false, reason: 'not-consumable' })
  })

  it('빈 슬롯 사용은 실패한다', () => {
    expect(consumeItem(newGame(), 0)).toMatchObject({ ok: false, reason: 'empty-slot' })
  })
})

describe('dropItem', () => {
  it('아이템을 버리면 슬롯이 비고 버린 아이템이 반환된다', () => {
    const state = addItem(newGame(), item('junk')).state
    const result = dropItem(state, 0)
    expect(result.ok).toBe(true)
    expect(result.dropped?.id).toBe('junk')
    expect(result.state.player.inventory[0]).toBeNull()
    expect(state.player.inventory[0]?.id).toBe('junk') // 원본 불변
  })
})

describe('pickupTreasure', () => {
  function stateAtTreasureNode(): GameState {
    // 보물이 배치된 노드로 순간이동한 상태를 구성 (mock: 층당 1개 배치됨)
    const state = newGame()
    const node = state.map[0].nodes.find((n) => n.treasure.length > 0)!
    return { ...state, currentNodeId: node.id }
  }

  it('현재 노드의 보물을 인벤토리로 회수한다', () => {
    const state = stateAtTreasureNode()
    const { state: after, picked, leftBehind } = pickupTreasure(state)
    expect(picked.length).toBeGreaterThan(0)
    expect(leftBehind).toHaveLength(0)
    expect(after.player.inventory.filter(Boolean).map((i) => i!.id)).toEqual(picked.map((i) => i.id))
    const node = after.map[0].nodes.find((n) => n.id === after.currentNodeId)!
    expect(node.treasure).toHaveLength(0)
  })

  it('인벤토리가 가득 차면 넘치는 보물은 노드에 남는다', () => {
    let state = stateAtTreasureNode()
    for (let i = 0; i < 6; i++) state = addItem(state, item(`fill${i}`)).state
    const { state: after, picked, leftBehind } = pickupTreasure(state)
    expect(picked).toHaveLength(0)
    expect(leftBehind.length).toBeGreaterThan(0)
    const node = after.map[0].nodes.find((n) => n.id === after.currentNodeId)!
    expect(node.treasure).toEqual(leftBehind)
  })
})
