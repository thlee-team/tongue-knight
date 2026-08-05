// 아이템 카탈로그 게이트 (RULES.md 7절 — khai 결정 2026-08-05)
// 사전 정의 ID 발급·카탈로그 우선 해석·미정의 결정적 발급이 계약대로 도는지 검증

import { describe, expect, it } from 'vitest'
import {
  ITEM_CATALOG,
  catalogItem,
  instantiateItem,
  issueItemDef,
  itemDescription,
  matchCatalog,
  resolveItemDef,
} from './itemCatalog'

describe('카탈로그 정의 (items.json)', () => {
  it('필수 품목이 발급된 ID로 존재한다 — gold, potion-5/10/20', () => {
    for (const id of ['gold', 'potion-5', 'potion-10', 'potion-20']) {
      expect(catalogItem(id), id).toBeDefined()
    }
  })

  it('정의 형태 불변식 — ID·이름 유일, potion은 effect 보유, 전 품목 stackable', () => {
    const ids = ITEM_CATALOG.map((d) => d.id)
    const names = ITEM_CATALOG.map((d) => d.name)
    expect(new Set(ids).size).toBe(ids.length)
    expect(new Set(names).size).toBe(names.length)
    for (const def of ITEM_CATALOG) {
      expect(def.stackable, def.id).toBe(true)
      if (def.type === 'potion') expect(def.effect, def.id).toBeGreaterThan(0)
      if (def.type === 'gold') expect(def.effect, def.id).toBe(1)
    }
  })
})

describe('instantiateItem', () => {
  it('카탈로그 정의로 인스턴스를 만들고 count를 싣는다', () => {
    expect(instantiateItem('gold', 10)).toMatchObject({ id: 'gold', type: 'gold', count: 10 })
    expect(instantiateItem('potion-5').count).toBeUndefined() // 1개는 count 생략
  })

  it('미등록 ID는 던진다 (컨텐츠 배치 코드의 오타는 개발 시점에 잡는다)', () => {
    expect(() => instantiateItem('no-such-item')).toThrow()
  })
})

describe('GM 채널 해석 — 카탈로그 우선 + 자유 발급 (khai 결정 2026-08-05)', () => {
  it('이름+회복량이 카탈로그와 일치하면 그 정의를 쓴다', () => {
    expect(matchCatalog('회복 물약', 10)?.id).toBe('potion-10')
    expect(matchCatalog('골드')?.id).toBe('gold')
  })

  it('회복량이 카탈로그와 다르면 매칭하지 않는다 (효과가 다른 물건)', () => {
    expect(matchCatalog('회복 물약', 7)).toBeUndefined()
  })

  it('미정의 아이템은 결정적 ID로 발급된다 — 같은 창작 아이템은 턴이 달라도 스택', () => {
    const a = issueItemDef('수상한 버섯')
    const b = issueItemDef('수상한 버섯')
    expect(a.id).toBe(b.id)
    expect(a).toMatchObject({ type: 'normal', stackable: true })

    const potion = issueItemDef('약초즙', 7)
    expect(potion).toMatchObject({ type: 'potion', effect: 7, stackable: true })
    expect(potion.id).not.toBe(issueItemDef('약초즙', 3).id) // 회복량이 다르면 다른 종류
  })

  it('resolveItemDef = 카탈로그 우선, 없으면 발급', () => {
    expect(resolveItemDef('회복 물약(소)').id).toBe('potion-5')
    expect(resolveItemDef('낡은 곡괭이').id).toBe('gm-낡은 곡괭이')
  })
})

describe('itemDescription — {n} 템플릿 치환', () => {
  it('effect 값이 템플릿에 치환된다', () => {
    expect(itemDescription(instantiateItem('potion-10'))).toBe('체력을 10 만큼 회복시킵니다')
  })

  it('description 없는 아이템은 undefined', () => {
    expect(itemDescription({ description: undefined, effect: 1 })).toBeUndefined()
  })
})
