import { useEffect, useState } from 'react'
import { useReducedMotion } from 'framer-motion'

/**
 * 타이핑 효과 — 모션 감소 설정 시 전체 텍스트 즉시 표시.
 * skip(): 진행 중인 타이핑을 즉시 완료한다 (내용을 빠르게 확인하는 강제 스킵 경로)
 */
export function useTypewriter(
  text: string,
  msPerChar: number = 28,
): { shown: string; done: boolean; skip: () => void } {
  const reducedMotion = useReducedMotion() ?? false
  const [progress, setProgress] = useState({ text, count: 0 })
  // 텍스트가 바뀌면 렌더 중 파생 리셋 (effect 내 동기 setState 금지 — React 공식 패턴)
  if (progress.text !== text) setProgress({ text, count: 0 })

  useEffect(() => {
    if (reducedMotion) return
    const interval = window.setInterval(() => {
      setProgress((p) =>
        p.text !== text || p.count >= text.length ? p : { text, count: p.count + 1 },
      )
    }, msPerChar)
    return () => window.clearInterval(interval)
  }, [text, msPerChar, reducedMotion])

  const skip = () => setProgress({ text, count: text.length })

  if (reducedMotion) return { shown: text, done: true, skip: () => {} }
  const count = progress.text === text ? progress.count : 0
  return { shown: text.slice(0, count), done: count >= text.length, skip }
}
