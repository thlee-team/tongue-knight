import { describe, expect, it } from 'vitest'
import { addItem, dropItem, isHealingItem, pickupTreasure, consumeItem } from './inventory'
import { instantiateItem, stackLimit } from './itemCatalog'
import { initializeGame } from './initializeGame'
import { createSeededRng } from './rng'
import type { GameState, Item } from './types'

function newGame(seed = 42): GameState {
  const state = initializeGame({ rng: createSeededRng(seed), log: () => {} })
  // 시작 지급 골드를 비운다 — 인벤토리 규칙은 빈 판 기준으로 검증 (지급 자체는 initializeGame.test)
  state.player.inventory.fill(null)
  return state
}

/** 카탈로그 밖 임시 아이템 — 기본 중첩 불가 normal (이벤트 보상류) */
function item(id: string, heal?: number): Item {
  return heal !== undefined
    ? { id, name: `테스트 아이템 ${id}`, type: 'usable', stackable: true, effect: heal }
    : { id, name: `테스트 아이템 ${id}`, type: 'normal', stackable: false }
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

  // RULES.md 7절 재화·중첩 — 같은 ID + stackable은 한 슬롯 병합 (khai 결정 2026-08-05)
  it('같은 ID의 stackable 아이템은 한 슬롯에 수량 병합된다 (카탈로그 골드)', () => {
    let state = newGame()
    state = addItem(state, instantiateItem('gold', 10)).state
    state = addItem(state, instantiateItem('gold', 3)).state
    const slots = state.player.inventory.filter(Boolean)
    expect(slots).toHaveLength(1)
    expect(slots[0]).toMatchObject({ id: 'gold', name: '골드', count: 13 })
  })

  it('count 없는 아이템은 1개로 취급되어 병합된다', () => {
    let state = newGame()
    state = addItem(state, instantiateItem('potion-10')).state
    state = addItem(state, instantiateItem('potion-10')).state
    expect(state.player.inventory[0]).toMatchObject({ id: 'potion-10', count: 2 })
    expect(state.player.inventory[1]).toBeNull()
  })

  // 카탈로그가 회복 물약 한 종류로 줄어(2026-08-07 khai) 임시 아이템으로 대조한다 —
  // 잠그려는 규칙은 "ID가 스택의 기준"이지 특정 품목이 아니다
  it('ID가 다르면 별도 슬롯이다 (회복량이 다른 물약은 다른 종류)', () => {
    let state = newGame()
    state = addItem(state, item('draught-a', 5)).state
    state = addItem(state, item('draught-b', 10)).state
    expect(state.player.inventory.filter(Boolean)).toHaveLength(2)
  })

  it('stackable=false 아이템은 같은 ID라도 병합되지 않는다', () => {
    let state = newGame()
    state = addItem(state, item('unique')).state
    state = addItem(state, item('unique')).state
    expect(state.player.inventory.filter(Boolean)).toHaveLength(2)
  })

  // RULES.md 7절 스택 상한 (khai 결정 2026-08-06) — 전량 병합이 안 되면 실패 (조용한
  // 클램프는 초과분을 소실시킨다 — Codex 리뷰 PR #41 P1 계열)
  it('병합이 스택 상한을 넘으면 실패한다 (포션 10, 원본 유지)', () => {
    let state = newGame()
    state = addItem(state, instantiateItem('potion-10', 9)).state
    const over = addItem(state, instantiateItem('potion-10', 4))
    expect(over).toMatchObject({ ok: false, reason: 'full' })
    expect(over.state.player.inventory[0]).toMatchObject({ id: 'potion-10', count: 9 })

    const fit = addItem(state, instantiateItem('potion-10'))
    expect(fit.ok).toBe(true)
    expect(fit.state.player.inventory[0]).toMatchObject({ id: 'potion-10', count: 10 })
  })

  it('인벤토리가 가득 차도 중첩 가능한 아이템은 병합으로 획득된다', () => {
    let state = newGame()
    state = addItem(state, instantiateItem('gold', 5)).state
    for (let i = 0; i < 5; i++) state = addItem(state, item(`fill${i}`)).state
    const result = addItem(state, instantiateItem('gold', 2))
    expect(result.ok).toBe(true)
    expect(result.state.player.inventory[0]).toMatchObject({ id: 'gold', count: 7 })
  })
})

