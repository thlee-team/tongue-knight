// 게임 코어 타입 — RULES.md 기준. 이니셜라이즈 골격 단계라 최소 정의만 둔다.

/** 스탯 5종 (RULES.md 1절). tongue = 말빨 (지각 판정 겸용) */
export interface Stats {
  vitality: number
  attack: number
  defense: number
  tongue: number
  luck: number
}

/**
 * 아이템 종류 — 기계 효과의 분기 기준 (RULES.md 7절, khai 결정 2026-08-05).
 * `usable`은 **쓸 수 있는 물건** (khai 2026-08-07 — 구 'potion'을 개명):
 * 인벤에서 눌러 소비하며 effect만큼 체력이 돈다. 회복 물약이 그 한 종류일 뿐이다
 */
export type ItemType = 'gold' | 'usable' | 'normal'

/**
 * `usable` 아이템을 썼을 때 일어나는 일 (RULES.md 7절 — khai 결정 2026-08-07).
 * - `heal`(기본): effect만큼 체력 회복
 * - `stat`: `useStat` 능력치가 effect만큼 **영구 상승** (1절 성장 없음의 유일한 예외)
 *
 * 사전 정의 카탈로그 전용이다 — GM 창작 아이템은 언제나 `heal`이다 (itemCatalog.ItemDraft).
 * 영구 상승을 GM에게 열면 상태 변화 ±5 클램프(10절)를 아이템으로 우회할 수 있다
 */
export type ItemUseKind = 'heal' | 'stat'

/**
 * 아이템 (RULES.md 7절 재화·중첩 — khai 결정 2026-08-05).
 * 사전 정의 아이템은 카탈로그(items.json)에서 종류별 ID를 발급받고, 미정의(GM 창작)
 * 아이템은 itemCatalog가 GM이 쓴 정의로 새 ID를 발급한다.
 * 슬롯은 정의+count 자기완결 — 세이브에 카탈로그 참조 없이 그대로 실린다
 */
export interface Item {
  id: string
  name: string
  type: ItemType
  /** 중첩 가능 여부 — 병합 판정 근거는 "같은 id + stackable" (inventory.stacksWith) */
  stackable: boolean
  /** 효과 설명 템플릿 — "{n}"은 effect 값으로 치환 (itemCatalog.itemDescription) */
  description?: string
  /** 기계 효과 값 — gold=1(개당 가치), usable=사용 효과의 크기. normal은 없음 */
  effect?: number
  /** usable을 썼을 때의 효과 종류 — 없으면 'heal' (체력 회복) */
  useKind?: ItemUseKind
  /** useKind가 'stat'일 때 영구 상승할 능력치 */
  useStat?: keyof Stats
  /** 보유 수량 — 없으면 1. stackable=false면 항상 1 */
  count?: number
  /**
   * 스택 상한 — 아이템 정의별 (khai 결정 2026-08-06: 포션 10, 골드 999).
   * 없으면 기본 상한(itemCatalog.DEFAULT_STACK_LIMIT). 지급 검증·병합 클램프의 근거
   */
  maxCount?: number
}

/**
 * 인카운터 2종 (khai 결정 2026-08-05 — '교섭' 인카운터 폐지).
 * 교섭은 별도 인카운터가 아니라 **항시 가능한 자유행동(설득)**이다 — 몬스터 조우는
 * 전부 전투로 개시되고, 대화 돌파는 전투 중 설득으로 한다 (RULES.md 3·6절)
 */
export type EncounterKind = 'combat' | 'trap'

/** GM 판정 결과 2종 — tell_me_more는 삭제 확정 (RULES.md 3절) */
export type Verdict = 'approve' | 'reject'

/**
 * 엔딩 정보 — 종료 상태는 ending 단일이고 type은 삽화(엔딩 화면 표현) 구분일 뿐이다
 * (RULES.md 9절 엔딩 통합, decisions/0011)
 */
export interface EndingInfo {
  type: 'clear' | 'gameover'
  /** 종료 사유 — 에필로그 생성·폴백 선택 입력 (boss-defeated / player-death / GM 자유 문자열) */
  cause: string
}

