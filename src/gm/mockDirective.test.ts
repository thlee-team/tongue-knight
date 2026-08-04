import { describe, expect, it } from 'vitest'
import { parseMockDirective } from './mockDirective'
import { DC_MAX, DC_MIN } from '@/core/dice'

describe('mock GM 지시 입력 파서 (docs/MOCK-GM-GUIDE.md 문법)', () => {
  it('지시가 없으면 null — 평문 입력은 기존 mock 판정으로 폴백', () => {
    expect(parseMockDirective('그냥 길을 비켜달라고 한다')).toBeNull()
    expect(parseMockDirective('내 돌이야! 하고 외친다')).toBeNull() // 느낌표 뒤에 판정 키워드가 없으면 지시 아님
  })

  it('승인 + DC + 성공/실패/멘트 전체 구획을 해석한다', () => {
    const d = parseMockDirective('땅을 파본다 !승인 14 / 성공: hp+2, +은 조각 / 실패: hp-3 / 멘트: 흙이 반짝인다')!
    expect(d.verdict).toBe('approve')
    expect(d.dc).toBe(14)
    expect(d.onSuccess).toEqual({ hp: 2, items: { add: ['은 조각'] } })
    expect(d.onFailure).toEqual({ hp: -3 })
    expect(d.narration).toBe('흙이 반짝인다')
    expect(d.warnings).toEqual([])
  })

  it('구획 순서는 자유, 전부 생략 가능 — 생략 갈래는 정산 없음', () => {
    const d = parseMockDirective('!승인 / 멘트: 좋다 / 성공: +밧줄')!
    expect(d.dc).toBeUndefined() // 생략 — mock 기본 DC 사용
    expect(d.onSuccess).toEqual({ items: { add: ['밧줄'] } })
    expect(d.onFailure).toBeUndefined()
    expect(d.narration).toBe('좋다')
  })

  it('거절·역제안 — 역제안은 기계적으로 reject의 변형', () => {
    expect(parseMockDirective('!거절')!.verdict).toBe('reject')
    const counter = parseMockDirective('!역제안 / 멘트: 칼이면 인정하지')!
    expect(counter.verdict).toBe('counter')
    expect(counter.narration).toBe('칼이면 인정하지')
  })

  it('회복 아이템 표기 "(N)"은 이름에 보존된다 — 해석은 core 적용기 몫', () => {
    const d = parseMockDirective('!승인 / 성공: +회복 물약(5)')!
    expect(d.onSuccess).toEqual({ items: { add: ['회복 물약(5)'] } })
  })

  it('아이템 제거·복수 정산 — 복잡한 교섭 시나리오(양 갈래 소모)', () => {
    const d = parseMockDirective('물약을 던진다 !승인 12 / 성공: -회복 물약 / 실패: -회복 물약, hp-3')!
    expect(d.onSuccess).toEqual({ items: { remove: ['회복 물약'] } })
    expect(d.onFailure).toEqual({ hp: -3, items: { remove: ['회복 물약'] } })
  })

  it('DC는 유효 범위로 클램프된다', () => {
    expect(parseMockDirective('!승인 99')!.dc).toBe(DC_MAX)
    expect(parseMockDirective('!승인 0')!.dc).toBe(DC_MIN)
  })

  it('해석 불가 토큰은 버리지 않고 warnings로 알린다 (테스터 오타 피드백)', () => {
    const d = parseMockDirective('!승인 / 성공: xp+3, +은 조각')!
    expect(d.onSuccess).toEqual({ items: { add: ['은 조각'] } })
    expect(d.warnings.some((w) => w.includes('xp+3'))).toBe(true)

    const badDc = parseMockDirective('!승인 열둘')!
    expect(badDc.dc).toBeUndefined()
    expect(badDc.warnings.some((w) => w.includes('열둘'))).toBe(true)
  })
})
