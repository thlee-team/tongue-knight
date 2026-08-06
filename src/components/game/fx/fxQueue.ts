// FX 큐 순수 로직 — 이벤트를 순차 재생한다 (주사위 → 스탬프 → 피해 순서 보장).
// React 훅(useFxQueue)은 이 순수 함수를 감싸기만 한다.
//
// 로그 공개 동기화: 큐 아이템은 연출 이벤트에 "끝나면 로그 몇 번까지 공개"(revealUpTo)를
// 실어 나른다 — 로그 라인은 그 라인에서 유래한 연출이 끝난 뒤에 공개된다 (결과 스포일러
// 방지 — ali 피드백). event가 null인 아이템은 즉시 소화되는 공개 마커다 (연출 없는 라인).

import type { FxEvent } from './fxEvents'

export interface FxItem {
  /** null = 재생 없는 공개 마커 — 승격 즉시 소화된다 */
  event: FxEvent | null
  /** 이 아이템이 끝날 때 공개할 로그 id 상한 (단조증가로만 적용) */
  revealUpTo?: number
}

export interface FxQueueState {
  current: FxItem | null
  pending: FxItem[]
  /**
   * 재생 시퀀스 — 이벤트가 승격될 때마다 증가한다. 재생 컴포넌트의 React key로 쓰여
   * 같은 종류의 이벤트가 연달아 와도 리마운트(내부 재생 상태 초기화)를 보장한다
   */
  seq: number
  /** 공개된 로그 id 상한 — 이하의 로그만 렌더한다 (단조증가) */
  revealedLogId: number
}

export const EMPTY_FX_QUEUE: FxQueueState = { current: null, pending: [], seq: 0, revealedLogId: -1 }

/**
 * 승격 게이트 — false를 돌려주면 그 이벤트는 승격을 보류하고 대기열에 남는다.
 * 나레이션 게이트(서술 타이핑이 끝나야 경고·팝인이 터진다 — ali 기획)의 접점.
 * revealedLogId = **이 검사 시점**의 공개 상한 (선두 마커 소화분 반영) — 게이트가
 * "방금 공개된 서술까지 타이핑됐는가"를 판단할 근거다. 화면 표시 상태와 비교하면
 * 마커 소화와 React 적용 사이의 같은 틱에서 이전 서술 기준으로 열려버린다
 * (ali 리포트 2026-08-06 — 함정 도착 서술 중 판정 선행). 게이트가 열리면 resumeFx로 재개
 */
export type FxGate = (event: FxEvent, revealedLogId: number) => boolean

const OPEN_GATE: FxGate = () => true

/** 선두의 공개 마커(event: null)를 즉시 소화하고 첫 실제 이벤트를 승격한다 (게이트 통과 시) */
function promote(queue: FxQueueState, gate: FxGate): FxQueueState {
  let { pending, seq, revealedLogId } = queue
  let current = queue.current
  while (current === null && pending.length > 0) {
    const [next, ...rest] = pending
    if (next.event !== null && !gate(next.event, revealedLogId)) break // 보류 — 대기열 선두에 남긴다
    pending = rest
    if (next.event === null) {
      // 공개 마커 — 재생 없이 즉시 공개만 적용
      if (next.revealUpTo !== undefined) revealedLogId = Math.max(revealedLogId, next.revealUpTo)
    } else {
      current = next
      seq += 1
    }
  }
  return { current, pending, seq, revealedLogId }
}

/** 아이템 추가 — 재생 중이 없으면 첫 실제 이벤트를 즉시 승격 (선두 마커는 즉시 소화) */
export function enqueueFx(queue: FxQueueState, items: FxItem[], gate: FxGate = OPEN_GATE): FxQueueState {
  if (items.length === 0) return queue
  return promote({ ...queue, pending: [...queue.pending, ...items] }, gate)
}

/** 현재 이벤트 종료 — 공개 적용 후 다음 이벤트 승격 */
export function advanceFx(queue: FxQueueState, gate: FxGate = OPEN_GATE): FxQueueState {
  const finished = queue.current
  const revealedLogId =
    finished?.revealUpTo !== undefined
      ? Math.max(queue.revealedLogId, finished.revealUpTo)
      : queue.revealedLogId
  return promote({ ...queue, current: null, revealedLogId }, gate)
}

/** 게이트가 열렸을 때 보류된 선두 이벤트의 승격 재시도 — 상태 변화가 없으면 원본 반환 */
export function resumeFx(queue: FxQueueState, gate: FxGate = OPEN_GATE): FxQueueState {
  if (queue.current !== null || queue.pending.length === 0) return queue
  const next = promote(queue, gate)
  return next.current === null && next.revealedLogId === queue.revealedLogId ? queue : next
}

/**
 * 전체 중단 (화면 전환 등) — seq는 보존해 다음 재생의 key 충돌을 막는다.
 * 버려진 아이템의 공개 마커까지 전부 적용한다 — 중단이 로그를 영영 숨기면 안 된다
 */
export function clearFx(queue: FxQueueState): FxQueueState {
  let revealedLogId = queue.revealedLogId
  for (const item of [queue.current, ...queue.pending]) {
    if (item?.revealUpTo !== undefined) revealedLogId = Math.max(revealedLogId, item.revealUpTo)
  }
  return { current: null, pending: [], seq: queue.seq, revealedLogId }
}

/** 즉시 교체 재생 — 재생 중·대기 전부 버리고 새 이벤트를 바로 재생 (데모 트리거용).
    게이트를 타지 않는다 — 데모는 단독 검증 장치라 나레이션 상태와 무관하게 즉시 재생 */
export function replaceFx(queue: FxQueueState, items: FxItem[]): FxQueueState {
  const cleared = clearFx(queue) // 버려지는 공개 마커 적용 (로그 숨김 방지)
  if (items.length === 0) return cleared
  return promote({ ...cleared, pending: items }, OPEN_GATE)
}
