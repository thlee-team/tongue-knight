import { useEffect, useState } from 'react'
import { motion } from 'framer-motion'
import { Dices } from 'lucide-react'
import type { Verdict } from '@/core/types'
import { GM_PORTRAITS, HERO_PORTRAITS } from './gameAssets'

// GM 판정 대기 카드 — 비동기 LLM 승인/거절 대기 국면의 프로그레스 UI (ali 기획:
// 생각하는 GM ↔ 용사 초상 사이에서 판정이 진행 중임을 유머 문구 + 진행 바로 보여준다).
// verdict가 오면 카드가 그대로 결과 상태로 전환된다: 중앙 스탬프 + 양쪽 초상 표정 교체
// (GM approve/reject · 용사 pleased/flustered — 카드 재활용, ali 기획).
// 승인 스탬프 재생이 끝나면 같은 카드가 결정(decision) 상태로 이어져 굴림 확정/파기를
// 카드 안에서 받는다 — 대기→결과→굴림이 한 위치에서 흐른다 (ali UI 폴리싱 ⑧).
// 노출 제어는 GameScreen 소유 — 실연동(persuade 왕복 awaitingVerdict → verdict FX)과
// DEV 데모 토글이 같은 카드를 공유한다 (컴포넌트는 표시 전용)

/** 판정 중 멘트 순환 — 결정적 순서 (연출에 Math.random 금지 — docs/CODING-GUIDE.md) */
const MESSAGES = [
  'GM이 그럴듯한지 따져보는 중',
  'GM이 규칙서를 뒤적이는 중',
  'GM이 안테나를 만지작거리는 중',
  'GM이 주사위를 만지작거리는 중',
]

const MESSAGE_CYCLE_MS = 2000

/** 승인 확정 후 굴림 결정 상태의 표시·행동 (ali UI 폴리싱 ⑧ — verdict 재생이 끝난 뒤 노출) */
export interface RollDecision {
  dc: number
  /** 전투 중 굴림의 AP 비용 (RULES.md 4절 개정 — 차감은 굴림 시점, 파기는 무비용). 전투 밖은 undefined */
  apCost?: number
  /** 승인 서술 — 굴림 성공 시의 기대 전개. 낭독하지 않고 이 카드가 표시를 전담한다
      (ali 확정 2026-08-07 — 결과 예측 정보라 판정 대기 카드의 영역) */
  expected?: string
  onRoll: () => void
  onDecline: () => void
}

interface GmPendingCardProps {
  /** null = 대기 중 (문구·진행 바), approve/reject = 결과 전환 (스탬프 + 표정 교체) */
  verdict?: Verdict | null
  /** 굴림 결정 상태 — verdict 재생 종료 후 카드가 이어받는다 (verdict가 있으면 그쪽 우선) */
  decision?: RollDecision | null
}

export default function GmPendingCard({ verdict = null, decision = null }: GmPendingCardProps) {
  const [msgIndex, setMsgIndex] = useState(0)

  const waiting = verdict === null && decision === null

  useEffect(() => {
    if (!waiting) return // 결과·결정 상태에서는 멘트 순환 정지
    const timer = window.setInterval(
      () => setMsgIndex((i) => (i + 1) % MESSAGES.length),
      MESSAGE_CYCLE_MS,
    )
    return () => window.clearInterval(timer)
  }, [waiting])

  // 결정 상태는 승인 결과의 연장 — 초상도 승인 표정을 유지한다
  const gmSrc =
    verdict === 'approve' || (verdict === null && decision !== null)
      ? GM_PORTRAITS.approve
      : verdict === 'reject'
        ? GM_PORTRAITS.reject
        : GM_PORTRAITS.thinking
  const heroSrc =
    verdict === 'approve' || (verdict === null && decision !== null)
      ? HERO_PORTRAITS.pleased
      : verdict === 'reject'
        ? HERO_PORTRAITS.flustered
        : HERO_PORTRAITS.neutral

  return (
    <div
      className="scene-dice-prompt gm-pending-card"
      role={verdict === null && decision !== null ? 'group' : 'status'}
      aria-label={
        verdict !== null
          ? `GM 판정 — ${verdict === 'approve' ? '승인' : '거절'}`
          : decision !== null
            ? `판정 준비 (DC ${decision.dc})`
            : 'GM 판정 대기'
      }
    >
      {/* 상태창과 동일한 로켓 테두리 프레임 — 글로우(HP 비네트)는 제외 (--plain, ali 피드백) */}
      <div className="portrait-locket portrait-locket--lg portrait-locket--plain shrink-0">
        <img src={gmSrc} alt="" width={128} height={128} draggable={false} />
      </div>
      <div className="flex w-72 flex-col items-center justify-center gap-3">
        {verdict !== null ? (
          <motion.span
            key={verdict}
            className={verdict === 'approve' ? 'fx-stamp fx-stamp--approve' : 'fx-stamp fx-stamp--fail'}
            initial={{ opacity: 0, scale: 2.2 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.18, ease: 'easeIn' }}
          >
            {verdict === 'approve' ? '승인' : '거절'}
          </motion.span>
        ) : decision !== null ? (
          <>
            <span className="font-pixel text-xs tracking-wider text-[--lantern]">
              승인 — 판정 준비 (DC {decision.dc})
            </span>
            {decision.expected !== undefined && (
              <p className="font-pixel max-h-24 overflow-y-auto whitespace-pre-line text-center text-xs leading-relaxed text-[--ink-pale]">
                {decision.expected}
              </p>
            )}
            <button
              type="button"
              className="btn-pixel btn-pixel-sm btn-pixel-strong"
              onClick={decision.onRoll}
            >
              <Dices size={13} className="mr-1.5 inline-block align-[-2px]" aria-hidden />
              주사위를 굴린다
              {/* 전투 행동 버튼과 같은 비용 어휘 — 굴림이 곧 3 AP 행동임을 버튼에서 읽게 한다 */}
              {decision.apCost !== undefined && (
                <span className="ap-cost-badge" aria-label={`행동력 ${decision.apCost} 소모`}>
                  {decision.apCost}
                </span>
              )}
            </button>
            <button
              type="button"
              className="btn-pixel btn-pixel-sm btn-pixel-ghost"
              onClick={decision.onDecline}
            >
              굴리지 않는다
            </button>
            <span className="font-pixel text-[11px] text-[--ink-dim]">
              {decision.apCost !== undefined
                ? '다른 행동을 하면 이 굴림은 파기된다 — 파기는 행동력을 쓰지 않는다'
                : '다른 제안을 입력해도 이 굴림은 파기된다'}
            </span>
          </>
        ) : (
          <>
            <span className="font-pixel gm-pending-message text-base text-[--lantern]">
              {MESSAGES[msgIndex]}
            </span>
            <div className="gm-pending-bar" aria-hidden>
              <div className="gm-pending-bar-runner" />
            </div>
          </>
        )}
      </div>
      <div className="portrait-locket portrait-locket--lg portrait-locket--plain shrink-0">
        <img src={heroSrc} alt="" width={96} height={96} draggable={false} />
      </div>
    </div>
  )
}
