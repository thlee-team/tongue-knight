// 아이템·인벤토리 (RULES.md 7절)
// - 인벤토리 6칸 고정 (빈 칸 null). 초과 획득은 실패로 반환 — 버릴지는 유저 선택(UI 몫)
// - 중첩: 동일 이름+동일 heal 아이템은 한 슬롯에 병합 (count, 없으면 1 — 재화 규정)
// - 회복 아이템(heal 필드)만 core가 기계 적용한다. HP 상한은 생명력 스탯.
// - Description은 core가 적용하지 않는다 — GM 판정 참고용 (효과 반영은 stateChanges 경유)

import type { GameState, Item } from './types'

export type InventoryError = 'full' | 'empty-slot' | 'not-consumable'

export type InventoryResult =
  | { ok: true; state: GameState }
  | { ok: false; reason: InventoryError; state: GameState }

/** 아이템 수량 — count 없으면 1 (RULES.md 7절 중첩) */
export function itemCount(item: Item): number {
  return item.count ?? 1
}

/** 중첩 가능 여부 — 이름과 회복량이 모두 같아야 한 슬롯에 쌓인다 (id는 지급 경로마다 달라 근거 아님) */
export function stacksWith(a: Item, b: Item): boolean {
  return a.name === b.name && a.heal === b.heal
}

/**
 * 아이템 추가 — 중첩 가능한 슬롯이 있으면 수량 병합, 없으면 첫 빈 칸.
 * 병합도 빈 칸도 없으면 실패 (원본 유지)
 */
export function addItem(state: GameState, item: Item): InventoryResult {
  const stackSlot = state.player.inventory.findIndex((s) => s !== null && stacksWith(s, item))
  if (stackSlot !== -1) {
    const next = structuredClone(state)
    const existing = next.player.inventory[stackSlot]!
    existing.count = itemCount(existing) + itemCount(item)
    return { ok: true, state: next }
  }
  const slot = state.player.inventory.findIndex((s) => s === null)
  if (slot === -1) return { ok: false, reason: 'full', state }
  const next = structuredClone(state)
  next.player.inventory[slot] = item
  return { ok: true, state: next }
}

/** 회복 아이템 사용 — 회복량 기계 적용(HP 상한: 생명력), 1개 차감 (스택 소진 시 슬롯 비움) */
export function consumeItem(state: GameState, slot: number): InventoryResult & { healed?: number } {
  const item = state.player.inventory[slot]
  if (!item) return { ok: false, reason: 'empty-slot', state }
  if (item.heal === undefined) return { ok: false, reason: 'not-consumable', state }

  const next = structuredClone(state)
  const maxHp = next.player.stats.vitality
  const healed = Math.min(item.heal, maxHp - next.player.hp)
  next.player.hp += healed
  const remaining = itemCount(item) - 1
  if (remaining > 0) next.player.inventory[slot]!.count = remaining
  else next.player.inventory[slot] = null
  return { ok: true, state: next, healed }
}

/** 슬롯 아이템 버리기 — 스택은 전량 버린다 (dropped.count로 수량 확인, 부분 버리기 규칙 없음) */
export function dropItem(state: GameState, slot: number): InventoryResult & { dropped?: Item } {
  const item = state.player.inventory[slot]
  if (!item) return { ok: false, reason: 'empty-slot', state }
  const next = structuredClone(state)
  next.player.inventory[slot] = null
  return { ok: true, state: next, dropped: item }
}

/** 현재 노드의 사전 배치 보물 회수 — 중첩 병합 우선, 빈 칸만큼 획득, 넘치는 것은 노드에 남는다 */
export function pickupTreasure(state: GameState): { state: GameState; picked: Item[]; leftBehind: Item[] } {
  const next = structuredClone(state)
  const node = next.map[next.currentFloor - 1].nodes.find((n) => n.id === next.currentNodeId)!
  const picked: Item[] = []
  const leftBehind: Item[] = []
  for (const item of node.treasure) {
    const stackSlot = next.player.inventory.findIndex((s) => s !== null && stacksWith(s, item))
    if (stackSlot !== -1) {
      const existing = next.player.inventory[stackSlot]!
      existing.count = itemCount(existing) + itemCount(item)
      picked.push(item)
      continue
    }
    const slot = next.player.inventory.findIndex((s) => s === null)
    if (slot === -1) {
      leftBehind.push(item)
    } else {
      next.player.inventory[slot] = item
      picked.push(item)
    }
  }
  node.treasure = leftBehind
  return { state: next, picked, leftBehind }
}
