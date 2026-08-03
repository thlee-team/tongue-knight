import { useCallback, useEffect, useRef, useState } from 'react'
import { useReducedMotion } from 'framer-motion'
import { fxDuration, type FxEvent } from './fxEvents'
import { advanceFx, clearFx, EMPTY_FX_QUEUE, enqueueFx, replaceFx, type FxQueueState } from './fxQueue'

export interface FxController {
  /** 현재 재생 중인 이벤트 (null = 유휴) */
  current: FxEvent | null
  /** 재생 시퀀스 — 재생 컴포넌트 key용 (연속 동일 유형 이벤트의 리마운트 보장) */
  seq: number
  /** 이벤트 재생 요청 — 재생 중이면 뒤에 순차 대기 */
  play: (...events: FxEvent[]) => void
  /** 즉시 교체 재생 — 재생 중·대기 전부 버리고 바로 재생 (데모 트리거용) */
  playNow: (...events: FxEvent[]) => void
  /** 전부 중단 (화면 전환 등) */
  clear: () => void
}

/** FX 큐 재생 훅 — 순수 로직(fxQueue)을 감싸고 이벤트별 재생 시간만큼 자동 진행한다 */
export function useFxQueue(): FxController {
  const [queue, setQueue] = useState<FxQueueState>(EMPTY_FX_QUEUE)
  const reducedMotion = useReducedMotion() ?? false
  const timerRef = useRef<number | null>(null)

  useEffect(() => {
    if (queue.current === null) return
    timerRef.current = window.setTimeout(
      () => setQueue(advanceFx),
      fxDuration(queue.current, reducedMotion),
    )
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current)
    }
  }, [queue, reducedMotion])

  const play = useCallback((...events: FxEvent[]) => {
    setQueue((q) => enqueueFx(q, events))
  }, [])

  const playNow = useCallback((...events: FxEvent[]) => {
    setQueue((q) => replaceFx(q, events))
  }, [])

  const clear = useCallback(() => setQueue(clearFx), [])

  return { current: queue.current, seq: queue.seq, play, playNow, clear }
}
