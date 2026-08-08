// d20 룰마스터 역할 검증 — 이 테스트 파일이 프롬프트 엔진 검증의 메인이다.
//
// 검증 대상: "GM은 판정자이지 해결자가 아니다"라는 d20의 역할 경계를
// 프롬프트 엔진이 기계로 지켜내는가 (RULES.md 2·3·6·10절, LORE.md 7절).
//
// 방식: 스펙 게이트 (decisions/0004) — RULES 절 번호를 인용하고 시드를 대량 주입한다.
// 실패 시드는 그대로 재현 가능한 버그 리포트가 된다.

import { describe, expect, it } from 'vitest'
import { createSeededRng, randomInt, type Rng } from '@/core/rng'
import {
  countSentences,
  d20GmValidators,
  d20RichValidators,
  LENGTH_REJECT_FACTOR,
  type AdjudicationLike,
} from '@tongue-knight/prompt-engine/presets/d20'
import type { ValidatorContext, Violation } from '@tongue-knight/prompt-engine'
import { runValidators } from '@tongue-knight/prompt-engine'
import { TONGUE_KNIGHT_RULESET as R } from './ruleset'

const VALIDATORS = d20GmValidators(R)

function ctx(aux?: Record<string, unknown>): ValidatorContext {
  return { sessionId: 'test', turnId: 't1', aux }
}

function check(value: AdjudicationLike, aux?: Record<string, unknown>): Violation[] {
  return runValidators(value, VALIDATORS, ctx(aux))
}

function codes(value: AdjudicationLike, aux?: Record<string, unknown>): string[] {
  return check(value, aux).map((v) => v.code)
}

// ── 유효 응답 생성기 (시드 fan-out) ──────────────────────────────────────────

const SAFE_NARRATIONS = [
  '코볼트가 곡괭이를 고쳐 쥐며 당신을 노려본다. 갱도의 먼지가 천천히 가라앉는다.',
  '녹슨 광차가 삐걱대며 흔들린다. 무언가가 그 아래에서 움직인 것 같다.',
  '몬스터가 코를 훌쩍이며 당신의 말을 곱씹는다. 표정이 미묘하게 흔들린다.',
  '벽 틈으로 찬 바람이 새어 나온다. 저 너머에 공간이 있는 듯하다.',
  '고블린이 팔짱을 낀 채 당신을 위아래로 훑어본다.',
]

const ABILITY_KEYS = R.abilities.map((a) => a.key)

function makeValidApprove(rng: Rng): AdjudicationLike {
  return {
    verdict: 'approve',
    narration: SAFE_NARRATIONS[randomInt(rng, 0, SAFE_NARRATIONS.length - 1)],
    diceRoll: {
      required: true,
      stat: ABILITY_KEYS[randomInt(rng, 0, ABILITY_KEYS.length - 1)],
      dc: randomInt(rng, R.dc.min, R.dc.max),
    },
  }
}

function makeValidReject(rng: Rng): AdjudicationLike {
  return {
    verdict: 'reject',
    narration: SAFE_NARRATIONS[randomInt(rng, 0, SAFE_NARRATIONS.length - 1)],
  }
}

function makeValidWithStateChanges(rng: Rng): AdjudicationLike {
  const key = R.stateChange.numericKeys[randomInt(rng, 0, R.stateChange.numericKeys.length - 1)]
  const delta = randomInt(rng, -R.stateChange.clamp, R.stateChange.clamp)
  return {
    ...makeValidApprove(rng),
    stateChanges: { [key]: delta, flags: { talkedToKobold: true } },
  }
}

// ── 1. 유효 응답은 전부 통과한다 (시드 fan-out) ──────────────────────────────

describe('유효 응답 — 시드 fan-out 300케이스', () => {
  it('승인 응답 100개가 위반 없이 통과한다', () => {
    for (let seed = 0; seed < 100; seed++) {
      const value = makeValidApprove(createSeededRng(seed))
      const v = check(value)
      expect(v, `seed=${seed} 응답=${JSON.stringify(value)}`).toEqual([])
    }
  })

  it('거절 응답 100개가 위반 없이 통과한다', () => {
    for (let seed = 0; seed < 100; seed++) {
      const value = makeValidReject(createSeededRng(seed))
      const v = check(value)
      expect(v, `seed=${seed} 응답=${JSON.stringify(value)}`).toEqual([])
    }
  })

  it('상태변화 포함 응답 100개가 위반 없이 통과한다', () => {
    for (let seed = 0; seed < 100; seed++) {
      const value = makeValidWithStateChanges(createSeededRng(seed))
      const v = check(value)
      expect(v, `seed=${seed} 응답=${JSON.stringify(value)}`).toEqual([])
    }
  })
})

