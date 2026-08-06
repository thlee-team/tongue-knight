import { useEffect, useRef, useState } from 'react'
import { motion } from 'framer-motion'
import type { WorldPrologue } from '@/gm/types'
import { useTypewriter } from './useTypewriter'

/** 프롤로그 뷰 계약 = GM 시작 생성물 (GenerateWorldResponse.prologue — khai-0804c) */
export type PrologueContent = WorldPrologue

interface PrologueScreenProps {
  prologue: PrologueContent
  onStart: () => void
}

// 새 게임 시작 직후 — GM이 생성한 이번 판의 스토리를 보여주는 프롤로그 화면.
// 문단을 순서대로 타이핑, 클릭 = 타이핑 중이면 강제 스킵 / 완료면 다음 문단 →
// 마지막에 모험 시작 CTA. 버튼을 비활성화로 기다리게 하지 않는다 (빠른 확인 동선)
export default function PrologueScreen({ prologue, onStart }: PrologueScreenProps) {
  const [paragraphIndex, setParagraphIndex] = useState(0)
  const currentText = prologue.paragraphs[paragraphIndex] ?? ''
  const { shown, done, skip } = useTypewriter(currentText)
  const isLast = paragraphIndex >= prologue.paragraphs.length - 1
  const finished = isLast && done

  const advance = () => {
    if (!done) {
      skip() // 타이핑 중 클릭 = 애니메이션 강제 완료 (진행은 다음 클릭부터)
      return
    }
    if (!isLast) setParagraphIndex((i) => i + 1)
  }

  // Space = 스킵/다음 (화면 클릭과 동일). 리스너는 1회 등록, 최신 advance는 ref로 참조
  // (타이핑 틱마다 재렌더되므로 deps 재구독 금지). 버튼에 포커스가 있으면 네이티브
  // Space 활성화가 이미 클릭을 만든다 — 중복 진행 방지로 버튼 타깃은 건너뛴다
  const advanceRef = useRef(advance)
  useEffect(() => {
    advanceRef.current = advance
  })
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== 'Space' && e.key !== ' ') return
      if (e.target instanceof HTMLElement && e.target.closest('button, input, textarea')) return
      e.preventDefault() // 페이지 스크롤 방지
      advanceRef.current()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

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
              advance() // 타이핑 중이면 스킵, 완료면 다음 문단 — 비활성화로 기다리게 하지 않는다
            }}
          >
            {done ? '다음' : '스킵'}
            <span className="key-hint">Space</span>
          </button>
        )}
      </div>
    </main>
  )
}
