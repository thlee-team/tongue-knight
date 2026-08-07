// 아이템 카테고리 매칭 (ART.md 필요 에셋 8번) — 아이템 이름은 GM이 자유 지급하는
// 오픈엔드라 아이템별 이미지는 불가. 이름 키워드 → 카테고리 6종으로 결정해
// 대표 아이콘(gameAssets.ITEM_CATEGORY_ICONS)을 보여준다. UI 순수 함수 — 게임 규칙 아님.
// 카테고리명은 그려진 사물 기준 (tool 아님 lantern — 2026-08-05 ali).

import type { Item } from '@/core/types'
import { STAT_LABELS } from '@/core/log'

/**
 * 사용 효과 한 줄 — 회복이면 HP, 능력치 상승이면 그 능력치 (RULES.md 7절 useKind).
 * 쓸 수 없는 아이템은 null. 슬롯 보조 줄과 툴팁이 같은 문구를 쓴다
 */
export function itemUsageLabel(item: Pick<Item, 'type' | 'effect' | 'useKind' | 'useStat'>): string | null {
  if (item.type !== 'usable') return null
  if (item.useKind === 'stat' && item.useStat) return `${STAT_LABELS[item.useStat]} +${item.effect}`
  return `HP +${item.effect}`
}

export const ITEM_CATEGORIES = ['potion', 'ore', 'key', 'lantern', 'gold', 'misc'] as const
export type ItemCategory = (typeof ITEM_CATEGORIES)[number]

/**
 * 카테고리별 이름 키워드 — 위에서부터 첫 일치 승리 (potion은 구조화 필드가 우선).
 * 한 글자 키워드 금지: '은'·'금'은 조사·형용사 어미와 겹친다 ("낡은 단검" 오인)
 */
const KEYWORD_RULES: { category: ItemCategory; keywords: string[] }[] = [
  { category: 'potion', keywords: ['물약', '포션', '영약'] },
  { category: 'gold', keywords: ['골드', '금화', '은화', '동전', '주화'] },
  { category: 'ore', keywords: ['광석', '원석', '조각', '보석', '수정', '결정', '덩어리', '금괴', '은괴'] },
  { category: 'key', keywords: ['열쇠', '통행증', '허가증'] },
  { category: 'lantern', keywords: ['등불', '랜턴', '횃불', '램프', '기름등'] },
]

/**
 * 구조화 필드(type)가 우선 근거 — 이름 키워드는 보조 매칭 (RULES.md 7절).
 * 단 `usable`은 회복 물약만이 아니라 **쓸 수 있는 물건 전부**라(2026-08-07 개명) 이름을
 * 먼저 본다 — 아니면 '불붙인 기름등'이 물약 아이콘을 달게 된다.
 *
 * 이름이 안 걸리면 물약 아이콘으로 떨어지되, **능력치 상승 아이템은 예외**다 (khai
 * 2026-08-07): 회복 물약과 같은 그림을 달면 인벤에서 구분되지 않는다 — 값도 쓰임새도
 * 전혀 다른 물건이라 misc로 둔다
 */
export function itemCategoryOf(item: Pick<Item, 'name' | 'type' | 'useKind'>): ItemCategory {
  if (item.type === 'gold') return 'gold'
  for (const rule of KEYWORD_RULES) {
    if (rule.keywords.some((keyword) => item.name.includes(keyword))) return rule.category
  }
  return item.type === 'usable' && item.useKind !== 'stat' ? 'potion' : 'misc'
}
