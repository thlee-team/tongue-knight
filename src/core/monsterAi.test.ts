import { describe, expect, it } from 'vitest'
import { actionWeights, clampTrait, decideMonsterAction, DEFAULT_TRAITS, sanitizeTraits, TRAIT_MAX, TRAIT_MIN, type MonsterAction } from './monsterAi'
import { createSeededRng } from './rng'
import type { MonsterTraits } from './types'

/** 시드 대량 시행으로 행동 빈도를 센다 */
function tally(traits: MonsterTraits, hpRatio: number, idleStreak: number, trials = 2000): Record<MonsterAction, number> {
  const counts: Record<MonsterAction, number> = { attack: 0, defend: 0, idle: 0 }
  for (let seed = 0; seed < trials; seed++) {
    counts[decideMonsterAction(traits, hpRatio, idleStreak, createSeededRng(seed))]++
  }
  return counts
}

describe('sanitizeTraits — GM 응답 보정 (decisions/0017 폴백 3중 방어)', () => {
  it('누락·null은 기본값 5로 채운다', () => {
    expect(sanitizeTraits(undefined)).toEqual(DEFAULT_TRAITS)
    expect(sanitizeTraits(null)).toEqual(DEFAULT_TRAITS)
    expect(sanitizeTraits({ aggression: 8 })).toEqual({ aggression: 8, caution: 5, whimsy: 5 })
  })

  it('범위 밖은 0~10으로 클램프, 소수는 반올림, 비수치는 기본값', () => {
    expect(sanitizeTraits({ aggression: 15, caution: -3, whimsy: 7.6 })).toEqual({ aggression: 10, caution: 0, whimsy: 8 })
    expect(clampTrait(Number.NaN, 5)).toBe(5)
    expect(clampTrait('7' as unknown, 5)).toBe(5)
    expect(clampTrait(TRAIT_MIN - 1, 5)).toBe(TRAIT_MIN)
    expect(clampTrait(TRAIT_MAX + 1, 5)).toBe(TRAIT_MAX)
  })
})

describe('actionWeights — 가중치 공식 (decisions/0017 초기 계수)', () => {
  it('attack = 2 + 공격성 (하한 2 — 전투 진행 보장)', () => {
    expect(actionWeights({ aggression: 0, caution: 0, whimsy: 0 }, 1, 0).attack).toBe(2)
    expect(actionWeights({ aggression: 10, caution: 0, whimsy: 0 }, 1, 0).attack).toBe(12)
  })

  it('defend = 신중함 × (2 − hpRatio) — 만피 1배, 빈사 2배로 증폭', () => {
    const traits = { aggression: 0, caution: 10, whimsy: 0 }
    expect(actionWeights(traits, 1, 0).defend).toBe(10)
    expect(actionWeights(traits, 0, 0).defend).toBe(20)
    // 범위 밖 hpRatio는 0~1로 절사
    expect(actionWeights(traits, 2, 0).defend).toBe(10)
    expect(actionWeights(traits, -1, 0).defend).toBe(20)
  })

  it('idle = 변덕 / 2^연속횟수 — 우물쭈물 연쇄 감쇠', () => {
    const traits = { aggression: 0, caution: 0, whimsy: 8 }
    expect(actionWeights(traits, 1, 0).idle).toBe(8)
    expect(actionWeights(traits, 1, 1).idle).toBe(4)
    expect(actionWeights(traits, 1, 3).idle).toBe(1)
  })
})

describe('decideMonsterAction — 스펙 게이트 (시드 fan-out, RULES.md 4절)', () => {
  it('같은 시드는 같은 행동을 낸다 (RNG 주입 — 재현 가능)', () => {
    const traits = { aggression: 5, caution: 5, whimsy: 5 }
    for (let seed = 0; seed < 20; seed++) {
      const a = decideMonsterAction(traits, 0.7, 0, createSeededRng(seed))
      const b = decideMonsterAction(traits, 0.7, 0, createSeededRng(seed))
      expect(a, `seed=${seed}`).toBe(b)
    }
  })

  it('공격성 10·나머지 0 → 항상 공격 (가중치 12:0:0)', () => {
    const counts = tally({ aggression: 10, caution: 0, whimsy: 0 }, 1, 0)
    expect(counts.attack).toBe(2000)
  })

  it('시드 2000개: 공격성이 높을수록 공격 빈도가 오른다', () => {
    const timid = tally({ aggression: 1, caution: 5, whimsy: 5 }, 1, 0)
    const fierce = tally({ aggression: 9, caution: 5, whimsy: 5 }, 1, 0)
    expect(fierce.attack).toBeGreaterThan(timid.attack)
  })

  it('시드 2000개: 신중한 몬스터는 빈사일 때 방어를 더 자주 고른다 (움츠림)', () => {
    const traits = { aggression: 5, caution: 8, whimsy: 2 }
    const healthy = tally(traits, 1, 0)
    const dying = tally(traits, 0.1, 0)
    expect(dying.defend).toBeGreaterThan(healthy.defend)
  })

  it('시드 2000개: 우물쭈물 연속 횟수가 쌓이면 idle 빈도가 준다 (전투 정체 방지)', () => {
    const traits = { aggression: 2, caution: 2, whimsy: 10 }
    const fresh = tally(traits, 1, 0)
    const decayed = tally(traits, 1, 2)
    expect(decayed.idle).toBeLessThan(fresh.idle)
    expect(fresh.idle).toBeGreaterThan(0) // 변덕 몬스터의 개성이 실제로 드러나는지
  })

  it('가중치 0의 행동은 절대 나오지 않는다', () => {
    const counts = tally({ aggression: 5, caution: 0, whimsy: 0 }, 1, 0)
    expect(counts.defend).toBe(0)
    expect(counts.idle).toBe(0)
  })
})
