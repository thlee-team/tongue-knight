import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useReducedMotion } from 'framer-motion'
import { fxDuration, type FxEvent } from './fxEvents'
import { advanceFx, clearFx, EMPTY_FX_QUEUE, enqueueFx, replaceFx, type FxItem, type FxQueueState } from './fxQueue'

export interface FxController {
  /** 현재 재생 중인 이벤트 (null = 유휴) */
  current: FxEvent | null
  /** 재생 시퀀스 — 재생 컴포넌트 key용 (연속 동일 유형 이벤트의 리마운트 보장) */
  seq: number
  /** 공개된 로그 id 상한 — 로그 렌더는 이 이하만 (연출 종료와 동기화, fxQueue 참조) */
  revealedLogId: number
  /**
   * 아직 재생을 시작하지 않은 대기 이벤트 (재생 중인 current 제외) — HP 등 미터 표시를
   * 연출에 동기화할 때 "미래 변화량"을 역적용하는 근거 (결과 스포일러 방지)
   */
  pendingEvents: FxEvent[]
  /** 아이템(이벤트 + 공개 마커) 재생 요청 — 재생 중이면 뒤에 순차 대기 */
  play: (...items: FxItem[]) => void
  /** 즉시 교체 재생 — 재생 중·대기 전부 버리고 바로 재생 (데모 트리거용) */
  playNow: (...events: FxEvent[]) => void
  /** 전부 중단 (화면 전환 등) — 대기 중이던 공개 마커는 전부 적용된다 */
  clear: () => void
}

/** FX 큐 재생 훅 — 순수 로직(fxQueue)을 감싸고 이벤트별 재생 시간만큼 자동 진행한다 */
export function useFxQueue(): FxController {
  const [queue, setQueue] = useState<FxQueueState>(EMPTY_FX_QUEUE)
  const reducedMotion = useReducedMotion() ?? false
  const timerRef = useRef<number | null>(null)

  useEffect(() => {
    if (queue.current === null || queue.current.event === null) return
    timerRef.current = window.setTimeout(
      () => setQueue(advanceFx),
      fxDuration(queue.current.event, reducedMotion),
    )
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current)
    }
  }, [queue, reducedMotion])

  const play = useCallback((...items: FxItem[]) => {
    setQueue((q) => enqueueFx(q, items))
  }, [])

  const playNow = useCallback((...events: FxEvent[]) => {
    setQueue((q) => replaceFx(q, events.map((event) => ({ event }))))
  }, [])

  const clear = useCallback(() => setQueue(clearFx), [])

  const pendingEvents = useMemo(
    () => queue.pending.map((item) => item.event).filter((event): event is FxEvent => event !== null),
    [queue.pending],
  )

  return {
    current: queue.current?.event ?? null,
    seq: queue.seq,
    revealedLogId: queue.revealedLogId,
    pendingEvents,
    play,
    playNow,
    clear,
  }
}
