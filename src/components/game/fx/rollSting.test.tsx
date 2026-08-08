// @vitest-environment jsdom
// 굴림 스팅 SFX 시점 게이트 — 성공/실패 소리는 **스탬프가 찍히는 순간**에만 울린다.
// 회귀 대상(ali 리포트 2026-08-08): 스팅을 결과 서술 낭독에 걸어 두어 스탬프와 어긋났고,
// 굴림 시작에 걸면 반대로 애니메이션보다 결과가 먼저 샌다. 두 실패를 다 막는 테스트다.
// jsdom은 이 파일에서만 쓴다 (환경 docblock) — 기본 테스트 환경은 node 유지.

import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import DiceRollFx from './DiceRollFx'
import InitiativeRollFx from './InitiativeRollFx'
import type { FxEvent } from './fxEvents'

const playSfx = vi.fn()
vi.mock('../sfx/sfxPlayer', () => ({ playSfx: (...args: unknown[]) => playSfx(...args) }))
// 굴림 캔버스는 WebGL/2D 컨텍스트를 잡는다 — 시점 검증에 무관하므로 대역으로 세운다
vi.mock('./D20Canvas', () => ({ default: () => null }))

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

beforeEach(() => {
  vi.useFakeTimers()
  playSfx.mockClear()
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

/**
 * 타이머 진행 — **잘게 쪼개 진행한다**. 굴림 연출은 단계마다 다음 타이머 하나만 거는
 * 체인(rolling→settled→sum→stamp)이라, 한 번의 advance로 통째로 감으면 다음 타이머를
 * 거는 effect가 아직 flush되지 않아 체인이 첫 칸에서 멈춘다 (스탬프에 영영 도달 못 함)
 */
const tick = (ms: number) => {
  for (let t = 0; t < ms; t += 100) act(() => void vi.advanceTimersByTime(100))
}

const dice = (over: Partial<Extract<FxEvent, { type: 'dice-roll' }>> = {}) =>
  ({
    type: 'dice-roll' as const,
    label: '말빨',
    roll: 17,
    modifier: 0,
    dc: 12,
    success: true,
    variant: 'full' as const,
    roller: 'player' as const,
    ...over,
  })

describe('굴림 스팅 SFX', () => {
  it('판정 굴림 — 구르는 동안은 무음, 스탬프 순간에 성공 스팅 1회', () => {
    render(<DiceRollFx event={dice()} />)
    // 굴림·눈금 확정 구간 — 결과가 소리로 새면 안 된다 (선반영 금지)
    tick(1000)
    expect(playSfx).not.toHaveBeenCalled()

    // 안착 폴백(spin+900) → sum → stamp까지 소화
    tick(2200)
    expect(playSfx).toHaveBeenCalledTimes(1)
    expect(playSfx).toHaveBeenCalledWith('check-success')
  })

  it('판정 굴림 실패는 실패 스팅', () => {
    render(<DiceRollFx event={dice({ roll: 3, success: false, label: '해제' })} />)
    tick(3200)
    expect(playSfx).toHaveBeenCalledTimes(1)
    expect(playSfx).toHaveBeenCalledWith('check-fail')
  })

  it('몬스터 굴림은 톤이 뒤집힌다 — 상대의 명중이 내 입장에선 악재 (ali 리포트)', () => {
    const { unmount } = render(
      <DiceRollFx event={dice({ label: '상대의 공격', roller: 'monster', success: true, variant: 'quick' })} />,
    )
    tick(2100)
    expect(playSfx).toHaveBeenCalledWith('check-fail') // 몬스터 명중 = 부정 톤
    unmount()
    playSfx.mockClear()

    render(<DiceRollFx event={dice({ label: '상대의 공격', roller: 'monster', success: false, variant: 'quick' })} />)
    tick(2100)
    expect(playSfx).toHaveBeenCalledWith('check-success') // 몬스터 빗나감 = 긍정 톤
  })

  it('주도권 굴림 — 획득이면 성공 톤, 뺏기면 실패 톤 (스탬프 색 규칙과 일치)', () => {
    const { unmount } = render(
      <InitiativeRollFx event={{ type: 'initiative-roll', playerRoll: 14, monsterRoll: 9, first: 'player' }} />,
    )
    tick(2200)
    expect(playSfx).toHaveBeenCalledWith('check-success')
    unmount()
    playSfx.mockClear()

    render(<InitiativeRollFx event={{ type: 'initiative-roll', playerRoll: 5, monsterRoll: 18, first: 'monster' }} />)
    tick(2200)
    expect(playSfx).toHaveBeenCalledWith('check-fail')
  })
})
