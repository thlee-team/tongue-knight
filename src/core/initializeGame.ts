// 게임 이니셜라이즈 골격 — "시작 시 생성" 항목 확인용 (PROJECT.md 역할 분담).
// 절차 생성(코드) 몫: 맵, 인카운터 배치, 보물상자, 몬스터 밸런싱, 드랍 아이템, 보스 균열·단서.
// AI 생성(LLM) 몫(몬스터 페르소나, 인카운터 디테일)은 여기서 만들지 않는다 — persona: null.
// 대부분 mock이며, 각 단계가 무엇을 생성했는지 로그로 남긴다.

import type {
  BossCrack,
  Clue,
  FloorMap,
  GameState,
  Item,
  Monster,
  PlayerState,
  SavedState,
  Stats,
  TrapDef,
} from './types'
import { randomInt, type Rng } from './rng'
import { generateFloorMap } from './mapGenerator'
import { placeNodeContents } from './contentPlacement'
import { catalogItem, instantiateItem } from './itemCatalog'

export type InitLogger = (message: string) => void

export interface InitializeOptions {
  rng: Rng
  log?: InitLogger
}

/**
 * 캐릭터 1개 고정 스탯 (RULES.md 1절 — 밸런싱 과정에서 변경 가능).
 *
 * **방어력이 이 공식의 유일한 실효 레버다** (밸런싱 2026-08-07, decisions/0027):
 * 피해 `d20 + ⌊(공격력−10)/2⌋ − 방어력`에서 공격력은 수정치 공식을 타 8~14가
 * 겨우 ±2를 만드는 반면, 방어력만 **원값 그대로 감산**된다 (RULES.md 4절).
 * 그래서 "몬스터가 너무 아프다"는 몬스터 공격력이 아니라 여기로 푼다.
 * 1 → 6: 몬스터 1방 평균 9.5 → 5.3, 층 사망률 32% → 11%.
 */
const PLAYER_BASE_STATS: Stats = {
  vitality: 30,
  attack: 10,
  defense: 6,
  tongue: 10,
  luck: 10,
}

const INVENTORY_SIZE = 6

/**
 * 시작 지급 골드 (RULES.md 7절 재화 — khai 결정 2026-08-05, 기획: ali-0805a).
 * 교섭에서 협상 재료로 소비하는 재화. 인벤 1칸을 스택으로 점유하고
 * GM effects items 채널(remove)로 소비된다. 지급량은 밸런싱 과정에서 변경 가능
 */
export const STARTING_GOLD = 10

/**
 * 시작 지급 회복 물약 (RULES.md 7절 — khai 결정 2026-08-07).
 * 카탈로그 `potion-10`(회복량 10) 3개. 골드와 함께 인벤 2칸을 스택으로 점유한다.
 * 지급량은 밸런싱 과정에서 변경 가능
 */
export const STARTING_POTION_ID = 'potion-10'
export const STARTING_POTION_COUNT = 3

/** 게임 시작 버튼 → 여기. 던전 한 판에 필요한 전체 상태를 생성한다. */
export function initializeGame({ rng, log = console.log }: InitializeOptions): GameState {
  log('[init] 게임 이니셜라이즈 시작')

  const player = createPlayer(log)
  const monsters: Record<string, Monster> = {}
  const traps: Record<string, TrapDef> = {}
  const map = createDungeonMap(rng, { monsters, traps }, log)
  placeTreasure(rng, map, log)
  const boss = createBoss(rng, monsters, map, log)
  const clues = placeClues(rng, map, boss.cracks, log)

  const startNodeId = map[0].startNodeId
  const base: SavedState = {
    player,
    map,
    monsters,
    traps,
    boss,
    clues,
    discoveredNodeIds: [startNodeId],
    resolvedNodeIds: [],
    followUpProgress: {},
    freeActionUsed: {},
    pendingFollowUpEncounter: null,
    notes: [],
    flags: {},
    gmEnding: null,
    playHistory: {
      persuasionSuccess: 0,
      persuasionFail: 0,
      approvedActions: [],
      reachedFloor: 1,
      defeatedMonsterIds: [],
      persuadedMonsterIds: [],
    },
    currentFloor: 1,
    currentNodeId: startNodeId,
  }
  log('[init] 노트·플레이 이력 초기화 (빈 상태)')

  // 세이브 슬롯 초기화 (RULES.md 9절) — 시작 시점이 곧 처음부터/1층 처음/마지막 진입 지점
  const state: GameState = {
    ...base,
    saves: {
      gameStart: structuredClone(base),
      floorStart: { 1: structuredClone(base) },
      lastNodeEntry: structuredClone(base),
    },
  }
  log(`[init] 시작 노드(${startNodeId}) 세이브 슬롯 저장 (처음부터/1층 처음/마지막 진입)`)

  log('[init] 게임 이니셜라이즈 완료')
  return state
}

