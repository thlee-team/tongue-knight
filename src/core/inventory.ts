// 아이템·인벤토리 (RULES.md 7절)
// - 인벤토리 6칸 고정 (빈 칸 null). 초과 획득은 실패로 반환 — 버릴지는 유저 선택(UI 몫)
// - 중첩: 같은 ID + stackable 아이템은 한 슬롯에 병합 (count, 없으면 1 — 재화·중첩 규정).
//   ID는 카탈로그(items.json) 또는 itemCatalog의 결정적 발급 — 종류가 같으면 ID가 같다
// - 사용 아이템(type 'usable')만 core가 기계 적용한다 — 체력 회복 또는 능력치 영구 상승
//   (useKind, khai 2026-08-07). HP 상한은 생명력 스탯.
// - Description은 core가 적용하지 않는다 — GM 판정 참고용 (효과 반영은 stateChanges 경유)

import type { GameState, Item, Stats } from './types'
import { stackLimit } from './itemCatalog'

export type InventoryError = 'full' | 'empty-slot' | 'not-consumable'

export type InventoryResult =
  | { ok: true; state: GameState }
  | { ok: false; reason: InventoryError; state: GameState }

/** 아이템 수량 — count 없으면 1 (RULES.md 7절 중첩) */
export function itemCount(item: Item): number {
  return item.count ?? 1
}

/** 중첩 가능 여부 — 같은 종류(ID)이고 중첩 허용이어야 한 슬롯에 쌓인다 */
export function stacksWith(a: Item, b: Item): boolean {
  return a.id === b.id && a.stackable && b.stackable
}

/**
 * 아이템 추가 — 중첩 가능한 슬롯이 있으면 수량 병합, 없으면 첫 빈 칸.
 * 병합도 빈 칸도 없으면 실패 (원본 유지)
 */
export function addItem(state: GameState, item: Item): InventoryResult {
  const stackSlot = state.player.inventory.findIndex((s) => s !== null && stacksWith(s, item))
  if (stackSlot !== -1) {
    // 스택 상한을 넘기면 실패 (원본 유지) — 조용한 클램프는 초과분을 소실시킨다
    // (Codex 리뷰 PR #41 P1 계열). 같은 ID는 한 슬롯 원칙이라 새 칸도 못 연다
    if (itemCount(state.player.inventory[stackSlot]!) + itemCount(item) > stackLimit(item)) {
      return { ok: false, reason: 'full', state }
    }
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

/**
 * 회복 아이템 여부 — 쓰면 체력이 도는 물건 (RULES.md 7절 useKind 'heal', 기본값).
 * `usable`은 회복 물약만이 아니라 쓸 수 있는 물건 전부라(2026-08-07 개명) 능력치 상승
 * 품목(말빨의 비약 등)을 회복으로 세면 안 된다 — 전투 "회복 물약을 마신다"가 비약을
 * 태우고 회복 0으로 끝난다 (ali 리포트 2026-08-07). effect 없는 정의는 consumeItem이
 * not-consumable로 거절하므로 여기서도 회복으로 세지 않는다
 */
export function isHealingItem(item: Item | null): boolean {
  return item !== null && item.type === 'usable' && item.useKind !== 'stat' && item.effect !== undefined
}

/**
 * 사용 아이템(type 'usable') 사용 — 효과를 기계 적용하고 1개 차감 (스택 소진 시 슬롯 비움).
 *
 * 효과는 두 갈래다 (RULES.md 7절, khai 결정 2026-08-07):
 * - `heal`(기본): effect만큼 회복, HP 상한은 생명력
 * - `stat`: `useStat` 능력치가 effect만큼 **영구 상승** (1절 성장 없음의 예외).
 *   생명력이 오르면 HP 상한만 오르고 현재 HP는 그대로다 — 회복은 회복 아이템의 몫이다
 */
export function consumeItem(
  state: GameState,
  slot: number,
): InventoryResult & { healed?: number; gained?: { stat: keyof Stats; amount: number } } {
  const item = state.player.inventory[slot]
  if (!item) return { ok: false, reason: 'empty-slot', state }
  if (item.type !== 'usable' || item.effect === undefined) return { ok: false, reason: 'not-consumable', state }
  // 대상 능력치 없는 stat 아이템은 적용할 것이 없다 (카탈로그 정의 오류 — 소비시키지 않는다)
  if (item.useKind === 'stat' && item.useStat === undefined) return { ok: false, reason: 'not-consumable', state }

  const next = structuredClone(state)
  const consume = () => {
    const remaining = itemCount(item) - 1
    if (remaining > 0) next.player.inventory[slot]!.count = remaining
    else next.player.inventory[slot] = null
  }

  if (item.useKind === 'stat') {
    const stat = item.useStat!
    next.player.stats[stat] += item.effect
    // 생명력이 줄어드는 경로는 없지만, HP가 상한을 넘는 상태로 남지 않게 맞춰 둔다
    next.player.hp = Math.min(next.player.hp, next.player.stats.vitality)
    consume()
    return { ok: true, state: next, gained: { stat, amount: item.effect } }
  }

  const maxHp = next.player.stats.vitality
  const healed = Math.min(item.effect, maxHp - next.player.hp)
  next.player.hp += healed
  consume()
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

/**
 * 현재 노드의 사전 배치 보물 회수 — 중첩 병합 우선, 빈 칸만큼 획득, 넘치는 것은 노드에 남는다.
 * 스택 상한을 넘는 수량은 회수되지 않고 노드에 남는다 — 클램프로 지우면 획득 로그와 달리
 * 실수량이 늘지 않아 보물이 소실된다 (Codex 리뷰 PR #41 P1)
 */
export function pickupTreasure(state: GameState): { state: GameState; picked: Item[]; leftBehind: Item[] } {
  const next = structuredClone(state)
  const node = next.map[next.currentFloor - 1].nodes.find((n) => n.id === next.currentNodeId)!
  const picked: Item[] = []
  const leftBehind: Item[] = []
  for (const item of node.treasure) {
    const stackSlot = next.player.inventory.findIndex((s) => s !== null && stacksWith(s, item))
    if (stackSlot !== -1) {
      const existing = next.player.inventory[stackSlot]!
      const capacity = stackLimit(existing) - itemCount(existing)
      if (capacity <= 0) {
        leftBehind.push(item)
        continue
      }
      const taken = Math.min(capacity, itemCount(item))
      existing.count = itemCount(existing) + taken
      if (taken >= itemCount(item)) {
        picked.push(item)
      } else {
        // 부분 회수 — 담은 만큼만 획득으로, 나머지는 노드에 남긴다
        picked.push({ ...item, count: taken })
        leftBehind.push({ ...item, count: itemCount(item) - taken })
      }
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
