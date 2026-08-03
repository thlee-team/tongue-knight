import { describe, expect, it } from 'vitest'
import { CHECK_STAT, isValidDc, modifier, performCheck, rollD20 } from './dice'
import { createSeededRng } from './rng'
import type { Stats } from './types'

const STATS: Stats = { vitality: 30, attack: 10, defense: 1, tongue: 10, luck: 10 }

describe('modifier', () => {
  it('⌊(stat − 10) / 2⌋ — floor 처리, 음수 허용', () => {
    expect(modifier(10)).toBe(0)
    expect(modifier(11)).toBe(0)
    expect(modifier(12)).toBe(1)
    expect(modifier(9)).toBe(-1) // floor(-1/2) = -1
    expect(modifier(8)).toBe(-1)
    expect(modifier(7)).toBe(-2)
    expect(modifier(1)).toBe(-5)
    expect(modifier(20)).toBe(5)
  })
})

describe('rollD20', () => {
  it('항상 1~20 범위의 정수를 반환한다', () => {
    const rng = createSeededRng(1)
    for (let i = 0; i < 1000; i++) {
      const roll = rollD20(rng)
      expect(roll).toBeGreaterThanOrEqual(1)
      expect(roll).toBeLessThanOrEqual(20)
      expect(Number.isInteger(roll)).toBe(true)
    }
  })

  it('1과 20이 실제로 나온다 (경계 포함)', () => {
    const rng = createSeededRng(2)
    const seen = new Set<number>()
    for (let i = 0; i < 1000; i++) seen.add(rollD20(rng))
    expect(seen.has(1)).toBe(true)
    expect(seen.has(20)).toBe(true)
  })
})

describe('판정별 스탯 매핑 (RULES.md 2절)', () => {
  it('교섭·지각·해제 = 말빨, 회피 = 운', () => {
    expect(CHECK_STAT.negotiation).toBe('tongue')
    expect(CHECK_STAT.perception).toBe('tongue') // 말빨 = 지각 간주
    expect(CHECK_STAT.trapDisarm).toBe('tongue')
    expect(CHECK_STAT.trapEvade).toBe('luck')
  })
})

describe('isValidDc', () => {
  it('1~30 정수만 유효하다', () => {
    expect(isValidDc(1)).toBe(true)
    expect(isValidDc(30)).toBe(true)
    expect(isValidDc(0)).toBe(false)
    expect(isValidDc(31)).toBe(false)
    expect(isValidDc(10.5)).toBe(false)
  })
})

describe('performCheck', () => {
  it('total = roll + 수정치, total >= DC면 성공', () => {
    const rng = createSeededRng(3)
    for (let i = 0; i < 200; i++) {
      const result = performCheck(rng, 'negotiation', STATS, 10)
      expect(result.modifier).toBe(0) // 말빨 10 → 수정치 0
      expect(result.total).toBe(result.roll + result.modifier)
      expect(result.success).toBe(result.total >= 10)
    }
  })

  it('DC 1은 사실상 무조건 통과다 (GM의 권한 — 낮은 DC 제시)', () => {
    const rng = createSeededRng(4)
    for (let i = 0; i < 200; i++) {
      expect(performCheck(rng, 'negotiation', STATS, 1).success).toBe(true)
    }
  })

  it('음수 수정치가 반영된다', () => {
    const weak: Stats = { ...STATS, luck: 1 } // 수정치 -5
    const rng = createSeededRng(5)
    const result = performCheck(rng, 'trapEvade', weak, 10)
    expect(result.modifier).toBe(-5)
    expect(result.total).toBe(result.roll - 5)
  })

  it('범위 밖 DC는 던진다 (폴백은 GM 경계 책임)', () => {
    const rng = createSeededRng(6)
    expect(() => performCheck(rng, 'negotiation', STATS, 0)).toThrow()
    expect(() => performCheck(rng, 'negotiation', STATS, 31)).toThrow()
  })
})
