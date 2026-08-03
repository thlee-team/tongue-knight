import { User } from 'lucide-react'
import type { StatusVM } from './viewModel'

interface StatusPanelProps {
  status: StatusVM
}

// 하단 좌측 — 주인공 상태 (초상화·HP)
export default function StatusPanel({ status }: StatusPanelProps) {
  return (
    <section className="panel-game" aria-label="주인공 상태">
      <h2 className="panel-game-title">상태</h2>
      <div className="flex min-h-0 flex-1 items-center gap-3">
        {/* 초상화 96×96 에셋 도입 전 플레이스홀더 — 표정 변형은 portrait 값으로 전환 예정 */}
        <div
          className="flex h-20 w-20 shrink-0 items-center justify-center bg-[oklch(0.3_0.04_125)] shadow-[inset_0_0_0_2px_var(--line-hard)]"
          title={`초상화 (${status.portrait})`}
        >
          <User size={36} className="text-[--ink-pale]" aria-hidden />
        </div>
        <div className="flex min-w-0 flex-col gap-1.5">
          <span className="font-pixel text-sm text-[--ink-pale]">{status.name}</span>
          <div
            className="hp-bar w-28"
            role="meter"
            aria-label="생명력"
            aria-valuenow={status.hp}
            aria-valuemin={0}
            aria-valuemax={status.maxHp}
          >
            <div className="hp-bar-fill" style={{ width: `${(status.hp / status.maxHp) * 100}%` }} />
          </div>
          <span className="font-pixel text-xs text-[--ink-dim]">
            HP {status.hp}/{status.maxHp}
          </span>
        </div>
      </div>
    </section>
  )
}
