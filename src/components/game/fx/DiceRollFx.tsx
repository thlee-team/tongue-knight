import { useCallback, useEffect, useState } from 'react'
import { motion, useReducedMotion } from 'framer-motion'
import D20Canvas from './D20Canvas'
import { StampGlowFx, StampTearsFx } from './stampDecorFx'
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
  // 결과 단계(눈금 확정→합산→스탬프)는 실제 안착 신호(onSettled) 이후에만 연다 (ART.md 순서).
  // 안착 폴백: 물리 안착이 늦거나 신호가 유실되면 큐 재생 시간 안에 스탬프가 못 들어가
  // 성공/실패 구분이 통째로 잘린다 (실플레이 발견, ali 2026-08-05) — 상한에서 강제 안착
  useEffect(() => {
    if (reducedMotion) return
    const timers = [
      window.setTimeout(() => setSpinning(false), timing.spin),
      window.setTimeout(() => setStage((s) => (s === 'rolling' ? 'settled' : s)), timing.spin + 900),
    ]
    return () => timers.forEach((t) => window.clearTimeout(t))
  }, [reducedMotion, timing.spin])

  const onSettled = useCallback(() => setStage((s) => (s === 'rolling' ? 'settled' : s)), [])

  // 단계 체인 — 단계마다 다음 타이머 하나만 건다. 한 번에 두 개를 걸면 'sum' 전환 시
  // 이펙트 정리가 대기 중인 스탬프 타이머까지 지워 스탬프가 영영 안 나온다 (실플레이 재현)
  useEffect(() => {
    if (stage === 'settled') {
      const timer = window.setTimeout(() => setStage('sum'), timing.sum)
      return () => window.clearTimeout(timer)
    }
    if (stage === 'sum') {
      const timer = window.setTimeout(() => setStage('stamp'), timing.stamp - timing.sum)
      return () => window.clearTimeout(timer)
    }
  }, [stage, timing])

  return (
    <div className="fx-dice-backdrop" role="status" aria-label="주사위 판정">
      <div className="flex flex-col items-center gap-3">
        <span className="font-pixel text-sm text-[--ink-dim]">[판정: {event.label}] DC {event.dc}</span>
        {reducedMotion ? (
          // 모션 감소 — 회전 캔버스 없이 정적 주사위 + 결과만
          <div className={event.roller === 'monster' ? 'fx-die fx-die--monster' : 'fx-die'}>{event.roll}</div>
        ) : (
          // 20면체가 자연 감속으로 구르다 멈추고, 결과 숫자는 정면에 팝업 (표기 분리)
          <div className="relative flex items-center justify-center">
            <D20Canvas spinning={spinning} onSettled={onSettled} tone={event.roller} />
            {stage !== 'rolling' && (
              <motion.span
                className={`font-pixel-display absolute text-4xl text-[--ink-pale] ${
                  event.roller === 'monster'
                    ? '[text-shadow:0_3px_0_var(--line-hard),0_0_12px_oklch(0.66_0.13_300/0.6)]'
                    : '[text-shadow:0_3px_0_var(--line-hard),0_0_12px_oklch(0.82_0.13_85/0.6)]'
                }`}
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
        <div className="relative flex h-12 items-center">
          {/* 스탬프 장식 — verdict와 같은 공용 어휘를 스탬프 위치 기준으로 산개:
              성공=녹색(성공 스탬프 계열) 글로우+스파클 / 실패=낙담 줄기
              (full·quick 공통 — 압축 롤도 같은 스탬프 단계를 지난다) */}
          {stage === 'stamp' &&
            (event.success ? <StampGlowFx tone="success" /> : <StampTearsFx />)}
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
