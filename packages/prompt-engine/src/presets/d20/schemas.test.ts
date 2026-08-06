// narration에 박힌 effect JSON 회수 게이트 (Codex 리뷰 P1 PR #44).
//
// 실캡처에서 확인된 오염 두 형태를 그대로 재현해 잠근다:
//   "…쏠린다.\n[[EFFECTS]][{"type":"stats",…}]"   ← 자작 마커
//   "…퍼진다.\n{"type":"stats",…}"                ← 생 JSON 한 줄
// 정제 없이는 원시 JSON이 화면 서술로 나가고 의도한 정산은 사라진다.

import { describe, expect, it } from 'vitest'
import { extractEmbeddedEffects, normalizeAdjudication } from './schemas'

describe('extractEmbeddedEffects — 서술 속 effect JSON 회수', () => {
  it('[[EFFECTS]] 마커 줄을 정산으로 옮긴다 (실캡처 형태 1)', () => {
    const { text, effects } = extractEmbeddedEffects(
      '발밑이 순간 꺼져 내린다.\n몸이 휘청하며 아래로 쏠린다.\n[[EFFECTS]][{"type":"stats","changes":{"hp":-3}}]',
    )
    expect(text).toBe('발밑이 순간 꺼져 내린다.\n몸이 휘청하며 아래로 쏠린다.')
    expect(effects).toEqual([{ type: 'stats', changes: { hp: -3 } }])
  })

  it('마커 없는 생 JSON 줄도 회수한다 (실캡처 형태 2)', () => {
    const { text, effects } = extractEmbeddedEffects(
      '지지대가 무너지며 돌조각이 쏟아진다.\n{"type":"stats","changes":{"hp":-4}}',
    )
    expect(text).toBe('지지대가 무너지며 돌조각이 쏟아진다.')
    expect(effects).toEqual([{ type: 'stats', changes: { hp: -4 } }])
  })

  it('effect 형태가 아닌 JSON·중괄호 산문은 서술로 유지한다', () => {
    const input = '장부에 {오늘 할당량}이라 적혀 있다.\n{"note":"type 키가 없다"}'
    const { text, effects } = extractEmbeddedEffects(input)
    expect(effects).toEqual([])
    expect(text).toBe(input)
  })

  it('깨끗한 서술은 그대로 통과한다', () => {
    const input = '곡괭이를 쥐고\n벽 틈에 날을 박는다.'
    expect(extractEmbeddedEffects(input)).toEqual({ text: input, effects: [] })
  })
})

describe('normalizeAdjudication — 갈래 서술의 오염 회수', () => {
  it('갈래 narration의 effect JSON이 그 갈래 effects로 옮겨진다', () => {
    const value = normalizeAdjudication({
      verdict: 'approve',
      narration: '상황 서술.',
      outcomes: {
        success: { narration: '무사히 지나간다.' },
        failure: { narration: '발밑이 꺼진다.\n[[EFFECTS]][{"type":"stats","changes":{"hp":-3}}]' },
      },
    }) as { outcomes: { success: { narration: string }; failure: { narration: string; effects?: unknown[] } } }
    expect(value.outcomes.failure.narration).toBe('발밑이 꺼진다.')
    expect(value.outcomes.failure.effects).toEqual([{ type: 'stats', changes: { hp: -3 } }])
    expect(value.outcomes.success).toEqual({ narration: '무사히 지나간다.' })
  })

  it('기존 갈래 effects 뒤에 덧붙는다 — 회수가 정산을 덮어쓰지 않는다', () => {
    const value = normalizeAdjudication({
      verdict: 'approve',
      narration: '상황 서술.',
      outcomes: {
        success: {
          narration: '문이 열린다.\n{"type":"stats","changes":{"hp":-1}}',
          effects: ['{"type":"flags","set":[{"key":"문-열림","value":true}]}'],
        },
        failure: { narration: '문이 닫힌다.' },
      },
    }) as { outcomes: { success: { effects: { type: string }[] } } }
    expect(value.outcomes.success.effects.map((e) => e.type)).toEqual(['flags', 'stats'])
  })
})
