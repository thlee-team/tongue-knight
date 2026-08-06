// 서술 분절 게이트 — 문장 경계 줄바꿈이 기존 줄바꿈·조각 이음새·특수 표기를 깨지 않는지

import { describe, expect, it } from 'vitest'
import { breakSentences, formatNarration } from './narrationFormat'

describe('breakSentences — 조각 안전 분절', () => {
  it('문장 종결 + 공백에서 줄바꿈한다', () => {
    expect(breakSentences('첫 문장이다. 둘째 문장이다.')).toBe('첫 문장이다.\n둘째 문장이다.')
    expect(breakSentences('물러서라! 아니면 후회한다.')).toBe('물러서라!\n아니면 후회한다.')
  })

  it('닫는 인용부호가 따라와도 그 뒤에서 분절한다', () => {
    expect(breakSentences('"처리한다!" 놈이 다가온다.')).toBe('"처리한다!"\n놈이 다가온다.')
  })

  it('인용 안 콜론·마침표 없는 인용구는 분절하지 않는다 (캡처 실례)', () => {
    const text = "판자에는 '함정 점검: 담당자 없음'이라는 낙서가 휘갈겨 있다. 발을 잘못 디디면 위험하다."
    expect(breakSentences(text)).toBe(
      "판자에는 '함정 점검: 담당자 없음'이라는 낙서가 휘갈겨 있다.\n발을 잘못 디디면 위험하다.",
    )
  })

  it('조각 앞뒤 공백은 보존한다 — 인라인 강조 span과의 이음새', () => {
    expect(breakSentences('판정 — 말빨 ')).toBe('판정 — 말빨 ')
    expect(breakSentences(' 뒤 조각')).toBe(' 뒤 조각')
  })

  it('기존 줄바꿈·숫자 소수점은 건드리지 않는다', () => {
    expect(breakSentences('한 문단.\n\n다음 문단.')).toBe('한 문단.\n\n다음 문단.')
    expect(breakSentences('배율은 1.5다. 확인했다.')).toBe('배율은 1.5다.\n확인했다.')
  })
})

describe('formatNarration — 독립 블록 정리', () => {
  it('긴 단일 문단이 문장 단위로 나뉜다 (캡처 실례)', () => {
    const text =
      '갱도 바닥이 갑자기 삐걱거리며 발밑 널빤지가 살짝 내려앉는다. 자세히 보니 수정 가루로 얇게 위장된 함정문이 통로 한복판을 가로막고 있다. 발을 잘못 디디면 아래로 무엇이 떨어질지 알 수 없는 상황이다.'
    expect(formatNarration(text).split('\n')).toHaveLength(3)
  })

  it('꼬리 개행·과잉 빈 줄을 정리한다 (캡처 폴백의 잉여 \\n\\n)', () => {
    expect(formatNarration('방향 감각을 잃고 만다.\n\n\n')).toBe('방향 감각을 잃고 만다.')
    expect(formatNarration('앞 문단.\n\n\n\n뒤 문단.')).toBe('앞 문단.\n\n뒤 문단.')
  })
})
