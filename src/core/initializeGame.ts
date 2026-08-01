// 게임 이니셜라이즈 골격 — "시작 시 생성" 항목 확인용 (PROJECT.md 역할 분담).
// 절차 생성(코드) 몫: 맵, 인카운터 배치, 보물상자, 몬스터 밸런싱, 드랍 아이템, 보스 균열·단서.
// AI 생성(LLM) 몫(몬스터 페르소나, 인카운터 디테일)은 여기서 만들지 않는다 — persona: null.
// 대부분 mock이며, 각 단계가 무엇을 생성했는지 로그로 남긴다.

import type {
  BossCrack,
  Clue,
  EncounterKind,
  FloorMap,
  GameState,
  Item,
  MapNode,
  Monster,
  PlayerState,
  Stats,
} from './types'
import { randomInt, type Rng } from './rng'

export type InitLogger = (message: string) => void

export interface InitializeOptions {
  rng: Rng
  log?: InitLogger
}

/** 캐릭터 1개 고정 스탯 (RULES.md 1절 — 밸런싱 과정에서 변경 가능) */
const PLAYER_BASE_STATS: Stats = {
  vitality: 30,
  attack: 10,
  defense: 1,
  tongue: 10,
  luck: 10,
}

const INVENTORY_SIZE = 6

/** 게임 시작 버튼 → 여기. 던전 한 판에 필요한 전체 상태를 생성한다. */
export function initializeGame({ rng, log = console.log }: InitializeOptions): GameState {
  log('[init] 게임 이니셜라이즈 시작')

  const player = createPlayer(log)
  const monsters: Record<string, Monster> = {}
  const map = createDungeonMap(rng, monsters, log)
  placeTreasure(rng, map, log)
  const boss = createBoss(rng, monsters, map, log)
  const clues = placeClues(rng, map, boss.cracks, log)

  const startNodeId = map[0].startNodeId
  const state: GameState = {
    player,
    map,
    monsters,
    boss,
    clues,
    notes: [],
    playHistory: {
      persuasionSuccess: 0,
      persuasionFail: 0,
      approvedActions: [],
      reachedFloor: 1,
      defeatedMonsterIds: [],
    },
    snapshots: [],
    currentFloor: 1,
    currentNodeId: startNodeId,
  }
  log('[init] 노트·플레이 이력 초기화 (빈 상태)')

  // 첫 노드 진입 스냅샷 (세이브/로드 — RULES.md 9절). 직렬화 형태는 mock.
  state.snapshots.push({ nodeId: startNodeId, state: 'mock-snapshot' })
  log(`[init] 시작 노드(${startNodeId}) 진입 스냅샷 저장`)

  log('[init] 게임 이니셜라이즈 완료')
  return state
}

function createPlayer(log: InitLogger): PlayerState {
  const player: PlayerState = {
    stats: { ...PLAYER_BASE_STATS },
    hp: PLAYER_BASE_STATS.vitality,
    inventory: Array<Item | null>(INVENTORY_SIZE).fill(null),
  }
  log(
    `[init] 플레이어 생성 — 스탯(생명력 ${player.stats.vitality}/공격력 ${player.stats.attack}` +
      `/방어력 ${player.stats.defense}/말빨 ${player.stats.tongue}/운 ${player.stats.luck}), ` +
      `HP ${player.hp}, 인벤토리 ${INVENTORY_SIZE}칸(빈 상태)`,
  )
  return player
}

/**
 * 던전 맵 생성 (RULES.md 8절) — 골격 단계 mock:
 * 노드 수·콘텐츠 비율만 규칙대로 뽑고, 그래프는 일렬 연결로 대체한다.
 * (Branch 1~3개·사이클·최소 5칸 경로는 본 구현에서)
 */
