// FX 큐 순수 로직 — 이벤트를 순차 재생한다 (주사위 → 스탬프 → 피해 순서 보장).
// React 훅(useFxQueue)은 이 순수 함수를 감싸기만 한다.

import type { FxEvent } from './fxEvents'

export interface FxQueueState {
  current: FxEvent | null
  pending: FxEvent[]
}

export const EMPTY_FX_QUEUE: FxQueueState = { current: null, pending: [] }

/** 이벤트 추가 — 재생 중이 없으면 첫 이벤트를 즉시 승격 */
export function enqueueFx(queue: FxQueueState, events: FxEvent[]): FxQueueState {
  if (events.length === 0) return queue
  if (queue.current === null) {
    const [first, ...rest] = events
    return { current: first, pending: [...queue.pending, ...rest] }
  }
  return { current: queue.current, pending: [...queue.pending, ...events] }
}

/** 현재 이벤트 종료 — 다음 이벤트 승격 */
export function advanceFx(queue: FxQueueState): FxQueueState {
  if (queue.pending.length === 0) return EMPTY_FX_QUEUE
  const [next, ...rest] = queue.pending
  return { current: next, pending: rest }
}

/** 전체 중단 (화면 전환 등) */
export function clearFx(): FxQueueState {
  return EMPTY_FX_QUEUE
}
