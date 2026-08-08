// @vitest-environment jsdom
// 발화 재생기 훅 컴포넌트 테스트 — 순수 기계 테스트(utterancePlayer.test)가 못 보는
// React 결합부를 검증한다: 렌더 중 파생 조정 수렴, StrictMode 이중 렌더 멱등,
// 연출 타이머 진행, dice prelude(주사위 결과 선반영 방지), 획득 동기화.
// jsdom은 이 파일에서만 쓴다 (환경 docblock) — 기본 테스트 환경은 node 유지.

import { StrictMode } from 'react'
import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { L, type LogEntry } from '@/core/log'
import { formatNarration } from '../narrationFormat'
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
  isBoss: () => false,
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

    act(() => result.current.onTypingDone('어둠이 짙게 깔려 있다.', result.current.panelSeq))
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

    act(() => result.current.onTypingDone(result.current.panelText, result.current.panelSeq))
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
    act(() => result.current.onTypingDone(result.current.panelText, result.current.panelSeq))
    expect(result.current.pendingGainItemIds).toEqual(['i-potion']) // ▼ 전 유지
    act(() => result.current.next())
    // 발사 시작 — 획득 연출(칩 팝)이 표시를 이어받는다
    expect(result.current.pendingGainItemIds).toEqual([])
    expect(result.current.fxEvent?.type).toBe('item-gain')
    act(() => vi.advanceTimersByTime(1100))
    expect(result.current.idle).toBe(true)
    expect(result.current.deliveredUpTo).toBe(gain.id)
  })

  // ── 교착 회귀 (실플레이 2026-08-08: 재방문 도착에서 진행 불가) ──
  // 완료 통지는 TypewriterText effect가 한 번 쏘는 edge다. 그 통지에 기대는 상태가
  // 있으면 통지가 어긋나는 순간 탈출구가 사라진다 — 두 방향으로 막는다
  it('즉시 표시 발화는 typing을 거치지 않는다 — 완료 통지 없이도 ▼로 진행된다', () => {
    const revisit = entry({ cue: { type: 'arrival' }, tokens: ['익숙한 갱도다.'] })
    const { result, rerender } = renderPlayer([])
    act(() => result.current.armInstantOnce(true)) // 재방문 이동 (컨테이너가 무장)
    rerender(baseInput([revisit]))

    // 타이핑 단계 자체가 없다 — 통지가 오지 않아도 ▼ 대기까지 도달한다
    expect(result.current.typing).toBe(false)
    expect(result.current.awaitingNext).toBe(true)
    expect(result.current.panelText).toBe('익숙한 갱도다.')
    expect(result.current.panelInstant).toBe(true)

    act(() => result.current.next())
    expect(result.current.idle).toBe(true)
    expect(result.current.deliveredUpTo).toBe(revisit.id)
  })

  it('타이핑 완료 통지가 typing 진입보다 먼저 와도 유실되지 않는다 (레벨 반영)', () => {
    // dice prelude 발화 — 연출이 끝나야 typing에 들어간다. 그 전에 도착한 통지를
    // 버리면(구 구현) 재통지 계기가 없어 사이클이 영구 정지했다
    const line = entry({
      kind: 'check-success',
      tokens: ['해제 성공 (', L.dice({ kind: 'trapDisarm', roll: 15, modifier: 0, total: 15, dc: 8, success: true }), ')'],
    })
    const { result, rerender } = renderPlayer([])
    rerender(baseInput([line]))

    expect(result.current.typing).toBe(false) // prelude 재생 중
    // 패널 표시는 포맷 결과로 비교된다 — 통지 텍스트도 같은 포맷을 거쳐야 한다
    const headText = formatNarration('해제 성공 (주사위 15, 말빨 보너스 +0, DC 8)')
    // 아직 typing이 아닌 시점의 통지 — 보관되어야 한다
    act(() => result.current.onTypingDone(headText, result.current.panelSeq))

    act(() => vi.advanceTimersByTime(3300)) // 굴림 연출(full) 종료 → typing 진입
    // 보관된 통지가 적용되어 ▼ 대기로 넘어간다 (두 번째 통지 없이)
    expect(result.current.awaitingNext).toBe(true)
    act(() => result.current.next())
    expect(result.current.idle).toBe(true)
    expect(result.current.deliveredUpTo).toBe(line.id)
  })

  it('같은 문구의 연속 도착 발화도 각각 사이클을 돈다 (panelSeq 재낭독 신호)', () => {
    // 도착 앰비언트는 스토어가 arrival cue와 함께 방출한다 (DISPLAY-SPEC 5절) —
    // 같은 문구라도 로그 라인이 다르면 각각 낭독되어야 한다
    const first = entry({ cue: { type: 'arrival' }, tokens: ['발소리만 낮게 울린다.'] })
    const second = entry({ cue: { type: 'arrival' }, tokens: ['발소리만 낮게 울린다.'] })
    const { result, rerender } = renderPlayer([first])
    const firstSeq = result.current.panelSeq
    act(() => result.current.onTypingDone('발소리만 낮게 울린다.', result.current.panelSeq))
    act(() => result.current.next())
    expect(result.current.idle).toBe(true)

    rerender(baseInput([first, second]))
    expect(result.current.typing).toBe(true)
    expect(result.current.panelSeq).not.toBe(firstSeq) // 같은 문구 — 새 발화 신호로 재낭독
    rerender(baseInput([first, second])) // 재렌더에도 사이클이 유지된다 (StrictMode 멱등)
    expect(result.current.typing).toBe(true)
  })

  it('경계 리셋은 묵은 완료 메모를 무효화한다 — 같은 저장 지점 연속 로드 (Codex P2 PR #61)', () => {
    // 리셋으로 cycleSeq가 0부터 다시 세므로, 이전 세션 마지막 완료 통지의 seq·텍스트가
    // 새 첫 발화와 재일치할 수 있다 — 같은 저장 지점을 연속 로드하면 도착 서술이 그대로라
    // 정확히 이 꼴이 된다. 묵은 메모가 적용되면 첫 타이핑이 통째로 건너뛰어진다
    // (즉시 표시는 재방문 도착 instant에만 허용 — DISPLAY-SPEC 3절)
    const text = '낡은 제단 위로 먼지가 내려앉는다.'
    const first = entry({ cue: { type: 'arrival' }, tokens: [text] })
    const { result, rerender } = renderPlayer([first])
    act(() => result.current.onTypingDone(text, result.current.panelSeq))
    act(() => result.current.next())
    expect(result.current.idle).toBe(true)

    // 같은 저장 지점 재로드 — fxCutoffId 경계가 갱신되고 같은 도착 서술이 새 id로 온다
    const second = entry({ cue: { type: 'arrival' }, tokens: [text] })
    rerender({ ...baseInput([second]), fxCutoffId: first.id })
    expect(result.current.typing).toBe(true) // 묵은 메모 적용 시 awaiting-next로 튄다
    expect(result.current.awaitingNext).toBe(false)

    // 새 통지로는 정상 진행 — 리셋이 사이클 자체를 깨뜨리지 않는다
    act(() => result.current.onTypingDone(text, result.current.panelSeq))
    expect(result.current.awaitingNext).toBe(true)
    act(() => result.current.next())
    expect(result.current.deliveredUpTo).toBe(second.id)
  })
})