function createDungeonMap(rng: Rng, monsters: Record<string, Monster>, log: InitLogger): FloorMap[] {
  const floors: FloorMap[] = []
  for (const floor of [1, 2, 3] as const) {
    const nodeCount = floor === 3 ? 2 : randomInt(rng, 10, 15)
    const nodes: MapNode[] = []
    for (let i = 0; i < nodeCount; i++) {
      const id = `f${floor}-n${i}`
      nodes.push({
        id,
        // mock: 일렬 연결 (양방향)
        adjacent: [i > 0 ? `f${floor}-n${i - 1}` : null, i < nodeCount - 1 ? `f${floor}-n${i + 1}` : null].filter(
          (v): v is string => v !== null,
        ),
        content: { type: 'none' },
        treasure: [],
      })
    }
    nodes[0].content = { type: 'start' }
    nodes[nodeCount - 1].content = { type: 'end' }

    if (floor !== 3) placeNodeContents(rng, nodes, monsters, log, floor)

    floors.push({ floor, nodes, startNodeId: nodes[0].id, endNodeId: nodes[nodeCount - 1].id })
    log(`[init] ${floor}층 맵 생성 — 노드 ${nodeCount}칸 (mock: 일렬 연결)`)
  }
  return floors
}

/**
 * 노드 콘텐츠 배치 (RULES.md 8절): 시작/끝 제외 노드의 20~60% 묘사, 30~40% 인카운터.
 * 전투 인카운터에는 몬스터 밸런싱(절차 생성)까지 붙인다.
 */
function placeNodeContents(
  rng: Rng,
  nodes: MapNode[],
  monsters: Record<string, Monster>,
  log: InitLogger,
  floor: number,
): void {
  const middle = nodes.slice(1, -1)
  const descriptionCount = Math.round(middle.length * (0.2 + rng() * 0.4)) // 20~60%
  const encounterCount = Math.round(middle.length * (0.3 + rng() * 0.1)) // 30~40%

  // mock: 앞에서부터 순서대로 배치 (본 구현에서 셔플)
  const encounterKinds: EncounterKind[] = ['combat', 'trap', 'negotiation']
  const counts: Record<EncounterKind, number> = { combat: 0, trap: 0, negotiation: 0 }
  for (let i = 0; i < middle.length; i++) {
    const node = middle[i]
    if (i < descriptionCount) {
      node.content = { type: 'description' }
    } else if (i < descriptionCount + encounterCount) {
      const kind = encounterKinds[randomInt(rng, 0, encounterKinds.length - 1)]
      counts[kind]++
      if (kind === 'combat') {
        const monster = createBalancedMonster(rng, `m-${node.id}`)
        monsters[monster.id] = monster
        node.content = { type: 'encounter', kind, monsterId: monster.id }
      } else {
        node.content = { type: 'encounter', kind }
      }
    }
    // 나머지는 'none' — 특이사항 없는 노드 허용 (8절)
  }
  log(
    `[init] ${floor}층 콘텐츠 배치 — 묘사 ${descriptionCount}, 인카운터 ${encounterCount}` +
      ` (전투 ${counts.combat}/함정 ${counts.trap}/교섭 ${counts.negotiation}),` +
      ` 꽝 ${middle.length - descriptionCount - encounterCount}`,
  )
}

/** 몬스터 밸런싱 (절차 생성 몫) — mock: 기준치 ± 소폭 랜덤. 페르소나는 LLM 몫이라 null. */
function createBalancedMonster(rng: Rng, id: string): Monster {
  const stats: Stats = {
    vitality: randomInt(rng, 8, 15),
    attack: randomInt(rng, 8, 12),
    defense: randomInt(rng, 0, 2),
    tongue: randomInt(rng, 6, 14),
    luck: randomInt(rng, 6, 14),
  }
  return { id, stats, hp: stats.vitality, persona: null }
}

/** 보물상자·드랍 아이템 사전 배치 (RULES.md 7절) — mock: 층당 1개 회복 아이템 */
function placeTreasure(rng: Rng, floors: FloorMap[], log: InitLogger): void {
  let placed = 0
  for (const floor of floors) {
    if (floor.floor === 3) continue
    const middle = floor.nodes.slice(1, -1)
    const node = middle[randomInt(rng, 0, middle.length - 1)]
    node.treasure.push({ id: `item-potion-f${floor.floor}`, name: '회복 물약', heal: 10 })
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
    // mock: 일반 몬스터보다 높은 기준치
    stats: { vitality: 40, attack: 14, defense: 3, tongue: 16, luck: 10 },
    hp: 40,
    persona: null,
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
    const clue: Clue = { id: `clue-${crack.id}`, crackId: crack.id }
    node.clueId = clue.id
    clues.push(clue)
    log(`[init] 단서 배치 — ${clue.id} (${crack.id} 대응) → ${node.id}`)
  }
  return clues
}