function createPlayer(log: InitLogger): PlayerState {
  const inventory = Array<Item | null>(INVENTORY_SIZE).fill(null)
  inventory[0] = instantiateItem('gold', STARTING_GOLD)
  inventory[1] = instantiateItem(STARTING_POTION_ID, STARTING_POTION_COUNT)
  const player: PlayerState = {
    stats: { ...PLAYER_BASE_STATS },
    hp: PLAYER_BASE_STATS.vitality,
    inventory,
  }
  log(
    `[init] 플레이어 생성 — 스탯(생명력 ${player.stats.vitality}/공격력 ${player.stats.attack}` +
      `/방어력 ${player.stats.defense}/말빨 ${player.stats.tongue}/운 ${player.stats.luck}), ` +
      `HP ${player.hp}, 인벤토리 ${INVENTORY_SIZE}칸(골드 ${STARTING_GOLD} · ` +
      `${catalogItem(STARTING_POTION_ID)!.name} ${STARTING_POTION_COUNT}개 지급)`,
  )
  return player
}

/** 던전 맵 생성 (RULES.md 8절) — 그래프 생성은 mapGenerator, 콘텐츠 배치는 여기서 */
function createDungeonMap(
  rng: Rng,
  registries: { monsters: Record<string, Monster>; traps: Record<string, TrapDef> },
  log: InitLogger,
): FloorMap[] {
  const floors: FloorMap[] = []
  for (const floor of [1, 2, 3] as const) {
    const { map, meta } = generateFloorMap(rng, floor)
    log(
      `[init] ${floor}층 맵 생성 — 노드 ${map.nodes.length}칸, 브랜치 ${meta.branchCount}개, ` +
        `사이클 간선 ${meta.cycleEdgeCount}개, 시작→끝 최단 경유 ${meta.intermediateNodeCount}칸`,
    )
    if (floor !== 3) {
      const placed = placeNodeContents(rng, map.nodes)
      map.nodes = placed.nodes
      Object.assign(registries.monsters, placed.monsters)
      Object.assign(registries.traps, placed.traps)
      const s = placed.summary
      log(
        `[init] ${floor}층 콘텐츠 배치 — 묘사 ${s.description}, ` +
          `인카운터 ${s.encounter.combat + s.encounter.trap}` +
          ` (전투 ${s.encounter.combat}/함정 ${s.encounter.trap}), 꽝 ${s.none}`,
      )
    }
    floors.push(map)
  }
  return floors
}

/** 보물상자·드랍 아이템 사전 배치 (RULES.md 7절) — mock: 층당 1개 회복 아이템 */
function placeTreasure(rng: Rng, floors: FloorMap[], log: InitLogger): void {
  let placed = 0
  for (const floor of floors) {
    if (floor.floor === 3) continue
    const middle = floor.nodes.filter((n) => n.id !== floor.startNodeId && n.id !== floor.endNodeId)
    const node = middle[randomInt(rng, 0, middle.length - 1)]
    node.treasure.push(instantiateItem('potion-10'))
    placed++
    log(`[init] ${floor.floor}층 보물 배치 — ${node.id}에 회복 물약(회복량 10)`)
  }
  log(`[init] 보물·드랍 사전 배치 완료 — 총 ${placed}개 (mock: 층당 1개)`)
}

/** 보스 생성 + 균열 2~3개 활성화 (RULES.md 9절) */
function createBoss(
  rng: Rng,
  monsters: Record<string, Monster>,
  floors: FloorMap[],
  log: InitLogger,
): GameState['boss'] {
  const boss: Monster = {
    id: 'boss',
    // mock: 일반 몬스터보다 높은 기준치. 처치 즉시 클리어라 드랍 없음.
    // **위압은 버티는 힘에서 온다 — 한 방의 크기가 아니다** (밸런싱 2026-08-07,
    // decisions/0027): 공격력 14는 일반 몬스터 상한(6~14)과 같은 값이다. 여기서 더
    // 올리면 플레이어가 3대에 죽고(방어력 6 기준 평균 7.7) 6턴짜리 보스전이 성립하지
    // 않는다. 대신 생명력 40(최강 몹의 2.7배)·방어력 3으로 갈랐다 — 길게 버티는 상대.
    stats: { vitality: 40, attack: 14, defense: 3, tongue: 16, luck: 10 },
    hp: 40,
    persona: null,
    drops: [],
  }
  monsters[boss.id] = boss

  const floor3 = floors[2]
  floor3.nodes[floor3.nodes.length - 1].content = { type: 'boss', monsterId: boss.id }

  const crackCount = randomInt(rng, 2, 3)
  const cracks: BossCrack[] = Array.from({ length: crackCount }, (_, i) => ({ id: `crack-${i}` }))
  log(`[init] 보스 생성 (3층 배치, 페르소나는 LLM 몫) — 균열 ${crackCount}개 활성화`)
  return { monsterId: boss.id, cracks }
}

/** 균열 단서 사전 배치 (RULES.md 9절) — 1·2층 묘사/인카운터 노드에 균열당 1개 (mock) */
function placeClues(rng: Rng, floors: FloorMap[], cracks: BossCrack[], log: InitLogger): Clue[] {
  const candidates = floors
    .filter((f) => f.floor !== 3)
    .flatMap((f) => f.nodes)
    .filter((n) => n.content.type === 'description' || n.content.type === 'encounter')

  const clues: Clue[] = []
  for (const crack of cracks) {
    const open = candidates.filter((n) => !n.clueId)
    const node = open[randomInt(rng, 0, open.length - 1)]
    const clue: Clue = { id: `clue-${crack.id}`, crackId: crack.id, collected: false }
    node.clueId = clue.id
    clues.push(clue)
    log(`[init] 단서 배치 — ${clue.id} (${crack.id} 대응) → ${node.id}`)
  }
  return clues
}
