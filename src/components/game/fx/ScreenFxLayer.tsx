import { AnimatePresence, motion } from 'framer-motion'
import type { FxEvent } from './fxEvents'

interface ScreenFxLayerProps {
  event: FxEvent | null
  /** 재생 시퀀스 — key에 반영해 같은 유형 연속 재생도 리마운트시킨다 */
  seq: number
}

// 게임 화면 전체에 재생되는 연출 — 피해 비네트 / 층 전환 카드.
// (씬 떨림·화면 셰이크는 CSS 클래스로 GameScreen이 직접 제어)
export default function ScreenFxLayer({ event, seq }: ScreenFxLayerProps) {
  return (
    <AnimatePresence>
      {(event?.type === 'damage' || event?.type === 'heal' || event?.type === 'stat-gain') && (
        // 피해=붉은/회복·능력치 상승=녹색 — 구조 동일한 전체 화면 비네트 (HP 바만으로는 시인성 부족)
        <motion.div
          key={`vignette-${event.type}-${seq}`}
          className={
            event.type === 'damage' ? 'fx-vignette fx-vignette--damage' : 'fx-vignette fx-vignette--heal'
          }
          initial={{ opacity: 0 }}
          animate={{ opacity: [0, 1, 0.4, 0.9, 0] }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.55 }}
          aria-hidden
        />
      )}

      {event?.type === 'floor-transition' && (
        // 암전 → 층 타이틀 카드 → 페이드인 (ART.md)
        <motion.div
          key={`floor-${seq}`}
          className="fx-blackout"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0, transition: { duration: 0.5 } }}
          transition={{ duration: 0.35 }}
        >
          <motion.p
            className="font-pixel-display text-3xl text-[--ink-pale]"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.45, duration: 0.4 }}
          >
            {event.floor}층 — {event.floorName}
          </motion.p>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
