// 실플레이 FX 구동 — 로그 diff 소비(포인터) + 게임 상태 diff(인카운터 돌입·층 전환·처치).
// 큐잉만 담당한다: 매핑은 logFx, 재생 페이스는 useFxQueue, 렌더는 Scene/ScreenFxLayer 소유.
// 소비 규약은 docs/UI-STORE-GUIDE.md 4절 — 포인터 초기값·리셋 기준은 스토어의 fxCutoffId
// ("현재 마지막 id로 리셋"하면 로드가 재발동시킨 인카운터 연출이 삼켜진다).
//
// 로그 공개 동기화: 각 로그 항목의 마지막 연출 아이템에 revealUpTo=항목 id를 실어,
// 로그 라인이 그 라인의 연출 종료와 함께 공개되게 한다 (결과 스포일러 방지 — ali 피드백).
// 연출 없는 라인은 즉시 소화되는 공개 마커(event: null)로 처리한다.

import { useLayoutEffect, useRef } from 'react'
import type { LogEntry } from '@/core/log'
import { fxEventsFromEntry } from './logFx'
import type { FxItem } from './fxQueue'

export interface LiveFxInput {
  log: LogEntry[]
  /** 새 게임·로드 경계 — 변경 감지 시 포인터·상태 ref 리셋 + 재생 중 연출 중단 */
  fxCutoffId: number
  floor: 1 | 2 | 3 | null
  floorName: string
  /** 현재 노드 — 같은 층 내 변화가 이동 전환 연출의 신호다 (UI 폴리싱 ③) */
  nodeId: string | null
  /**
   * 활성 인카운터 식별자 (kind:monsterId) — 값이 바뀌는 순간 돌입 연출을 재생한다.
   * 보스는 제외: 보스 등장은 로그 boss-intro cue의 전용 연출로 차별화 (ART.md)
   */
  encounterKey: string | null
  /** 교섭 인카운터 폐지(khai 결정 2026-08-05) — 팝인 대상은 전투뿐이다 */
  encounterKind: 'combat' | null
  monsterId: string | null
  monsterName: string | null
  bossName: string
  /** 처치 판별용 몬스터 HP 조회 — 전투 인카운터가 끝난 순간 상대 HP 0이면 처치다 */
  monsterHpById: Record<string, { hp: number }> | null
}

/** 직전 렌더의 활성 인카운터 — 처치(전투 종료 + HP 0) 판별에 쓴다 */
interface ActiveEncounter {
  key: string
  kind: 'combat'
  monsterId: string
  monsterName: string | null
  /** 직전 스냅샷의 몬스터 HP — 막타 역적용 상한 (오버킬 피해로 표시가 역상승하지 않게) */
  monsterHp: number
}