/**
 * 묘사의 후속 콘텐츠 (RULES.md 0절)
 * - 묘사에는 후속이 반드시 따라온다. 묘사→묘사 연쇄는 트리 구조라 유한하게 종결된다.
 * - 이벤트는 판정 없이 결과 확정(확정 보상) — 묘사의 후속으로만 존재한다.
 */
export type FollowUpContent =
  | { type: 'description'; followUp: FollowUpContent }
  | { type: 'event'; reward: Item }
  | { type: 'encounter'; kind: EncounterKind; monsterId?: string; trapId?: string }
  | { type: 'none' } // 꽝 (종결 분기)

/** 진입·후속 진행으로 발동한 인카운터 정보 */
export type TriggeredEncounter =
  | {
      kind: EncounterKind
      nodeId: string
      monsterId?: string
      trapId?: string
      /**
       * GM spawn-encounter 소환 표식 — 없으면(null) 노드에 원래 배치된 이벤트다.
       * 소환은 노드에 준비된 것과 무관한 **독립 인카운터**라 준비 인트로·폴백을 재사용하지
       * 않고 GM이 스폰 시점에 준 돌입 서술을 쓰며, **해소 상태도 노드와 분리**된다
       * (id가 하위 식별자 — 해소는 pending 소멸로 끝나고 resolvedNodeIds를 건드리지 않아
       * 원래 조우가 유지된다. khai 결정 2026-08-05, decisions/0010)
       */
      spawned?: { id: string; intro: string }
    }
  | { kind: 'boss'; nodeId: string; monsterId: string }

/** 노드 콘텐츠 (RULES.md 0절) — 이벤트는 묘사의 후속으로만 등장하므로 배치 대상 아님 */
export type NodeContent =
  | { type: 'start' }
  | { type: 'end' }
  | { type: 'description'; followUp: FollowUpContent }
  | { type: 'encounter'; kind: EncounterKind; monsterId?: string; trapId?: string }
  | { type: 'boss'; monsterId: string }
  | { type: 'none' } // 특이사항 없는 노드 (허용 — 8절)

/** 격자 좌표 — 생성기가 부여. row 0이 시작 행(아래), 위로 증가. col은 좌우 (음수 허용) */
export interface GridPosition {
  col: number
  row: number
}

export interface MapNode {
  id: string
  adjacent: string[]
  /**
   * 격자 위치 (decisions/0007) — 간선은 격자에서 상하좌우로 붙은 칸 사이에만 존재한다.
   * 따라서 한 노드의 이웃은 축(상/하/좌/우)당 최대 1개가 구조적으로 보장된다
   */
  grid: GridPosition
  content: NodeContent
  /** 드랍·보물 사전 배치 (7절) */
  treasure: Item[]
  /** 보스 균열 단서 사전 배치 (9절) */
  clueId?: string
}

export interface FloorMap {
  floor: 1 | 2 | 3
  nodes: MapNode[]
  startNodeId: string
  endNodeId: string
}

/**
 * 몬스터 성격 수치 (RULES.md 4절, decisions/0017) — 몬스터 턴 행동을 LLM 없이 결정하는
 * 가중치 입력. 정수 0~10. GM(LLM)이 페르소나와 함께 생성하고 어댑터가 클램프한다.
 * 플레이어에게 비공개(dev 모드 전용) — 살펴보기의 성격 묘사로만 유추한다
 */
export interface MonsterTraits {
  /** 공격성 — 공격 가중치 */
  aggression: number
  /** 신중함 — 방어 가중치 (HP가 낮을수록 증폭) */
  caution: number
  /** 변덕 — 우물쭈물(무행동) 가중치 */
  whimsy: number
}

/**
 * 몬스터 페르소나 (LLM 생성 — LORE.md 4절 구조).
 * 살펴보기(RULES.md 3절)는 이름/성격/말버릇만 공개 (스탯 공개는 별도: 생명력/공격력/방어력)
 */
export interface Persona {
  name: string
  role: string
  personality: string
  /** 현재 원하는 것 */
  want: string
  /** 약점 하나 — 설득 또는 행동의 실마리 */
  weakness: string
  /** 말버릇이나 행동 습관 하나 */
  habit: string
  /** 코믹한 결함 하나 */
  flaw: string
  /**
   * 성격 수치 (decisions/0017) — 성격 묘사(personality)와 정합하게 GM이 함께 생성.
   * 누락·범위 밖은 어댑터가 기본값(5)·클램프로 보정한다
   */
  traits: MonsterTraits
}

