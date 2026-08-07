// 아이템 카테고리 매칭 게이트 (ART.md 필요 에셋 8번) — 오픈엔드 이름 대응·오인 방지

import { describe, expect, it } from 'vitest'
import { instantiateItem } from '@/core/itemCatalog'
import { ITEM_CATEGORY_ICONS } from './gameAssets'
import { ITEM_CATEGORIES, itemCategoryOf, itemUsageLabel } from './itemVisual'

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

// 능력치 상승 아이템은 물약 아이콘을 달지 않는다 (khai 지시 2026-08-07) —
// 회복 물약과 같은 그림이면 인벤에서 구분되지 않는다
describe('itemCategoryOf — 능력치 아이템', () => {
  it('말빨의 비약은 물약이 아니라 misc 아이콘이다', () => {
    expect(itemCategoryOf(instantiateItem('elixir-tongue'))).toBe('misc')
    // 회복 아이템은 종전대로 물약
    expect(itemCategoryOf(instantiateItem('potion-10'))).toBe('potion')
  })

  it('이름에 물약 키워드가 있으면 그 매칭이 이긴다 (구조화 예외는 이름이 안 걸릴 때만)', () => {
    expect(itemCategoryOf({ name: '말빨의 영약', type: 'usable', useKind: 'stat' })).toBe('potion')
  })
})

// RULES.md 7절 useKind (khai 2026-08-07) — 슬롯 보조 줄·툴팁이 같은 문구를 쓴다
describe('itemUsageLabel', () => {
  it('회복 아이템은 HP, 능력치 아이템은 그 능력치를 보여준다', () => {
    expect(itemUsageLabel(instantiateItem('potion-10'))).toBe('HP +10')
    expect(itemUsageLabel(instantiateItem('elixir-tongue'))).toBe('말빨 +2')
  })

  it('쓸 수 없는 아이템은 표시할 효과가 없다', () => {
    expect(itemUsageLabel(instantiateItem('gold'))).toBeNull()
    expect(itemUsageLabel({ type: 'normal', effect: undefined })).toBeNull()
  })

  it('대상 능력치가 빠진 stat 아이템은 회복 표기로 떨어진다 (카탈로그 정의 오류)', () => {
    // 표시는 물러서지만 core는 이런 아이템을 소비시키지 않는다 (inventory.consumeItem)
    expect(itemUsageLabel({ type: 'usable', effect: 3, useKind: 'stat', useStat: undefined })).toBe('HP +3')
  })
})
