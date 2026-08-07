// 노드 콘텐츠 배치 (RULES.md 0·8절)
// - 시작/끝 제외 노드의 20~60% 묘사, 30~40% 인카운터(전투/함정 — 교섭 인카운터는
//   폐지, khai 결정 2026-08-05. 교섭은 항시 자유행동), 나머지 꽝
// - 배치 위치는 셔플로 결정
// - 묘사에는 후속(묘사/이벤트/인카운터/꽝)이 반드시 붙는다. 묘사→묘사는 깊이 제한으로 유한 종결.
// - 이벤트(확정 보상)는 묘사의 후속으로만 등장한다.

import type { EncounterKind, FollowUpContent, Item, MapNode, Monster, Stats, TrapDef } from './types'
import { randomInt, type Rng } from './rng'
import { instantiateItem } from './itemCatalog'

/** 묘사→묘사 중첩 최대 깊이 (루트 묘사 제외) — 사이클 불가·유한 종결 보장 */
export const MAX_DESCRIPTION_DEPTH = 2

const ENCOUNTER_KINDS: EncounterKind[] = ['combat', 'trap']

/**
 * 이벤트(판정 없는 확정 보상)가 주는 품목 (khai 지시 2026-08-07).
 * 말빨의 비약 — 쓰면 말빨이 영구히 오른다. 판정 없이 얻는 보상이라 값이 분명한 물건을 둔다
 */
const EVENT_REWARD_ID = 'elixir-tongue'

export interface PlacementSummary {
  description: number
  encounter: Record<EncounterKind, number>
  none: number
}

interface Registries {
  monsters: Record<string, Monster>
  traps: Record<string, TrapDef>
}

export interface PlacementResult {
  nodes: MapNode[]
  monsters: Record<string, Monster>
  traps: Record<string, TrapDef>
  summary: PlacementSummary
}

/**
 * 층의 시작/끝 제외 노드에 콘텐츠를 배치한다.
 * 입력은 변경하지 않는다 — 배치된 노드 사본과 새로 생성된 몬스터·함정 레지스트리를 반환.
 */
export function placeNodeContents(rng: Rng, nodes: MapNode[]): PlacementResult {
  const placedNodes = structuredClone(nodes)
  const registries: Registries = { monsters: {}, traps: {} }
  const middle = shuffle(rng, placedNodes.filter((n) => n.content.type === 'none'))
  // 비율 20~60% / 30~40%의 정수 경계: 하한 올림·상한 내림 — round로 인한 범위 이탈 방지
  const descriptionCount = randomInt(rng, Math.ceil(middle.length * 0.2), Math.floor(middle.length * 0.6))
  const encounterCount = randomInt(rng, Math.ceil(middle.length * 0.3), Math.floor(middle.length * 0.4))

  const summary: PlacementSummary = {
    description: descriptionCount,
    encounter: { combat: 0, trap: 0 },
    none: middle.length - descriptionCount - encounterCount,
  }

  for (let i = 0; i < middle.length; i++) {
    const node = middle[i]
    if (i < descriptionCount) {
      node.content = { type: 'description', followUp: generateFollowUp(rng, registries, node.id, 0) }
    } else if (i < descriptionCount + encounterCount) {
      const encounter = generateEncounter(rng, registries, node.id)
      summary.encounter[encounter.kind]++
      node.content = { type: 'encounter', ...encounter }
    }
    // 나머지는 'none' — 특이사항 없는 노드 허용 (8절)
  }
  return { nodes: placedNodes, monsters: registries.monsters, traps: registries.traps, summary }
}

/** 묘사의 후속 콘텐츠 생성 — 묘사 25% / 이벤트 25% / 인카운터 25% / 꽝 25% (mock 비율) */
function generateFollowUp(rng: Rng, registries: Registries, nodeId: string, depth: number): FollowUpContent {
  const roll = rng()
  if (depth < MAX_DESCRIPTION_DEPTH && roll < 0.25) {
    return { type: 'description', followUp: generateFollowUp(rng, registries, nodeId, depth + 1) }
  }
  if (roll < 0.5) {
    // 이벤트 — 판정 없는 확정 보상 (디테일 서술은 GM 몫).
    // 카탈로그 품목이라 여러 개를 얻어도 한 칸에 쌓인다 (khai 2026-08-07 —
    // 이전에는 노드별 고유 ID의 placeholder라 인벤을 한 칸씩 잡아먹었다)
    return { type: 'event', reward: instantiateItem(EVENT_REWARD_ID) }
  }
  if (roll < 0.75) {
    return { type: 'encounter', ...generateEncounter(rng, registries, `${nodeId}-d${depth}`) }
  }
  return { type: 'none' }
}

function generateEncounter(
  rng: Rng,
  registries: Registries,
  idBase: string,
): { kind: EncounterKind; monsterId?: string; trapId?: string } {
  const kind = ENCOUNTER_KINDS[randomInt(rng, 0, ENCOUNTER_KINDS.length - 1)]
  if (kind === 'trap') {
    const trap = createBalancedTrap(rng, `t-${idBase}`)
    registries.traps[trap.id] = trap
    return { kind, trapId: trap.id }
  }
  const monster = createBalancedMonster(rng, `m-${idBase}`)
  registries.monsters[monster.id] = monster
  return { kind, monsterId: monster.id }
}

/** 함정 밸런싱 (절차 생성 몫) — mock: DC·피해 소폭 랜덤 */
export function createBalancedTrap(rng: Rng, id: string): TrapDef {
  return {
    id,
    disarmDc: randomInt(rng, 8, 15),
    evadeDc: randomInt(rng, 8, 15),
    damage: randomInt(rng, 3, 8),
  }
}

/**
 * 몬스터 밸런싱 (절차 생성 몫) — mock: 기준치 ± 소폭 랜덤. 페르소나는 LLM 몫이라 null.
 *
 * **공격력 범위는 넓어야 한다** (밸런싱 2026-08-07, decisions/0027): 공격력은 수정치
 * 공식 `⌊(stat−10)/2⌋`를 타므로 8~12는 평균 피해를 1.5밖에 못 가른다 — 살펴보기로
 * 공개되는 공격력(RULES.md 3절)이 판단 재료가 못 됐다. 6~14로 넓히면 차가 2.9로
 * 벌어져 "얘는 세다/약하다"가 실제로 갈린다. 생명력·방어력은 그대로 (처치 속도 유지).
 */
export function createBalancedMonster(rng: Rng, id: string): Monster {
  const stats: Stats = {
    vitality: randomInt(rng, 8, 15),
    attack: randomInt(rng, 6, 14),
    defense: randomInt(rng, 0, 2),
    tongue: randomInt(rng, 6, 14),
    luck: randomInt(rng, 6, 14),
  }
  // 처치 드랍 사전 생성 (RULES.md 7절 — 시작 시 절차 생성) — mock: 50% 확률 회복 물약
  const drops: Item[] = rng() < 0.5 ? [instantiateItem('potion-10')] : []
  return { id, stats, hp: stats.vitality, persona: null, drops }
}

/** Fisher–Yates 셔플 (원본 보존, 새 배열 반환) */
function shuffle<T>(rng: Rng, items: T[]): T[] {
  const result = [...items]
  for (let i = result.length - 1; i > 0; i--) {
    const j = randomInt(rng, 0, i)
    ;[result[i], result[j]] = [result[j], result[i]]
  }
  return result
}
