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

  it('검증 실패 상태로는 적용할 수 없다 (재판단 요청 대상)', () => {
    expect(() => applyStateChanges(newGame(), { hp: -6 })).toThrow(/미승인/)
  })
})
