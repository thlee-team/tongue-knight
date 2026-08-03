import { Dices } from 'lucide-react'
import type { FreeActionVM } from './viewModel'

interface FreeActionPanelProps {
  freeAction: FreeActionVM
}

// 하단 우측 — 자유행동 입력 (설득의 유일한 경로, RULES.md 3·6절).
// 상시 노출하되 평상시에는 비활성, 가능 국면에서만 활성 + 잔여 횟수 표시
export default function FreeActionPanel({ freeAction }: FreeActionPanelProps) {
  return (
    <section className="panel-game" aria-label="자유행동 입력">
      <h2 className="panel-game-title">
        자유 행동
        <span className="ml-2 text-[--ink-dim]">
          {freeAction.enabled
            ? `잔여 ${freeAction.remainingUses}/3${
                freeAction.remainingRetries !== null
                  ? ` · 재시도 ${freeAction.remainingRetries}/2`
                  : ''
              }`
            : '지금은 불가'}
        </span>
      </h2>
      <textarea
        className="input-pixel min-h-0 flex-1 resize-none"
        placeholder={freeAction.enabled ? freeAction.placeholder : '지금은 자유행동을 할 수 없다'}
        disabled={!freeAction.enabled}
        aria-label="자유행동 입력"
      />
      <button
        type="button"
        className="btn-pixel btn-pixel-sm btn-pixel-strong mt-2 shrink-0"
        disabled={!freeAction.enabled}
      >
        <Dices size={13} className="mr-1.5 inline-block align-[-2px]" aria-hidden />
        행동 실행
      </button>
    </section>
  )
}
