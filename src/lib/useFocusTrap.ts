// 모달 포커스 트랩 — 열림 동안 Tab을 컨테이너 안에서 순환시키고, 닫히면 원래 자리로
// 되돌린다 (STATE 마이너). 오버레이는 포인터(백드롭)·단축키(anyModalOpen)는 막는데
// Tab은 뒤 화면으로 그대로 빠져나가 Tab+Enter로 가려진 UI가 조작됐다.
// 라이브러리(Radix 등) 도입은 사전 승인 대상이라 자체 구현 — 대상 모달이 작고 정적이다.

import { useEffect } from 'react'

/** 포커스 이동 대상 판정 — 대상 모달이 쓰는 요소 종류만 (visibility 검사는 jsdom 미지원이라 생략) */
const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

/**
 * ref 컨테이너를 모달 포커스 범위로 만든다. 마운트 시 첫 포커서블로 포커스를 옮기고
 * (컨테이너 자체가 tabIndex=-1이면 컨테이너로), Tab/Shift+Tab을 안에서 순환시키며,
 * 언마운트 시 이전 포커스를 복원한다. 리스너는 document **캡처 단계** — 포커스가 이미
 * 밖으로 샌 경우의 Tab도 받아야 하고(컨테이너 리스너에는 안 온다), React 합성 핸들러의
 * stopPropagation(AccessCodeDialog)에도 막히지 않는다
 */
export function useFocusTrap<T extends HTMLElement>(ref: React.RefObject<T | null>): void {
  useEffect(() => {
    const container = ref.current
    if (!container) return
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null

    const focusables = () => Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE))
    const initial = focusables()[0] ?? (container.tabIndex === -1 ? container : null)
    initial?.focus()

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Tab') return
      const els = focusables()
      if (els.length === 0) {
        e.preventDefault() // 이동할 곳이 없다 — 뒤 화면으로 새는 것만 막는다
        return
      }
      const active = document.activeElement
      const edge = e.shiftKey ? els[0] : els[els.length - 1]
      const wrapTo = e.shiftKey ? els[els.length - 1] : els[0]
      // 경계에서의 Tab, 또는 포커스가 이미 밖에 있는 경우(마우스 클릭 등) — 안으로 순환
      if (active === edge || !(active instanceof Node) || !container.contains(active)) {
        e.preventDefault()
        wrapTo.focus()
      }
    }
    document.addEventListener('keydown', onKeyDown, true)
    return () => {
      document.removeEventListener('keydown', onKeyDown, true)
      // 트리거가 사라졌으면(화면 전환 등) 그대로 둔다 — body 포커스 강제보다 낫다
      if (previous?.isConnected) previous.focus()
    }
  }, [ref])
}
