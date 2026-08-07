// @vitest-environment jsdom
// 발화 재생기 훅 컴포넌트 테스트 — 순수 기계 테스트(utterancePlayer.test)가 못 보는
// React 결합부를 검증한다: 렌더 중 파생 조정 수렴, StrictMode 이중 렌더 멱등,
// 연출 타이머 진행, dice prelude(주사위 결과 선반영 방지), 획득 동기화.
// jsdom은 이 파일에서만 쓴다 (환경 docblock) — 기본 테스트 환경은 node 유지.

import { StrictMode } from 'react'
import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { L, type LogEntry } from '@/core/log'
import { useUtterancePlayer, type UtterancePlayerInput } from './useUtterancePlayer'

beforeAll(() => {
  // jsdom에는 matchMedia가 없다 — framer useReducedMotion 폴리필 (모션 축소 아님)
  window.matchMedia ??= ((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  })) as typeof window.matchMedia
})

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

let nextId = 1
const entry = (overrides: Partial<LogEntry>): LogEntry => ({
  id: nextId++,
  channel: 'player',
  kind: 'narration',
  tokens: ['서술'],
  ...overrides,
})

const baseInput = (log: LogEntry[]): UtterancePlayerInput => ({
  log,
  fxCutoffId: 0,
  bossName: '보스',
  monsterName: () => '뭉투리',
  endingActive: false,
})

/** StrictMode로 감싼 renderHook — 이중 렌더 멱등이 실제 dev 환경 그대로 검증된다 */
const renderPlayer = (log: LogEntry[]) =>
  renderHook((props: UtterancePlayerInput) => useUtterancePlayer(props), {
    initialProps: baseInput(log),
    wrapper: StrictMode,
  })

describe('useUtterancePlayer — React 결합부', () => {
  it('서술 발화 사이클: 타이핑 → ▼ → 발사 → 기록 공개 (연출 없는 줄은 즉시 전달)', () => {
    const line = entry({ tokens: ['어둠이 짙게 깔려 있다.'] })
    const { result, rerender } = renderPlayer([])
    rerender(baseInput([line]))

    expect(result.current.typing).toBe(true)
    expect(result.current.panelText).toBe('어둠이 짙게 깔려 있다.')
    expect(result.current.idle).toBe(false)

    act(() => result.current.onTypingDone('어둠이 짙게 깔려 있다.'))
    expect(result.current.awaitingNext).toBe(true)
    expect(result.current.deliveredUpTo).toBe(0) // ▼ 전에는 기록 미공개

    act(() => result.current.next())
    expect(result.current.idle).toBe(true) // 연출 없음 — 발사 즉시 전달
    expect(result.current.deliveredUpTo).toBe(line.id)
  })

  it('판정 결과 라인은 굴림 연출이 낭독보다 먼저 온다 — dice prelude (선반영 방지)', () => {
    const attack = entry({
      kind: 'check-success',
      tokens: [
        '플레이어의 공격 (',
        L.attackRoll({ roll: 15, modifier: 3, total: 18, defense: 12, hit: true }),
        ') — ',
        L.damage(4, 'monster'),
      ],
    })
    const { result, rerender } = renderPlayer([])
    rerender(baseInput([attack]))

    // 낭독 전 — 주사위 연출이 먼저 재생 중이고 패널은 직전 표시를 유지한다
    expect(result.current.typing).toBe(false)
    expect(result.current.fxEvent?.type).toBe('dice-roll')
    expect(result.current.panelText).toBe('')

    // 굴림(quick 2100ms) → 피격(600ms) 연출 소화 후 타이핑 시작
    act(() => vi.advanceTimersByTime(2200))
    expect(result.current.fxEvent?.type).toBe('monster-hit')
    act(() => vi.advanceTimersByTime(700))
    expect(result.current.typing).toBe(true)
    expect(result.current.panelText).toContain('플레이어의 공격')

    act(() => result.current.onTypingDone(result.current.panelText))
    act(() => result.current.next())
    expect(result.current.idle).toBe(true)
    expect(result.current.deliveredUpTo).toBe(attack.id)
  })

  it('획득 라인은 발사 전까지 인벤토리 동기화 목록에 남는다 (선반영 방지)', () => {
    const gain = entry({
      kind: 'event',
      cue: { type: 'item-gain' },
      tokens: ['획득: ', { text: '회복 물약', tag: 'item' as const, ref: 'i-potion' }],
    })
    const { result, rerender } = renderPlayer([])
    rerender(baseInput([gain]))

    expect(result.current.pendingGainItemIds).toEqual(['i-potion'])
    act(() => result.current.onTypingDone(result.current.panelText))
    expect(result.current.pendingGainItemIds).toEqual(['i-potion']) // ▼ 전 유지
    act(() => result.current.next())
    // 발사 시작 — 획득 연출(칩 팝)이 표시를 이어받는다
    expect(result.current.pendingGainItemIds).toEqual([])
    expect(result.current.fxEvent?.type).toBe('item-gain')
    act(() => vi.advanceTimersByTime(1100))
    expect(result.current.idle).toBe(true)
    expect(result.current.deliveredUpTo).toBe(gain.id)
  })

  it('같은 문구의 연속 도착 발화도 각각 사이클을 돈다 (panelSeq 재낭독 신호)', () => {
    // 도착 앰비언트는 스토어가 arrival cue와 함께 방출한다 (DISPLAY-SPEC 5절) —
    // 같은 문구라도 로그 라인이 다르면 각각 낭독되어야 한다
    const first = entry({ cue: { type: 'arrival' }, tokens: ['발소리만 낮게 울린다.'] })
    const second = entry({ cue: { type: 'arrival' }, tokens: ['발소리만 낮게 울린다.'] })
    const { result, rerender } = renderPlayer([first])
    const firstSeq = result.current.panelSeq
    act(() => result.current.onTypingDone('발소리만 낮게 울린다.'))
    act(() => result.current.next())
    expect(result.current.idle).toBe(true)

    rerender(baseInput([first, second]))
    expect(result.current.typing).toBe(true)
    expect(result.current.panelSeq).not.toBe(firstSeq) // 같은 문구 — 새 발화 신호로 재낭독
    rerender(baseInput([first, second])) // 재렌더에도 사이클이 유지된다 (StrictMode 멱등)
    expect(result.current.typing).toBe(true)
  })
})
