import { useEffect, useRef, useState } from 'react'
import { Dices, Send } from 'lucide-react'
import type { FreeActionVM } from './viewModel'

interface FreeActionPanelProps {
  freeAction: FreeActionVM
  /** reject 리액션 — 입력창 테두리 강조 + 포커스 복귀로 재시도 유도 (ART.md) */
  rejectPulse?: boolean
  /** 외부 프리셋 채움 — seq가 바뀔 때마다 입력창을 text로 교체 (DEV GM 지시 레시피) */
  preset?: { text: string; seq: number } | null
  onSubmit: (text: string) => void
  /** 승인된 제안의 굴림 확정 (RULES.md 3절 주사위 대기 — awaitingDice일 때만 노출) */
  onRollDice: () => void
}

// 하단 중앙 — 자유행동 입력 (설득의 유일한 경로, RULES.md 3·6절).
// 상시 노출하되 평상시에는 비활성, 가능 국면에서만 활성 + 잔여 횟수 표시.
// 설득은 2단계다 (RULES.md 3절): 제안 제출 → 승인 시 주사위 대기 → 굴림은 유저가 확정.
// 대기 중에는 굴림 버튼이 strong 위계를 가져가고, 재제안(기존 굴림 파기)은 보조로 남는다
export default function FreeActionPanel({ freeAction, rejectPulse, preset, onSubmit, onRollDice }: FreeActionPanelProps) {
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const [text, setText] = useState('')

  useEffect(() => {
    if (rejectPulse && freeAction.enabled) inputRef.current?.focus()
  }, [rejectPulse, freeAction.enabled])

  // 프리셋 채움 — 새 seq가 오면 렌더 중에 텍스트를 교체한다 (effect+setState 대신
  // props 변화에 따른 상태 조정 패턴). 포커스(DOM 부수효과)만 effect로
  const [appliedPresetSeq, setAppliedPresetSeq] = useState(0)
  if (preset && preset.seq !== appliedPresetSeq) {
    setAppliedPresetSeq(preset.seq)
    setText(preset.text)
  }
  useEffect(() => {
    if (preset) inputRef.current?.focus()
  }, [preset])

  const submit = () => {
    const trimmed = text.trim()
    if (!freeAction.enabled || trimmed === '') return
    onSubmit(trimmed)
    setText('')
  }

  const statusLabel = freeAction.awaitingDice
    ? `승인 — 주사위 대기${freeAction.enabled ? ` · 잔여 ${freeAction.remainingUses}/3` : ''}`
    : freeAction.enabled
      ? `잔여 ${freeAction.remainingUses}/3${
          freeAction.remainingRetries !== null ? ` · 재시도 ${freeAction.remainingRetries}/2` : ''
        }`
      : '지금은 불가'

  return (
    <section className="panel-game" aria-label="자유행동 입력">
      <h2 className="panel-game-title">
        자유 행동
        <span className="ml-2 text-[--ink-dim]">{statusLabel}</span>
      </h2>
      <textarea
        ref={inputRef}
        className={
          rejectPulse ? 'input-pixel fx-input-pulse min-h-0 flex-1 resize-none' : 'input-pixel min-h-0 flex-1 resize-none'
        }
        placeholder={freeAction.enabled ? freeAction.placeholder : '지금은 자유행동을 할 수 없다'}
        disabled={!freeAction.enabled}
        aria-label="자유행동 입력"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          // Enter 제출, Shift+Enter 줄바꿈. IME 조합 중 Enter는 조합 확정이므로 무시 (한글 입력)
          if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return
          e.preventDefault()
          submit()
        }}
      />
      <div className="mt-2 flex shrink-0 gap-[6px]">
        {freeAction.awaitingDice && (
          <button type="button" className="btn-pixel btn-pixel-sm btn-pixel-strong flex-1" onClick={onRollDice}>
            <Dices size={13} className="mr-1.5 inline-block align-[-2px]" aria-hidden />
            주사위를 굴린다
          </button>
        )}
        <button
          type="button"
          className={
            freeAction.awaitingDice
              ? 'btn-pixel btn-pixel-sm shrink-0' // 굴림 대기 중 재제안은 보조 위계 (strong은 굴림에)
              : 'btn-pixel btn-pixel-sm btn-pixel-strong flex-1'
          }
          disabled={!freeAction.enabled || text.trim() === ''}
          onClick={submit}
        >
          <Send size={13} className="mr-1.5 inline-block align-[-2px]" aria-hidden />
          행동 실행
        </button>
      </div>
    </section>
  )
}
