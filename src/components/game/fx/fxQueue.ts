// FX 큐 순수 로직 — 이벤트를 순차 재생한다. React 훅(useFxQueue)은 이 순수 함수를
// 감싸기만 한다.
//
// **DEV FX 데모 전용이다** (표시 계층 재설계 후, PR #55): 실게임 연출은 발화 재생기
// (narration/utterancePlayer)가 발화 사이클의 ③ 발사로 직접 재생한다. 이 큐가 갖고
// 있던 나레이션 게이트(FxGate·resumeFx)와 로그 공개 동기화(revealUpTo·공개 마커·
// revealedLogId)는 재생기의 발화 전달(deliveredUpTo)로 대체돼 폐지됐다.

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

/** 대기열 선두를 재생으로 승격한다 (재생 중이면 그대로) */
function promote(queue: FxQueueState): FxQueueState {
  if (queue.current !== null || queue.pending.length === 0) return queue
  const [next, ...rest] = queue.pending
  return { current: next, pending: rest, seq: queue.seq + 1 }
}

/** 현재 이벤트 종료 — 다음 이벤트 승격 */
export function advanceFx(queue: FxQueueState): FxQueueState {
  return promote({ ...queue, current: null })
}

/** 전체 중단 (화면 전환 등) — seq는 보존해 다음 재생의 key 충돌을 막는다 */
export function clearFx(queue: FxQueueState): FxQueueState {
  return { current: null, pending: [], seq: queue.seq }
}

/** 즉시 교체 재생 — 재생 중·대기 전부 버리고 새 이벤트를 바로 재생 (데모 트리거용) */
export function replaceFx(queue: FxQueueState, events: FxEvent[]): FxQueueState {
  const cleared = clearFx(queue)
  if (events.length === 0) return cleared
  return promote({ ...cleared, pending: events })
}
