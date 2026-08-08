// @vitest-environment jsdom
// 발화 재생기 훅 시퀀스 테스트 — 전투 조우(주도권 몬스터)→몬스터 턴→도망(dice prelude)
// →다음 노드 앰비언트까지 한 흐름. 실플레이 리포트 회귀 스위트 (2026-08-07)
import { StrictMode } from 'react'
import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { L, type LogEntry } from '@/core/log'
import { useUtterancePlayer, type UtterancePlayerInput } from '@/components/game/narration/useUtterancePlayer'

beforeAll(() => {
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
beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

let nextId = 1
const entry = (o: Partial<LogEntry>): LogEntry => ({ id: nextId++, channel: 'player', kind: 'narration', tokens: ['서술'], ...o })
const monster = { id: 'm1', persona: { name: '뭉투리' } } as Parameters<typeof L.monster>[0]

const input = (log: LogEntry[], over: Partial<UtterancePlayerInput> = {}): UtterancePlayerInput => ({
  log, fxCutoffId: 0, bossName: '보스', monsterName: () => '뭉투리', isBoss: () => false, endingActive: false, ...over,
})

describe('재현 — 몬스터 턴 우물쭈물 후 패널 후퇴', () => {
  it('우물쭈물 전달 후 패널은 우물쭈물을 유지해야 한다', () => {
    const intro = entry({ kind: 'narration', tokens: ['저장고 안쪽에서 쇳소리가 울린다. 녀석이 다가온다.'] })
    const start = entry({ kind: 'event', cue: { type: 'encounter-start', monsterId: 'm1' }, tokens: ['전투 개시! ', L.monster(monster), ' — 주도권: 몬스터 (', L.roll(6), ' vs ', L.roll(16), ')'] })
    const dev = entry({ channel: 'dev', kind: 'event', tokens: ['몬스터 성격 수치'] })

    const { result, rerender } = renderHook((p: UtterancePlayerInput) => useUtterancePlayer(p), {
      initialProps: input([]),
      wrapper: StrictMode,
    })
    // 이동 배치 도착 — 전투 개시 cue가 경고·팝인을 만든다 (DISPLAY-SPEC 5절)
    rerender(input([intro, start, dev]))
    const log1 = [intro, start, dev]

    // 인트로 사이클
    expect(result.current.typing).toBe(true)
    act(() => result.current.onTypingDone(result.current.panelText, result.current.panelSeq))
    expect(result.current.awaitingNext).toBe(true)
    act(() => result.current.next())
    // 전투 개시 — dice prelude: 경고→팝인→주도권 재생
    expect(result.current.fxEvent?.type).toBe('encounter-alert')
    act(() => vi.advanceTimersByTime(1000))
    expect(result.current.fxEvent?.type).toBe('encounter-start')
    act(() => vi.advanceTimersByTime(900))
    expect(result.current.fxEvent?.type).toBe('initiative-roll')
    act(() => vi.advanceTimersByTime(2300))
    // prelude 끝 — 타이핑
    expect(result.current.typing).toBe(true)
    expect(result.current.panelText).toContain('전투 개시!')
    act(() => result.current.onTypingDone(result.current.panelText, result.current.panelSeq))
    act(() => result.current.next())
    expect(result.current.idle).toBe(true)
    expect(result.current.deliveredUpTo).toBe(dev.id)

    // 몬스터 턴 — 우물쭈물 라인 방출
    const idle1 = entry({ kind: 'event', tokens: [L.monster(monster), '가 우물쭈물하며 딴청을 피운다.'] })
    rerender(input([...log1, idle1]))
    expect(result.current.typing).toBe(true)
    expect(result.current.panelText).toContain('우물쭈물')
    act(() => result.current.onTypingDone(result.current.panelText, result.current.panelSeq))
    act(() => result.current.next())
    expect(result.current.idle).toBe(true)
    expect(result.current.deliveredUpTo).toBe(idle1.id)
    // 핵심 검증 — 패널은 마지막 발화(우물쭈물)를 유지해야 한다
    expect(result.current.panelText).toContain('우물쭈물')

    // ── 도망 성공 (dice prelude) — 전달·패널 유지·후속 이동 앰비언트까지 (스크린샷 재현) ──
    const flee = entry({
      kind: 'check-success',
      tokens: ['도망 성공 (', L.dice({ kind: 'flee', roll: 13, modifier: 0, total: 13, dc: 10, success: true }), ') — 전투에서 벗어났다.'],
    })
    // 도망으로 전투 해소 — encounterKey null (인카운터 추적 갱신 경로 포함)
    rerender(input([...log1, idle1, flee]))
    // prelude: 도망 굴림 (full 3200ms)
    expect(result.current.fxEvent?.type).toBe('dice-roll')
    act(() => vi.advanceTimersByTime(3300))
    expect(result.current.typing).toBe(true)
    expect(result.current.panelText).toContain('도망 성공')
    act(() => result.current.onTypingDone(result.current.panelText, result.current.panelSeq))
    act(() => result.current.next())
    expect(result.current.idle).toBe(true)
    expect(result.current.deliveredUpTo).toBe(flee.id) // ← 기록이 여기서 멈춘다는 리포트

    // 다음 노드 이동 — 도착 앰비언트(arrival cue)가 새 발화로 재생되어야 한다.
    // 스토어가 방출하므로 UI 합성 경로는 없다 (DISPLAY-SPEC 5절 확정)
    const arrival = entry({ cue: { type: 'arrival' }, tokens: ['발소리만 낮게 울린다.'] })
    rerender(input([...log1, idle1, flee, arrival]))
    expect(result.current.typing).toBe(true)
    expect(result.current.panelText).toBe('발소리만 낮게 울린다.')
  })
})
