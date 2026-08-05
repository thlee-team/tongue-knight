// 아이템 카탈로그 (RULES.md 7절 — khai 결정 2026-08-05)
// - 사전 정의 아이템(items.json)은 종류별 ID가 미리 발급되어 있다 (gold, potion-5/10/20).
// - GM items 채널의 이름·회복량은 **카탈로그 우선**으로 해석한다: 이름이나 (이름+효과)가
//   일치하면 그 정의를 쓰고, 없으면 결정적 규칙으로 ID를 새로 발급한다 (GM 창작 아이템).
//   발급이 결정적이라 같은 창작 아이템은 턴이 달라도 같은 ID → 스택으로 병합된다.

import type { Item, ItemType } from './types'
import catalog from './items.json'

/** 카탈로그 정의 — Item에서 인스턴스 필드(count)를 뺀 것 */
export type ItemDef = Omit<Item, 'count'>

export const ITEM_CATALOG: readonly ItemDef[] = catalog.items as ItemDef[]

/**
 * 정의에 maxCount가 없을 때의 스택 상한 (khai 결정 2026-08-06 — 미정의 GM 창작 아이템 포함).
 * 엔진 검증기(prompt-engine validators)의 기본값과 반드시 일치해야 한다
 */
export const DEFAULT_STACK_LIMIT = 10

/** 아이템 정의의 스택 상한 — maxCount 없으면 기본 상한 */
export function stackLimit(def: Pick<Item, 'maxCount'>): number {
  return def.maxCount ?? DEFAULT_STACK_LIMIT
}

/** ID로 카탈로그 정의 조회 */
export function catalogItem(id: string): ItemDef | undefined {
  return ITEM_CATALOG.find((def) => def.id === id)
}

/**
 * 카탈로그 아이템 인스턴스 생성. 미등록 ID는 컨텐츠 배치 코드의 오타이므로 던진다
 * (GM 입력 경로가 아니라 개발 시점에 잡혀야 한다)
 */
export function instantiateItem(id: string, count = 1): Item {
  const def = catalogItem(id)
  if (!def) throw new Error(`카탈로그에 없는 아이템 ID: ${id}`)
  return count === 1 ? { ...def } : { ...def, count }
}

/**
 * 이름(+회복량)으로 카탈로그 정의를 찾는다 — GM 채널 해석의 1차 경로.
 * - heal 지정: 이름과 effect가 모두 일치하는 potion만 매칭 (회복량이 다르면 다른 물건)
 * - heal 미지정: 이름 일치 정의 (GM이 "회복 물약"만 써도 카탈로그 품목으로 해석)
 */
export function matchCatalog(name: string, heal?: number): ItemDef | undefined {
  if (heal !== undefined) {
    return ITEM_CATALOG.find((def) => def.name === name && def.type === 'potion' && def.effect === heal)
  }
  return ITEM_CATALOG.find((def) => def.name === name)
}

/**
 * 미정의(GM 창작) 아이템 정의 발급 — 결정적 ID 규칙.
 * - 회복량 있음: potion, ID `gm-<이름>-<회복량>` (회복량이 다르면 다른 종류)
 * - 없음: normal, ID `gm-<이름>`
 * - stackable은 기본 true — 동일 창작 아이템 중복 지급이 인벤을 압박하지 않도록
 *   (khai 결정 2026-08-05: 동일 종류 자동 병합)
 */
export function issueItemDef(name: string, heal?: number): ItemDef {
  const type: ItemType = heal !== undefined ? 'potion' : 'normal'
  const def: ItemDef = {
    id: heal !== undefined ? `gm-${name}-${heal}` : `gm-${name}`,
    name,
    type,
    stackable: true,
  }
  if (heal !== undefined) {
    def.effect = heal
    def.description = '체력을 {n} 만큼 회복시킵니다'
  }
  return def
}

/** 이름(+회복량) → 아이템 정의 — 카탈로그 우선, 없으면 신규 발급 */
export function resolveItemDef(name: string, heal?: number): ItemDef {
  return matchCatalog(name, heal) ?? issueItemDef(name, heal)
}

/** description 템플릿 렌더 — "{n}"을 effect 값으로 치환 (표시용, UI·GM 요청 동봉 공용) */
export function itemDescription(item: Pick<Item, 'description' | 'effect'>): string | undefined {
  if (item.description === undefined) return undefined
  return item.description.replace(/\{n\}/g, String(item.effect ?? ''))
}
