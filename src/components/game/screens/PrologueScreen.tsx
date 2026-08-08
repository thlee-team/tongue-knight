import { useEffect, useRef, useState } from 'react'
import { motion } from 'framer-motion'
import type { WorldPrologue } from '@/gm/types'
import { useTypewriter } from './useTypewriter'
import WorldbuildProgress from './WorldbuildProgress'

/** 프롤로그 뷰 계약 — 고정 도입부 (src/gm/prologue.ts. GM이 생성하지 않는다, khai 2026-08-08) */
export type PrologueContent = WorldPrologue

interface PrologueScreenProps {
  prologue: PrologueContent
  onStart: () => void
  /**
   * 시작 생성이 끝났는가 — false면 CTA 대신 대기 스트립을 띄운다.
   * 프롤로그가 고정 텍스트라 생성을 기다리지 않고 바로 뜨므로, 이 화면이 로딩 화면을
   * 겸한다 (읽는 시간이 대기를 갚는다 — ali 결정 2026-08-08). 기본 true는 DEV 프리뷰·
   * 테스트처럼 생성 개념이 없는 호출부를 위한 값이다
   */
  worldReady?: boolean
}

// 새 게임 시작 직후 — 이번 판의 도입부이자 **시작 생성 대기 화면**.
// 문단을 순서대로 타이핑, 클릭 = 타이핑 중이면 강제 스킵 / 완료면 다음 문단.
// 다 읽은 뒤: 세계가 준비됐으면 모험 시작 CTA, 아직이면 대기 스트립(WorldbuildProgress).
// CTA는 준비 완료 후에만 노출한다 (ali 결정) — 눌러도 안 되는 버튼이 더 답답하다
export default function PrologueScreen({ prologue, onStart, worldReady = true }: PrologueScreenProps) {
  const [paragraphIndex, setParagraphIndex] = useState(0)
  // 생성 시작 시각 = 이 화면의 마운트 (모험 시작 클릭과 같은 순간) — 스트립이 늦게
  // 떠도 경과는 처음부터 센다
  const [startedAt] = useState(() => Date.now())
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

      <div className="flex min-h-40 w-full max-w-4xl flex-col gap-4 text-center">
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

      <div className="flex min-h-14 w-full max-w-4xl items-center justify-center">
        {finished && !worldReady ? (
          // 다 읽었는데 세계가 아직 — 남은 대기를 이 자리가 맡는다 (CTA는 준비 후에만)
          <WorldbuildProgress startedAt={startedAt} />
        ) : finished ? (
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
