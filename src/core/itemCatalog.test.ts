// 아이템 카탈로그 게이트 (RULES.md 7절 — khai 결정 2026-08-05)
// 사전 정의 ID 발급·카탈로그 우선 해석·미정의 결정적 발급이 계약대로 도는지 검증

import { describe, expect, it } from 'vitest'
import {
  CREATED_EFFECT_MAX,
  DEFAULT_STACK_LIMIT,
  ITEM_CATALOG,
  CREATED_ID_PREFIX,
  ITEM_DESC_MAX_CHARS,
  catalogItem,
  instantiateItem,
  issueItemDef,
  itemDescription,
  matchCatalog,
  resolveItemDef,
} from './itemCatalog'

describe('카탈로그 정의 (items.json)', () => {
  it('필수 품목이 발급된 ID로 존재한다 — gold, potion-10, elixir-tongue', () => {
    for (const id of ['gold', 'potion-10', 'elixir-tongue']) {
      expect(catalogItem(id), id).toBeDefined()
    }
  })

  it('정의 형태 불변식 — ID·이름 유일, usable은 effect 보유, 전 품목 stackable', () => {
    const ids = ITEM_CATALOG.map((d) => d.id)
    const names = ITEM_CATALOG.map((d) => d.name)
    expect(new Set(ids).size).toBe(ids.length)
    expect(new Set(names).size).toBe(names.length)
    for (const def of ITEM_CATALOG) {
      expect(def.stackable, def.id).toBe(true)
      if (def.type === 'usable') expect(def.effect, def.id).toBeGreaterThan(0)
      if (def.type === 'gold') expect(def.effect, def.id).toBe(1)
    }
  })
})

describe('instantiateItem', () => {
  it('카탈로그 정의로 인스턴스를 만들고 count를 싣는다', () => {
    expect(instantiateItem('gold', 10)).toMatchObject({ id: 'gold', type: 'gold', count: 10 })
    expect(instantiateItem('potion-10').count).toBeUndefined() // 1개는 count 생략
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
    const a = issueItemDef({ name: '수상한 버섯' })
    const b = issueItemDef({ name: '수상한 버섯' })
    expect(a.id).toBe(b.id)
    expect(a).toMatchObject({ type: 'normal', stackable: true })

    const potion = issueItemDef({ name: '약초즙', heal: 7 })
    expect(potion).toMatchObject({ type: 'usable', effect: 7, stackable: true })
    expect(potion.id).not.toBe(issueItemDef({ name: '약초즙', heal: 3 }).id) // 회복량이 다르면 다른 종류
  })

  it('resolveItemDef = 카탈로그 우선, 없으면 발급', () => {
    expect(resolveItemDef({ name: '회복 물약' }).id).toBe('potion-10')
    expect(resolveItemDef({ name: '낡은 곡괭이' }).id).toBe('gm-낡은 곡괭이')
  })
})

