import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { motion } from 'framer-motion'
import { setAccessCode, verifyAccessCode, type AccessCodeCheck } from '@/gm/relayAuth'
import { useFocusTrap } from '@/lib/useFocusTrap'

// 접근 코드 입력 — 링크의 `?k=`가 잘렸을 때의 안전망.
//
// 정상 경로는 제출 문서의 링크다. 이 화면은 그 링크에서 쿼리가 유실됐을 때(문서 복사 중
// 줄바꿈, 메신저의 URL 자르기) 심사자가 스스로 복구할 수 있게 하는 것이 유일한 목적이다.
//
// 입력값은 **저장 전에 중계로 확인한다** — 틀린 코드를 저장하면 화면은 통과한 듯 보이는데
// 실제로는 매 호출이 폴백으로 내려가고, 그 상태는 체험 모드와 구별되지 않는다.

interface AccessCodeDialogProps {
  relayUrl: string
  onClose: () => void
}

const MESSAGE: Record<Exclude<AccessCodeCheck, 'ok'>, string> = {
  invalid: '코드가 맞지 않습니다. 제출 문서의 링크를 다시 확인하세요.',
  limit: '오늘 쓸 수 있는 양을 모두 썼습니다. 내일 다시 시도하세요.',
  unreachable: '중계에 연결하지 못했습니다. 네트워크를 확인하세요.',
}

export default function AccessCodeDialog({ relayUrl, onClose }: AccessCodeDialogProps) {
  const [code, setCode] = useState('')
  const [checking, setChecking] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const formRef = useRef<HTMLFormElement>(null)
  // Tab 순환·닫은 뒤 포커스 복원 — 초기 포커스는 아래 effect의 입력 포커스가 겸한다
  useFocusTrap(formRef)

  useEffect(() => {
    inputRef.current?.focus()
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (checking || !code.trim()) return
    setChecking(true)
    setError(null)

    const result = await verifyAccessCode(code, relayUrl)
    if (result !== 'ok') {
      setError(MESSAGE[result])
      setChecking(false)
      return
    }

    // 스토어는 모듈 평가 시점에 mock/LLM을 고르므로(gameStore → createGmClient) 이미
    // 만들어진 클라이언트를 바꿀 수 없다. 타이틀 화면이라 잃을 상태가 없으니 다시 띄운다 —
    // 프록시로 교체 가능하게 만드는 것보다 실패 경로가 훨씬 적다
    setAccessCode(code)
    window.location.reload()
  }

  // body로 뺀다 — 호출부(타이틀 화면)가 framer-motion의 transform 안에 있고, transform은
  // 스태킹 컨텍스트이자 fixed의 컨테이닝 블록이라 z-index가 그 안에 갇힌다. 실제로 배경이
  // 불투명한데도 타이틀 버튼이 위로 비쳐 보였다
  return createPortal(
    <div className="code-gate-scrim" role="presentation" onMouseDown={onClose}>
      <motion.form
        ref={formRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="code-gate-title"
        className="code-gate"
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.18 }}
        onMouseDown={(e) => e.stopPropagation()}
        // TitleScreen이 window에 건 Enter 핸들러가 버튼만 제외하므로, 막지 않으면 코드
        // 제출용 Enter가 그대로 "모험 시작"까지 실행한다 — 검증이 끝나기도 전에 mock
        // 모험으로 넘어가고 이 모달은 언마운트된다 (Codex 리뷰 P1)
        onKeyDown={(e) => e.stopPropagation()}
        onSubmit={submit}
      >
        <h2 id="code-gate-title" className="code-gate-title">
          접근 코드
        </h2>
        <p className="code-gate-help">
          제출 문서의 링크로 들어오면 코드가 자동으로 적용됩니다. 링크가 잘렸다면 코드를 직접 입력하세요.
        </p>

        <input
          ref={inputRef}
          type="text"
          className="code-gate-input"
          value={code}
          onChange={(e) => {
            setCode(e.target.value)
            setError(null)
          }}
          placeholder="코드를 붙여넣으세요"
          autoComplete="off"
          spellCheck={false}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? 'code-gate-error' : undefined}
          disabled={checking}
        />

        {/* 오류 자리는 항상 차지한다 — 나타날 때 버튼이 밀려 내려가면 오조작이 난다 */}
        <p id="code-gate-error" className="code-gate-error" role="status">
          {error ?? ' '}
        </p>

        <div className="code-gate-actions">
          <button type="button" className="btn-pixel btn-pixel-sm btn-pixel-ghost" onClick={onClose}>
            닫기<span className="key-hint">Esc</span>
          </button>
          <button type="submit" className="btn-pixel btn-pixel-sm btn-pixel-primary" disabled={checking || !code.trim()}>
            {checking ? '확인하는 중…' : '확인'}
          </button>
        </div>
      </motion.form>
    </div>,
    document.body,
  )
}