describe('isHealingItem', () => {
  // 전투 "회복 물약을 마신다"의 노출·슬롯 해석이 공유하는 판정 (UI 양쪽이 어긋나면
  // 능력치 아이템을 대신 태운다 — ali 리포트 2026-08-07)
  it('회복 품목만 참 — 능력치 상승·비사용 아이템·빈 슬롯은 거짓', () => {
    expect(isHealingItem(instantiateItem('potion-10'))).toBe(true)
    expect(isHealingItem(instantiateItem('elixir-tongue'))).toBe(false)
    expect(isHealingItem(instantiateItem('gold'))).toBe(false)
    expect(isHealingItem(null)).toBe(false)
    // effect 없는 usable은 consumeItem이 not-consumable로 거절한다 — 회복으로 세지 않는다
    expect(isHealingItem({ id: 'x', name: '수상한 병', type: 'usable', stackable: false })).toBe(false)
  })
})

describe('consumeItem', () => {
  it('회복 아이템(potion)은 회복량(effect)을 기계 적용하고(상한: 생명력) 슬롯을 비운다', () => {
    let state = newGame()
    state.player.hp = 15
    state = addItem(state, instantiateItem('potion-10')).state
    const result = consumeItem(state, 0)
    expect(result.ok).toBe(true)
    expect(result.healed).toBe(10)
    expect(result.state.player.hp).toBe(25)
    expect(result.state.player.inventory[0]).toBeNull()
  })

  // RULES.md 7절 stat 아이템 (khai 결정 2026-08-07) — 1절 "성장 없음"의 유일한 예외
  it('능력치 아이템은 해당 능력치를 영구히 올린다 (체력은 건드리지 않는다)', () => {
    let state = newGame()
    state.player.hp = 20
    const before = state.player.stats.tongue
    const elixir = instantiateItem('elixir-tongue')
    state = addItem(state, elixir).state

    const result = consumeItem(state, 0)
    expect(result.ok).toBe(true)
    expect(result.gained).toEqual({ stat: 'tongue', amount: elixir.effect })
    expect(result.healed).toBeUndefined()
    expect(result.state.player.stats.tongue).toBe(before + elixir.effect!)
    expect(result.state.player.hp).toBe(20) // 회복은 회복 아이템의 몫
    expect(result.state.player.inventory[0]).toBeNull()
    // 다른 능력치는 손대지 않는다
    expect(result.state.player.stats.attack).toBe(state.player.stats.attack)
  })

  it('능력치 상승은 누적된다 — 스택을 연달아 쓰면 그만큼 오른다', () => {
    let state = newGame()
    const elixir = instantiateItem('elixir-tongue', 2)
    state = addItem(state, elixir).state
    const before = state.player.stats.tongue

    const first = consumeItem(state, 0)
    expect(first.state.player.inventory[0]).toMatchObject({ count: 1 }) // 스택은 1개만 소모
    const second = consumeItem(first.state, 0)
    expect(second.state.player.stats.tongue).toBe(before + elixir.effect! * 2)
    expect(second.state.player.inventory[0]).toBeNull()
  })

  it('HP 상한(생명력 30)을 넘지 않는다', () => {
    let state = newGame()
    state.player.hp = 28
    state = addItem(state, instantiateItem('potion-10')).state
    const result = consumeItem(state, 0)
    expect(result.healed).toBe(2)
    expect(result.state.player.hp).toBe(30)
  })

  it('potion이 아닌 아이템은 기계 적용 불가 (Description은 GM 참고용)', () => {
    const state = addItem(newGame(), item('scroll')).state
    expect(consumeItem(state, 0)).toMatchObject({ ok: false, reason: 'not-consumable' })
  })

  it('골드는 사용(소비) 대상이 아니다 — 소비는 GM effects remove 경유', () => {
    const state = addItem(newGame(), instantiateItem('gold', 10)).state
    expect(consumeItem(state, 0)).toMatchObject({ ok: false, reason: 'not-consumable' })
  })

  it('빈 슬롯 사용은 실패한다', () => {
    expect(consumeItem(newGame(), 0)).toMatchObject({ ok: false, reason: 'empty-slot' })
  })

  // RULES.md 7절 중첩 — 스택 사용은 1개 차감
  it('스택 회복 아이템은 1개만 차감되고 슬롯이 유지된다', () => {
    let state = newGame()
    state.player.hp = 10
    state = addItem(state, instantiateItem('potion-10', 3)).state
    const result = consumeItem(state, 0)
    expect(result.healed).toBe(10)
    expect(result.state.player.inventory[0]).toMatchObject({ id: 'potion-10', count: 2 })

    const last = consumeItem(consumeItem(result.state, 0).state, 0)
    expect(last.state.player.inventory[0]).toBeNull()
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

  // Codex 리뷰 PR #41 P1 — 꽉 찬 스택으로의 병합은 보물을 지우면 안 된다
  it('스택이 상한이면 같은 종류의 보물은 노드에 남는다 (소실 금지)', () => {
    let state = stateAtTreasureNode()
    const treasureNode = state.map[0].nodes.find((n) => n.id === state.currentNodeId)!
    const sample = treasureNode.treasure[0]
    state = addItem(state, { ...sample, count: stackLimit(sample) }).state // 상한까지 보유
    const { state: after, picked, leftBehind } = pickupTreasure(state)
    expect(picked.map((i) => i.id)).not.toContain(sample.id)
    expect(leftBehind.map((i) => i.id)).toContain(sample.id)
    const node = after.map[0].nodes.find((n) => n.id === after.currentNodeId)!
    expect(node.treasure.map((i) => i.id)).toContain(sample.id)
    const held = after.player.inventory.find((s) => s !== null && s.id === sample.id)!
    expect(held.count).toBe(stackLimit(sample)) // 수량 불변
  })

  it('스택 용량이 부족하면 담은 만큼만 회수되고 나머지는 노드에 남는다', () => {
    let state = stateAtTreasureNode()
    const treasureNode = state.map[0].nodes.find((n) => n.id === state.currentNodeId)!
    const sample = treasureNode.treasure[0]
    treasureNode.treasure[0] = { ...sample, count: 3 } // 보물 3개
    state = addItem(state, { ...sample, count: stackLimit(sample) - 1 }).state // 용량 1
    const { state: after, picked, leftBehind } = pickupTreasure(state)
    expect(picked.find((i) => i.id === sample.id)?.count).toBe(1)
    expect(leftBehind.find((i) => i.id === sample.id)?.count).toBe(2)
    const held = after.player.inventory.find((s) => s !== null && s.id === sample.id)!
    expect(held.count).toBe(stackLimit(sample))
  })

  it('가득 찬 인벤토리라도 중첩 가능한 보물은 병합으로 회수된다', () => {
    let state = stateAtTreasureNode()
    const treasureNode = state.map[0].nodes.find((n) => n.id === state.currentNodeId)!
    const sample = treasureNode.treasure[0]
    state = addItem(state, { ...sample }).state // 같은 종류(ID)를 이미 1개 보유
    for (let i = 0; i < 5; i++) state = addItem(state, item(`fill${i}`)).state
    const { state: after, picked } = pickupTreasure(state)
    expect(picked.map((i) => i.id)).toContain(sample.id)
    const merged = after.player.inventory.find((s) => s !== null && s.id === sample.id)!
    expect(merged.count).toBeGreaterThanOrEqual(2)
  })
})
