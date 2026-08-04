import { useEffect, useState } from 'react'
import { Flame } from 'lucide-react'
import { motion } from 'framer-motion'
import { LOADING_LINES } from '@/gm/fallbackContent'

interface LoadingScreenProps {
  /** 진행 멘트 — 기본은 gm/fallbackContent LOADING_LINES 순환 (khai-0804c) */
  lines?: string[]
}

const LINE_INTERVAL_MS = 900

// 새 게임 로딩 — GM(LLM)이 세계관·페르소나·인카운터를 생성하는 동안 표시.
// 멘트를 일정 간격으로 순환시켜 "생성 중"임을 체감시킨다 (생성 상세 로그는 dev 채널)
export default function LoadingScreen({ lines = LOADING_LINES }: LoadingScreenProps) {
  const [count, setCount] = useState(1)

  useEffect(() => {
    const interval = window.setInterval(() => setCount((c) => c + 1), LINE_INTERVAL_MS)
    return () => window.clearInterval(interval)
  }, [])

  // 최근 4줄 롤링 윈도우 — 멘트가 소진되면 처음부터 순환한다
  const windowSize = Math.min(count, 4)
  const recent = Array.from(
    { length: windowSize },
    (_, k) => lines[(count - windowSize + k) % lines.length],
  )
  return (
    <main className="title-scene flex min-h-dvh flex-col items-center justify-center gap-6 px-6">
      <motion.div
        animate={{ opacity: [1, 0.45, 1] }}
        transition={{ duration: 2.2, repeat: Infinity, ease: 'easeInOut' }}
        aria-hidden
      >
        <Flame size={44} className="text-[--lantern]" />
      </motion.div>
      <h1 className="title-main text-3xl">광산에 소문이 퍼지는 중…</h1>
      <p className="font-pixel text-sm text-[--ink-dim]">
        게임마스터가 이번 판의 세계와 몬스터들을 빚고 있다
      </p>
      <div
        className="flex min-h-24 w-full max-w-lg flex-col gap-1.5 text-center"
        role="status"
        aria-live="polite"
      >
        {recent.map((line, i) => (
          <motion.p
            key={`${i}-${line}`}
            className="font-pixel text-xs"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: i === recent.length - 1 ? 1 : 0.45, y: 0 }}
            style={{ color: 'var(--ink-dim)' }}
          >
            {line}
          </motion.p>
        ))}
      </div>
    </main>
  )
}
