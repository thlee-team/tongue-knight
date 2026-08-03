import { Frown, Smile, User } from 'lucide-react'
import type { StatusVM } from './viewModel'

interface StatusPanelProps {
  status: StatusVM
  /** verdict 리액션 표정 재생 중이면 초상화를 덮어쓴다 (approve=만족 / reject=당황 — ART.md) */
  portraitOverride?: StatusVM['portrait'] | null
  /** 회복 연출 — HP 바 녹색 글로우 (ART.md) */
  healGlow?: boolean
  /** 재생 시퀀스 — 연속 동일 verdict에서도 초상화 글로우 애니메이션 재시작 보장 */
  fxSeq?: number
}

// 하단 좌측 — 주인공 상태 (초상화·HP)
export default function StatusPanel({ status, portraitOverride, healGlow, fxSeq = 0 }: StatusPanelProps) {
  const portrait = portraitOverride ?? status.portrait
  return (
    <section className="panel-game" aria-label="주인공 상태">
      <h2 className="panel-game-title">상태</h2>
      {/* 2행 구성 — 상단 초상화, 하단 이름·HP */}
      <div className="flex min-h-0 flex-1 flex-col items-center gap-2">
        <div className="flex min-h-0 w-full flex-1 items-center justify-center">
          {/* 초상화 96×96 에셋 도입 전 플레이스홀더 — 표정 변형은 portrait 값으로 전환 예정 */}
          <div
            key={portraitOverride ? `verdict-${fxSeq}` : 'portrait'}
            className={`flex aspect-square h-full max-h-24 items-center justify-center bg-[oklch(0.3_0.04_125)] shadow-[inset_0_0_0_2px_var(--line-hard)] ${
              portraitOverride === 'pleased'
                ? 'fx-portrait-approve'
                : portraitOverride === 'flustered'
                  ? 'fx-portrait-reject'
                  : ''
            }`}
            title={`초상화 (${portrait})`}
          >
            {/* 표정 에셋 도입 전 가시화 — 승인=미소 / 거절=울상 (ART.md verdict 리액션) */}
            {portrait === 'pleased' ? (
              <Smile size={36} className="text-[--lantern]" aria-hidden />
            ) : portrait === 'flustered' ? (
              <Frown size={36} className="text-[--tongue-light]" aria-hidden />
            ) : (
              <User size={36} className="text-[--ink-pale]" aria-hidden />
            )}
          </div>
        </div>
        <span className="font-pixel shrink-0 text-sm text-[--ink-pale]">{status.name}</span>
        <div
          className={healGlow ? 'hp-bar fx-heal-glow w-40 shrink-0' : 'hp-bar w-40 shrink-0'}
          role="meter"
          aria-label="생명력"
          aria-valuenow={status.hp}
          aria-valuemin={0}
          aria-valuemax={status.maxHp}
        >
          <div className="hp-bar-fill" style={{ width: `${(status.hp / status.maxHp) * 100}%` }} />
        </div>
        <span className="font-pixel shrink-0 text-xs text-[--ink-dim]">
          HP {status.hp}/{status.maxHp}
        </span>
      </div>
    </section>
  )
}
