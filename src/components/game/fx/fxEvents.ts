// 판정·연출 이벤트 — 로그 엔트리→연출 매핑의 UI 내부 표현 (ART.md 연출 절 확정 스펙).
//
// 별도 방출 채널이 아니다: 연출의 단일 사실 소스는 스토어의 로그 스트림이고(ali-0804c
// 합의 — docs/UI-STORE-GUIDE.md 4절 FX 소비 규약), fx/logFx가 로그·상태 diff를 이
// 타입으로 변환해 재생 큐에 넣는다. DEV 데모 트리거(FxDemoBar)도 같은 타입을 쓴다.

import type { EncounterKind, Verdict } from '@/core/types'
import type { EndingInfo } from '@/core/ending'

export type FxEvent =
  /** d20 판정 — 중앙 롤 → 눈금 확정 → (박자) → 성공/실패 스탬프 */
  | {
      type: 'dice-roll'
      /** 판정 이름 표기 (예: "말빨", "회피", "공격") */
      label: string
      roll: number
      /**
       * 수정치 — 굴림의 구조화 기록으로 싣되 **오버레이는 렌더하지 않는다**
       * (khai 2026-08-07): 합산 표기(`4 + 2 = 6`)는 눈금과 DC를 더해 되풀이할 뿐이라
       * 걷어냈고, 전체 정산은 모험 기록 줄이 싣는다 (core log의 dice·attackRoll 토큰)
       */
      modifier: number
      dc: number
      success: boolean
      /**
       * full = 유저 결정 굴림(설득·해제)의 정식 롤, quick = 자동 굴림(공격·회피)의
       * 압축 롤 — 모든 d20에 굴림 연출을 붙이되(ali 기획) 자동 진행 페이스를 지킨다
       */
      variant: 'full' | 'quick'
      /** 굴리는 쪽 — 주사위 색 구분 (플레이어=랜턴 앰버 / 몬스터=보라, ali 2026-08-05) */
      roller: 'player' | 'monster'
    }
  /** 주도권 대결 굴림 — 양쪽 d20 동시 롤 → 눈금 확정 → 주도권 스탬프 (RULES.md 4절 턴 순서.
      표기는 '주도권' — '선공'은 전투를 강제하는 어감이라 설득 컨셉과 안 맞음, ali 결정) */
  | { type: 'initiative-roll'; playerRoll: number; monsterRoll: number; first: 'player' | 'monster'; monsterName?: string }
  /** 몬스터 피격 — 스프라이트 플래시+떨림, 피해 숫자 팝 (타격감 — ali 기획).
      monsterId는 씬에 실물 스프라이트가 없는 경로(FX 데모)의 피격 대역 외형 근거 */
  | { type: 'monster-hit'; amount: number; monsterId?: string }
  /** 몬스터 처치 — 스프라이트 플래시 → 붕괴 + 파편 (막타의 monster-hit을 승격 — 전투 종결감).
      씬의 실제 스프라이트는 처치 즉시 사라지므로 연출 레이어가 대역 스프라이트로 재생한다.
      monsterId는 대기 중 잔류 표시(lingering)의 근거 — 큐가 곧 "누가 쓰러지는 중인가"의 소스.
      amount = 막타 원시 피해(팝 표시, 로그와 일치) / hpLoss = 실제 HP 감소(미터 역적용 —
      오버킬이면 amount보다 작다) */
  | { type: 'monster-defeat'; monsterId?: string; monsterName?: string; amount?: number; hpLoss?: number }
  /** 조우 경고 — 팝인 직전의 예고 박자: 씬 어둠 펄스 + 중앙 '!' (인지 먼저, 등장은 다음 —
      ali UI 폴리싱 ②). useLiveFx가 전투 encounter-start 앞에 자동 큐잉한다 */
  | { type: 'encounter-alert' }
  /** 함정 발견 — 진입 시 예고 어휘: 발밑 위험 글로우 + 하단 '!' (ali UI 폴리싱 ④).
      발동(해제 실패)은 encounter-start kind='trap'의 떨림+플래시가 맡는다 */
  | { type: 'trap-alert' }
  /** 인카운터 돌입 — 전투/교섭·보스는 몬스터 팝인, 함정은 씬 떨림 (ART.md).
      팝인은 씬의 실제 스프라이트가 재생한다(ScenePanel) — 씬에 몬스터가 없는 경로(FX
      데모)만 SceneFxLayer가 대역 스프라이트로 재생하며, monsterId는 그 대역의 외형 근거 */
  | { type: 'encounter-start'; kind: EncounterKind | 'boss'; monsterId?: string; monsterName?: string }
  /** 아이템 획득 — 씬에 아이콘·이름 칩 팝 + 인벤토리 슬롯 글로우 (ali UI 폴리싱 ⑦).
      names는 획득 라인의 item 토큰 표기 그대로 (스택이면 '골드 ×10' — 로그와 일치) */
  | { type: 'item-gain'; names: string[] }
  /** 노트 기록 획득(단서) — 아이템 획득과 같은 문법: 씬에 노트 카드 팝 + 노트 버튼 글로우.
      texts는 획득 라인의 clue 토큰 표기 그대로 (단서 서술 문구) */
  | { type: 'note-gain'; texts: string[] }
  /** GM verdict 리액션 — approve: 초상화 만족 / reject: 셰이크 + 당황 + 입력창 포커스 복귀 */
  | { type: 'verdict'; verdict: Verdict }
  /** 플레이어 피해 — 붉은 비네트 플래시 */
  | { type: 'damage'; amount: number }
  /** 회복 — HP 바 녹색 글로우 */
  | { type: 'heal'; amount: number }
  /** 능력치 영구 상승 — 회복과 같은 연출 어휘(녹색 팝·스파클·비네트)를 쓰되 HP 표기·
      HP 미터 반영이 없다 (말빨의 비약 "+2 HP" 오표기 — ali 리포트 2026-08-07 실플레이 2R).
      label은 능력치 표시 이름 (core STAT_LABELS — "말빨" 등) */
  | { type: 'stat-gain'; amount: number; label: string }
  /** 노드 이동 — 씬 짧은 암전 스텝 + 걸음 줌 (즉시 전환 체감 보완 — ali UI 폴리싱 ③).
      층 전환(floor-transition)의 경량판: 같은 층 내 이동에만 붙는다 */
  | { type: 'move-transition' }
  /** 층 전환 — 암전 → 층 타이틀 카드 → 페이드인 */
  | { type: 'floor-transition'; floor: 1 | 2 | 3; floorName: string }
  /** 보스 등장 — 화면 진동 + 일러스트 줌인 + "보스와 조우했다" 배너 (등장 서술 낭독은
      GM 발화가 담당한다 — 중복 표기 제거, ali 확정 2026-08-07) */
  | { type: 'boss-intro'; monsterName: string }

