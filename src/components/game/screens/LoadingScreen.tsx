import { Flame } from 'lucide-react'
import { motion } from 'framer-motion'

interface LoadingScreenProps {
  /** GM 시작 생성 진행 라인 — 스토어 newGame이 흘려보내는 initLog (최근 것부터 표시) */
  lines: string[]
}

// 새 게임 로딩 — GM(LLM)이 세계관·페르소나·인카운터를 생성하는 동안 표시.
// 진행 라인을 실시간 티커로 보여줘 "생성 중"임을 체감시킨다
export default function LoadingScreen({ lines }: LoadingScreenProps) {
  const recent = lines.slice(-4)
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
