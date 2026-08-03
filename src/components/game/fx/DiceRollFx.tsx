import { useEffect, useState } from 'react'
import { motion, useReducedMotion } from 'framer-motion'
import type { FxEvent } from './fxEvents'

type DiceEvent = Extract<FxEvent, { type: 'dice-roll' }>

interface DiceRollFxProps {
  event: DiceEvent
}

/** 재생 단계 — 셔플 → 눈금 확정 → 수정치 합산 → 성공/실패 스탬프 (ART.md 주사위 연출) */
type Stage = 'rolling' | 'settled' | 'sum' | 'stamp'

// 셔플 표시용 결정적 눈금 순서 (연출에 Math.random 금지 — docs/CODING-GUIDE.md)
const SHUFFLE = [17, 3, 12, 8, 20, 5, 14, 1, 9, 16]

export default function DiceRollFx({ event }: DiceRollFxProps) {
  const reducedMotion = useReducedMotion() ?? false
  const [stage, setStage] = useState<Stage>(reducedMotion ? 'stamp' : 'rolling')
  const [shuffleIndex, setShuffleIndex] = useState(0)

  useEffect(() => {
    if (reducedMotion) return
    const timers = [
      window.setTimeout(() => setStage('settled'), 900),
      window.setTimeout(() => setStage('sum'), 1300),
      window.setTimeout(() => setStage('stamp'), 1700),
    ]
    return () => timers.forEach((t) => window.clearTimeout(t))
  }, [reducedMotion])

  useEffect(() => {
    if (stage !== 'rolling') return
    const interval = window.setInterval(() => setShuffleIndex((i) => (i + 1) % SHUFFLE.length), 80)
    return () => window.clearInterval(interval)
  }, [stage])

  const shownRoll = stage === 'rolling' ? SHUFFLE[shuffleIndex] : event.roll

  return (
    <div className="fx-dice-backdrop" role="status" aria-label="주사위 판정">
      <div className="flex flex-col items-center gap-3">
        <span className="font-pixel text-sm text-[--ink-dim]">[판정: {event.label}] DC {event.dc}</span>
        <motion.div
          className="fx-die"
          animate={stage === 'rolling' ? { rotate: [0, -8, 8, 0] } : { rotate: 0 }}
          transition={stage === 'rolling' ? { duration: 0.3, repeat: Infinity } : { duration: 0.15 }}
        >
          {shownRoll}
        </motion.div>
        <div className="flex h-6 items-center gap-2">
          {(stage === 'sum' || stage === 'stamp') && (
            <motion.span
              className="font-pixel text-sm text-[--ink-pale]"
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
            >
              {event.roll} {event.modifier >= 0 ? `+ ${event.modifier}` : `− ${Math.abs(event.modifier)}`}{' '}
              = {event.roll + event.modifier}
            </motion.span>
          )}
        </div>
        <div className="flex h-12 items-center">
          {stage === 'stamp' && (
            <motion.span
              className={event.success ? 'fx-stamp fx-stamp--success' : 'fx-stamp fx-stamp--fail'}
              initial={{ opacity: 0, scale: 2.2 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.18, ease: 'easeIn' }}
            >
              {event.success ? '성공' : '실패'}
            </motion.span>
          )}
        </div>
      </div>
    </div>
  )
}
