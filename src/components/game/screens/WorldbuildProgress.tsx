import { useEffect, useState } from 'react'
import { motion } from 'framer-motion'
import { LOADING_LINES } from '@/gm/fallbackContent'
import { GM_WRITING_ILLUST } from '../gameAssets'

// 시작 생성 대기 스트립 — 프롤로그 하단에 붙는다.
//
// 프롤로그가 고정 텍스트가 되면서(src/gm/prologue.ts) 도입부는 생성을 기다릴 이유가
// 없어졌고, 읽는 시간이 곧 대기 시간을 갚는다. 다 읽었는데도 세계가 아직 안 나왔을
// 때만 이 스트립이 남은 대기를 맡는다 — 읽기가 늦으면 한 번도 안 보인다.
//
// 대기 표시의 원칙은 **정직함**이다:
// - 경과는 실제로 센다 (추정만 보여주면 빗나갔을 때 신뢰가 먼저 깨진다)
// - 예상은 범위로 말한다 (단정한 수치가 빗나가면 더 나쁘다)
// - 진행 바는 예상치로 채우되 **끝에 닿지 않는다** — 다 찬 바가 안 끝나는 것이 최악이다

/**
 * 시작 생성 예상 소요 — 실측 69~75초 (Haiku 2회, docs/GM-ENGINE-INTEGRATION.md 2-1).
 * **재측정 필요**: khai의 flavor 호출 삭제·캐시 프리픽스 중복 write 제거(2026-08-08)
 * 이후 값이다. ali의 다음 LLM 실플레이 실측으로 이 상수와 아래 문구를 함께 조정한다
 */
const EXPECTED_MS = 72_000
/** 예상 안내 문구 — 위 상수와 함께 고친다 (단정 수치 대신 범위로 말한다) */
const EXPECTED_LABEL = '보통 1분 남짓'
/** 바가 닿을 수 있는 상한 — 실제 완료 신호 없이는 끝까지 채우지 않는다 */
const MAX_PERCENT = 95
const LINE_INTERVAL_MS = 2400

interface WorldbuildProgressProps {
  /** 생성 시작 시각 (ms) — 스트립이 늦게 떠도 경과는 처음부터 센다 */
  startedAt: number
  /** 진행 멘트 — 기본은 gm/fallbackContent LOADING_LINES 순환 */
  lines?: string[]
}

export default function WorldbuildProgress({ startedAt, lines = LOADING_LINES }: WorldbuildProgressProps) {
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 250)
    return () => window.clearInterval(timer)
  }, [])

  const elapsedMs = Math.max(0, now - startedAt)
  const elapsedSec = Math.floor(elapsedMs / 1000)
  const percent = Math.min(MAX_PERCENT, (elapsedMs / EXPECTED_MS) * 100)
  const line = lines[Math.floor(elapsedMs / LINE_INTERVAL_MS) % lines.length]

  return (
    <motion.div
      className="flex w-full max-w-4xl items-center gap-4 border-2 border-[oklch(0.3_0.025_110)] px-4 py-3"
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      role="status"
      aria-live="polite"
    >
      {/* 글쓰기 삽화 — 로딩 화면과 같은 화자, 크기만 스트립에 맞춘다 (램프 숨쉬기 톤) */}
      <motion.div
        className="portrait-locket portrait-locket--plain shrink-0"
        animate={{ opacity: [1, 0.7, 1] }}
        transition={{ duration: 2.2, repeat: Infinity, ease: 'easeInOut' }}
        aria-hidden
      >
        <img src={GM_WRITING_ILLUST} alt="" width={56} height={56} draggable={false} />
      </motion.div>

      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <p className="font-pixel truncate text-xs text-[--ink-pale]">{line}</p>
        {/* 진행 바 — 예상치 기준. 상한(95%)에서 멈추고 완료는 이 화면의 사라짐으로 알린다 */}
        <div className="h-2 w-full bg-[oklch(0.2_0.02_130)]" aria-hidden>
          <div className="h-full bg-[--lantern] transition-[width] duration-300" style={{ width: `${percent}%` }} />
        </div>
        <p className="font-pixel text-[11px] text-[--ink-dim]">
          게임마스터가 이번 판의 세계를 빚는 중 — {elapsedSec}초 경과 · {EXPECTED_LABEL}
        </p>
      </div>
    </motion.div>
  )
}
