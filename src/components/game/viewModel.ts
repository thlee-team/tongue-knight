// 게임 화면 뷰모델 — 화면이 소비하는 순수 데이터 타입 (ART.md 인터페이스 절).
// core GameState에서 유도 가능한 형태로 설계하되, React·core 어느 쪽에도 의존하지 않는다.
// (예외 2개만 core 타입을 그대로 쓴다 — Item: 인벤토리 6칸 구조가 RULES.md 7절과 동일,
//  LogEntry: 로그 렌더 계약이 core/log.ts 태그드 세그먼트로 확정 — UI-STORE-GUIDE 4절)

import type { LogEntry } from '@/core/log'
import type { Item } from '@/core/types'

/** 오토맵 노드의 안개 3단계 — 이 외의 노드는 뷰모델에 아예 포함되지 않는다 (완전한 어둠) */
export type MapNodeVisibility = 'current' | 'visited' | 'frontier'

/** 방문한 노드에 표시되는 마커 (발견 후 표시 — ART.md) */
export type MapMarker = 'start' | 'end' | 'encounter' | 'treasure' | 'boss'

export interface MapNodeVM {
  id: string
  /** 격자 좌표 — col은 층 내 가로 배치, row 0이 시작(아래), 커질수록 위 */
  col: number
  row: number
  visibility: MapNodeVisibility
  /** frontier 노드는 마커를 갖지 않는다 (?로만 보임) */
  marker?: MapMarker
}

export interface MapEdgeVM {
  fromId: string
  toId: string
  /** solid = 양끝 방문, dashed = 한쪽이 frontier */
  style: 'solid' | 'dashed'
}

export interface AutoMapVM {
  floor: 1 | 2 | 3
  floorName: string
  nodes: MapNodeVM[]
  edges: MapEdgeVM[]
  /** 격자 크기 (렌더링 좌표 계산용) */
  cols: number
  rows: number
}

/** 이동 버튼의 씬 내 방위 — 오토맵 상대 위치에서 유도 (위=전진/아래=후퇴/좌우=옆 통로) */
export type MoveDirection = 'up' | 'down' | 'left' | 'right'

/** 씬 가장자리 이동 버튼 — 방위에 맞는 씬 위치(상/하/좌/우)에 배치된다 */
export interface MoveTargetVM {
  nodeId: string
  label: string
  direction: MoveDirection
  /** 목적지 방문 여부 — 미탐색(frontier)은 랜턴 액센트 + ?로 구분 (오토맵과 같은 어휘) */
  visited: boolean
}

/** 씬 안의 행동 버튼 — strong은 행동 실행과 같은 위계의 강조 (층 이동) */
export interface SceneActionVM {
  id: GameActionId
  label: string
  strong?: boolean
  /** AP 비용 배지 (전투 행동 전용 — RULES.md 4절 비용표). 없으면 배지 미표시 */
  cost?: number
}

export interface MonsterSpriteVM {
  monsterId: string
  name: string
  /** 보스는 전용 일러스트 대상 — 회색조 베이스·틴트를 적용하지 않는다 (ART.md 틴트 절) */
  isBoss: boolean
  /** 생명력은 공개 정보 (RULES.md 3절 살펴보기 공개 범위) — 스프라이트 위 체력바 표기 */
  hp: number
  maxHp: number
  /** 방어 태세 (combat.monsterDefendActive) — 실드 아이콘 표시 근거 (decisions/0017) */
  defending: boolean
  /** 우물쭈물 중 (combat.monsterIdleStreak > 0) — 땀 애니메이션 루프, 해제 시 클래스 제거 */
  fidgeting: boolean
}

/**
 * 씬 배경 종류 — 노드의 보이는 출구 집합(전진 f / 좌 l / 우 r — 후퇴는 등 뒤)과
 * 특수 씬 2종 (ali 결정: 씬은 실제 출구 구성과 정합해야 한다 — 이동 버튼 방위와 일치).
 * fr·r은 전용 에셋 없이 fl·l의 좌우 반전으로 커버한다 (gameAssets 소유)
 */
export type SceneBackgroundKind =
  | 'f' | 'l' | 'r' | 'fl' | 'fr' | 'lr' | 'flr' | 'dead' | 'stairs'
  | 'boss' // 보스방 전용 (3층 끝 — 거대 공동, LORE 3절). 출구 집합보다 콘텐츠가 우선