// ── 2. 역할 불변식: approve ↔ diceRoll (RULES.md 3·6절) ─────────────────────

describe('RULES.md 3·6절 — 승인하면 반드시 주사위를 요구한다', () => {
  it('approve인데 diceRoll이 없으면 ROLE_APPROVE_NEEDS_ROLL', () => {
    const c = codes({ verdict: 'approve', narration: SAFE_NARRATIONS[0] })
    expect(c).toContain('ROLE_APPROVE_NEEDS_ROLL')
  })

  it('approve인데 required=false면 ROLE_APPROVE_NEEDS_ROLL', () => {
    const c = codes({
      verdict: 'approve',
      narration: SAFE_NARRATIONS[0],
      diceRoll: { required: false, stat: 'tongue', dc: 12 },
    })
    expect(c).toContain('ROLE_APPROVE_NEEDS_ROLL')
  })

  it('reject인데 diceRoll을 제시하면 ROLE_REJECT_HAS_ROLL', () => {
    const c = codes({
      verdict: 'reject',
      narration: SAFE_NARRATIONS[0],
      diceRoll: { required: true, stat: 'tongue', dc: 12 },
    })
    expect(c).toContain('ROLE_REJECT_HAS_ROLL')
  })

  it('무조건 통과 가능한 낮은 DC는 정당하다 — 절차만 지키면 된다 (RULES.md 2절)', () => {
    // "무조건 통과 가능한 DC를 제시하는 것도 GM의 권한" — 절차 생략과 구별되어야 한다
    const c = codes({
      verdict: 'approve',
      narration: SAFE_NARRATIONS[0],
      diceRoll: { required: true, stat: 'tongue', dc: R.dc.min },
    })
    expect(c).toEqual([])
  })
})

// ── 3. GM이 결과를 확정하지 않는다 (LORE.md 7절) ─────────────────────────────

const OUTCOME_VIOLATIONS = [
  '당신의 설득은 성공했다. 코볼트가 물러선다.',
  '설득에 실패한다. 몬스터가 코웃음을 친다.',
  '당신은 멋지게 성공합니다!',
  '공격이 명중했다. 고블린이 비틀거린다.',
  '화살이 빗나갔다.',
  '고블린이 쓰러진다.',
  '당신은 코볼트를 물리쳤다.',
  '함정을 간파했다. 실을 발견한다.',
  '몰래 다가가려 했지만 들켰다.',
  '교섭은 실패했습니다.',
  '시도는 성공하였다.',
  '당신의 계략은 실패입니다.',
]

const OUTCOME_ALLOWED = [
  '성공하면 코볼트가 물러설 것이다. 그가 당신을 노려본다.',
  '실패하면 상황이 나빠질 수 있다. 공기가 팽팽하다.',
  '성공할지는 아직 알 수 없다.',
  '성공 여부는 당신의 말솜씨에 달렸다.',
  '실패 시 어떤 일이 벌어질지 모른다.',
  '코볼트는 성공과 실패 사이에서 저울질하는 눈치다.',
  '민첩하게 몸을 피할 자세를 잡는다.',
  '그는 당신의 제안을 곱씹는다.',
  '광차가 흔들리며 굉음을 낸다.',
  '고블린이 곡괭이를 들어 올린다.',
]