/** 함정 정의 (RULES.md 5절) — DC·피해는 함정별 고유, 절차 생성 */
export interface TrapDef {
  id: string
  disarmDc: number
  evadeDc: number
  damage: number
}

/** 몬스터 — 스탯은 절차 생성, 페르소나는 LLM 생성(이니셜라이즈 시점엔 null) */
export interface Monster {
  id: string
  stats: Stats
  hp: number
  persona: Persona | null
  /** 처치 드랍 — 시작 시 절차 생성으로 사전 배치 (RULES.md 7절), 승리 시 노드에 남는다 */
  drops: Item[]
  /** GM stun-monster 행위의 잔여 턴 — 전투에서 몬스터 턴을 스킵하며 감소 (RULES.md 10절) */
  stunnedTurns?: number
}

/** 보스 균열(약점) — 매 판 2~3개 활성화 (RULES.md 9절) */
export interface BossCrack {
  id: string
}

/** 균열 단서 — 1·2층에 사전 배치, 획득 시 노트에 기록 */
export interface Clue {
  id: string
  crackId: string
  collected: boolean
}

export interface PlayerState {
  stats: Stats
  hp: number
  /** 6칸 고정, 빈 칸은 null (RULES.md 7절) */
  inventory: (Item | null)[]
}

/** 엔딩 에필로그 입력용 플레이 이력 (RULES.md 10절) */
export interface PlayHistory {
  persuasionSuccess: number
  persuasionFail: number
  /** 승인된 자유행동 요약 */
  approvedActions: string[]
  reachedFloor: number
  defeatedMonsterIds: string[]
  persuadedMonsterIds: string[]
}

/** 저장된 게임 상태 — saves 자신은 제외 (중첩 방지) */
export type SavedState = Omit<GameState, 'saves'>

/**
 * 세이브 슬롯 (RULES.md 9절) — 노드 진입 시 저장, 사망 엔딩 후 로드 지점 3종:
 * 해당 인카운터 진입 직전 / 해당 층 처음 / 처음부터
 */
export interface SaveSlots {
  gameStart: SavedState
  floorStart: Partial<Record<1 | 2 | 3, SavedState>>
  lastNodeEntry: SavedState
}

export interface GameState {
  player: PlayerState
  map: FloorMap[]
  monsters: Record<string, Monster>
  traps: Record<string, TrapDef>
  boss: { monsterId: string; cracks: BossCrack[] }
  clues: Clue[]
  /** 오토맵 표시용 — 발견(방문)한 노드 (마커는 발견 후 표시) */
  discoveredNodeIds: string[]
  /** 해소된 인카운터 노드 — 재발동 없음 (전투는 이탈만 해도 해소, RULES.md 4절) */
  resolvedNodeIds: string[]
  /** 노드별 묘사 후속 진행 포인터 — 소비한 스텝 수 (이벤트 중복 지급 방지, 세이브에 포함) */
  followUpProgress: Record<string, number>
  /**
   * 컨텍스트별 자유행동 소비 횟수 (RULES.md 3절 — 노드 체류/묘사/후속 인카운터당 각 3회).
   * 재진입·세이브/로드에도 영속되어 왕복 이동으로 횟수를 리필하는 파밍을 막는다
   */
  freeActionUsed: Record<string, number>
  /** 후속으로 발동해 아직 해소되지 않은 인카운터 — 해소 전 이동 차단 */
  pendingFollowUpEncounter: TriggeredEncounter | null
  /** 획득한 단서·기록이 쌓이는 노트 (RULES.md 9절) */
  notes: string[]
  /** GM stateChanges.flags 저장소 (GMResponse 초안 — PROJECT.md) */
  flags: Record<string, boolean>
  /** GM이 effects의 ending 행위로 강제한 엔딩 — checkEnding이 최우선으로 반환 (decisions/0011) */
  gmEnding: EndingInfo | null
  playHistory: PlayHistory
  saves: SaveSlots
  currentFloor: 1 | 2 | 3
  currentNodeId: string
}