export interface SceneVM {
  /** 씬 패널 헤더의 현재 장소 표기 (예: "1층 — 입구 갱도") */
  locationLabel: string
  /** 배경 에셋 선택 기준 — 층 × 출구 구성. 에셋 유무·반전은 gameAssets가 해석한다 */
  background: { floor: 1 | 2 | 3; kind: SceneBackgroundKind }
  /** 씬 비주얼 아래 고정 영역에 표시되는 GM 묘사 텍스트 */
  description: string
  /** 배경 에셋이 없는 층의 플레이스홀더 표기 (갱도/광차 선로/계단/거대 공동) */
  backgroundHint: string
  monster: MonsterSpriteVM | null
  /**
   * 승인된 설득의 주사위 대기 — 판정 대기 카드(GmPendingCard)의 결정 상태로 노출된다:
   * 굴림 버튼 + DC + 굴리지 않는다(파기) (RULES.md 3절: 굴림 확정은 유저의 결정,
   * ali UI 폴리싱 ⑧ — 대기→결과→굴림이 같은 카드·같은 위치).
   * apCost는 전투 중에만 동봉 (RULES.md 4절 개정 — 3 AP 차감은 굴림 시점, 파기는 무비용).
   * expected = 승인 서술(성공 시 기대 전개) — 낭독하지 않고 카드가 표시 전담 (ali 확정
   * 2026-08-07: 굴림 성공 시의 결과 예측이라 판정 대기 카드의 정보다)
   */
  dicePrompt: { dc: number; apCost?: number; expected?: string } | null
  /** 플레이어 턴 잔여 AP (0~3) — 전투 행동 패널의 점 게이지 표기. 전투 외·몬스터 턴은 null */
  combatAp: number | null
  /** 씬 중앙 액션 — 층 이동(strong)·조사·획득. 겹치지 않게 세로 스택으로 렌더 */
  centerActions: SceneActionVM[]
  /** 인카운터 행동 — 씬 우하단 패널 (공격/도망/함정 선택/물러서기, RULES.md 3절 선택지) */
  encounterActions: SceneActionVM[]
  moveTargets: MoveTargetVM[]
}

/**
 * 로그는 core의 태그드 세그먼트 모델을 그대로 소비한다 (렌더 계약: UI-STORE-GUIDE 4절).
 * 뷰모델에 담기는 entries는 채널 필터가 끝난 상태다 (dev 채널은 IS_DEV에서만 포함)
 */
export interface LogVM {
  entries: LogEntry[]
  objective: string
}

/**
 * 화면이 발생시키는 행동 식별자 — 컨테이너가 스토어 액션으로 매핑한다 (exhaustive switch).
 * 어떤 행동이 노출되는가는 deriveViewModel이 국면(셀렉터) 기준으로 결정한다
 */
export type GameActionId =
  | 'attack'
  | 'defend' // 턴 소비, 다음 몬스터 공격 1회에 방어력 +5 (RULES.md 4절)
  | 'combat-wait' // 턴 소비, 효과 없음 — 상황 관망 (RULES.md 4절)
  | 'flee'
  | 'trap-disarm'
  | 'trap-pass'
  | 'advance-description'
  | 'pickup'
  | 'collect-clue'
  | 'next-floor'
  | 'use-heal-item' // 전투 중 회복 물약 사용 — 첫 회복 아이템 슬롯 사용 (컨테이너가 슬롯 해석)

/** 개체 살펴보기 공개 정보 (RULES.md 3절 — 이름/성격/말버릇/생명력/공격력/방어력, 말빨·운 비공개) */
export interface MonsterDetailVM {
  name: string
  personality: string
  habit: string
  hp: number
  attack: number
  defense: number
}

/** 자유행동 입력창 상태 — 평상시 비활성, 가능 국면에서만 활성 (RULES.md 3절) */
export interface FreeActionVM {
  enabled: boolean
  /** 잔여 사용 횟수 (최대 3) */
  remainingUses: number
  /** 현재 사용 횟수 내 잔여 재시도 (최대 2) — 사용 중이 아니면 null */
  remainingRetries: number | null
  /**
   * 승인된 제안의 주사위 대기 — 굴림 확정은 유저의 결정 (RULES.md 3절).
   * true면 굴림 버튼을 노출한다. 입력창(enabled)과 독립 — 사용횟수 소진 후에도 굴림은 가능
   */
  awaitingDice: boolean
  placeholder: string
}

export interface StatusVM {
  name: string
  hp: number
  maxHp: number
  /** 말빨 — 게임 정체성 스탯 (설득 판정, RULES.md 2절). 초상 배지에 상시 표시 */
  tongue: number
  /** 초상화 표정 — verdict 리액션 3종 (ART.md) */
  portrait: 'neutral' | 'pleased' | 'flustered'
  /** 플레이어 방어 태세 (combat.defendActive) — 초상 로켓의 픽셀 방패 표시 근거 (RULES.md 4절) */
  defending: boolean
  freeAction: FreeActionVM
}

export interface GameScreenVM {
  map: AutoMapVM
  scene: SceneVM
  log: LogVM
  status: StatusVM
  /** 씬 몬스터 살펴보기 데이터 — 씬에 몬스터가 없으면 null (RULES.md 3절) */
  monsterDetail: MonsterDetailVM | null
  /** 노트 — 획득한 단서·기록 (RULES.md 9절) */
  notes: string[]
  /** 확인하지 않은 새 노트 기록 존재 — 노트 버튼 레드닷 (selectHasUnseenNotes) */
  hasUnseenNotes: boolean
  /** 인벤토리 6칸 고정, 빈 칸은 null (RULES.md 7절) */
  inventory: (Item | null)[]
}
