import { useEffect, useState } from 'react'
import { motion } from 'framer-motion'
import type { Verdict } from '@/core/types'
import { GM_PORTRAITS, HERO_PORTRAITS } from './gameAssets'

// GM 판정 대기 카드 — 비동기 LLM 승인/거절 대기 국면의 프로그레스 UI (ali 기획:
// 생각하는 GM ↔ 용사 초상 사이에서 판정이 진행 중임을 유머 문구 + 진행 바로 보여준다).
// verdict가 오면 카드가 그대로 결과 상태로 전환된다: 중앙 스탬프 + 양쪽 초상 표정 교체
// (GM approve/reject · 용사 pleased/flustered — 카드 재활용, ali 기획).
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

interface GmPendingCardProps {
  /** null = 대기 중 (문구·진행 바), approve/reject = 결과 전환 (스탬프 + 표정 교체) */
  verdict?: Verdict | null
}

export default function GmPendingCard({ verdict = null }: GmPendingCardProps) {
  const [msgIndex, setMsgIndex] = useState(0)

  useEffect(() => {
    if (verdict !== null) return // 결과 상태에서는 멘트 순환 정지
    const timer = window.setInterval(
      () => setMsgIndex((i) => (i + 1) % MESSAGES.length),
      MESSAGE_CYCLE_MS,
    )
    return () => window.clearInterval(timer)
  }, [verdict])

  const gmSrc =
    verdict === 'approve'
      ? GM_PORTRAITS.approve
      : verdict === 'reject'
        ? GM_PORTRAITS.reject
        : GM_PORTRAITS.thinking
  const heroSrc =
    verdict === 'approve'
      ? HERO_PORTRAITS.pleased
      : verdict === 'reject'
        ? HERO_PORTRAITS.flustered
        : HERO_PORTRAITS.neutral

  return (
    <div
      className="scene-dice-prompt gm-pending-card"
      role="status"
      aria-label={verdict === null ? 'GM 판정 대기' : `GM 판정 — ${verdict === 'approve' ? '승인' : '거절'}`}
    >
      {/* 상태창과 동일한 로켓 테두리 프레임 — 글로우(HP 비네트)는 제외 (--plain, ali 피드백) */}
      <div className="portrait-locket portrait-locket--lg portrait-locket--plain shrink-0">
        <img src={gmSrc} alt="" width={128} height={128} draggable={false} />
      </div>
      <div className="flex w-72 flex-col items-center justify-center gap-3">
        {verdict === null ? (
          <>
            <span className="font-pixel gm-pending-message text-base text-[--lantern]">
              {MESSAGES[msgIndex]}
            </span>
            <div className="gm-pending-bar" aria-hidden>
              <div className="gm-pending-bar-runner" />
            </div>
          </>
        ) : (
          <motion.span
            key={verdict}
            className={verdict === 'approve' ? 'fx-stamp fx-stamp--approve' : 'fx-stamp fx-stamp--fail'}
            initial={{ opacity: 0, scale: 2.2 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.18, ease: 'easeIn' }}
          >
            {verdict === 'approve' ? '승인' : '거절'}
          </motion.span>
        )}
      </div>
      <div className="portrait-locket portrait-locket--lg portrait-locket--plain shrink-0">
        <img src={heroSrc} alt="" width={96} height={96} draggable={false} />
      </div>
    </div>
  )
}