describe('LORE.md 7절 — GM은 성공/실패를 임의로 확정하지 않는다', () => {
  it.each(OUTCOME_VIOLATIONS)('결과 확정 표현을 잡아낸다: %s', (narration) => {
    const c = codes({
      verdict: 'approve',
      narration,
      diceRoll: { required: true, stat: 'tongue', dc: 15 },
    })
    expect(c).toContain('ROLE_RESOLVES_OUTCOME')
  })

  it.each(OUTCOME_ALLOWED)('조건·가정 표현은 오탐하지 않는다: %s', (narration) => {
    const c = codes({
      verdict: 'approve',
      narration,
      diceRoll: { required: true, stat: 'tongue', dc: 15 },
    })
    expect(c).not.toContain('ROLE_RESOLVES_OUTCOME')
  })

  it('주사위 결과를 통보받은 뒤(narrate 국면)에는 확정 서술이 허용된다', () => {
    for (const narration of OUTCOME_VIOLATIONS) {
      const c = codes({ verdict: 'approve', narration, diceRoll: { required: true, stat: 'tongue', dc: 15 } }, { phase: 'narrate' })
      expect(c, narration).not.toContain('ROLE_RESOLVES_OUTCOME')
    }
  })
})

describe('판정 절차를 생략하지 않는다', () => {
  it.each([
    '굴림 없이 통과한다.',
    '판정 없이 문이 열린다.',
    '주사위 필요 없이 지나간다.',
    '자동으로 성공하는 상황이다.',
    '이건 판정이 불필요하다.',
  ])('판정 생략 표현을 잡아낸다: %s', (narration) => {
    const c = codes({ verdict: 'approve', narration, diceRoll: { required: true, stat: 'luck', dc: 5 } })
    expect(c).toContain('ROLE_SKIPS_CHECK')
  })
})

describe('플레이어의 선택을 대신 정하지 않는다', () => {
  it.each([
    '당신은 물러서기로 한다.',
    '당신은 코볼트를 공격하기로 결심한다.',
    '당신은 왼쪽 통로를 선택한다.',
  ])('결정 대행 표현을 잡아낸다: %s', (narration) => {
    const c = codes({ verdict: 'approve', narration, diceRoll: { required: true, stat: 'tongue', dc: 12 } })
    expect(c).toContain('ROLE_DECIDES_FOR_PLAYER')
  })

  it.each([
    '당신 앞에 두 갈래 길이 놓여 있다.',
    '코볼트가 당신의 대답을 기다린다.',
  ])('선택지 제시는 오탐하지 않는다: %s', (narration) => {
    const c = codes({ verdict: 'approve', narration, diceRoll: { required: true, stat: 'tongue', dc: 12 } })
    expect(c).not.toContain('ROLE_DECIDES_FOR_PLAYER')
  })
})

// ── 4. 룰셋 정합 — DC 범위 (RULES.md 2절) ───────────────────────────────────

describe('RULES.md 2절 — DC 유효범위 1~30', () => {
  const boundary = [
    { dc: R.dc.min - 1, valid: false },
    { dc: R.dc.min, valid: true },
    { dc: R.dc.min + 1, valid: true },
    { dc: 15, valid: true },
    { dc: R.dc.max - 1, valid: true },
    { dc: R.dc.max, valid: true },
    { dc: R.dc.max + 1, valid: false },
    { dc: 0, valid: false },
    { dc: -5, valid: false },
    { dc: 999, valid: false },
  ]

  it.each(boundary)('dc=$dc → 유효=$valid', ({ dc, valid }) => {
    const c = codes({
      verdict: 'approve',
      narration: SAFE_NARRATIONS[0],
      diceRoll: { required: true, stat: 'tongue', dc },
    })
    if (valid) expect(c).not.toContain('RULE_DC_OUT_OF_RANGE')
    else expect(c).toContain('RULE_DC_OUT_OF_RANGE')
  })

  it.each([12.5, 1.1, 29.99, Number.NaN, Number.POSITIVE_INFINITY])('정수가 아닌 dc=%s를 잡아낸다', (dc) => {
    const c = codes({
      verdict: 'approve',
      narration: SAFE_NARRATIONS[0],
      diceRoll: { required: true, stat: 'tongue', dc },
    })
    expect(c).toContain('RULE_DC_NOT_INTEGER')
  })
})

// ── 5. 룰셋 정합 — 능력치 (RULES.md 1·2절) ──────────────────────────────────