export function useLiveFx(
  play: (...items: FxItem[]) => void,
  clear: () => void,
  input: LiveFxInput,
) {
  const { log, fxCutoffId, floor, floorName, nodeId, encounterKey, encounterKind, monsterId, monsterName, bossName, monsterHpById } = input
  const boundaryRef = useRef(fxCutoffId)
  const pointerRef = useRef(fxCutoffId) // 구독 시작 시 포인터 = fxCutoffId (가이드 4절)
  const floorRef = useRef(floor)
  const nodeRef = useRef(nodeId)
  const encounterRef = useRef<ActiveEncounter | null>(null)

  // paint 전에 큐잉한다 (layout effect) — 처치 큐잉이 같은 프레임에 잔류 몬스터 표시로
  // 이어져야 치명타 순간 스프라이트가 한 프레임 사라졌다 나타나는 깜빡임이 없다
  useLayoutEffect(() => {
    if (boundaryRef.current !== fxCutoffId) {
      // 새 게임·로드 직후 — 백로그 리플레이 방지. 경계는 재발동 로그 방출 전에 그어져
      // 있으므로(스토어 소유) 로드가 재발동시킨 인카운터 연출은 이 리셋 후에도 재생된다
      boundaryRef.current = fxCutoffId
      pointerRef.current = fxCutoffId
      floorRef.current = floor
      nodeRef.current = nodeId
      encounterRef.current = null
      clear()
    }

    const items: FxItem[] = []
    // 텔레포트(GM 효과) — 위치 변경이 판정 로그와 한 배치로 도착한다. 전환을 선두에 큐잉하면
    // 원인 굴림·서술보다 암전·목적지가 먼저 재생되어 결과가 선공개되므로, 이 배치의 로그에
    // teleport cue가 있으면 상태 diff 전환은 양보하고 cue의 로그 순서 재생(logFx)에 맡긴다
    // (Codex 리뷰 PR #45. 층 teleport도 동일 — 층 배너 대신 왜곡 전환 한 문법으로 재생)
    const teleportQueued = log.some((e) => e.id > pointerRef.current && e.cue?.type === 'teleport')
    // 층 전환 — 로그가 아니라 상태 diff로 유도한다 (가이드 4절: 텍스트 패턴 매칭 금지)
    const floorChanged = floor !== null && floorRef.current !== null && floor !== floorRef.current
    if (floorChanged && !teleportQueued) {
      items.push({ event: { type: 'floor-transition', floor, floorName } })
    }
    floorRef.current = floor
    // 노드 이동 — 같은 층 내 위치 변화만 (층 전환에는 전용 연출이 이미 붙는다). 이동 버튼·
    // 되감기 없는 이동은 사유 구분 없이 걸음 전환 — teleport만 cue가 순서를 잡는다 (위)
    if (!floorChanged && !teleportQueued && nodeId !== null && nodeRef.current !== null && nodeId !== nodeRef.current) {
      items.push({ event: { type: 'move-transition' } })
    }
    nodeRef.current = nodeId
    // 인카운터 돌입 — 조우 경고(예고 박자) → 전투 몬스터 팝인 (함정 떨림은 지각 판정
    // 로그가 신호 — logFx). 경고가 먼저 인지를 만들고 팝인이 등장을 맡는다 (UI 폴리싱 ②)
    const prevEncounter = encounterRef.current
    if (encounterKey !== null && encounterKey !== prevEncounter?.key && encounterKind !== null) {
      items.push({ event: { type: 'encounter-alert' } })
      items.push({ event: { type: 'encounter-start', kind: encounterKind, monsterName: monsterName ?? undefined } })
    }
    encounterRef.current =
      encounterKey !== null && encounterKind !== null && monsterId !== null
        ? { key: encounterKey, kind: encounterKind, monsterId, monsterName, monsterHp: monsterHpById?.[monsterId]?.hp ?? 0 }
        : null
    // 로그 diff — 마지막 소비 id 이후만, 항목별로 큐잉 (id는 세션 내 전역 단조증가).
    // 항목의 마지막 아이템이 공개 마커를 나른다 — 연출이 없으면 즉시 공개 마커만
    for (const entry of log) {
      if (entry.id <= pointerRef.current) continue
      const events = fxEventsFromEntry(entry, { bossName })
      if (events.length === 0) {
        items.push({ event: null, revealUpTo: entry.id })
      } else {
        events.forEach((event, i) => {
          items.push({ event, revealUpTo: i === events.length - 1 ? entry.id : undefined })
        })
      }
    }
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
      // 막타 monster-hit을 제자리에서 defeat로 교체한다 — 끝에 붙이면 뒤따르는
      // 라인('쓰러뜨렸다')의 공개 마커가 먼저 소화되어 결과가 스포일러된다
      let replaced = false
      for (let i = items.length - 1; i >= 0; i--) {
        const item = items[i]
        if (item.event?.type === 'monster-hit') {
          items[i] = {
            event: {
              type: 'monster-defeat',
              monsterId: prevEncounter.monsterId,
              monsterName: prevEncounter.monsterName ?? undefined,
              amount: item.event.amount, // 팝 표시는 원시 피해 — 로그와 일치
              // 역적용 상한 = 직전 HP — 오버킬 피해로 미터 표시가 역상승하지 않게
              hpLoss: Math.min(item.event.amount, prevEncounter.monsterHp),
            },
            revealUpTo: item.revealUpTo,
          }
          replaced = true
          break
        }
      }
      if (!replaced) {
        items.push({
          event: { type: 'monster-defeat', monsterId: prevEncounter.monsterId, monsterName: prevEncounter.monsterName ?? undefined },
        })
      }
    }
    if (items.length > 0) play(...items)
  }, [play, clear, log, fxCutoffId, floor, floorName, nodeId, encounterKey, encounterKind, monsterId, monsterName, bossName, monsterHpById])
}
