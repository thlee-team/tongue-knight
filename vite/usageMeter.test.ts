// 비용 산식 — 이 숫자를 보고 상한과 예산을 정하므로 틀리면 판단이 통째로 틀어진다.
//
// 캐시 배수(쓰기 1.25배·읽기 0.1배)가 특히 조용히 틀린다. 읽기를 정가로 세면 캐시가
// 잘 도는 판이 비싸 보이고, 쓰기를 정가로 세면 중복 write의 낭비가 과소평가된다.

import { describe, expect, it } from 'vitest'
import { costOf } from './usageMeter'

const call = (over: Partial<Parameters<typeof costOf>[0]> = {}) => ({
  model: 'claude-sonnet-5',
  input: 0,
  write: 0,
  read: 0,
  output: 0,
  ...over,
})

describe('람다(API 키) 비용 유추', () => {
  it('순수 입력은 정가다 — Sonnet 5 도입가 $2/MTok', () => {
    expect(costOf(call({ input: 1_000_000 }))).toBeCloseTo(2, 6)
  })

  it('캐시 쓰기는 1.25배', () => {
    expect(costOf(call({ write: 1_000_000 }))).toBeCloseTo(2.5, 6)
  })

  it('캐시 읽기는 0.1배 — 정가로 세면 캐시가 잘 도는 판이 비싸 보인다', () => {
    expect(costOf(call({ read: 1_000_000 }))).toBeCloseTo(0.2, 6)
  })

  it('출력은 입력보다 5배 비싸다', () => {
    expect(costOf(call({ output: 1_000_000 }))).toBeCloseTo(10, 6)
  })

  // 2026-08-08 실측 한 판 (수정 후): write 128,360 · read 454,842 · 순입력 18,952 · 출력 7,436
  it('실측 한 판이 알려진 값과 맞는다', () => {
    const usd = costOf(call({ input: 18_952, write: 128_360, read: 454_842, output: 7_436 }))
    expect(usd).toBeGreaterThan(0.4)
    expect(usd).toBeLessThan(0.7)
  })

  it('모르는 모델은 0을 낸다 — 틀린 단가로 추정하느니 침묵한다', () => {
    expect(costOf(call({ model: 'gpt-9', input: 1_000_000 }))).toBe(0)
  })

  // 도입가는 만료된다. 값만 박아 두면 그날 이후로 조용히 33% 낮게 잡는다 —
  // 비용을 재려고 만든 도구가 비용을 틀리게 말하는 것이 가장 나쁘다
  describe('도입가 만료', () => {
    const 백만 = call({ input: 1_000_000 })

    it('만료일 당일까지는 도입가', () => {
      expect(costOf(백만, new Date('2026-08-31T12:00:00Z'))).toBeCloseTo(2, 6)
    })

    it('만료 다음 날부터 정가', () => {
      expect(costOf(백만, new Date('2026-09-01T00:00:00Z'))).toBeCloseTo(3, 6)
    })

    it('도입가가 없는 모델은 날짜와 무관하다', () => {
      const opus = call({ model: 'claude-opus-5', input: 1_000_000 })
      expect(costOf(opus, new Date('2026-01-01T00:00:00Z'))).toBeCloseTo(5, 6)
      expect(costOf(opus, new Date('2027-01-01T00:00:00Z'))).toBeCloseTo(5, 6)
    })
  })
})
