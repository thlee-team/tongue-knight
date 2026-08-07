import { describe, expect, it } from 'vitest'
import { STATE_CHANGE_LIMIT, applyStateChanges, validateStateChanges } from './stateChanges'
import { initializeGame } from './initializeGame'
import { createSeededRng } from './rng'
import type { GameState } from './types'

function newGame(): GameState {
  const state = initializeGame({ rng: createSeededRng(42), log: () => {} })
  // 시작 지급 골드를 비운다 — items 채널 규칙은 빈 판 기준으로 검증 (지급 자체는 initializeGame.test)
  state.player.inventory.fill(null)
  return state
}

describe('validateStateChanges', () => {
  it('±5 이내의 스탯·HP 변화는 통과한다', () => {
    expect(validateStateChanges({ hp: -5, attack: 5, luck: -3 })).toEqual({ ok: true })
    expect(validateStateChanges({})).toEqual({ ok: true })
  })

  it('±5를 벗어나면 재판단 사유와 함께 거부한다', () => {
    const result = validateStateChanges({ hp: -6 })
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.violations).toEqual([{ key: 'hp', value: -6, reason: 'out-of-range' }])
      expect(result.rejudgeReason).toContain('hp=-6')
      expect(result.rejudgeReason).toContain(`±${STATE_CHANGE_LIMIT}`)
    }
  })

  it('알 수 없는 키·숫자 아닌 값을 거부한다 (GM 응답은 외부 입력)', () => {
    const result = validateStateChanges({ gold: 3, hp: '다섯', attack: NaN })
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.violations.map((v) => v.reason)).toEqual(['unknown-key', 'not-a-number', 'not-a-number'])
    }
  })

  it('GMResponse 초안의 items·flags는 정상 통과한다 (PROJECT.md)', () => {
    expect(validateStateChanges({ items: { add: ['횃불'], remove: ['녹슨 열쇠'] }, flags: { doorOpen: true } })).toEqual(
      { ok: true },
    )
    expect(validateStateChanges({ items: {} })).toEqual({ ok: true })
    expect(validateStateChanges({ flags: {} })).toEqual({ ok: true })
  })

  it('items·flags 형태가 어긋나면 거부한다', () => {
    const badItems = validateStateChanges({ items: { add: [1, 2] } })
    expect(badItems.ok).toBe(false)
    if (!badItems.ok) expect(badItems.violations[0].reason).toBe('invalid-shape')

    const badFlags = validateStateChanges({ flags: { doorOpen: '열림' } })
    expect(badFlags.ok).toBe(false)
    if (!badFlags.ok) expect(badFlags.violations[0].reason).toBe('invalid-shape')
  })
})