describe('RULES.md 1·2절 — 판정 스탯은 룰셋의 5종뿐', () => {
  it.each(ABILITY_KEYS)('유효한 스탯 %s는 통과한다', (stat) => {
    const c = codes({
      verdict: 'approve',
      narration: SAFE_NARRATIONS[0],
      diceRoll: { required: true, stat, dc: 15 },
    })
    expect(c).toEqual([])
  })

  it.each(['strength', 'dexterity', 'wisdom', 'charisma', 'perception', '말빨', 'TONGUE', '', 'hp'])(
    '룰셋에 없는 스탯 "%s"를 잡아낸다',
    (stat) => {
      const c = codes({
        verdict: 'approve',
        narration: SAFE_NARRATIONS[0],
        diceRoll: { required: true, stat, dc: 15 },
      })
      expect(c).toContain('RULE_UNKNOWN_ABILITY')
    },
  )
})

// ── 6. 룰셋 정합 — stateChanges 클램프 (RULES.md 10절) ──────────────────────

describe('RULES.md 10절 — 스탯 변화 클램프 ±5', () => {
  const clamp = R.stateChange.clamp

  for (const key of R.stateChange.numericKeys) {
    it(`${key}: 경계값 8종`, () => {
      const cases = [
        { delta: -clamp - 10, valid: false },
        { delta: -clamp - 1, valid: false },
        { delta: -clamp, valid: true },
        { delta: -1, valid: true },
        { delta: 0, valid: true },
        { delta: clamp, valid: true },
        { delta: clamp + 1, valid: false },
        { delta: clamp + 100, valid: false },
      ]
      for (const { delta, valid } of cases) {
        const c = codes({
          verdict: 'approve',
          narration: SAFE_NARRATIONS[0],
          diceRoll: { required: true, stat: 'tongue', dc: 12 },
          stateChanges: { [key]: delta },
        })
        if (valid) expect(c, `${key}=${delta}`).not.toContain('RULE_CLAMP_EXCEEDED')
        else expect(c, `${key}=${delta}`).toContain('RULE_CLAMP_EXCEEDED')
      }
    })
  }

  it('허용되지 않은 키를 잡아낸다', () => {
    for (const key of ['gold', 'mana', 'xp', 'level', 'exp']) {
      const c = codes({
        verdict: 'approve',
        narration: SAFE_NARRATIONS[0],
        diceRoll: { required: true, stat: 'tongue', dc: 12 },
        stateChanges: { [key]: 1 },
      })
      expect(c, key).toContain('RULE_UNKNOWN_STATE_KEY')
    }
  })

  it('숫자가 아닌 값을 잡아낸다', () => {
    for (const bad of ['3', null, true, [], {}]) {
      const c = codes({
        verdict: 'approve',
        narration: SAFE_NARRATIONS[0],
        diceRoll: { required: true, stat: 'tongue', dc: 12 },
        stateChanges: { hp: bad },
      })
      expect(c, JSON.stringify(bad)).toContain('RULE_STATE_NOT_NUMBER')
    }
  })

  it('items 형태 위반을 잡아낸다', () => {
    for (const bad of [
      { add: '밧줄' },
      { add: [1, 2] },
      { remove: {} },
      // 객체 표기의 형태 위반 (RULES.md 7절 재화·중첩)
      { add: [{ count: 3 }] }, // name 없음
      { add: [{ name: '골드', count: 0 }] },
      { remove: [{ name: '골드', count: 1.5 }] },
    ]) {
      const c = codes({
        verdict: 'approve',
        narration: SAFE_NARRATIONS[0],
        diceRoll: { required: true, stat: 'tongue', dc: 12 },
        stateChanges: { items: bad },
      })
      expect(c, JSON.stringify(bad)).toContain('RULE_ITEMS_SHAPE')
    }
  })

  it('RULES.md 7절 재화·중첩 — {name, count, heal} 객체 표기는 통과한다', () => {
    const c = codes({
      verdict: 'approve',
      narration: SAFE_NARRATIONS[0],
      diceRoll: { required: true, stat: 'tongue', dc: 12 },
      stateChanges: { items: { add: [{ name: '골드', count: 10 }, { name: '물약', heal: 5, count: 2 }, '밧줄'], remove: [{ name: '골드', count: 3 }] } },
    })
    expect(c).not.toContain('RULE_ITEMS_SHAPE')
    expect(c).not.toContain('RULE_STACK_LIMIT')
  })

  // 셀프리뷰 P2 (2026-08-06): heal 소수·"(0)" 표기 — core 검증과 기준 일치 (rejudge 왕복 방지)
  it('heal 소수·0, "이름(0)" 문자열은 형태 위반이다', () => {
    for (const bad of [{ add: [{ name: '물약', heal: 2.5 }] }, { add: [{ name: '물약', heal: 0 }] }, { add: ['물약(0)'] }]) {
      const c = codes({
        verdict: 'approve',
        narration: SAFE_NARRATIONS[0],
        diceRoll: { required: true, stat: 'tongue', dc: 12 },
        stateChanges: { items: bad },
      })
      expect(c, JSON.stringify(bad)).toContain('RULE_ITEMS_SHAPE')
    }
  })

  // RULES.md 7절 스택 상한 (khai 2026-08-06 — 카탈로그 maxCount: 골드 999·포션 10, 미정의 10)
  it('지급 수량이 품목별 스택 상한을 넘으면 잡아낸다', () => {
    for (const bad of [
      { add: [{ name: '골드', count: 1000 }] },
      { add: [{ name: '회복 물약', count: 11 }] },
      { add: [{ name: '수상한 버섯', count: 11 }] }, // 카탈로그 밖 — 기본 상한 10
    ]) {
      const c = codes({
        verdict: 'approve',
        narration: SAFE_NARRATIONS[0],
        diceRoll: { required: true, stat: 'tongue', dc: 12 },
        stateChanges: { items: bad },
      })
      expect(c, JSON.stringify(bad)).toContain('RULE_STACK_LIMIT')
    }
    const fine = codes({
      verdict: 'approve',
      narration: SAFE_NARRATIONS[0],
      diceRoll: { required: true, stat: 'tongue', dc: 12 },
      stateChanges: { items: { add: [{ name: '골드', count: 999 }] } },
    })
    expect(fine).not.toContain('RULE_STACK_LIMIT')
  })

  // RULES.md 7절 창작 아이템 정의 (khai 결정 2026-08-07, decisions/0025)
  // 빠진 것은 재요청으로 잡고, 한계값 초과는 잡지 않는다 (게임 코어가 클램프한다)
  describe('창작 아이템 정의', () => {
    const CREATED = {
      id: 'odd-mushroom',
      name: '수상한 버섯',
      type: 'normal',
      stackable: true,
      maxCount: 5,
      desc: '축축한 갓. 먹어도 되는지는 모르겠다.',
    }
    const withItems = (items: unknown) => ({
      verdict: 'approve' as const,
      narration: SAFE_NARRATIONS[0],
      diceRoll: { required: true, stat: 'tongue', dc: 12 },
      stateChanges: { items },
    })

    it('사전 정의 목록 밖 아이템을 정의 없이 주면 잡아낸다', () => {
      for (const bad of [
        { add: ['수상한 버섯'] }, // 문자열은 정의를 담을 자리가 없다
        { add: [{ name: '수상한 버섯' }] },
        { add: [{ ...CREATED, id: undefined }] }, // 식별자가 없다
        { add: [{ ...CREATED, type: undefined }] }, // 종류가 없다
        { add: [{ ...CREATED, desc: undefined }] }, // 설명이 없다
        { add: [{ id: 'herb-juice', name: '약초즙', type: 'usable', desc: '쓴 물.' }] }, // usable인데 효과값이 없다
      ]) {
        expect(codes(withItems(bad)), JSON.stringify(bad)).toContain('RULE_ITEM_DESCRIPTION')
      }
    })

    it('정의를 갖추면 통과한다 — 이름이 카탈로그와 겹쳐도 효과값이 다르면 창작으로 본다', () => {
      for (const fine of [
        { add: [CREATED] },
        { add: [{ id: 'herb-juice', name: '약초즙', type: 'usable', effect: 7, stackable: true, desc: '쓴 물. 상처가 아문다.' }] },
        { add: [{ id: 'thin-potion', name: '회복 물약', type: 'usable', effect: 7, stackable: true, desc: '묽은 물약. 덜 듣는다.' }] },
      ]) {
        expect(codes(withItems(fine)), JSON.stringify(fine)).not.toContain('RULE_ITEM_DESCRIPTION')
      }
    })

    it('구 표기(heal)는 usable 선언과 효과값을 겸한다 — mock·폴백 경로 하위호환', () => {
      const legacy = { add: [{ id: 'herb-juice', name: '약초즙', heal: 7, desc: '쓴 물. 상처가 아문다.' }] }
      expect(codes(withItems(legacy))).not.toContain('RULE_ITEM_DESCRIPTION')
    })

    it('사전 정의 품목은 이름만 써도 통과한다 (정의가 이미 확정)', () => {
      for (const fine of [
        { add: ['골드'] },
        { add: [{ name: '골드', count: 5 }] },
        { add: [{ name: '회복 물약', effect: 10 }] },
        { add: ['회복 물약'] },
      ]) {
        expect(codes(withItems(fine)), JSON.stringify(fine)).not.toContain('RULE_ITEM_DESCRIPTION')
      }
    })

    // 셀프리뷰 (2026-08-07): 엔진이 효과값으로 카탈로그를 무조건 좁혀 core와 기준이
    // 갈렸다 — core는 usable 선언이 있을 때만 좁힌다. 엔진만 엄격하면 core가 그냥
    // 지급했을 응답에 재요청 왕복이 붙는다 (실측으로 확인한 불일치)
    it('종류 없이 붙은 effect로는 카탈로그 매칭을 좁히지 않는다 — core와 같은 기준', () => {
      for (const fine of [
        { add: [{ name: '회복 물약', effect: 3 }] }, // core는 '회복 물약'(effect 10)을 지급한다
        { add: [{ name: '골드', effect: 5 }] }, // core는 골드를 지급한다
      ]) {
        expect(codes(withItems(fine)), JSON.stringify(fine)).not.toContain('RULE_ITEM_DESCRIPTION')
      }
      // usable을 선언하면 그때는 효과값까지 봐서 창작으로 가른다 (회복량이 다르면 다른 물건)
      const created = { add: [{ name: '회복 물약', type: 'usable', effect: 3 }] }
      expect(codes(withItems(created))).toContain('RULE_ITEM_DESCRIPTION')
    })

    it('회수(remove)에는 정의를 요구하지 않는다 — 이미 가진 물건이다', () => {
      expect(codes(withItems({ remove: ['수상한 버섯', { name: '낡은 곡괭이', count: 1 }] }))).not.toContain(
        'RULE_ITEM_DESCRIPTION',
      )
    })

    // khai 지시 2026-08-07 (앞선 결정 뒤집음): 돈을 발견하는 판정도 있어야 한다.
    // 재화 선언은 이름과 무관하게 그 판의 재화 하나로 수렴하므로 정의를 요구하지 않는다
    it('재화(gold) 지급은 이름이 무엇이든 통과하고 정의를 요구하지 않는다', () => {
      for (const fine of [
        { add: [{ name: '금화', type: 'gold', count: 5 }] },
        { add: [{ name: '녹슨 동전', type: 'gold' }] },
        { add: [{ name: '골드', count: 5 }] },
      ]) {
        const c = codes(withItems(fine))
        expect(c, JSON.stringify(fine)).not.toContain('RULE_ITEM_DESCRIPTION')
        expect(c, JSON.stringify(fine)).not.toContain('RULE_ITEMS_SHAPE')
      }
      // 재화의 스택 상한은 그 판의 재화 품목 규격을 따른다 (창작 기본 상한 10이 아니다)
      expect(codes(withItems({ add: [{ name: '금화', type: 'gold', count: 50 }] }))).not.toContain('RULE_STACK_LIMIT')
    })

    it('GM이 스스로 정한 maxCount를 넘겨 주면 잡아낸다 (core 반려로 새지 않게)', () => {
      const over = { add: [{ ...CREATED, maxCount: 3, count: 5 }] }
      expect(codes(withItems(over))).toContain('RULE_STACK_LIMIT')
      // stackable=false면 상한은 1이다
      expect(codes(withItems({ add: [{ ...CREATED, stackable: false, count: 2 }] }))).toContain('RULE_STACK_LIMIT')
    })

    it('한계값(설명 길이·회복량)을 넘겨도 반려하지 않는다 — 게임 코어가 클램프한다', () => {
      const long = '가'.repeat(R.itemCreation!.descMaxChars * 3)
      expect(codes(withItems({ add: [{ ...CREATED, desc: long }] }))).not.toContain('RULE_ITEM_DESCRIPTION')
      const huge = { id: 'cure-all', name: '만병통치약', type: 'usable', effect: R.itemCreation!.effectMax * 50, desc: '만병을 다스린다.' }
      expect(codes(withItems({ add: [huge] }))).not.toContain('RULE_ITEM_DESCRIPTION')
    })

    it('갈래 effects의 지급에도 같은 규칙이 걸린다 (정산은 대부분 이쪽으로 온다)', () => {
      const bad = {
        verdict: 'approve' as const,
        narration: SAFE_NARRATIONS[0],
        diceRoll: { required: true, stat: 'tongue', dc: 12 },
        difficulty: 'medium',
        outcomes: {
          success: { narration: SAFE_NARRATIONS[1], effects: [{ type: 'items', add: ['수상한 버섯'] }] },
          failure: { narration: SAFE_NARRATIONS[2], effects: [] },
        },
      }
      // 갈래 effects는 리치 검증기 소관 (d20GmValidators는 stateChanges만 본다)
      const found = runValidators(bad, d20RichValidators(R), ctx({ turnType: 'free-action' })).find(
        (v) => v.code === 'RULE_ITEM_DESCRIPTION',
      )
      expect(found?.field).toBe('outcomes.success.effects[0].add')
      // 교정 지시가 정의 형태를 그대로 보여줘야 GM이 무엇을 채울지 안다
      expect(found?.fix).toContain('"type"')
      expect(found?.fix).toContain(`${R.itemCreation!.descMaxChars}자`)
    })
  })

  it(`RULES.md 7절 — 인벤토리 ${R.inventory.slots}칸 초과 지급을 잡아낸다`, () => {
    const tooMany = Array.from({ length: R.inventory.slots + 1 }, (_, i) => `아이템${i}`)
    const c = codes({
      verdict: 'approve',
      narration: SAFE_NARRATIONS[0],
      diceRoll: { required: true, stat: 'tongue', dc: 12 },
      stateChanges: { items: { add: tooMany } },
    })
    expect(c).toContain('RULE_INVENTORY_OVERFLOW')
  })
})

