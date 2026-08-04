import { useCallback, useEffect, useState } from 'react'
import { motion, useReducedMotion } from 'framer-motion'
import D20Canvas from './D20Canvas'
import type { FxEvent } from './fxEvents'

type DiceEvent = Extract<FxEvent, { type: 'dice-roll' }>

interface DiceRollFxProps {
  event: DiceEvent
}

/** 재생 단계 — 굴림 → 눈금 확정 → 수정치 합산 → 성공/실패 스탬프 (ART.md 주사위 연출) */
type Stage = 'rolling' | 'settled' | 'sum' | 'stamp'

/** variant별 타이밍 — quick은 자동 굴림(공격·지각·회피)용 압축 롤 (fxEvents 계약) */
const TIMINGS = {
  full: { spin: 900, sum: 400, stamp: 800 },
  quick: { spin: 350, sum: 180, stamp: 380 },
} as const

export default function DiceRollFx({ event }: DiceRollFxProps) {
  const reducedMotion = useReducedMotion() ?? false
  const [stage, setStage] = useState<Stage>(reducedMotion ? 'stamp' : 'rolling')
  const [spinning, setSpinning] = useState(!reducedMotion)
  const timing = TIMINGS[event.variant]

  // 굴림 지속 시간만 고정 — 이후 감속·스냅은 캔버스가 물리로 진행하고,
  // 결과 단계(눈금 확정→합산→스탬프)는 실제 안착 신호(onSettled) 이후에만 연다 (ART.md 순서)
  useEffect(() => {
    if (reducedMotion) return
    const timer = window.setTimeout(() => setSpinning(false), timing.spin)
    return () => window.clearTimeout(timer)
  }, [reducedMotion, timing.spin])

  const onSettled = useCallback(() => setStage('settled'), [])

  useEffect(() => {
    if (stage !== 'settled') return
    const timers = [
      window.setTimeout(() => setStage('sum'), timing.sum),
      window.setTimeout(() => setStage('stamp'), timing.stamp),
    ]
    return () => timers.forEach((t) => window.clearTimeout(t))
  }, [stage, timing])

  return (
    <div className="fx-dice-backdrop" role="status" aria-label="주사위 판정">
      <div className="flex flex-col items-center gap-3">
        <span className="font-pixel text-sm text-[--ink-dim]">[판정: {event.label}] DC {event.dc}</span>
        {reducedMotion ? (
          // 모션 감소 — 회전 캔버스 없이 정적 주사위 + 결과만
          <div className="fx-die">{event.roll}</div>
        ) : (
          // 20면체가 자연 감속으로 구르다 멈추고, 결과 숫자는 정면에 팝업 (표기 분리)
          <div className="relative flex items-center justify-center">
            <D20Canvas spinning={spinning} onSettled={onSettled} />
            {stage !== 'rolling' && (
              <motion.span
                className="font-pixel-display absolute text-4xl text-[--ink-pale] [text-shadow:0_3px_0_var(--line-hard),0_0_12px_oklch(0.82_0.13_85/0.6)]"
                initial={{ opacity: 0, scale: 2 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ type: 'spring', stiffness: 380, damping: 16 }}
              >
                {event.roll}
              </motion.span>
            )}
          </div>
        )}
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
