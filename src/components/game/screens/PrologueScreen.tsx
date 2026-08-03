import { useState } from 'react'
import { motion } from 'framer-motion'
import { useTypewriter } from './useTypewriter'

/**
 * 프롤로그 뷰 계약 — GM 시작 생성물에서 유도될 데이터.
 * 주의: 현재 GenerateWorldResponse에는 세계관 컨셉·프롤로그 필드가 없다 —
 * GM 인터페이스 변경(사전 승인 대상)이라 khai·ray와 조율 후 연결한다 (STATE 참조)
 */
export interface PrologueContent {
  title: string
  paragraphs: string[]
  objective: string
}

interface PrologueScreenProps {
  prologue: PrologueContent
  onStart: () => void
}

// 새 게임 시작 직후 — GM이 생성한 이번 판의 스토리를 보여주는 프롤로그 화면.
// 문단을 순서대로 타이핑하고, 클릭/Enter로 문단 스킵 → 마지막에 모험 시작 CTA
export default function PrologueScreen({ prologue, onStart }: PrologueScreenProps) {
  const [paragraphIndex, setParagraphIndex] = useState(0)
  const currentText = prologue.paragraphs[paragraphIndex] ?? ''
  const { shown, done } = useTypewriter(currentText)
  const isLast = paragraphIndex >= prologue.paragraphs.length - 1
  const finished = isLast && done

  const advance = () => {
    if (!done) return // 타이핑 중 클릭은 useTypewriter가 아니라 완료 후 진행만
    if (!isLast) setParagraphIndex((i) => i + 1)
  }

  return (
    <main
      className="title-scene flex min-h-dvh flex-col items-center justify-center gap-8 px-6"
      onClick={advance}
    >
      <motion.h1
        className="title-main text-4xl"
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
      >
        {prologue.title}
      </motion.h1>

      <div className="flex min-h-40 w-full max-w-2xl flex-col gap-4">
        {prologue.paragraphs.slice(0, paragraphIndex).map((paragraph) => (
          <p key={paragraph} className="text-[15px] leading-relaxed text-[--ink-dim]">
            {paragraph}
          </p>
        ))}
        <p className="text-[15px] leading-relaxed text-[--ink-pale]">
          {shown}
          {!done && <span className="animate-pulse">▌</span>}
        </p>
      </div>

      <p className="font-pixel text-sm text-[--lantern]">의뢰: {prologue.objective}</p>

      <div className="flex h-14 items-center">
        {finished ? (
          <motion.button
            type="button"
            className="btn-pixel btn-pixel-primary"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            onClick={onStart}
            autoFocus
          >
            갱도에 들어선다<span className="key-hint">Enter</span>
          </motion.button>
        ) : (
          <button
            type="button"
            className="btn-pixel btn-pixel-sm btn-pixel-ghost"
            onClick={(e) => {
              e.stopPropagation()
              if (done && !isLast) setParagraphIndex((i) => i + 1)
            }}
            disabled={!done}
          >
            다음
          </button>
        )}
      </div>
    </main>
  )
}
