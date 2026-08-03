// 판정·연출 이벤트 계약 (ART.md 연출 절 확정 스펙의 데이터 형태)
//
// 필드는 core가 이미 반환하는 데이터에 맞춰 설계했다 — 스토어가 로그를 쌓는 지점에서
// 같은 데이터로 FxEvent를 방출하면 연출이 구동된다 (스토어 방출은 khai와 조율,
// 이 브랜치에서는 DEV 데모 트리거로만 재생한다).

import type { EncounterKind, Verdict } from '@/core/types'
import type { Ending } from '@/core/ending'

export type FxEvent =
  /** d20 판정 — 중앙 롤 → 눈금 확정 → 수정치 합산 → 성공/실패 스탬프 */
  | {
      type: 'dice-roll'
      /** 판정 이름 표기 (예: "말빨", "회피", "공격") */
      label: string
      roll: number
      modifier: number
      dc: number
      success: boolean
    }
  /** 인카운터 돌입 — 전투/교섭·보스는 몬스터 팝인, 함정은 씬 떨림 (ART.md) */
  | { type: 'encounter-start'; kind: EncounterKind | 'boss'; monsterName?: string }
  /** GM verdict 리액션 — approve: 초상화 만족 / reject: 셰이크 + 당황 + 입력창 포커스 복귀 */
  | { type: 'verdict'; verdict: Verdict }
  /** 플레이어 피해 — 붉은 비네트 플래시 */
  | { type: 'damage'; amount: number }
  /** 회복 — HP 바 녹색 글로우 */
  | { type: 'heal'; amount: number }
  /** 층 전환 — 암전 → 층 타이틀 카드 → 페이드인 */
  | { type: 'floor-transition'; floor: 1 | 2 | 3; floorName: string }
  /** 보스 등장 — 화면 진동 + 일러스트 줌인 + 보스 대사 단독 출력 */
  | { type: 'boss-intro'; monsterName: string; line: string }

/** 엔딩은 오버레이 연출이 아니라 전용 화면(EndingScreen)으로 재생된다 */
export interface EndingSequenceProps {
  ending: Ending
  epilogue: string
  summary: {
    reachedFloor: number
    persuasionSuccess: number
    persuasionFail: number
  }
}

/** 이벤트별 재생 시간(ms) — 큐 자동 진행 기준. 모션 감소 시엔 결과 표시 최소 시간만 */
export function fxDuration(event: FxEvent, reducedMotion: boolean): number {
  switch (event.type) {
    case 'dice-roll':
      // 굴림 900ms + 감속·스냅(~650ms) + 눈금 확정·합산·스탬프 표시 여유
      return reducedMotion ? 900 : 2800
    case 'encounter-start':
      return reducedMotion ? 400 : 800
    case 'verdict':
      return reducedMotion ? 500 : 1100
    case 'damage':
      return reducedMotion ? 300 : 600
    case 'heal':
      return reducedMotion ? 300 : 900
    case 'floor-transition':
      return reducedMotion ? 900 : 2000
    case 'boss-intro':
      return reducedMotion ? 1200 : 2600
    default: {
      const exhaustive: never = event
      return exhaustive
    }
  }
}