/**
 * 나레이션 게이트 대상 — 씬 서술이 빌드업이고 이 연출이 그 결말인 이벤트들 (ali 기획:
 * 서술이 긴장을 깔고 → 타이핑이 끝나면 → 경고·팝인·획득이 터진다. 인트로 서술에
 * 등장·발견이 포함되어 있어 연출이 먼저 나가면 서사가 스포일러된다).
 * 판정·피해·이동/층 전환은 게이트 대상이 아니다 — 이동은 반대로 "도착 후 서술"이 맞다
 */
export function isNarrationGatedFx(event: FxEvent): boolean {
  switch (event.type) {
    case 'encounter-alert':
    case 'encounter-start':
    case 'trap-alert':
    case 'boss-intro':
    case 'item-gain':
    case 'note-gain':
      return true
    default:
      return false
  }
}

/**
 * 대기 중(미재생) 이벤트가 나를 HP 변화량의 역적용 값 — 미터 표시를 연출 시점에
 * 동기화한다: 표시 HP = 실제 HP + 대기 피해 − 대기 회복 (클램프는 표시 측 책임).
 * 해당 연출이 시작되는 순간 대기에서 빠지므로 바가 연출과 동시에 움직인다.
 * 큐가 비면 조정 0 — 표시가 실제값과 항상 재수렴한다 (드리프트 없음)
 */
export function pendingHpAdjust(events: FxEvent[]): { player: number; monster: number } {
  let player = 0
  let monster = 0
  for (const event of events) {
    switch (event.type) {
      case 'damage':
        player += event.amount
        break
      case 'heal':
        player -= event.amount
        break
      case 'monster-hit':
        monster += event.amount
        break
      case 'monster-defeat':
        // 막타 — 처치 연출 전까지 피격 전 수치 유지. 역적용은 실제 감소량(hpLoss) 기준
        monster += event.hpLoss ?? event.amount ?? 0
        break
      default:
        break
    }
  }
  return { player, monster }
}

/** 엔딩은 오버레이 연출이 아니라 전용 화면(EndingScreen)으로 재생된다 */
export interface EndingSequenceProps {
  ending: EndingInfo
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
      // full: 굴림 900ms + 감속·스냅(물리 가변, 폴백 상한 +900ms) + 합산·스탬프 표시 여유.
      // 스탬프 표시 창을 항상 확보해야 성공/실패 구분이 잘리지 않는다 (실플레이 발견).
      // quick: 굴림 350ms로 압축 — 자동 전투 턴 페이스 보호 (감속·스냅은 물리라 동일)
      if (event.variant === 'quick') return reducedMotion ? 700 : 2100
      return reducedMotion ? 900 : 3200
    case 'initiative-roll':
      // 양쪽 동시 압축 롤 + 주도권 스탬프 여유
      return reducedMotion ? 1000 : 2200
    case 'monster-hit':
      return reducedMotion ? 300 : 600
    case 'monster-defeat':
      // 플래시 → 붕괴 → 파편 소산까지
      return reducedMotion ? 500 : 1300
    case 'encounter-alert':
      // 경고 배너("몬스터와 만났다!!")가 박히고 어둠 펄스가 도는 한 박자 — 문구를 읽을
      // 시간을 확보하고 팝인(다음 이벤트)이 이어받는다
      return reducedMotion ? 300 : 900
    case 'trap-alert':
      // 발밑 글로우가 고동치고 경고 배너("함정 발견!")에서 선택지(trap-choice)로 시선 이동
      return reducedMotion ? 300 : 900
    case 'encounter-start':
      return reducedMotion ? 400 : 800
    case 'item-gain':
      // 칩 팝 + 슬롯 글로우가 한 번 고동칠 시간 — 탐사 페이스를 막지 않는 길이
      return reducedMotion ? 400 : 1000
    case 'note-gain':
      // 아이템 획득과 같은 페이스 — 카드 팝 + 노트 버튼 글로우 한 고동
      return reducedMotion ? 400 : 1000
    case 'verdict':
      return reducedMotion ? 500 : 1100
    case 'damage':
      return reducedMotion ? 300 : 600
    case 'heal':
      return reducedMotion ? 300 : 900
    case 'stat-gain':
      // 회복과 같은 페이스 — 수치 팝 + 스파클 상승 한 고동
      return reducedMotion ? 300 : 900
    case 'move-transition':
      // 암전 유지 → 걸음 줌과 함께 새 장소 공개 (탐사 페이스를 해치지 않는 길이)
      return reducedMotion ? 250 : 700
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
