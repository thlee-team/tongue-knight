// @vitest-environment jsdom
// 프롤로그 = 시작 생성 대기 화면 게이트 (ali 결정 2026-08-08 — 로딩 화면 통합).
// 지키는 계약 셋: ① 도입부는 생성을 기다리지 않고 즉시 뜬다 ② 다 읽어도 세계가
// 준비되기 전에는 CTA가 없고 대기 스트립이 대신 선다 ③ 준비되면 CTA로 바뀐다.
// jsdom은 이 파일에서만 쓴다 (환경 docblock) — 기본 테스트 환경은 node 유지.

import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import PrologueScreen from './PrologueScreen'
import { PROLOGUE } from '@/gm/prologue'

vi.mock('../sfx/sfxPlayer', () => ({ playSfx: () => {} }))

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
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

/** 전 문단을 끝까지 타이핑·진행 — 타이핑 틱과 단계 전환이 섞이므로 잘게 돌린다 */
const readAll = () => {
  for (let round = 0; round < PROLOGUE.paragraphs.length; round++) {
    for (let t = 0; t < 4000; t += 200) act(() => void vi.advanceTimersByTime(200))
    const next = screen.queryByRole('button', { name: /다음/ })
    if (next) act(() => next.click())
  }
}

describe('프롤로그 화면 = 시작 생성 대기', () => {
  it('생성 전에도 고정 도입부가 즉시 보인다 (제목·의뢰 포함)', () => {
    render(<PrologueScreen prologue={PROLOGUE} worldReady={false} onStart={() => {}} />)
    expect(screen.getByText(PROLOGUE.title)).toBeTruthy()
    expect(screen.getByText(`의뢰: ${PROLOGUE.objective}`)).toBeTruthy()
  })

  it('다 읽어도 세계가 준비되기 전에는 CTA 없이 대기 스트립이 선다', () => {
    render(<PrologueScreen prologue={PROLOGUE} worldReady={false} onStart={() => {}} />)
    readAll()
    // 준비 전 CTA 노출 금지 — 눌러도 안 되는 버튼을 내놓지 않는다 (ali 결정)
    expect(screen.queryByRole('button', { name: /갱도에 들어선다/ })).toBeNull()
    expect(screen.getByRole('status').textContent).toContain('초 경과')
  })

  it('세계가 준비되면 대기 스트립이 CTA로 바뀐다', () => {
    const onStart = vi.fn()
    const { rerender } = render(<PrologueScreen prologue={PROLOGUE} worldReady={false} onStart={onStart} />)
    readAll()
    rerender(<PrologueScreen prologue={PROLOGUE} worldReady onStart={onStart} />)

    const cta = screen.getByRole('button', { name: /갱도에 들어선다/ })
    act(() => cta.click())
    expect(onStart).toHaveBeenCalledTimes(1)
  })
})
