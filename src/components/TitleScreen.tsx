import { useEffect, useState } from 'react'
import { motion, useReducedMotion } from 'framer-motion'
import GmModeBadge from './GmModeBadge'
import { GM_WRITING_ILLUST } from './game/gameAssets'

// 먼지 입자는 결정적 고정값 (연출에 Math.random 금지 — docs/CODING-GUIDE.md)
const DUST = [
  { left: '8%', duration: 18, delay: 0 },
  { left: '16%', duration: 23, delay: 6 },
  { left: '24%', duration: 15, delay: 11 },
  { left: '33%', duration: 21, delay: 3 },
  { left: '41%', duration: 17, delay: 9 },
  { left: '52%', duration: 25, delay: 1 },
  { left: '63%', duration: 14, delay: 7 },
  { left: '71%', duration: 20, delay: 12 },
  { left: '80%', duration: 16, delay: 4 },
  { left: '89%', duration: 22, delay: 8 },
]

interface TitleScreenProps {
  onStart: () => void
  /** localStorage 세이브 존재 여부 — 이어하기 활성 조건 (스토어 hasSavedRun) */
  canResume: boolean
  onResume: () => void
}

export default function TitleScreen({ onStart, canResume, onResume }: TitleScreenProps) {
  const reduceMotion = useReducedMotion()
  // 삽화(640×360)가 화면을 덮는 최소 정수배 — ART.md 정수배 확대 규칙
  const [artScale, setArtScale] = useState(2)

  useEffect(() => {
    const update = () =>
      setArtScale(Math.max(1, Math.ceil(Math.max(window.innerWidth / 640, window.innerHeight / 360))))
    update()
    window.addEventListener('resize', update)
    return () => window.removeEventListener('resize', update)
  }, [])

  // GM 글쓰기 삽화 프리로드 — 로딩(프롤로그 작성) 화면 마운트 시점에야 fetch가 시작되면
  // LLM 모드에서 빈 로켓 프레임 → 뒤늦은 팝인이 보인다 (156KB — 다른 초상의 4배, ali 리포트).
  // 타이틀에 머무는 동안 캐시를 데워 두면 로딩·에필로그 글쓰기 화면 모두 즉시 표시된다
  useEffect(() => {
    const img = new Image()
    img.src = GM_WRITING_ILLUST
  }, [])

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
      {/* 타이틀 삽화 (ART.md 에셋 #1, 640×360 — 풀블리드 정수배 확대, 출처: ASSETS.md) */}
      <div
        className="title-art"
        aria-hidden
        style={{ '--title-art-scale': artScale } as React.CSSProperties}
      />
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
        <motion.p variants={item} className="title-tagline text-outlined text-sm">
          ─ 의뢰: 광산의 몬스터 문제를 해결하라 ─
        </motion.p>

        <motion.h1 variants={item} className="title-main text-6xl sm:text-7xl">
          <span className="title-accent">혓바닥</span> 전사
        </motion.h1>

        <motion.div variants={item} className="flex justify-center py-1" aria-hidden>
          <span className="pixel-tongue" />
        </motion.div>

        <motion.p variants={item} className="text-outlined max-w-md text-sm text-[--ink-pale]">
          AI 게임마스터를 설득해 던전을 돌파하는 인터랙티브 픽션 RPG
        </motion.p>

        <motion.div variants={item} className="mt-4 flex flex-col items-center gap-4">
          <button type="button" className="btn-pixel btn-pixel-primary" onClick={onStart} autoFocus>
            모험 시작<span className="key-hint">Enter</span>
          </button>
          <div className="flex flex-col items-center gap-1.5">
            <button type="button" className="btn-pixel" disabled={!canResume} onClick={onResume}>
              이어하기
            </button>
            <span className="font-pixel text-xs text-[--ink-dim]">
              {canResume ? '마지막 지점부터 계속' : '저장된 모험 없음'}
            </span>
          </div>
        </motion.div>

        {/* AI가 연결되지 않았을 때만 나타난다 — 연결된 정상 상태에는 아무것도 없다 */}
        <motion.div variants={item} className="mt-6">
          <GmModeBadge variant="title" />
        </motion.div>
      </motion.div>
    </main>
  )
}
