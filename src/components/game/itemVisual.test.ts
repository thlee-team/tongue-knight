// 아이템 카테고리 매칭 게이트 (ART.md 필요 에셋 8번) — 오픈엔드 이름 대응·오인 방지

import { describe, expect, it } from 'vitest'
import { ITEM_CATEGORY_ICONS } from './gameAssets'
import { ITEM_CATEGORIES, itemCategoryOf } from './itemVisual'

describe('itemCategoryOf — 구조화 type 우선 + 이름 키워드 매칭', () => {
  it('potion·gold 타입은 이름과 무관하게 해당 카테고리 (구조화 필드 우선 — RULES.md 7절)', () => {
    expect(itemCategoryOf({ name: '이상한 돌멩이', type: 'usable' })).toBe('potion')
    expect(itemCategoryOf({ name: '회복 물약(소)', type: 'usable' })).toBe('potion')
    expect(itemCategoryOf({ name: '골드', type: 'gold' })).toBe('gold')
  })

  it('normal 타입의 대표 이름들이 의도한 카테고리로 간다', () => {
    expect(itemCategoryOf({ name: '회복 물약', type: 'normal' })).toBe('potion')
    expect(itemCategoryOf({ name: '은 조각', type: 'normal' })).toBe('ore')
    expect(itemCategoryOf({ name: '빛나는 수정', type: 'normal' })).toBe('ore')
    expect(itemCategoryOf({ name: '녹슨 열쇠', type: 'normal' })).toBe('key')
    expect(itemCategoryOf({ name: '광산장 사무실 통행증', type: 'normal' })).toBe('key')
    expect(itemCategoryOf({ name: '횃불', type: 'normal' })).toBe('lantern')
    expect(itemCategoryOf({ name: '기름등', type: 'normal' })).toBe('lantern')
    expect(itemCategoryOf({ name: '금화 주머니', type: 'normal' })).toBe('gold')
  })

  it('무기·일반 도구·모르는 이름은 misc (기본값 — weapon 카테고리 없음)', () => {
    expect(itemCategoryOf({ name: '낡은 단검', type: 'normal' })).toBe('misc') // '은' 한 글자 매칭 금지 확인
    expect(itemCategoryOf({ name: '밧줄', type: 'normal' })).toBe('misc')
    expect(itemCategoryOf({ name: '곰팡이 핀 계약서', type: 'normal' })).toBe('misc')
  })

  it('모든 카테고리에 아이콘이 있다 (gameAssets 정합)', () => {
    for (const category of ITEM_CATEGORIES) {
      expect(ITEM_CATEGORY_ICONS[category], category).toBeTruthy()
    }
  })
})
