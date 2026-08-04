import { describe, expect, it } from 'vitest'
import { STATE_CHANGE_LIMIT, applyStateChanges, validateStateChanges } from './stateChanges'
import { initializeGame } from './initializeGame'
import { createSeededRng } from './rng'
import type { GameState } from './types'

function newGame(): GameState {
  return initializeGame({ rng: createSeededRng(42), log: () => {} })
}

describe('validateStateChanges', () => {
  it('±5 이내의 스탯·HP 변화는 통과한다', () => {
    expect(validateStateChanges({ hp: -5, attack: 5, luck: -3 })).toEqual({ ok: true })
    expect(validateStateChanges({})).toEqual({ ok: true })
  })

  it('±5를 벗어나면 재판단 사유와 함께 거부한다', () => {
    const result = validateStateChanges({ hp: -6 })
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.violations).toEqual([{ key: 'hp', value: -6, reason: 'out-of-range' }])
      expect(result.rejudgeReason).toContain('hp=-6')
      expect(result.rejudgeReason).toContain(`±${STATE_CHANGE_LIMIT}`)
    }
  })

  it('알 수 없는 키·숫자 아닌 값을 거부한다 (GM 응답은 외부 입력)', () => {
    const result = validateStateChanges({ gold: 3, hp: '다섯', attack: NaN })
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.violations.map((v) => v.reason)).toEqual(['unknown-key', 'not-a-number', 'not-a-number'])
    }
  })

  it('GMResponse 초안의 items·flags는 정상 통과한다 (PROJECT.md)', () => {
    expect(validateStateChanges({ items: { add: ['횃불'], remove: ['녹슨 열쇠'] }, flags: { doorOpen: true } })).toEqual(
      { ok: true },
    )
    expect(validateStateChanges({ items: {} })).toEqual({ ok: true })
    expect(validateStateChanges({ flags: {} })).toEqual({ ok: true })
  })

  it('items·flags 형태가 어긋나면 거부한다', () => {
    const badItems = validateStateChanges({ items: { add: [1, 2] } })
    expect(badItems.ok).toBe(false)
    if (!badItems.ok) expect(badItems.violations[0].reason).toBe('invalid-shape')

    const badFlags = validateStateChanges({ flags: { doorOpen: '열림' } })
    expect(badFlags.ok).toBe(false)
    if (!badFlags.ok) expect(badFlags.violations[0].reason).toBe('invalid-shape')
  })
})

describe('applyStateChanges', () => {
  it('스탯·HP 변화를 적용한다', () => {
    const state = newGame()
    const after = applyStateChanges(state, { hp: -4, attack: 2, tongue: -1 })
    expect(after.player.hp).toBe(26)
    expect(after.player.stats.attack).toBe(12)
    expect(after.player.stats.tongue).toBe(9)
    expect(state.player.hp).toBe(30) // 원본 불변
  })

  it('HP는 [0, 생명력] 범위로 클램프된다', () => {
    const state = newGame()
    expect(applyStateChanges(state, { hp: 5 }).player.hp).toBe(30) // 이미 만피

    const low = structuredClone(state)
    low.player.hp = 3
    expect(applyStateChanges(low, { hp: -5 }).player.hp).toBe(0)
  })

  it('생명력이 줄면 HP 상한도 함께 낮아진다', () => {
    const state = newGame() // hp 30 / vitality 30
    const after = applyStateChanges(state, { vitality: -5 })
    expect(after.player.stats.vitality).toBe(25)
    expect(after.player.hp).toBe(25)
  })

  it('items.add는 빈 칸만큼 추가되고, 6칸 초과분은 무시된다 (RULES.md 7절)', () => {
    const state = newGame()
    const added = applyStateChanges(state, { items: { add: ['횃불', '밧줄'] } })
    expect(added.player.inventory.filter(Boolean).map((i) => i!.name)).toEqual(['횃불', '밧줄'])

    const overflow = applyStateChanges(state, {
      items: { add: ['1', '2', '3', '4', '5', '6', '넘침'] },
    })
    expect(overflow.player.inventory.filter(Boolean)).toHaveLength(6)
    expect(overflow.player.inventory.map((i) => i?.name)).not.toContain('넘침')
  })

  it('items.add의 "이름(N)" 표기는 회복량 N인 회복 아이템으로 구조화된다 (RULES.md 7절)', () => {
    const state = applyStateChanges(newGame(), { items: { add: ['회복 물약(5)', '밧줄'] } })
    const [potion, rope] = state.player.inventory.filter(Boolean)
    expect(potion).toMatchObject({ name: '회복 물약', heal: 5 })
    expect(rope).toMatchObject({ name: '밧줄' })
    expect(rope!.heal).toBeUndefined()
    // 회복량 표기로 넣은 아이템도 표시 이름으로 제거 가능해야 한다
    const removed = applyStateChanges(state, { items: { remove: ['회복 물약'] } })
    expect(removed.player.inventory.filter(Boolean).map((i) => i!.name)).toEqual(['밧줄'])
  })

  it('items.remove는 id 또는 이름이 일치하는 첫 슬롯을 비운다 (없으면 무시)', () => {
    const state = applyStateChanges(newGame(), { items: { add: ['횃불'] } })
    const removed = applyStateChanges(state, { items: { remove: ['횃불'] } })
    expect(removed.player.inventory.every((s) => s === null)).toBe(true)

    const noop = applyStateChanges(state, { items: { remove: ['없는 아이템'] } })
    expect(noop.player.inventory.filter(Boolean)).toHaveLength(1)
  })

  it('flags는 상태에 병합된다', () => {
    const state = applyStateChanges(newGame(), { flags: { doorOpen: true } })
    expect(state.flags).toEqual({ doorOpen: true })
    const merged = applyStateChanges(state, { flags: { doorOpen: false, torchLit: true } })
    expect(merged.flags).toEqual({ doorOpen: false, torchLit: true })
  })

  it('검증 실패 상태로는 적용할 수 없다 (재판단 요청 대상)', () => {
    expect(() => applyStateChanges(newGame(), { hp: -6 })).toThrow(/미승인/)
  })
})
