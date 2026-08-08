// @vitest-environment jsdom
// 모달 포커스 트랩 훅 — 초기 포커스·Tab 순환·언마운트 복원 (STATE 마이너).
// jsdom은 이 파일에서만 쓴다 (환경 docblock) — 기본 테스트 환경은 node 유지.

import { StrictMode, useRef } from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { useFocusTrap } from './useFocusTrap'

afterEach(cleanup) // vitest globals 비활성 — testing-library 자동 정리가 등록되지 않는다

function Modal() {
  const ref = useRef<HTMLDivElement>(null)
  useFocusTrap(ref)
  return (
    <div ref={ref} role="dialog">
      <button type="button">첫째</button>
      <button type="button">둘째</button>
    </div>
  )
}

/** 트리거 버튼 + 토글 모달 — 실사용(오버레이 열기 버튼) 구도 재현 */
function Harness({ open }: { open: boolean }) {
  return (
    <StrictMode>
      <button type="button">트리거</button>
      {open && <Modal />}
    </StrictMode>
  )
}

describe('useFocusTrap', () => {
  it('마운트 시 첫 포커서블로 포커스가 옮겨진다', () => {
    render(<Harness open />)
    expect(document.activeElement).toBe(screen.getByRole('button', { name: '첫째' }))
  })

  it('Tab이 컨테이너 안에서 순환한다 — 끝→처음, Shift+Tab 처음→끝', () => {
    render(<Harness open />)
    const first = screen.getByRole('button', { name: '첫째' })
    const last = screen.getByRole('button', { name: '둘째' })

    last.focus()
    fireEvent.keyDown(last, { key: 'Tab' })
    expect(document.activeElement).toBe(first)

    fireEvent.keyDown(first, { key: 'Tab', shiftKey: true })
    expect(document.activeElement).toBe(last)
  })

  it('포커스가 밖으로 샜어도 Tab이 안으로 되돌린다', () => {
    render(<Harness open />)
    const outside = screen.getByRole('button', { name: '트리거' })
    outside.focus()
    fireEvent.keyDown(outside, { key: 'Tab' })
    expect(document.activeElement).toBe(screen.getByRole('button', { name: '첫째' }))
  })

  it('언마운트 시 이전 포커스가 복원된다', () => {
    const { rerender } = render(<Harness open={false} />)
    const trigger = screen.getByRole('button', { name: '트리거' })
    trigger.focus()

    rerender(<Harness open />)
    expect(document.activeElement).toBe(screen.getByRole('button', { name: '첫째' }))

    rerender(<Harness open={false} />)
    expect(document.activeElement).toBe(trigger)
  })
})
