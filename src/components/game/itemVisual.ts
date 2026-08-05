// 아이템 카테고리 매칭 (ART.md 필요 에셋 8번) — 아이템 이름은 GM이 자유 지급하는
// 오픈엔드라 아이템별 이미지는 불가. 이름 키워드 → 카테고리 6종으로 결정해
// 대표 아이콘(gameAssets.ITEM_CATEGORY_ICONS)을 보여준다. UI 순수 함수 — 게임 규칙 아님.
// 카테고리명은 그려진 사물 기준 (tool 아님 lantern — 2026-08-05 ali).

import type { Item } from '@/core/types'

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

/** 구조화 필드(type)가 우선 근거 — 이름 키워드는 normal 아이템의 보조 매칭 (RULES.md 7절) */
export function itemCategoryOf(item: Pick<Item, 'name' | 'type'>): ItemCategory {
  if (item.type === 'potion') return 'potion'
  if (item.type === 'gold') return 'gold'
  for (const rule of KEYWORD_RULES) {
    if (rule.keywords.some((keyword) => item.name.includes(keyword))) return rule.category
  }
  return 'misc'
}
