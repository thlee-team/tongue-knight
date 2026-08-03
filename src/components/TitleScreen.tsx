import { useEffect } from 'react'
import { motion, useReducedMotion } from 'framer-motion'

// 먼지 입자는 결정적 고정값 (연출에 Math.random 금지 — docs/CODING-GUIDE.md)
const DUST = [
  { left: '22%', duration: 16, delay: 0 },
  { left: '41%', duration: 21, delay: 4 },
  { left: '63%', duration: 14, delay: 8 },
  { left: '78%', duration: 24, delay: 2 },
]

interface TitleScreenProps {
  onStart: () => void
}

export default function TitleScreen({ onStart }: TitleScreenProps) {
  const reduceMotion = useReducedMotion()

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Enter') return
      if (e.target instanceof HTMLButtonElement) return // 포커스된 버튼의 기본 동작과 중복 방지
      onStart()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onStart])

  const container = {
    hidden: {},
    show: { transition: { staggerChildren: reduceMotion ? 0 : 0.14 } },
  }
  const item = {
    hidden: reduceMotion ? {} : { opacity: 0, y: 10 },
    show: { opacity: 1, y: 0, transition: { duration: 0.45 } },
  }

  return (
    <main className="title-scene">
      {/* 타이틀 삽화 레이어 (ART.md 에셋 #1) — 문구 뒤에 깔림, CSS .title-art 참조.
          가이드 프레임은 에셋 도착 시 제거 */}
      <div className="title-art" aria-hidden>
        <div className="title-art-guide">
          <span>타이틀 삽화 영역 · 640×360 · 1× 고정</span>
        </div>
      </div>
      <div className="lantern-glow" aria-hidden />
      <div className="mine-beam mine-beam-top" aria-hidden />
      <div className="mine-beam mine-beam-l" aria-hidden />
      <div className="mine-beam mine-beam-r" aria-hidden />
      {DUST.map((d) => (
        <span
          key={d.left}
          className="dust"
          aria-hidden
          style={{ left: d.left, animationDuration: `${d.duration}s`, animationDelay: `${d.delay}s` }}
        />
      ))}

      <motion.div
        variants={container}
        initial="hidden"
        animate="show"
        className="relative z-10 mx-auto flex min-h-dvh max-w-3xl flex-col items-center justify-center gap-6 px-6 text-center"
      >
        <motion.p variants={item} className="title-tagline text-sm">
          ─ 의뢰: 광산의 몬스터 문제를 해결하라 ─
        </motion.p>

        <motion.h1 variants={item} className="title-main text-6xl sm:text-7xl">
          <span className="title-accent">혓바닥</span> 전사
        </motion.h1>

        <motion.div variants={item} className="flex justify-center py-1" aria-hidden>
          <span className="pixel-tongue" />
        </motion.div>

        <motion.p variants={item} className="max-w-md text-sm text-[--ink-dim]">
          AI 게임마스터를 설득해 던전을 돌파하는 인터랙티브 픽션 RPG
        </motion.p>

        <motion.div variants={item} className="mt-4 flex flex-col items-center gap-4">
          <button type="button" className="btn-pixel btn-pixel-primary" onClick={onStart} autoFocus>
            모험 시작<span className="key-hint">[Enter]</span>
          </button>
          <div className="flex flex-col items-center gap-1.5">
            <button type="button" className="btn-pixel" disabled>
              이어하기
            </button>
            <span className="font-pixel text-xs text-[--ink-dim]">저장된 모험 없음</span>
          </div>
        </motion.div>
      </motion.div>
    </main>
  )
}