describe('applyStateChanges', () => {
  it('스탯·HP 변화를 적용한다', () => {
    const state = newGame()
    const after = applyStateChanges(state, { hp: -4, attack: 2, tongue: -1 })
    expect(after.player.hp).toBe(26)
    expect(after.player.stats.attack).toBe(12)
    expect(after.player.stats.tongue).toBe(9)
    expect(state.player.hp).toBe(30) // 원본 불변
  })

  it('HP는 [0, 생명력] 범위로 클램프된다', () => {
    const state = newGame()
    expect(applyStateChanges(state, { hp: 5 }).player.hp).toBe(30) // 이미 만피

    const low = structuredClone(state)
    low.player.hp = 3
    expect(applyStateChanges(low, { hp: -5 }).player.hp).toBe(0)
  })

  it('생명력이 줄면 HP 상한도 함께 낮아진다', () => {
    const state = newGame() // hp 30 / vitality 30
    const after = applyStateChanges(state, { vitality: -5 })
    expect(after.player.stats.vitality).toBe(25)
    expect(after.player.hp).toBe(25)
  })

  it('items.add는 빈 칸만큼 추가되고, 6칸 초과분은 무시된다 (RULES.md 7절)', () => {
    const state = newGame()
    const added = applyStateChanges(state, { items: { add: ['횃불', '밧줄'] } })
    expect(added.player.inventory.filter(Boolean).map((i) => i!.name)).toEqual(['횃불', '밧줄'])

    const overflow = applyStateChanges(state, {
      items: { add: ['1', '2', '3', '4', '5', '6', '넘침'] },
    })
    expect(overflow.player.inventory.filter(Boolean)).toHaveLength(6)
    expect(overflow.player.inventory.map((i) => i?.name)).not.toContain('넘침')
  })

  it('items.add의 "이름(N)" 표기는 회복량 N인 회복 아이템(usable)으로 구조화된다 (RULES.md 7절)', () => {
    const state = applyStateChanges(newGame(), { items: { add: ['회복 물약(5)', '밧줄'] } })
    const [potion, rope] = state.player.inventory.filter(Boolean)
    // 카탈로그 '회복 물약'은 effect 10 — 회복량 5는 불일치라 신규 발급된다 (potion)
    expect(potion).toMatchObject({ name: '회복 물약', type: 'usable', effect: 5 })
    expect(rope).toMatchObject({ name: '밧줄', type: 'normal' })
    expect(rope!.effect).toBeUndefined()
    // 회복량 표기로 넣은 아이템도 표시 이름으로 제거 가능해야 한다
    const removed = applyStateChanges(state, { items: { remove: ['회복 물약'] } })
    expect(removed.player.inventory.filter(Boolean).map((i) => i!.name)).toEqual(['밧줄'])
  })

  // RULES.md 7절 — 카탈로그 우선 해석 (khai 결정 2026-08-05: 이름·회복량 일치 시 발급된 ID 사용)
  it('카탈로그와 일치하는 이름·회복량은 사전 발급 ID로 해석된다', () => {
    const state = applyStateChanges(newGame(), {
      items: { add: ['회복 물약(10)', '골드', { name: '말빨의 비약' }] },
    })
    const ids = state.player.inventory.filter(Boolean).map((i) => i!.id)
    expect(ids).toContain('potion-10')
    expect(ids).toContain('gold')
    expect(ids).toContain('elixir-tongue')
  })

  it('items.remove는 id 또는 이름이 일치하는 첫 슬롯을 비운다 (없으면 무시)', () => {
    const state = applyStateChanges(newGame(), { items: { add: ['횃불'] } })
    const removed = applyStateChanges(state, { items: { remove: ['횃불'] } })
    expect(removed.player.inventory.every((s) => s === null)).toBe(true)

    const noop = applyStateChanges(state, { items: { remove: ['없는 아이템'] } })
    expect(noop.player.inventory.filter(Boolean)).toHaveLength(1)
  })

  // RULES.md 7절 재화·중첩 — 수량은 {name, count} 객체로 표현 (khai 결정 2026-08-05:
  // "골드(10)" 문자열은 회복량 파싱과 충돌하므로 문자열로는 수량을 쓸 수 없다)
  describe('items 수량 해석 (재화·중첩)', () => {
    it('객체 표기 {name, count}는 수량으로 지급되고 기존 스택에 병합된다', () => {
      const state = applyStateChanges(newGame(), { items: { add: [{ name: '골드', count: 10 }] } })
      expect(state.player.inventory[0]).toMatchObject({ name: '골드', count: 10 })

      const more = applyStateChanges(state, { items: { add: [{ name: '골드', count: 3 }] } })
      expect(more.player.inventory.filter(Boolean)).toHaveLength(1)
      expect(more.player.inventory[0]).toMatchObject({ name: '골드', count: 13 })
    })

    it('객체 표기의 heal은 회복량(usable·effect)으로 해석된다 — "골드(10)" 오인 문제의 구조화 대체', () => {
      const state = applyStateChanges(newGame(), { items: { add: [{ name: '물약', heal: 5, count: 2 }] } })
      expect(state.player.inventory[0]).toMatchObject({ name: '물약', type: 'usable', effect: 5, count: 2 })
    })

    it('만석이어도 중첩 가능한 항목은 병합으로 지급된다 (뒤 항목도 중단 없이 시도)', () => {
      let state = applyStateChanges(newGame(), { items: { add: [{ name: '골드', count: 5 }] } })
      state = applyStateChanges(state, { items: { add: ['1', '2', '3', '4', '5'] } })
      expect(state.player.inventory.filter(Boolean)).toHaveLength(6)
      const after = applyStateChanges(state, { items: { add: ['넘침', { name: '골드', count: 2 }] } })
      expect(after.player.inventory.map((i) => i?.name)).not.toContain('넘침')
      expect(after.player.inventory[0]).toMatchObject({ name: '골드', count: 7 })
    })

    // RULES.md 7절 — GM이 쓴 아이템 정의 (khai 결정 2026-08-07, decisions/0025)
    it('GM이 쓴 정의가 그대로 지급되고, 카탈로그 품목에서는 버려진다', () => {
      const state = applyStateChanges(newGame(), {
        items: {
          add: [
            { id: 'miners-pick', name: '낡은 곡괭이', type: 'normal', stackable: false, desc: '광부의 연장. 굳은 흙을 파낼 수 있다.' },
            { name: '골드', desc: '사족' },
          ],
        },
      })
      expect(state.player.inventory[0]).toMatchObject({
        id: 'gm-miners-pick',
        type: 'normal',
        stackable: false,
        description: '광부의 연장. 굳은 흙을 파낼 수 있다.',
      })
      expect(state.player.inventory[1]).toMatchObject({ id: 'gold', description: '반짝이는 금화. 던전에서 쓸일이 있을까..?' })
    })

    it('같은 이름이라도 ID가 다르면 다른 아이템이다 (용도가 다르면 다른 물건 — khai)', () => {
      const state = applyStateChanges(newGame(), {
        items: {
          add: [
            { id: 'rusty-key', name: '열쇠', desc: '녹슨 열쇠. 창고 것 같다.' },
            { id: 'brass-key', name: '열쇠', desc: '놋쇠 열쇠. 어디 것인지 모른다.' },
          ],
        },
      })
      expect(state.player.inventory.filter(Boolean)).toHaveLength(2)
    })

    it('같은 ID면 설명이 달라도 한 칸에 쌓이고, 먼저 온 설명이 남는다', () => {
      const spec = { id: 'silver-key', name: '은 열쇠' }
      let state = applyStateChanges(newGame(), { items: { add: [{ ...spec, desc: '작은 열쇠. 맞는 자물쇠는 모른다.' }] } })
      state = applyStateChanges(state, { items: { add: [{ ...spec, desc: '은빛 열쇠. 창고 문을 열 것 같다.' }] } })
      expect(state.player.inventory.filter(Boolean)).toHaveLength(1)
      expect(state.player.inventory[0]).toMatchObject({ count: 2, description: '작은 열쇠. 맞는 자물쇠는 모른다.' })
    })

    it('desc 누락은 core에서 반려하지 않는다 — mock·폴백 GM 경로가 설명 없이 지급한다', () => {
      expect(validateStateChanges({ items: { add: ['은 조각', { name: '밧줄' }] } }).ok).toBe(true)
      // 빈 문자열 desc는 형태 위반 (설명을 쓴 척만 한 값)
      expect(validateStateChanges({ items: { add: [{ name: '밧줄', desc: '  ' }] } }).ok).toBe(false)
    })

    // Codex 리뷰 P1 (PR #52): ID로 구분되는 계약이 됐는데 회수는 이름으로만 찾았다 —
    // 이름이 같고 ID가 다른 물건이 둘 있으면 앞 슬롯이 먼저 걸려 엉뚱한 것이 차감된다
    it('회수에 ID를 적으면 그 ID만 차감한다 (이름이 같은 다른 물건은 건드리지 않는다)', () => {
      const state = applyStateChanges(newGame(), {
        items: {
          add: [
            { id: 'rusty-key', name: '열쇠', desc: '녹슨 열쇠. 창고 것 같다.' },
            { id: 'brass-key', name: '열쇠', desc: '놋쇠 열쇠. 어디 것인지 모른다.' },
          ],
        },
      })
      const after = applyStateChanges(state, { items: { remove: [{ id: 'brass-key', name: '열쇠' }] } })
      const left = after.player.inventory.filter(Boolean)
      expect(left).toHaveLength(1)
      expect(left[0]!.id, '앞 슬롯(녹슨 열쇠)이 아니라 지목한 놋쇠 열쇠가 빠져야 한다').toBe('gm-rusty-key')
    })

    // 셀프리뷰 P1 (2026-08-07): 소지품 목록에 ID를 실어 보내면서(llmGmClient turnAux) GM이
    // **카탈로그 ID**를 회수에 쓸 수 있게 됐다. 그런데 매칭 키는 *이름*으로 카탈로그를 찾아
    // 나온 값이라, ID는 정확한데 이름을 흘려 쓰면 창작 발급(gm-)으로 새어 회수가 증발한다
    it('회수는 적힌 ID 자체로도 찾는다 — 카탈로그 ID + 흘려 쓴 이름', () => {
      const state = applyStateChanges(newGame(), { items: { add: [{ name: '회복 물약', heal: 10, count: 2 }] } })
      expect(state.player.inventory.find((s) => s?.id === 'potion-10')?.count).toBe(2)

      const after = applyStateChanges(state, { items: { remove: [{ id: 'potion-10', name: '물약', count: 2 }] } })
      expect(after.player.inventory.find((s) => s?.id === 'potion-10'), '이름이 빗나가도 ID로 차감된다').toBeUndefined()
    })

    // Codex 리뷰 P1 (PR #53): 이름에서 해석한 ID를 후보에 함께 두면 id·name이 어긋난 회수
    // 하나가 두 품목을 차례로 비운다. ID를 적었으면 키는 언제나 하나다
    it('회수에 ID를 적으면 이름이 가리키는 품목은 건드리지 않는다', () => {
      // 수량은 Codex가 든 그대로 — 골드가 요청량을 못 채워야 다음 후보(이름이 가리키는
      // 물약)로 넘어가는 것이 드러난다. 골드가 넉넉하면 첫 슬롯에서 끝나 버그가 안 보인다
      const state = applyStateChanges(newGame(), {
        items: { add: [{ name: '골드', count: 2 }, { name: '회복 물약', heal: 10, count: 3 }] },
      })

      const after = applyStateChanges(state, { items: { remove: [{ id: 'gold', name: '회복 물약', count: 5 }] } })
      expect(after.player.inventory.find((s) => s?.id === 'potion-10')?.count, '물약은 그대로').toBe(3)
      expect(after.player.inventory.find((s) => s?.id === 'gold'), '골드만 소진').toBeUndefined()
    })

    it('회수에 ID가 없으면 종전대로 이름으로 찾는다 (mock·폴백 경로)', () => {
      const state = applyStateChanges(newGame(), { items: { add: ['횃불'] } })
      expect(applyStateChanges(state, { items: { remove: ['횃불'] } }).player.inventory.filter(Boolean)).toHaveLength(0)
    })

    it('remove 수량은 스택에서 차감되고, 보유 부족이면 있는 만큼 제거된다', () => {
      const state = applyStateChanges(newGame(), { items: { add: [{ name: '골드', count: 10 }] } })
      const paid = applyStateChanges(state, { items: { remove: [{ name: '골드', count: 4 }] } })
      expect(paid.player.inventory[0]).toMatchObject({ name: '골드', count: 6 })

      const overpaid = applyStateChanges(paid, { items: { remove: [{ name: '골드', count: 99 }] } })
      expect(overpaid.player.inventory[0]).toBeNull()
    })

    it('문자열 remove는 스택에서 1개만 차감한다', () => {
      const state = applyStateChanges(newGame(), { items: { add: [{ name: '골드', count: 3 }] } })
      const after = applyStateChanges(state, { items: { remove: ['골드'] } })
      expect(after.player.inventory[0]).toMatchObject({ name: '골드', count: 2 })
    })

    it('count 0·음수·비정수, 빈 name은 검증에서 거부된다', () => {
      for (const bad of [
        { items: { add: [{ name: '골드', count: 0 }] } },
        { items: { add: [{ name: '골드', count: -1 }] } },
        { items: { add: [{ name: '골드', count: 1.5 }] } },
        { items: { add: [{ name: '  ' }] } },
        { items: { remove: [{ count: 2 }] } },
      ]) {
        const result = validateStateChanges(bad as never)
        expect(result.ok).toBe(false)
      }
    })

    // 셀프리뷰 P2 (2026-08-06): heal 0·소수는 회복 규칙에 없다 — 문자열 "(0)" 표기 포함
    it('heal 0·소수, "이름(0)" 문자열 표기는 검증에서 거부된다', () => {
      for (const bad of [
        { items: { add: [{ name: '물약', heal: 0 }] } },
        { items: { add: [{ name: '물약', heal: 2.5 }] } },
        { items: { add: ['물약(0)'] } },
      ]) {
        expect(validateStateChanges(bad as never).ok, JSON.stringify(bad)).toBe(false)
      }
    })

    // RULES.md 7절 스택 상한 (khai 결정 2026-08-06 — 포션 10·골드 999·미정의 10)
    it('지급 수량이 품목별 스택 상한을 넘으면 거부된다 (재판단 대상)', () => {
      expect(validateStateChanges({ items: { add: [{ name: '골드', count: 999 }] } }).ok).toBe(true)
      for (const bad of [
        { items: { add: [{ name: '골드', count: 1000 }] } },
        { items: { add: [{ name: '회복 물약', count: 11 }] } },
        { items: { add: [{ name: '수상한 버섯', count: 11 }] } }, // 미정의 — 기본 상한 10
      ]) {
        const result = validateStateChanges(bad as never)
        expect(result.ok, JSON.stringify(bad)).toBe(false)
        if (!result.ok) expect(result.rejudgeReason).toContain('스택 상한')
      }
    })

    it('보유+지급 합산이 상한을 넘으면 상한에서 클램프된다', () => {
      let state = applyStateChanges(newGame(), { items: { add: [{ name: '골드', count: 995 }] } })
      state = applyStateChanges(state, { items: { add: [{ name: '골드', count: 10 }] } })
      expect(state.player.inventory[0]).toMatchObject({ id: 'gold', count: 999 })
    })

    // 셀프리뷰 P2 (2026-08-06): GM이 지급 때 쓴 "이름(N)" 표기 그대로 회수해도 매칭
    it('문자열 remove도 "이름(N)" 표기를 해석한다 — 지급 표기와 대칭', () => {
      const state = applyStateChanges(newGame(), { items: { add: ['회복 물약(5)', '회복 물약(5)'] } })
      expect(state.player.inventory[0]).toMatchObject({ name: '회복 물약', effect: 5, count: 2 })
      const removed = applyStateChanges(state, { items: { remove: ['회복 물약(5)'] } })
      expect(removed.player.inventory[0]).toMatchObject({ name: '회복 물약', count: 1 })
    })
  })

  it('flags는 상태에 병합된다', () => {
    const state = applyStateChanges(newGame(), { flags: { doorOpen: true } })
    expect(state.flags).toEqual({ doorOpen: true })
    const merged = applyStateChanges(state, { flags: { doorOpen: false, torchLit: true } })
    expect(merged.flags).toEqual({ doorOpen: false, torchLit: true })
  })

  it('검증 실패 상태로는 적용할 수 없다 (재판단 요청 대상)', () => {
    expect(() => applyStateChanges(newGame(), { hp: -6 })).toThrow(/미승인/)
  })
})
