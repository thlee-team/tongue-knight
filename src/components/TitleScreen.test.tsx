// @vitest-environment jsdom
// 타이틀 첫 입력 게이트 — 로고만 보여주고 클릭으로 메뉴를 연다 (ali 결정 2026-08-08).
// 이 게이트는 연출이자 **자동재생 정책이 요구하는 유저 제스처 확보 장치**다: 메뉴 버튼은
// 전부 화면을 떠나는 동작이라, 게이트가 없으면 타이틀 곡이 타이틀을 떠나는 순간 시작된다.
// 그래서 "한 번의 입력이 게이트와 시작을 함께 처리하지 않는 것"이 핵심 계약이다.

import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import TitleScreen from './TitleScreen'

vi.mock('@/components/game/sfx/sfxPlayer', () => ({ playSfx: () => {} }))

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

afterEach(cleanup)

const setup = () => {
  const onStart = vi.fn()
  const onResume = vi.fn()
  render(<TitleScreen onStart={onStart} canResume onResume={onResume} />)
  return { onStart, onResume }
}

describe('타이틀 첫 입력 게이트', () => {
  it('처음에는 메뉴 없이 안내만 보인다', () => {
    setup()
    expect(screen.getByText(/클릭하여 계속/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: /모험 시작/ })).toBeNull()
    expect(screen.queryByRole('button', { name: /이어하기/ })).toBeNull()
  })

  it('화면 아무 곳이나 클릭하면 메뉴가 열린다 (버튼을 찾게 하지 않는다)', () => {
    setup()
    fireEvent.click(screen.getByText(/클릭하여 계속/))
    expect(screen.getByRole('button', { name: /모험 시작/ })).toBeTruthy()
    expect(screen.queryByText(/클릭하여 계속/)).toBeNull()
  })

  it('Enter 한 번은 메뉴만 연다 — 게이트와 시작을 함께 처리하지 않는다', () => {
    const { onStart } = setup()
    fireEvent.keyDown(window, { key: 'Enter' })
    expect(screen.getByRole('button', { name: /모험 시작/ })).toBeTruthy()
    // 여기서 onStart까지 불리면 타이틀 곡이 또 안 들린다 (게이트의 존재 이유가 사라진다)
    expect(onStart).not.toHaveBeenCalled()
  })

  it('메뉴가 열린 뒤의 Enter는 모험을 시작한다', () => {
    const { onStart } = setup()
    fireEvent.keyDown(window, { key: 'Enter' })
    fireEvent.keyDown(window, { key: 'Enter' })
    expect(onStart).toHaveBeenCalledTimes(1)
  })
})

describe('타이틀 소리 토글', () => {
  it('게이트 단계에도 있다 — MenuBar는 게임 화면 전용이라 여기가 유일한 끄는 수단이다', () => {
    setup()
    expect(screen.getByRole('button', { name: /소리 (끄기|켜기)/ })).toBeTruthy()
  })

  it('토글을 눌러도 게이트가 열리지 않는다 — 소리만 끄려던 클릭이 메뉴로 새면 오조작', () => {
    setup()
    fireEvent.click(screen.getByRole('button', { name: /소리 끄기/ }))
    expect(screen.getByRole('button', { name: /소리 켜기/ })).toBeTruthy() // 상태는 바뀌고
    expect(screen.queryByRole('button', { name: /모험 시작/ })).toBeNull() // 메뉴는 그대로 닫힘
    fireEvent.click(screen.getByRole('button', { name: /소리 켜기/ })) // 원복 (다음 테스트 오염 방지)
  })
})
