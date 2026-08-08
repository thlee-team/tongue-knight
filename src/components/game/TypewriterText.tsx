// 나레이션 타이핑 공개 — GM이 서사를 실시간으로 읽어주는 느낌을 준다 (ali UI 폴리싱 ①).
// 텍스트가 바뀌면 처음부터 다시 타이핑하고, 클릭하면 즉시 전체 공개(스킵).
// prefers-reduced-motion이면 애니메이션 없이 전체 표시. 스크린리더에는 항상 전문이
// 읽히도록 sr-only 전문 + aria-hidden 타이핑 본문으로 분리한다.

import { useEffect, useMemo, useState } from 'react'
import { useReducedMotion } from 'framer-motion'
import { playSfx } from './sfx/sfxPlayer'

interface TypewriterTextProps {
  text: string
  /** 문자당 공개 간격(ms) — 기본 24ms (한 문장 ≈ 1초 안팎) */
  charIntervalMs?: number
  /**
   * 타이핑 완료 통지 (스킵·reduced-motion 포함) — 발화 재생기 typingDone(①→②)의 신호.
   * **어느 발화의 완료인지(runSeq)를 함께 싣는다** — 수신 측이 통지를 "그 시점에 소비
   * 가능한가"로 판정하면 시점이 어긋난 통지가 유실되고 재통지 계기가 없어 교착한다
   * (실플레이 2026-08-08: 재방문 도착에서 재생기가 typing에 영구 정지). 통지는 edge지만
   * 발화 식별자가 붙어 있으면 수신 측이 레벨로 보관했다가 제 단계에서 적용할 수 있다
   */
  onDone?: (text: string, runSeq: number) => void
  /** 외부 스킵 신호 — 값이 바뀔 때마다 클릭 스킵과 동일하게 즉시 전체 공개 (Space 바인딩) */
  skipSeq?: number
  /** true면 이번 텍스트를 타이핑 없이 즉시 전체 표시 — 재방문 노드 도착 나레이션 (ali 요청) */
  instant?: boolean
  /**
   * 발화 식별자 (재생기 cycleSeq) — 값이 바뀌면 **같은 문구여도** 새 발화로 재낭독하고
   * 완료를 다시 통지한다 (빈 노드끼리 층 분위기 문구가 동일하면 텍스트 비교만으로는
   * 도착 낭독이 생략되어 사이클이 교착된다 — 舊 sceneResetArmed와 같은 문제의 해법)
   */
  runSeq?: number
  className?: string
}

export default function TypewriterText({ text, charIntervalMs = 24, onDone, skipSeq = 0, instant = false, runSeq = 0, className }: TypewriterTextProps) {
  const reducedMotion = useReducedMotion() ?? false
  // 코드 포인트 단위 분해 — 한글·이모지 등 서러게이트 쌍이 반쪽으로 잘리지 않는다
  const chars = useMemo(() => Array.from(text), [text])
  const [count, setCount] = useState(() => (reducedMotion ? chars.length : 0))

  // 텍스트 교체 시 처음부터 재타이핑 — effect 대신 렌더 중 리셋 (파생 상태 조정 패턴,
  // docs/CODING-GUIDE·AGENTS 리뷰 규칙: useEffect+setState 동기화 금지).
  // 예외 — 새 텍스트가 기존 텍스트의 **연장**이면 진행 위치를 유지하고 이어 타이핑한다
  // (결과 서술 묶음이 로그 공개를 따라 자랄 때 전체 재타이핑 방지 — ali 피드백 2026-08-06)
  const [prevText, setPrevText] = useState(text)
  if (prevText !== text) {
    setPrevText(text)
    if (reducedMotion || instant) setCount(chars.length)
    else if (!text.startsWith(prevText)) setCount(0)
    // 연장이면 count 유지 — 완료 상태였다면 덧붙은 구간부터 타이핑이 재개된다
  }

  // 발화 교체 신호 — 같은 문구의 새 발화는 처음부터 재낭독한다 (텍스트가 바뀐 경우는
  // 위 텍스트 교체 블록이 이미 처리 — 여기는 "텍스트 동일 + 새 발화"만 담당)
  const [prevRunSeq, setPrevRunSeq] = useState(runSeq)
  if (prevRunSeq !== runSeq) {
    setPrevRunSeq(runSeq)
    if (prevText === text) setCount(reducedMotion || instant ? chars.length : 0)
  }

  // 외부 스킵 신호 — 같은 렌더 중 조정 패턴 (텍스트 교체와 동시에 오면 교체 리셋이 우선)
  const [prevSkipSeq, setPrevSkipSeq] = useState(skipSeq)
  if (prevSkipSeq !== skipSeq) {
    setPrevSkipSeq(skipSeq)
    if (prevText === text && prevRunSeq === runSeq) setCount(chars.length)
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
  }, [text, runSeq, chars.length, charIntervalMs, reducedMotion])

  const typing = count < chars.length

  // 타이핑 블립 — 3글자당 1회 (글자당은 귀에 피로하다). 스킵·즉시 표시·완료 시점은
  // typing이 이미 false라 울리지 않는다. count 변화당 1회 실행이라 StrictMode 무해
  useEffect(() => {
    if (count > 0 && typing && count % 3 === 0) playSfx('typing-blip', { volume: 0.3 })
  }, [count, typing])

  // 완료 통지 — 타이핑이 끝난 텍스트를 부모(발화 재생기)에 알린다.
  // runSeq 의존 포함: 같은 문구의 새 발화도 완료를 다시 통지해야 사이클이 진행된다.
  // onDone은 안정 참조를 전달할 것 (컨테이너 useCallback) — 재생성되면 재통지된다
  useEffect(() => {
    if (!typing) onDone?.(text, runSeq)
  }, [typing, text, onDone, runSeq])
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