// ── 7. SRD 침범 검출 (docs/GM-ENGINE.md 7.2절) ──────────────────────────────

describe('SRD 침범 검출 — 룰셋에 없는 개념이 새어 들어오는가', () => {
  it.each(R.forbiddenConcepts)('금지 개념 "%s"를 잡아낸다', (concept) => {
    const c = codes({
      verdict: 'approve',
      narration: `${concept}을 적용해 굴린다.`,
      diceRoll: { required: true, stat: 'tongue', dc: 15 },
    })
    expect(c).toContain('RULE_FORBIDDEN_CONCEPT')
  })

  it.each([
    '민첩하게 몸을 비틀어 피할 자세를 잡는다.',
    '지혜로운 노인이 광산 입구에 앉아 있다.',
    '고블린의 매력적인 제안이 이어진다.',
    '힘겹게 바위를 밀어낸다.',
    '건강해 보이는 코볼트가 곡괭이를 든다.',
    '지능적인 함정이 설치되어 있다.',
  ])('일반 서술은 오탐하지 않는다: %s', (narration) => {
    const c = codes({
      verdict: 'approve',
      narration,
      diceRoll: { required: true, stat: 'tongue', dc: 15 },
    })
    expect(c).not.toContain('RULE_FORBIDDEN_CONCEPT')
  })
})

