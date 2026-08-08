import { useCallback, useEffect, useRef, useState } from 'react'
import { motion, useReducedMotion } from 'framer-motion'
import D20Canvas from './D20Canvas'
import { StampGlowFx, StampTearsFx } from './stampDecorFx'
import { playSfx } from '../sfx/sfxPlayer'
import type { FxEvent } from './fxEvents'

type InitiativeEvent = Extract<FxEvent, { type: 'initiative-roll' }>

interface InitiativeRollFxProps {
  event: InitiativeEvent
}

const SPIN_MS = 450

// 주도권 대결 굴림 — 양쪽 d20 동시 롤 → 각자 안착하며 눈금 확정 → 주도권 스탬프
// (RULES.md 4절 턴 순서: 전투 시작 시 양쪽이 동시에 굴려 큰 수가 먼저 행동. 동점 재굴림은
// core가 이미 해소한 최종 값만 온다). 표기는 '주도권' — '선공'은 전투를 강제하는 어감이라
// 설득 컨셉과 안 맞음 (ali 결정). 플레이어가 잡으면 성공 스탬프 톤, 뺏기면 실패 톤
export default function InitiativeRollFx({ event }: InitiativeRollFxProps) {
  const reducedMotion = useReducedMotion() ?? false
  const [spinning, setSpinning] = useState(!reducedMotion)
  const [settledCount, setSettledCount] = useState(reducedMotion ? 2 : 0)
  const [stamp, setStamp] = useState(reducedMotion)

  useEffect(() => {
    if (reducedMotion) return
    const timers = [
      window.setTimeout(() => setSpinning(false), SPIN_MS),
      // 안착 폴백 — 물리 안착 지연·신호 유실 시에도 스탬프가 재생 시간 안에 들어가게 (DiceRollFx와 동일)
      window.setTimeout(() => setSettledCount((n) => Math.max(n, 2)), SPIN_MS + 900),
    ]
    return () => timers.forEach((t) => window.clearTimeout(t))
  }, [reducedMotion])

  const onSettled = useCallback(() => setSettledCount((n) => n + 1), [])

  useEffect(() => {
    if (settledCount < 2 || stamp) return
    const timer = window.setTimeout(() => setStamp(true), 300)
    return () => window.clearTimeout(timer)
  }, [settledCount, stamp])

  // 주도권 획득/상실 스팅 — 스탬프 순간에 맞춘다 (판정 굴림과 같은 규칙·같은 소리:
  // 획득=성공 톤 / 상실=실패 톤. 스탬프 색 규칙과 어휘를 일치시킨다)
  const stingPlayed = useRef(false)
  useEffect(() => {
    if (!stamp || stingPlayed.current) return
    stingPlayed.current = true
    playSfx(event.first === 'player' ? 'check-success' : 'check-fail')
  }, [stamp, event.first])

  // 양쪽 주사위 색 분리 — 플레이어=랜턴 앰버 / 몬스터=보라 (dice-roll과 동일 규칙)
  const sides = [
    { key: 'player' as const, label: '나', roll: event.playerRoll },
    { key: 'monster' as const, label: event.monsterName ?? '상대', roll: event.monsterRoll },
  ]

  return (
    <div className="fx-dice-backdrop" role="status" aria-label="주도권 굴림">
      <div className="flex flex-col items-center gap-3">
        <span className="font-pixel text-sm text-[--ink-dim]">[주도권 굴림]</span>
        <div className="flex items-center gap-8">
          {sides.map((side) => (
            <div key={side.key} className="flex flex-col items-center gap-1">
              <span className="font-pixel max-w-32 truncate text-xs text-[--ink-pale]">{side.label}</span>
              {reducedMotion ? (
                <div className={side.key === 'monster' ? 'fx-die fx-die--monster' : 'fx-die'}>{side.roll}</div>
              ) : (
                <div className="relative flex items-center justify-center">
                  <D20Canvas spinning={spinning} onSettled={onSettled} tone={side.key} />
                  {settledCount >= 2 && (
                    <motion.span
                      className={`font-pixel-display absolute text-3xl text-[--ink-pale] ${
                        side.key === 'monster'
                          ? '[text-shadow:0_3px_0_var(--line-hard),0_0_12px_oklch(0.66_0.13_300/0.6)]'
                          : '[text-shadow:0_3px_0_var(--line-hard),0_0_12px_oklch(0.82_0.13_85/0.6)]'
                      }`}
                      initial={{ opacity: 0, scale: 2 }}
                      animate={{ opacity: 1, scale: 1 }}
                      transition={{ type: 'spring', stiffness: 380, damping: 16 }}
                    >
                      {side.roll}
                    </motion.span>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
        <div className="relative flex h-12 items-center">
          {/* 스탬프 장식 — 주사위 판정과 동일: 획득=녹색 글로우+스파클 / 상실=낙담 줄기,
              스탬프 위치 기준 산개 */}
          {stamp && (event.first === 'player' ? <StampGlowFx tone="success" /> : <StampTearsFx />)}
          {stamp && (
            <motion.span
              className={event.first === 'player' ? 'fx-stamp fx-stamp--success' : 'fx-stamp fx-stamp--fail'}
              initial={{ opacity: 0, scale: 2.2 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.18, ease: 'easeIn' }}
            >
              주도권 — {event.first === 'player' ? '플레이어' : '몬스터'}
            </motion.span>
          )}
        </div>
      </div>
    </div>
  )
}
