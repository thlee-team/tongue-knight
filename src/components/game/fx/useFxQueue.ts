// FX 큐 재생 훅 — DEV FX 데모 전용 (fxQueue 헤더 참조). 실게임 연출은 발화 재생기가
// 직접 재생한다.

import { useCallback, useEffect, useRef, useState } from 'react'
import { useReducedMotion } from 'framer-motion'
import { fxDuration, type FxEvent } from './fxEvents'
import { advanceFx, EMPTY_FX_QUEUE, replaceFx, type FxQueueState } from './fxQueue'

export interface FxController {
  /** 현재 재생 중인 이벤트 (null = 유휴) */
  current: FxEvent | null
  /** 재생 시퀀스 — 재생 컴포넌트 key용 (연속 동일 유형 이벤트의 리마운트 보장) */
  seq: number
  /** 즉시 교체 재생 — 재생 중·대기 전부 버리고 바로 재생 (데모 트리거) */
  playNow: (...events: FxEvent[]) => void
}

/**
 * FX 큐 재생 훅 — 순수 로직(fxQueue)을 감싸고 이벤트별 재생 시간만큼 자동 진행한다
 */
export function useFxQueue(): FxController {
  const [queue, setQueue] = useState<FxQueueState>(EMPTY_FX_QUEUE)
  const reducedMotion = useReducedMotion() ?? false
  const timerRef = useRef<number | null>(null)

  const currentEvent = queue.current
  useEffect(() => {
    if (currentEvent === null) return
    timerRef.current = window.setTimeout(() => setQueue(advanceFx), fxDuration(currentEvent, reducedMotion))
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current)
    }
  }, [currentEvent, reducedMotion])

  const playNow = useCallback((...events: FxEvent[]) => {
    setQueue((q) => replaceFx(q, events))
  }, [])

  return { current: queue.current, seq: queue.seq, playNow }
}