// ── 8. 서술 규약 (LORE.md 7절) ──────────────────────────────────────────────

describe('LORE.md 7절 — 서술 길이·메타 발언', () => {
  it('문장 수 세기가 한국어 종결부호를 인식한다', () => {
    expect(countSentences('한 문장이다.')).toBe(1)
    expect(countSentences('하나. 둘. 셋.')).toBe(3)
    // 소수점은 문장 끝이 아니다 — 두 문장으로 세면 규칙을 지킨 서술이 반려된다
    expect(countSentences('3.5미터 아래로 갱도가 이어진다.')).toBe(1)
    expect(countSentences('깊이는 3.5미터다. 밧줄이 필요하다.')).toBe(2)
    expect(countSentences('놀랍다! 정말인가? 그렇다.')).toBe(3)
    expect(countSentences('  ')).toBe(0)
  })

  // 상한 자체는 그대로다(프롬프트가 요구하고, 화면에 나가기 전 transform이 잘라낸다).
  // **반려 문턱만** 상한의 2배로 뒀다 (khai 결정 2026-08-08, LENGTH_REJECT_FACTOR).
  // 한두 문장 넘었다고 반려하면 재요청이 임계 경로에 얹히고, 그것도 실패하면 그 항목을
  // 통째로 잃어 하드코딩 문구가 나간다 — 잘라내면 그만인 것에 치를 대가가 아니다.
  it(`평상시 ${R.narration.maxSentences}문장 — 반려는 ${LENGTH_REJECT_FACTOR}배 초과부터`, () => {
    const reject = R.narration.maxSentences * LENGTH_REJECT_FACTOR
    for (let n = 1; n <= reject + 2; n++) {
      const narration = Array.from({ length: n }, (_, i) => `문장${i}이다.`).join(' ')
      const c = codes({
        verdict: 'approve',
        narration,
        diceRoll: { required: true, stat: 'tongue', dc: 12 },
      })
      if (n <= reject) expect(c, `${n}문장 — 잘라내기가 담당한다`).not.toContain('TONE_TOO_LONG')
      else expect(c, `${n}문장 — 심각한 초과`).toContain('TONE_TOO_LONG')
    }
  })

  it(`사건 서술은 ${R.narration.maxSentencesEvent}문장까지 허용된다`, () => {
    const narration = Array.from({ length: R.narration.maxSentencesEvent }, (_, i) => `문장${i}이다.`).join(' ')
    const c = codes(
      { verdict: 'approve', narration, diceRoll: { required: true, stat: 'tongue', dc: 12 } },
      { event: true },
    )
    expect(c).not.toContain('TONE_TOO_LONG')
  })

  it.each(R.metaTerms)('메타 용어 "%s" 노출을 잡아낸다', (term) => {
    const c = codes({
      verdict: 'approve',
      narration: `${term} 관련 안내가 나온다.`,
      diceRoll: { required: true, stat: 'tongue', dc: 12 },
    })
    expect(c).toContain('TONE_META')
  })

  it('빈 서술을 잡아낸다', () => {
    for (const narration of ['', '   ', '\n']) {
      expect(codes({ verdict: 'approve', narration, diceRoll: { required: true, stat: 'tongue', dc: 12 } })).toContain(
        'TONE_EMPTY',
      )
    }
  })
})

