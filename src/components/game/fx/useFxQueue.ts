import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useReducedMotion } from 'framer-motion'
import { fxDuration, type FxEvent } from './fxEvents'
import { advanceFx, clearFx, EMPTY_FX_QUEUE, enqueueFx, replaceFx, resumeFx, type FxGate, type FxItem, type FxQueueState } from './fxQueue'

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

/**
 * 나레이션 완료 → 보류 연출 승격 사이의 여운 (ali 실플레이 피드백 — 서술이 끝나고
 * 조우 경고가 뜨기까지 한 박자). reduced-motion은 연출 자체가 짧아 여운도 줄인다
 */
const NARRATION_BEAT_MS = 600
const NARRATION_BEAT_REDUCED_MS = 200

/**
 * FX 큐 재생 훅 — 순수 로직(fxQueue)을 감싸고 이벤트별 재생 시간만큼 자동 진행한다.
 * gate: 승격 게이트 (나레이션 게이트 — fxQueue.FxGate). 식별자가 바뀌면(게이트 개폐)
 * 보류된 선두 이벤트의 승격을 재시도한다. 생략 시 전부 통과
 */
export function useFxQueue(gate?: FxGate): FxController {
  const [queue, setQueue] = useState<FxQueueState>(EMPTY_FX_QUEUE)
  const reducedMotion = useReducedMotion() ?? false
  const timerRef = useRef<number | null>(null)
  // setQueue 콜백(타이머·이벤트 핸들러)에서 최신 게이트를 읽기 위한 latest ref.
  // layout effect 갱신 — 같은 커밋의 후속 layout effect(useLiveFx enqueue)보다 먼저 실행
  const gateRef = useRef<FxGate | undefined>(gate)
  useLayoutEffect(() => {
    gateRef.current = gate
  }, [gate])

  // 타이머는 현재 아이템 참조에만 의존한다 — enqueueFx는 재생 중인 current 참조를
  // 보존하므로(fxQueue 게이트 테스트), 재생 중 새 이벤트가 대기열에 추가돼도 진행 중인
  // 연출의 타이머가 리셋되지 않는다 (Codex 리뷰 P2 PR #27: 연출 중 행동 시 재생 늘어짐)
  const currentItem = queue.current
  useEffect(() => {
    if (currentItem === null || currentItem.event === null) return
    timerRef.current = window.setTimeout(
      () => setQueue((q) => advanceFx(q, gateRef.current)),
      fxDuration(currentItem.event, reducedMotion),
    )
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current)
    }
  }, [currentItem, reducedMotion])

  // 게이트 개폐(식별자 변화) 시 보류된 선두 이벤트 승격 재시도 — resumeFx는 변화가
  // 없으면 원본을 돌려주므로 무한 재렌더가 없다.
  // 승격은 한 박자(NARRATION_BEAT_MS) 쉬고 — 나레이션 타이핑이 끝나자마자 경고·팝인이
  // 바로 이어받으면 호흡이 급하다 (ali 실플레이 피드백 2026-08-06). 게이트를 기다린
  // 이벤트만 이 여운을 갖는다 — 게이트가 이미 열려 있던 enqueue는 즉시 재생 그대로
  useEffect(() => {
    const timer = window.setTimeout(
      () => setQueue((q) => resumeFx(q, gateRef.current)),
      reducedMotion ? NARRATION_BEAT_REDUCED_MS : NARRATION_BEAT_MS,
    )
    return () => window.clearTimeout(timer)
  }, [gate, reducedMotion])

  const play = useCallback((...items: FxItem[]) => {
    setQueue((q) => enqueueFx(q, items, gateRef.current))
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
