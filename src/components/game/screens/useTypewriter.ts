import { useEffect, useState } from 'react'
import { useReducedMotion } from 'framer-motion'
import { playSfx } from '../sfx/sfxPlayer'

/**
 * 타이핑 효과 — 모션 감소 설정 시 전체 텍스트 즉시 표시.
 * skip(): 진행 중인 타이핑을 즉시 완료한다 (내용을 빠르게 확인하는 강제 스킵 경로).
 *
 * 타이핑 블립은 이 훅이 낸다 — 프롤로그·에필로그가 같은 훅을 쓰므로 두 화면이 한 규칙을
 * 공유한다 (게임 화면 TypewriterText와 같은 3글자당 1회·저볼륨)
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

  const count = progress.text === text ? progress.count : 0
  // 블립 — 3글자당 1회 (글자당은 귀에 피로하다). 스킵·완료(count === length)는 제외라
  // 강제 스킵이 소리를 몰아 내지 않는다. count 변화당 1회 실행이라 StrictMode 무해
  useEffect(() => {
    if (reducedMotion || count === 0 || count >= text.length) return
    if (count % 3 === 0) playSfx('typing-blip', { volume: 0.3 })
  }, [count, text.length, reducedMotion])

  if (reducedMotion) return { shown: text, done: true, skip: () => {} }
  return { shown: text.slice(0, count), done: count >= text.length, skip }
}