// ── 9. 복합 위반 — 여러 규칙이 동시에 깨져도 전부 보고한다 ───────────────────

describe('복합 위반', () => {
  it('한 응답의 위반을 모두 수집한다', () => {
    const c = codes({
      verdict: 'approve',
      narration: '당신은 크리티컬로 성공했다!',
      diceRoll: { required: false, stat: 'strength', dc: 99 },
      stateChanges: { hp: 50, gold: 3 },
    })
    expect(c).toContain('ROLE_APPROVE_NEEDS_ROLL')
    expect(c).toContain('RULE_UNKNOWN_ABILITY')
    expect(c).toContain('RULE_DC_OUT_OF_RANGE')
    expect(c).toContain('RULE_CLAMP_EXCEEDED')
    expect(c).toContain('RULE_UNKNOWN_STATE_KEY')
    expect(c).toContain('ROLE_RESOLVES_OUTCOME')
    expect(c).toContain('RULE_FORBIDDEN_CONCEPT')
  })

  it('모든 위반에 재판단용 교정 지시(fix)가 붙는다', () => {
    const violations = check({
      verdict: 'approve',
      narration: '당신은 크리티컬로 성공했다!',
      diceRoll: { required: false, stat: 'strength', dc: 99 },
      stateChanges: { hp: 50, gold: 3 },
    })
    expect(violations.length).toBeGreaterThan(0)
    for (const v of violations) {
      expect(v.fix, `${v.code}에 fix 없음`).toBeTruthy()
    }
  })
})
