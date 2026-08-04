// 실플레이 FX 구동 — 로그 diff 소비(포인터) + 게임 상태 diff(인카운터 돌입·층 전환·처치).
// 큐잉만 담당한다: 매핑은 logFx, 재생 페이스는 useFxQueue, 렌더는 Scene/ScreenFxLayer 소유.
// 소비 규약은 docs/UI-STORE-GUIDE.md 4절 — 포인터 초기값·리셋 기준은 스토어의 fxCutoffId
// ("현재 마지막 id로 리셋"하면 로드가 재발동시킨 인카운터 연출이 삼켜진다).

import { useEffect, useRef } from 'react'
import type { LogEntry } from '@/core/log'
import type { FxEvent } from './fxEvents'
import { collectNewLogFx } from './logFx'

export interface LiveFxInput {
  log: LogEntry[]
  /** 새 게임·로드 경계 — 변경 감지 시 포인터·상태 ref 리셋 + 재생 중 연출 중단 */
  fxCutoffId: number
  floor: 1 | 2 | 3 | null
  floorName: string
  /**
   * 활성 인카운터 식별자 (kind:monsterId) — 값이 바뀌는 순간 돌입 연출을 재생한다.
   * 보스는 제외: 보스 등장은 로그 boss-intro cue의 전용 연출로 차별화 (ART.md)
   */
  encounterKey: string | null
  encounterKind: 'combat' | 'negotiation' | null
  monsterId: string | null
  monsterName: string | null
  bossName: string
  /** 처치 판별용 몬스터 HP 조회 — 전투 인카운터가 끝난 순간 상대 HP 0이면 처치다 */
  monsterHpById: Record<string, { hp: number }> | null
}

/** 직전 렌더의 활성 인카운터 — 처치(전투 종료 + HP 0) 판별에 쓴다 */
interface ActiveEncounter {
  key: string
  kind: 'combat' | 'negotiation'
  monsterId: string
  monsterName: string | null
}

export function useLiveFx(
  play: (...events: FxEvent[]) => void,
  clear: () => void,
  input: LiveFxInput,
) {
  const { log, fxCutoffId, floor, floorName, encounterKey, encounterKind, monsterId, monsterName, bossName, monsterHpById } = input
  const boundaryRef = useRef(fxCutoffId)
  const pointerRef = useRef(fxCutoffId) // 구독 시작 시 포인터 = fxCutoffId (가이드 4절)
  const floorRef = useRef(floor)
  const encounterRef = useRef<ActiveEncounter | null>(null)

  useEffect(() => {
    if (boundaryRef.current !== fxCutoffId) {
      // 새 게임·로드 직후 — 백로그 리플레이 방지. 경계는 재발동 로그 방출 전에 그어져
      // 있으므로(스토어 소유) 로드가 재발동시킨 인카운터 연출은 이 리셋 후에도 재생된다
      boundaryRef.current = fxCutoffId
      pointerRef.current = fxCutoffId
      floorRef.current = floor
      encounterRef.current = null
      clear()
    }

    const events: FxEvent[] = []
    // 층 전환 — 로그가 아니라 상태 diff로 유도한다 (가이드 4절: 텍스트 패턴 매칭 금지)
    if (floor !== null && floorRef.current !== null && floor !== floorRef.current) {
      events.push({ type: 'floor-transition', floor, floorName })
    }
    floorRef.current = floor
    // 인카운터 돌입 — 전투/교섭 몬스터 팝인 (함정 떨림은 지각 판정 로그가 신호 — logFx)
    const prevEncounter = encounterRef.current
    if (encounterKey !== null && encounterKey !== prevEncounter?.key && encounterKind !== null) {
      events.push({ type: 'encounter-start', kind: encounterKind, monsterName: monsterName ?? undefined })
    }
    encounterRef.current =
      encounterKey !== null && encounterKind !== null && monsterId !== null
        ? { key: encounterKey, kind: encounterKind, monsterId, monsterName }
        : null
    // 로그 diff — 마지막 소비 id 이후만 큐잉 (id는 세션 내 전역 단조증가)
    events.push(...collectNewLogFx(log, pointerRef.current, { bossName }))
    if (log.length > 0) {
      pointerRef.current = Math.max(pointerRef.current, log[log.length - 1].id)
    }
    // 처치 — 전투 인카운터가 사라졌는데 상대 HP가 0이면 쓰러진 것이다 (도망은 HP > 0).
    // 막타의 monster-hit을 처치 연출로 승격한다: 씬의 실제 스프라이트는 처치 즉시
    // 사라지므로(스토어 상태) 피격 연출이 붙을 대상이 없다 — 대역 스프라이트 붕괴로 대체.
    // 보스 처치는 이 경로가 아니라 클리어 엔딩 화면이 종결을 맡는다 (encounterKey에서 제외)
    if (
      prevEncounter !== null &&
      prevEncounter.kind === 'combat' &&
      encounterKey === null &&
      (monsterHpById?.[prevEncounter.monsterId]?.hp ?? 1) <= 0
    ) {
      let amount: number | undefined
      for (let i = events.length - 1; i >= 0; i--) {
        const event = events[i]
        if (event.type === 'monster-hit') {
          amount = event.amount
          events.splice(i, 1)
          break
        }
      }
      events.push({ type: 'monster-defeat', monsterName: prevEncounter.monsterName ?? undefined, amount })
    }
    if (events.length > 0) play(...events)
  }, [play, clear, log, fxCutoffId, floor, floorName, encounterKey, encounterKind, monsterId, monsterName, bossName, monsterHpById])
}