// RULES.md 7절 — 창작 아이템은 GM이 정의를 쓴다 (khai 결정 2026-08-07, decisions/0025)
describe('GM이 쓴 아이템 정의', () => {
  it('type·effect·stackable·maxCount·설명이 GM이 쓴 대로 실린다', () => {
    expect(
      issueItemDef({
        name: '광부의 곡괭이',
        type: 'normal',
        stackable: false,
        desc: '무거운 연장. 굳은 흙을 파낼 수 있다.',
      }),
    ).toMatchObject({
      id: 'gm-광부의 곡괭이',
      type: 'normal',
      stackable: false,
      maxCount: 1, // 못 쌓는 물건의 상한은 1
      description: '무거운 연장. 굳은 흙을 파낼 수 있다.',
    })

    expect(issueItemDef({ name: '약초즙', type: 'usable', effect: 7, stackable: true, maxCount: 3 })).toMatchObject({
      id: 'gm-약초즙-7',
      type: 'usable',
      effect: 7,
      stackable: true,
      maxCount: 3,
    })
  })

  it('ID는 GM이 짓되 gm- 네임스페이스로 들어간다 — 카탈로그 품목 참칭 불가', () => {
    expect(issueItemDef({ id: 'crystal-shard', name: '수정 파편' }).id).toBe(`${CREATED_ID_PREFIX}crystal-shard`)
    // 접두를 이미 붙여 보내도 겹쳐 붙지 않는다
    expect(issueItemDef({ id: 'gm-crystal-shard', name: '수정 파편' }).id).toBe(`${CREATED_ID_PREFIX}crystal-shard`)
    // 카탈로그 ID를 그대로 써도 재화가 되지 않는다
    const forged = issueItemDef({ id: 'gold', name: '가짜 금화', type: 'normal', desc: '금빛 원판.' })
    expect(forged.id).toBe(`${CREATED_ID_PREFIX}gold`)
    expect(catalogItem(forged.id)).toBeUndefined()
  })

  it('ID가 곧 같은 물건의 기준 — 이름이 같아도 ID가 다르면 다른 아이템', () => {
    const a = issueItemDef({ id: 'rusty-key', name: '열쇠', desc: '녹슨 열쇠. 창고 것 같다.' })
    const b = issueItemDef({ id: 'brass-key', name: '열쇠', desc: '놋쇠 열쇠. 어디 것인지 모른다.' })
    expect(a.id).not.toBe(b.id)
    // 같은 ID를 다시 쓰면 같은 물건이다 (스택으로 합쳐진다 — inventory.stacksWith)
    expect(issueItemDef({ id: 'rusty-key', name: '열쇠' }).id).toBe(a.id)
  })

  it('ID를 안 쓴 경로(mock·폴백)는 이름 기반 결정적 발급으로 되돌아간다', () => {
    expect(issueItemDef({ name: '수상한 버섯' }).id).toBe(issueItemDef({ name: '수상한 버섯' }).id)
    expect(issueItemDef({ name: '수상한 버섯' }).id).toBe(`${CREATED_ID_PREFIX}수상한 버섯`)
  })

  // 셀프리뷰 (2026-08-07): 상한 계산에 능력치 품목이 섞이면, 그 값을 올리는 순간
  // 창작 회복량 상한이 함께 뛴다 — 두 값은 서로 아무 관계가 없다
  it('창작 회복량 상한은 회복 품목만 보고 정해진다 (능력치 품목은 무관)', () => {
    const healMax = Math.max(
      ...ITEM_CATALOG.filter((d) => d.type === 'usable' && d.useKind !== 'stat').map((d) => d.effect ?? 0),
    )
    expect(CREATED_EFFECT_MAX).toBe(healMax)
    const statItems = ITEM_CATALOG.filter((d) => d.useKind === 'stat')
    expect(statItems.length, '능력치 품목이 없으면 이 게이트는 아무것도 안 잠근다').toBeGreaterThan(0)
  })

  // khai 결정 2026-08-07 — 회복 물약 대/소 삭제("딱히 필요없음"). 이 트림은 밸런스 값을
  // 하나 더 움직인다: 창작 회복량 상한이 카탈로그 최대치에서 파생되므로 20 → 10으로 내려간다
  it('회복 품목은 회복 물약 한 종류다 — 창작 상한도 그 값에서 나온다', () => {
    const heals = ITEM_CATALOG.filter((d) => d.type === 'usable' && d.useKind !== 'stat')
    expect(heals.map((d) => d.id)).toEqual(['potion-10'])
    expect(CREATED_EFFECT_MAX).toBe(10)
  })

  it(`회복량은 카탈로그 최대치(${CREATED_EFFECT_MAX})로, 스택 상한은 창작 기본 상한으로 클램프된다`, () => {
    const huge = issueItemDef({ name: '만병통치약', type: 'usable', effect: 999, maxCount: 999 })
    expect(huge.effect).toBe(CREATED_EFFECT_MAX)
    expect(huge.maxCount).toBe(DEFAULT_STACK_LIMIT)
    // 클램프된 회복량이 ID에도 반영된다 — 같은 물건이 두 종류로 갈라지지 않게
    expect(huge.id).toBe(`gm-만병통치약-${CREATED_EFFECT_MAX}`)
  })

  // khai 지시 2026-08-07 — 돈은 얼마든지 줄 수 있되, 통화의 값은 규칙이 쥔다
  it('type:gold는 이름·ID·값이 무엇이든 그 판의 재화 품목으로 수렴한다', () => {
    for (const draft of [
      { name: '금화', type: 'gold' as const },
      { id: 'silver-coin', name: '은화', type: 'gold' as const, effect: 5, maxCount: 3, desc: '한 닢에 다섯 값.' },
    ]) {
      expect(resolveItemDef(draft), JSON.stringify(draft)).toEqual(catalogItem('gold'))
    }
    // 개당 가치가 GM 말대로 붙지 않는다 — 붙으면 다음 턴 인벤 목록으로 GM에게 되돌아가
    // "한 닢 5골드"를 사실로 믿고 셈한다
    expect(resolveItemDef({ name: '은화', type: 'gold', effect: 5 }).effect).toBe(catalogItem('gold')!.effect)
  })

  it('사연 있는 동전은 normal로 얼마든지 만든다 — 통화 가치는 없다', () => {
    const coin = resolveItemDef({ id: 'dead-miner-coin', name: '죽은 광부의 동전', type: 'normal', desc: '이름이 새겨져 있다.' })
    expect(coin).toMatchObject({ id: 'gm-dead-miner-coin', type: 'normal' })
    expect(coin.effect, '통화가 아니므로 개당 가치가 없다').toBeUndefined()
  })

  it('정의를 안 쓴 경로(mock·폴백 GM)는 종전대로 동작한다', () => {
    expect(issueItemDef({ name: '약초즙', heal: 7 })).toMatchObject({
      type: 'usable',
      effect: 7,
      stackable: true,
      description: '체력을 {n} 만큼 회복시킵니다',
    })
    expect(issueItemDef({ name: '수상한 버섯' }).description).toBeUndefined()
  })

  it(`설명이 ${ITEM_DESC_MAX_CHARS}자를 넘으면 반려하지 않고 자른다 (총 길이는 상한 이내)`, () => {
    const long = '가'.repeat(ITEM_DESC_MAX_CHARS + 30)
    const desc = issueItemDef({ name: '긴 설명 아이템', desc: long }).description!
    expect(desc.length).toBe(ITEM_DESC_MAX_CHARS)
    expect(desc.endsWith('…')).toBe(true)
    // 상한 이내는 손대지 않는다
    const exact = '가'.repeat(ITEM_DESC_MAX_CHARS)
    expect(issueItemDef({ name: '딱 맞는 아이템', desc: exact }).description).toBe(exact)
  })

  it('설명은 ID에 반영되지 않는다 — 구분은 ID로만 한다 (설명 변주로 칸이 갈라지지 않게)', () => {
    const a = issueItemDef({ id: 'silver-key', name: '은 열쇠', desc: '작은 열쇠. 어디에 맞는지는 모른다.' })
    const b = issueItemDef({ id: 'silver-key', name: '은 열쇠', desc: '은빛 열쇠. 자물쇠를 열 것 같다.' })
    expect(a.id).toBe(b.id)
  })

  it('카탈로그 품목에 쓴 정의는 통째로 버려진다 (기계 효과가 확정된 물건)', () => {
    expect(resolveItemDef({ name: '회복 물약', type: 'usable', effect: 10, desc: 'GM이 지어낸 사족' })).toEqual(
      catalogItem('potion-10'),
    )
    expect(resolveItemDef({ name: '골드', type: 'gold', maxCount: 1, desc: 'GM이 지어낸 사족' })).toEqual(
      catalogItem('gold'),
    )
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
