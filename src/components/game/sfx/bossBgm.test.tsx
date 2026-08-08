// @vitest-environment jsdom
// 보스 BGM 진입 근거 게이트 (Codex 리뷰 P1 PR #65).
//
// 보스곡은 **등장 연출(boss-intro)이 뜬 순간** 갈린다 — 도착 즉시 서는 스토어의 전투
// 세션을 근거로 쓰면 음악이 등장을 앞질러 보스를 누설한다. 그런데 연출만 근거로 삼으면
// 반대편 구멍이 생긴다: 보스전 도중 저장한 판을 이어하면 전투 세션은 살아나지만 복원
// 로그가 전부 FX 경계 이전이라 boss-intro가 재생되지 않고(resumeGame의 fxCutoffId),
// 전투가 살아 있어 재발동도 건너뛴다 — 그 보스전 내내 탐사곡이 흐른다.
// 그래서 초기값은 복원된 전투에서, 이후 전환은 연출에서 온다. 이 테스트가 양쪽을 잠근다.

import { StrictMode } from 'react'
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import GameScreenContainer from '../GameScreenContainer'
import { useGameStore } from '@/store/gameStore'

const playBgm = vi.fn()
vi.mock('./bgmPlayer', () => ({ playBgm: (t: unknown) => playBgm(t) }))
vi.mock('./sfxPlayer', () => ({
  playSfx: () => {},
  playFxSfx: () => {},
  installSfxUnlock: () => {},
}))

beforeAll(() => {
  window.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver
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
  window.localStorage.clear()
  playBgm.mockClear()
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

const mount = () =>
  render(
    <StrictMode>
      <GameScreenContainer onBackToTitle={() => {}} onEndingFxDone={() => {}} />
    </StrictMode>,
  )

describe('보스 BGM 진입 근거', () => {
  it('일반 탐사에서는 탐사곡으로 시작한다 — 보스 등장 전에 앞지르지 않는다', async () => {
    await act(async () => {
      await useGameStore.getState().newGame(42)
    })
    mount()
    expect(playBgm).toHaveBeenCalledWith('explore')
    expect(playBgm).not.toHaveBeenCalledWith('boss')
  })

  it('보스전 도중 이어하기로 복원되면 보스곡으로 시작한다 (연출이 재생되지 않는 경로)', async () => {
    await act(async () => {
      await useGameStore.getState().newGame(42)
    })
    // 보스전 진행 중 상태를 직접 세운다 — resumeGame이 복원해 놓는 모습(전투 세션은
    // 살아 있고 boss-intro 로그는 이미 FX 경계 이전)과 같은 형태다
    const game = useGameStore.getState().game!
    act(() => {
      useGameStore.setState({
        combat: { nodeId: 'boss-node', monsterId: game.boss.monsterId, turn: 'player', ap: 2, status: 'ongoing' },
      })
    })
    mount()
    expect(playBgm).toHaveBeenCalledWith('boss')
    expect(playBgm).not.toHaveBeenCalledWith('explore')
  })
})
