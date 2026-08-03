import { AnimatePresence, motion } from 'framer-motion'
import { Ghost, Skull } from 'lucide-react'
import DiceRollFx from './DiceRollFx'
import type { FxEvent } from './fxEvents'

interface SceneFxLayerProps {
  event: FxEvent | null
}

// 씬 영역 위에 재생되는 연출 — 주사위 롤 / 몬스터 팝인 / 보스 대사 카드.
// 함정 떨림·비네트·층 전환은 ScreenFxLayer(화면 레벨)가 담당한다
export default function SceneFxLayer({ event }: SceneFxLayerProps) {
  return (
    <AnimatePresence>
      {event?.type === 'dice-roll' && (
        <motion.div
          key="dice"
          className="absolute inset-0 z-30"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.12 }}
        >
          <DiceRollFx event={event} />
        </motion.div>
      )}

      {event?.type === 'verdict' && (
        // verdict 스탬프 — 씬 중앙 (초상화 리액션은 좌하단이라 시선에서 멀어 부가 요소로만)
        <motion.div
          key="verdict-stamp"
          className="absolute inset-0 z-30 flex items-center justify-center"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.1 }}
        >
          <motion.span
            className={
              event.verdict === 'approve' ? 'fx-stamp fx-stamp--approve' : 'fx-stamp fx-stamp--fail'
            }
            initial={{ opacity: 0, scale: 2.2 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.18, ease: 'easeIn' }}
          >
            {event.verdict === 'approve' ? '승인' : '거절'}
          </motion.span>
        </motion.div>
      )}

      {event?.type === 'encounter-start' && event.kind !== 'trap' && (
        // 몬스터 팝인 — 아래에서 위로 (ART.md). 스프라이트 에셋 전까지 플레이스홀더
        <motion.div
          key="pop-in"
          className="absolute inset-x-0 bottom-10 z-30 flex justify-center"
          initial={{ opacity: 0, y: 90 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0 }}
          transition={{ type: 'spring', stiffness: 320, damping: 20 }}
          aria-hidden
        >
          <div className="flex h-32 w-32 flex-col items-center justify-center gap-1 bg-[oklch(0.24_0.03_300)] shadow-[inset_0_0_0_2px_var(--line-hard)]">
            <Ghost size={40} className="text-[oklch(0.7_0.06_300)]" />
            <span className="font-pixel text-[11px] text-[oklch(0.7_0.06_300)]">
              {event.monsterName ?? '몬스터'} 등장!
            </span>
          </div>
        </motion.div>
      )}

      {event?.type === 'boss-intro' && (
        // 보스 등장 — 일러스트 줌인 + 대사 단독 카드 (ART.md). 진동은 ScreenFxLayer
        <motion.div
          key="boss"
          className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-4 bg-[oklch(0_0_0/0.6)]"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
        >
          <motion.div
            className="flex h-44 w-44 flex-col items-center justify-center gap-2 bg-[oklch(0.22_0.04_20)] shadow-[inset_0_0_0_3px_var(--line-hard)]"
            initial={{ scale: 2.4, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ duration: 0.45, ease: 'easeOut' }}
            aria-hidden
          >
            <Skull size={52} className="text-[--tongue-light]" />
            <span className="font-pixel text-xs text-[--tongue-light]">보스 일러스트 (전용 1장)</span>
          </motion.div>
          <motion.p
            className="font-pixel-display max-w-md px-6 text-center text-lg leading-relaxed text-[--ink-pale]"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.5 }}
          >
            {event.monsterName}: "{event.line}"
          </motion.p>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
