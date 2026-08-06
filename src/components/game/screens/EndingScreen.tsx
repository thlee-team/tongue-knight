import { useEffect, useRef } from 'react'
import { motion } from 'framer-motion'
import type { EndingInfo } from '@/core/ending'
import type { LoadPoint } from '@/core/snapshot'
import { ENDING_ILLUSTRATIONS } from '../gameAssets'
import { formatNarration } from '../narrationFormat'
import { useTypewriter } from './useTypewriter'

interface EndingScreenProps {
  ending: EndingInfo
  /** null = GM 에필로그 생성 대기 중 — 도착 전에는 완료 액션을 잠근다 (늦은 응답 폐기 방지) */
  epilogue: string | null
  /** 플레이 요약 (core PlayHistory에서 유도 — RULES.md 10절 기록 항목) */
  summary: { reachedFloor: number; persuasionSuccess: number; persuasionFail: number }
  /** 클리어: 타이틀로 */
  onTitle: () => void
  /** 사망: 로드 지점 선택 3종 (RULES.md 9절) */
  onLoadFrom: (point: LoadPoint) => void
}

const LOAD_CHOICES: { point: LoadPoint; label: string }[] = [
  { point: 'encounter-entry', label: '인카운터 직전에서' },
  { point: 'floor-start', label: '이 층 처음에서' },
  { point: 'game-start', label: '처음부터' },
]

// 엔딩 시퀀스 — 삽화 페이드인 → 에필로그 타이핑 → 플레이 요약 → 분기 CTA (ART.md)
export default function EndingScreen({ ending, epilogue, summary, onTitle, onLoadFrom }: EndingScreenProps) {
  // 에필로그도 문장 단위 분절 — GM이 한 문단으로 뽑는 긴 서술의 가독성 (narrationFormat)
  const { shown, done, skip } = useTypewriter(epilogue === null ? '' : formatNarration(epilogue), 24)
  // 분기는 삽화 구분(type)만 본다 — 종료 상태는 ending 단일 (decisions/0011)
  const isClear = ending.type === 'clear'
  // gameover가 곧 사망은 아니다 (GM 자유 사유 종료 — 도망 승인 등). 사망 표현은
  // cause가 player-death일 때만 쓰고, 그 외는 중립 문구로 (PR #30 Codex P1 이관 해소)
  const isDeath = !isClear && ending.cause === 'player-death'
  // 에필로그 도착 전에는 타이핑 완료로 치지 않는다 — 버튼을 먼저 누르면 turnSeq가 바뀌어
  // 진행 중인 에필로그 응답이 폐기된다 (Codex 리뷰 P1)
  const ready = epilogue !== null && done
  // 스킵은 도착한 텍스트의 타이핑에만 적용 — GM 대기(null)는 스킵 대상이 아니다 (프롤로그와 동일 문법)
  const typing = epilogue !== null && !done

  // Space = 타이핑 스킵 (화면 클릭과 동일 문법 — PrologueScreen과 같은 바인딩).
  // ready 후 로드 선택 버튼(autoFocus)의 네이티브 Space 활성화와 겹치지 않게 버튼 타깃 제외
  const skipRef = useRef({ typing, skip })
  useEffect(() => {
    skipRef.current = { typing, skip }
  })
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== 'Space' && e.key !== ' ') return
      if (e.target instanceof HTMLElement && e.target.closest('button, input, textarea')) return
      e.preventDefault() // 페이지 스크롤 방지
      if (skipRef.current.typing) skipRef.current.skip()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  return (
    <main
      className="title-scene flex min-h-dvh flex-col items-center justify-center gap-7 px-6"
      onClick={() => {
        if (typing) skip() // 화면 클릭 = 타이핑 강제 완료 (PrologueScreen과 동일 동선)
      }}
    >
      {/* 엔딩 삽화 (ART.md 에셋 #2 — 640×360, type만 삽화를 가른다: decisions/0011) */}
      <motion.img
        src={ENDING_ILLUSTRATIONS[ending.type]}
        alt=""
        width={640}
        height={360}
        draggable={false}
        className="w-[32rem] max-w-full shadow-[inset_0_0_0_3px_var(--line-hard),0_0_40px_oklch(0_0_0/0.5)] [image-rendering:pixelated]"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 1.1 }}
        aria-hidden
      />

      <h1 className={`title-main text-4xl ${isClear ? '' : 'title-accent'}`}>
        {isClear ? '광산에 평화가 돌아왔다' : isDeath ? '혓바닥이 굳었다' : '모험이 끝났다'}
      </h1>

      {/* 에필로그 도착 전 화면은 App이 EpilogueWritingScreen으로 분리 — 여기는 null이
          오지 않는 게 정상이나, 커서 대기 폴백은 안전망으로 유지한다 */}
      <p className="min-h-20 w-full max-w-2xl whitespace-pre-line text-center text-[15px] leading-relaxed text-[--ink-pale]">
        {shown}
        {!ready && <span className="animate-pulse">▌</span>}
      </p>

      {typing && (
        <button
          type="button"
          className="btn-pixel btn-pixel-sm btn-pixel-ghost"
          onClick={(e) => {
            e.stopPropagation()
            skip()
          }}
        >
          스킵
          <span className="key-hint">Space</span>
        </button>
      )}

      {ready && (
        <motion.div
          className="flex flex-col items-center gap-5"
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
        >
          <div className="font-pixel flex gap-6 text-sm text-[--ink-dim]">
            <span>도달 {summary.reachedFloor}층</span>
            <span>설득 성공 {summary.persuasionSuccess}</span>
            <span>설득 실패 {summary.persuasionFail}</span>
          </div>

          {isClear ? (
            <button type="button" className="btn-pixel btn-pixel-primary" onClick={onTitle} autoFocus>
              타이틀로
            </button>
          ) : (
            <div className="flex flex-col items-center gap-2">
              <span className="font-pixel text-sm text-[--ink-pale]">어디서 다시 시작할까?</span>
              <div className="flex gap-2">
                {LOAD_CHOICES.map((choice, i) => (
                  <button
                    key={choice.point}
                    type="button"
                    className="btn-pixel btn-pixel-sm btn-pixel-accent"
                    onClick={() => onLoadFrom(choice.point)}
                    autoFocus={i === 0}
                  >
                    {choice.label}
                  </button>
                ))}
              </div>
            </div>
          )}
        </motion.div>
      )}
    </main>
  )
}
