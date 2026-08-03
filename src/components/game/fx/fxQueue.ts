// FX 큐 순수 로직 — 이벤트를 순차 재생한다 (주사위 → 스탬프 → 피해 순서 보장).
// React 훅(useFxQueue)은 이 순수 함수를 감싸기만 한다.

import type { FxEvent } from './fxEvents'

export interface FxQueueState {
  current: FxEvent | null
  pending: FxEvent[]
  /**
   * 재생 시퀀스 — 이벤트가 승격될 때마다 증가한다. 재생 컴포넌트의 React key로 쓰여
   * 같은 종류의 이벤트가 연달아 와도 리마운트(내부 재생 상태 초기화)를 보장한다
   */
  seq: number
}

export const EMPTY_FX_QUEUE: FxQueueState = { current: null, pending: [], seq: 0 }

/** 이벤트 추가 — 재생 중이 없으면 첫 이벤트를 즉시 승격 */
export function enqueueFx(queue: FxQueueState, events: FxEvent[]): FxQueueState {
  if (events.length === 0) return queue
  if (queue.current === null) {
    const [first, ...rest] = events
    return { current: first, pending: [...queue.pending, ...rest], seq: queue.seq + 1 }
  }
  return { current: queue.current, pending: [...queue.pending, ...events], seq: queue.seq }
}

/** 현재 이벤트 종료 — 다음 이벤트 승격 */
export function advanceFx(queue: FxQueueState): FxQueueState {
  if (queue.pending.length === 0) return { current: null, pending: [], seq: queue.seq }
  const [next, ...rest] = queue.pending
  return { current: next, pending: rest, seq: queue.seq + 1 }
}

/** 전체 중단 (화면 전환 등) — seq는 보존해 다음 재생의 key 충돌을 막는다 */
export function clearFx(queue: FxQueueState): FxQueueState {
  return { current: null, pending: [], seq: queue.seq }
}

/** 즉시 교체 재생 — 재생 중·대기 전부 버리고 새 이벤트를 바로 재생 (데모 트리거용) */
export function replaceFx(queue: FxQueueState, events: FxEvent[]): FxQueueState {
  if (events.length === 0) return clearFx(queue)
  const [first, ...rest] = events
  return { current: first, pending: rest, seq: queue.seq + 1 }
}
