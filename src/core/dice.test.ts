import { describe, expect, it } from 'vitest'
import { CHECK_STAT, isValidDc, modifier, performCheck, rollD20 } from './dice'
import { createSeededRng } from './rng'
import type { Stats } from './types'

const STATS: Stats = { vitality: 30, attack: 10, defense: 1, tongue: 10, luck: 10 }

describe('modifier — RULES.md 2절 수정치 공식', () => {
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

describe('rollD20 — 스펙 게이트 (시드 fan-out)', () => {
  it('시드 30개 × 200굴림: 항상 1~20 정수, 경계값 1·20 등장', () => {
    const seen = new Set<number>()
    for (let seed = 0; seed < 30; seed++) {
      const rng = createSeededRng(seed)
      for (let i = 0; i < 200; i++) {
        const roll = rollD20(rng)
        expect(roll, `seed=${seed}`).toBeGreaterThanOrEqual(1)
        expect(roll, `seed=${seed}`).toBeLessThanOrEqual(20)
        expect(Number.isInteger(roll), `seed=${seed}`).toBe(true)
        seen.add(roll)
      }
    }
    expect(seen.has(1)).toBe(true)
    expect(seen.has(20)).toBe(true)
  })
})

describe('판정별 스탯 매핑 — RULES.md 2절', () => {
  it('교섭·해제 = 말빨, 회피 = 운', () => {
    expect(CHECK_STAT.negotiation).toBe('tongue')
    expect(CHECK_STAT.trapDisarm).toBe('tongue')
    expect(CHECK_STAT.trapEvade).toBe('luck')
  })

  // 지각 판정 폐지 (RULES.md 5절 개정 — decisions/0023). 판정 종류가 되살아나면
  // 함정 진입에 굴림이 다시 생긴 것이므로 여기서 막는다
  it('판정 종류 전수 — 지각 없음(함정 즉시 발견), 도망은 운 (4절 개정 2026-08-07)', () => {
    expect(Object.keys(CHECK_STAT)).toEqual(['negotiation', 'trapDisarm', 'trapEvade', 'flee'])
    expect(CHECK_STAT.flee).toBe('luck')
  })
})

describe('isValidDc — RULES.md 2절 DC 유효범위', () => {
  it('1~30 정수만 유효하다', () => {
    expect(isValidDc(1)).toBe(true)
    expect(isValidDc(30)).toBe(true)
    expect(isValidDc(0)).toBe(false)
    expect(isValidDc(31)).toBe(false)
    expect(isValidDc(10.5)).toBe(false)
  })
})

describe('performCheck — 스펙 게이트 (시드 fan-out, RULES.md 2절)', () => {
  it('시드 100개: total = roll + 수정치, total >= DC ⇔ 성공 (DC 1~30 전 구간)', () => {
    for (let seed = 0; seed < 100; seed++) {
      const dc = (seed % 30) + 1
      const result = performCheck(createSeededRng(seed), 'negotiation', STATS, dc)
      const ctx = `seed=${seed} dc=${dc}`
      expect(result.modifier, ctx).toBe(0) // 말빨 10 → 수정치 0
      expect(result.total, ctx).toBe(result.roll + result.modifier)
      expect(result.success, ctx).toBe(result.total >= dc)
    }
  })

  it('DC 1은 사실상 무조건 통과다 (낮은 DC 제시는 GM의 권한)', () => {
    for (let seed = 0; seed < 100; seed++) {
      expect(performCheck(createSeededRng(seed), 'negotiation', STATS, 1).success, `seed=${seed}`).toBe(true)
    }
  })

  it('음수 수정치가 반영된다', () => {
    const weak: Stats = { ...STATS, luck: 1 } // 수정치 -5
    for (let seed = 0; seed < 30; seed++) {
      const result = performCheck(createSeededRng(seed), 'trapEvade', weak, 10)
      const ctx = `seed=${seed}`
      expect(result.modifier, ctx).toBe(-5)
      expect(result.total, ctx).toBe(result.roll - 5)
    }
  })

  it('범위 밖 DC는 던진다 (폴백은 GM 경계 책임)', () => {
    const rng = createSeededRng(6)
    expect(() => performCheck(rng, 'negotiation', STATS, 0)).toThrow()
    expect(() => performCheck(rng, 'negotiation', STATS, 31)).toThrow()
  })
})
