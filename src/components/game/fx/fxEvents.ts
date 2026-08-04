// 판정·연출 이벤트 — 로그 엔트리→연출 매핑의 UI 내부 표현 (ART.md 연출 절 확정 스펙).
//
// 별도 방출 채널이 아니다: 연출의 단일 사실 소스는 스토어의 로그 스트림이고(ali-0804c
// 합의 — docs/UI-STORE-GUIDE.md 4절 FX 소비 규약), fx/logFx가 로그·상태 diff를 이
// 타입으로 변환해 재생 큐에 넣는다. DEV 데모 트리거(FxDemoBar)도 같은 타입을 쓴다.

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
