import { Backpack, NotebookPen, User } from 'lucide-react'
import type { StatusVM } from './viewModel'

export type OverlayKind = 'note' | 'inventory'

interface StatusBarProps {
  status: StatusVM
  activeOverlay: OverlayKind | null
  onToggleOverlay: (kind: OverlayKind) => void
}

// 하단 상태 바 — 초상화·HP / 선택지·자유행동 입력 / 노트·인벤토리 토글 (ART.md)
export default function StatusBar({ status, activeOverlay, onToggleOverlay }: StatusBarProps) {
  const { freeAction } = status

  return (
    <section
      className="panel-game col-span-3 !flex-row items-center gap-5 !py-3"
      aria-label="주인공 상태·행동"
    >
      <div className="flex shrink-0 items-center gap-3">
        {/* 초상화 96×96 에셋 도입 전 플레이스홀더 — 표정 변형은 portrait 값으로 전환 예정 */}
        <div
          className="flex h-16 w-16 items-center justify-center bg-[oklch(0.3_0.04_125)] shadow-[inset_0_0_0_2px_var(--line-hard)]"
          title={`초상화 (${status.portrait})`}
        >
          <User size={30} className="text-[--ink-pale]" aria-hidden />
        </div>
        <div className="flex flex-col gap-1">
          <span className="font-pixel text-sm text-[--ink-pale]">{status.name}</span>
          <div className="hp-bar w-28" role="meter" aria-label="생명력" aria-valuenow={status.hp} aria-valuemin={0} aria-valuemax={status.maxHp}>
            <div className="hp-bar-fill" style={{ width: `${(status.hp / status.maxHp) * 100}%` }} />
          </div>
          <span className="font-pixel text-xs text-[--ink-dim]">
            HP {status.hp}/{status.maxHp}
          </span>
        </div>
      </div>

      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <div className="flex flex-wrap gap-2">
          {status.choices.map((choice) => (
            <button key={choice.id} type="button" className="btn-pixel btn-pixel-sm">
              {choice.label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <input
            type="text"
            className="input-pixel flex-1"
            placeholder={freeAction.enabled ? freeAction.placeholder : '지금은 자유행동을 할 수 없다'}
            disabled={!freeAction.enabled}
            aria-label="자유행동 입력"
          />
          <button type="button" className="btn-pixel btn-pixel-sm" disabled={!freeAction.enabled}>
            행동 실행
          </button>
          <span className="font-pixel shrink-0 text-xs text-[--ink-dim]">
            잔여 {freeAction.remainingUses}/3
            {freeAction.remainingRetries !== null && ` · 재시도 ${freeAction.remainingRetries}/2`}
          </span>
        </div>
      </div>

      <div className="flex shrink-0 flex-col gap-2">
        <button
          type="button"
          className="btn-pixel btn-pixel-sm"
          aria-pressed={activeOverlay === 'note'}
          onClick={() => onToggleOverlay('note')}
        >
          <NotebookPen size={13} className="mr-1.5 inline-block align-[-2px]" aria-hidden />
          노트<span className="key-hint">[N]</span>
        </button>
        <button
          type="button"
          className="btn-pixel btn-pixel-sm"
          aria-pressed={activeOverlay === 'inventory'}
          onClick={() => onToggleOverlay('inventory')}
        >
          <Backpack size={13} className="mr-1.5 inline-block align-[-2px]" aria-hidden />
          인벤토리<span className="key-hint">[I]</span>
        </button>
      </div>
    </section>
  )
}
