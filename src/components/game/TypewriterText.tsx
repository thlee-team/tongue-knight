// 나레이션 타이핑 공개 — GM이 서사를 실시간으로 읽어주는 느낌을 준다 (ali UI 폴리싱 ①).
// 텍스트가 바뀌면 처음부터 다시 타이핑하고, 클릭하면 즉시 전체 공개(스킵).
// prefers-reduced-motion이면 애니메이션 없이 전체 표시. 스크린리더에는 항상 전문이
// 읽히도록 sr-only 전문 + aria-hidden 타이핑 본문으로 분리한다.

import { useEffect, useMemo, useState } from 'react'
import { useReducedMotion } from 'framer-motion'

interface TypewriterTextProps {
  text: string
  /** 문자당 공개 간격(ms) — 기본 24ms (한 문장 ≈ 1초 안팎) */
  charIntervalMs?: number
  className?: string
}

export default function TypewriterText({ text, charIntervalMs = 24, className }: TypewriterTextProps) {
  const reducedMotion = useReducedMotion() ?? false
  // 코드 포인트 단위 분해 — 한글·이모지 등 서러게이트 쌍이 반쪽으로 잘리지 않는다
  const chars = useMemo(() => Array.from(text), [text])
  const [count, setCount] = useState(() => (reducedMotion ? chars.length : 0))

  // 텍스트 교체 시 처음부터 재타이핑 — effect 대신 렌더 중 리셋 (파생 상태 조정 패턴,
  // docs/CODING-GUIDE·AGENTS 리뷰 규칙: useEffect+setState 동기화 금지)
  const [prevText, setPrevText] = useState(text)
  if (prevText !== text) {
    setPrevText(text)
    setCount(reducedMotion ? chars.length : 0)
  }

  useEffect(() => {
    if (reducedMotion) return
    const timer = window.setInterval(() => {
      setCount((c) => {
        if (c >= chars.length) {
          window.clearInterval(timer)
          return c
        }
        return c + 1
      })
    }, charIntervalMs)
    return () => window.clearInterval(timer)
  }, [text, chars.length, charIntervalMs, reducedMotion])

  const typing = count < chars.length
  return (
    // 타이핑 중 클릭 = 스킵 (버튼 대신 본문 자체 — 대사창 관례). 완료 후에는 무반응
    <p
      className={className}
      onClick={typing ? () => setCount(chars.length) : undefined}
      title={typing ? '클릭하면 전부 표시' : undefined}
    >
      <span className="sr-only">{text}</span>
      <span aria-hidden>
        {chars.slice(0, count).join('')}
        {typing && (
          <span className="animate-pulse" aria-hidden>
            ▌
          </span>
        )}
      </span>
    </p>
  )
}
