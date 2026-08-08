// 시나리오·세계관 주입 검증 —
// "룰과 이야기를 주입하면 프롬프트와 판정 기준이 실제로 그에 맞게 바뀌는가".
//
// 엔진이 게임을 하드코딩하지 않았다는 것을 증명하는 테스트다.
// 같은 엔진에 다른 룰셋·다른 세계관을 넣으면 다른 결과가 나와야 한다.

import { describe, expect, it } from 'vitest'
import {
  createMockDriver,
  createPromptEngine,
  runValidators,
  sequenceScript,
  stableFingerprint,
  type PromptSection,
} from '@tongue-knight/prompt-engine'
import {
  adjudicationSchema,
  d20GmValidators,
  d20RichValidators,
  d20StableSections,
  normalizeAdjudication,
  type D20Ruleset,
} from '@tongue-knight/prompt-engine/presets/d20'
import { ITEM_CATALOG } from '@/core/itemCatalog'
import { TONGUE_KNIGHT_RULESET as TK } from './ruleset'

const ctx = { sessionId: 's', turnId: 't' }

// 대조군: 완전히 다른 게임의 룰셋 (6능력치·크리티컬 있음·클램프 3·인벤토리 10칸)
const OTHER_RULESET: D20Ruleset = {
  id: 'other-game',
  abilities: [
    { key: 'str', label: '힘' },
    { key: 'dex', label: '민첩' },
    { key: 'con', label: '건강' },
    { key: 'int', label: '지능' },
    { key: 'wis', label: '지혜' },
    { key: 'cha', label: '매력' },
  ],
  checks: [{ id: 'athletics', ability: 'str', label: '운동' }],
  modifier: { base: 10, divisor: 2 },
  dc: { min: 5, max: 25, bands: [{ dc: 10, label: '쉬움' }] },
  stateChange: { clamp: 3, numericKeys: ['hp'], objectKeys: ['items'] },
  inventory: { slots: 10 },
  narration: { maxSentences: 8, maxSentencesEvent: 12, maxLines: 12, maxLineChars: 30 },
  freeAction: { uses: 1, retriesPerUse: 0 },
  features: { advantage: true, criticals: true, proficiency: true, conditions: true },
  resolution: ['공격은 명중 굴림 후 피해 굴림을 따로 한다.'],
  forbiddenConcepts: ['말빨'],
  metaTerms: [],
}

const SAFE = '코볼트가 곡괭이를 고쳐 쥔다. 갱도가 조용해진다.'
// 갈래 서술은 판정 서술과 달라야 한다 — 복붙은 결과를 정하지 않은 것으로 본다
// (outcomesDeclared ROLE_OUTCOME_PLACEHOLDER, decisions/0021)
const SAFE_OUT = '갱도의 먼지가 가라앉는다.'

// ── 1. 룰셋 주입이 판정 기준을 바꾼다 ───────────────────────────────────────

describe('룰셋 주입 — 같은 응답이 룰셋에 따라 다르게 판정된다', () => {
  it('tongue-knight에서 유효한 스탯이 다른 룰셋에서는 위반이다', () => {
    const response = {
      verdict: 'approve',
      narration: SAFE,
      diceRoll: { required: true, stat: 'tongue', dc: 15 },
    }
    const tkViolations = runValidators(response, d20GmValidators(TK), ctx)
    const otherViolations = runValidators(response, d20GmValidators(OTHER_RULESET), ctx)

    expect(tkViolations).toEqual([])
    expect(otherViolations.map((v) => v.code)).toContain('RULE_UNKNOWN_ABILITY')
  })

  it('DC 범위가 룰셋을 따른다 — dc=28은 TK에서 유효, 대조군에서 범위 밖', () => {
    const response = {
      verdict: 'approve',
      narration: SAFE,
      diceRoll: { required: true, stat: 'str', dc: 28 },
    }
    expect(runValidators(response, d20GmValidators(OTHER_RULESET), ctx).map((v) => v.code)).toContain(
      'RULE_DC_OUT_OF_RANGE',
    )
    // 같은 DC를 TK 스탯으로 바꾸면 TK에서는 통과 (TK는 30까지 허용)
    const tkResponse = { ...response, diceRoll: { required: true, stat: 'tongue', dc: 28 } }
    expect(runValidators(tkResponse, d20GmValidators(TK), ctx)).toEqual([])
  })

  it('클램프가 룰셋을 따른다 — hp:5는 TK에서 유효(±5), 대조군에서 위반(±3)', () => {
    const response = {
      verdict: 'approve',
      narration: SAFE,
      diceRoll: { required: true, stat: 'tongue', dc: 12 },
      stateChanges: { hp: 5 },
    }
    expect(runValidators(response, d20GmValidators(TK), ctx)).toEqual([])

    const otherResponse = { ...response, diceRoll: { required: true, stat: 'str', dc: 12 } }
    expect(runValidators(otherResponse, d20GmValidators(OTHER_RULESET), ctx).map((v) => v.code)).toContain(
      'RULE_CLAMP_EXCEEDED',
    )
  })

  // 반려 문턱은 상한의 2배다 (LENGTH_REJECT_FACTOR) — 룰셋이 다르면 그 2배 지점도 다르다
  it('서술 길이 상한이 룰셋을 따른다', () => {
    const narration = Array.from({ length: 9 }, (_, i) => `문장${i}이다.`).join(' ')
    const response = { verdict: 'approve', narration, diceRoll: { required: true, stat: 'tongue', dc: 12 } }
    expect(runValidators(response, d20GmValidators(TK), ctx).map((v) => v.code)).toContain('TONE_TOO_LONG')

    const otherResponse = { ...response, diceRoll: { required: true, stat: 'str', dc: 12 } }
    expect(runValidators(otherResponse, d20GmValidators(OTHER_RULESET), ctx).map((v) => v.code)).not.toContain(
      'TONE_TOO_LONG',
    )
  })

  it('금지 개념이 룰셋을 따른다 — 크리티컬은 TK에서 금지, 대조군에서 허용', () => {
    const critical = { verdict: 'reject', narration: '크리티컬은 이 세계의 규칙이다.' }
    expect(runValidators(critical, d20GmValidators(TK), ctx).map((v) => v.code)).toContain('RULE_FORBIDDEN_CONCEPT')
    expect(runValidators(critical, d20GmValidators(OTHER_RULESET), ctx).map((v) => v.code)).not.toContain(
      'RULE_FORBIDDEN_CONCEPT',
    )
  })

  it('인벤토리 상한이 룰셋을 따른다', () => {
    const seven = Array.from({ length: 7 }, (_, i) => `아이템${i}`)
    const tk = {
      verdict: 'approve',
      narration: SAFE,
      diceRoll: { required: true, stat: 'tongue', dc: 12 },
      stateChanges: { items: { add: seven } },
    }
    expect(runValidators(tk, d20GmValidators(TK), ctx).map((v) => v.code)).toContain('RULE_INVENTORY_OVERFLOW')

    const other = { ...tk, diceRoll: { required: true, stat: 'str', dc: 12 } }
    expect(runValidators(other, d20GmValidators(OTHER_RULESET), ctx).map((v) => v.code)).not.toContain(
      'RULE_INVENTORY_OVERFLOW',
    )
  })
})

// ── 2. 룰셋 주입이 프롬프트를 바꾼다 ────────────────────────────────────────

describe('룰셋 주입 — 프롬프트 본문에 반영된다', () => {
  const tkSections = d20StableSections(TK)
  const tkText = tkSections.map((s) => s.body).join('\n')

  it('능력치 5종이 전부 프롬프트에 실린다', () => {
    for (const a of TK.abilities) expect(tkText).toContain(a.key)
  })

  it('DC 범위와 클램프가 프롬프트에 명시된다', () => {
    expect(tkText).toContain(`${TK.dc.min} ~ ${TK.dc.max}`)
    expect(tkText).toContain(`±${TK.stateChange.clamp}`)
  })

  it('난이도 밴드가 전부 실린다 — DC 편차를 줄이는 캘리브레이션', () => {
    for (const b of TK.dc.bands) expect(tkText).toContain(`DC ${b.dc}`)
  })

  it('꺼진 기능이 "존재하지 않는 규칙"으로 명시된다', () => {
    expect(tkText).toContain('존재하지 않는 규칙')
    expect(tkText).toContain('criticals')
  })

  it('판정 절차에 역할 경계가 명시된다', () => {
    expect(tkText).toContain('성공과 실패를 확정하지 않는다')
    // 거절 잣대는 물리·논리·세계관 3축 (khai 2026-08-06 — 반복 시도 관찰 후 확대)
    expect(tkText).toContain('물리적으로 불가능**한 것')
    expect(tkText).toContain('논리적으로 성립하지 않는')
  })

  // RULES.md 7절 창작 아이템 정의 (khai 결정 2026-08-07, decisions/0025)
  it('아이템 창작 규칙이 프롬프트에 실린다 — 정의 형태·한계값·솔직함·ID 구분', () => {
    expect(tkText).toContain('아이템 창작')
    // 정의 필드가 전부 형태로 제시된다 (이름만 던지지 않게)
    for (const field of ['"id"', '"type"', '"effect"', '"stackable"', '"maxCount"', '"desc"']) {
      expect(tkText, field).toContain(field)
    }
    expect(tkText).toContain(`${TK.itemCreation!.descMaxChars}자 이내`)
    expect(tkText).toContain(`${TK.itemCreation!.effectMax} 이하`)
    expect(tkText).toContain(`${TK.itemCreation!.stackLimit} 이하`)
    expect(tkText).toContain('모른다고 솔직히')
    // "용도가 다르면 다른 아이템"은 ID로 지킨다 (설명·이름은 기준이 아니다)
    expect(tkText).toContain('같은 물건에는 늘 같은 id')
    expect(tkText).toContain('id를 달리 지어라')
    // 사전 정의 품목에 사족을 달지 않는다 (khai 지시)
    expect(tkText).toContain('사전 정의 품목에는 이름만 쓴다')
  })

  // RULES.md 7절 stat 아이템 (khai 2026-08-07) — GM도 줄 수 있지만 판을 기울이는 값이라
  // 목록에 이름만 실으면 흔한 보상이 된다. 효과와 지급 기준이 함께 가야 한다
  it('능력치 영구 상승 품목은 효과와 지급 기준이 함께 실린다', () => {
    const elixir = ITEM_CATALOG.find((d) => d.useKind === 'stat')!
    const line = tkText.split('\n').find((l) => l.startsWith(`- ${elixir.name}`))!
    expect(line).toContain('영구히')
    expect(line).toContain('흔하게 주지 않는다')
    // 회복량 표기로 오해되면 안 된다 — 이 품목의 effect는 회복이 아니다
    expect(line).not.toContain('회복량')
  })

  // 실호출에서 GM이 창작 규칙 절을 놔두고 effects 예시를 그대로 베껴 반려됐다
  // (khai 2026-08-07) — 정산 채널 설명 자체가 정의 형태를 보여줘야 한다
  it('effects의 items 예시가 창작 정의 형태를 그대로 보여준다', () => {
    const effectsLine = tkText.split('\n').find((l) => l.startsWith('- {"type":"items"'))!
    for (const field of ['"id"', '"type"', '"desc"']) {
      expect(effectsLine, field).toContain(field)
    }
  })

  // 실플레이: "경고 팻말을 배치한다"가 승인됐는데 소모 정산이 없었다 (khai 2026-08-07).
  // 판단 축이 프롬프트에 없었고, normal이 "지니고만 있는 물건"으로 적혀 있어 소모 불가로
  // 읽혔다. 플레이어 입력은 대조할 수 없으므로(지시 표현·띄어쓰기) 프롬프트가 유일한 수단
  it('소모 판단 기준이 실린다 — 손을 떠났는가, type과 무관', () => {
    expect(tkText).toContain('손을 떠났는가')
    expect(tkText, '실패 갈래도 소모').toContain('시도가 어긋나도')
    expect(tkText, 'usable/normal은 소모의 기준이 아니다').toContain('normal도 쓰면 없어진다')
    expect(tkText, 'normal을 소모 불가로 읽히게 하던 문구').not.toContain('지니고만 있는 물건')
  })

  // 회수 id 계약은 소지품 목록에 id가 실려야 성립한다 (llmGmClient turnAux) — 예시 줄에
  // id 자리가 없어 GM이 이름만으로 회수하던 자리
  it('회수(remove) 예시에 id 자리가 있다', () => {
    const effectsLine = tkText.split('\n').find((l) => l.startsWith('- {"type":"items"'))!
    expect(effectsLine).toContain('"remove":["이름", {"id":"식별자"')
    expect(effectsLine).toContain('소지품 목록에 실린 id로 한다')
  })

  // 2차 실패 후 (khai 2026-08-07): 소모 규정은 「소모 판단」 절에만 있고 정작 정산을 적는
  // 이 줄에는 지급 예시뿐이었다. 0025와 같은 처방 — 모델은 가장 가까운 예시를 베낀다
  it('effects의 items 줄이 소모 정산 형태를 직접 보여준다', () => {
    const effectsLine = tkText.split('\n').find((l) => l.startsWith('- {"type":"items"'))!
    expect(effectsLine).toContain('자유행동에서 손을 떠난 물건도 여기로 뺀다')
    expect(effectsLine).toContain('"remove":[{"id":"소지품id","name":"소지품이름","count":1}]')
  })

  // 서술로 행동을 축소해 소모를 피하던 자리 (2차 실플레이) — 판정 절차·세계 운용 양쪽에 건다
  it('처분 축소 금지가 실린다 — 붙였으면 붙은 것이다', () => {
    expect(tkText).toContain('처분은 플레이어가 정한다')
    expect(tkText, '판정 절차의 행동 대행 금지에도 걸린다').toContain('물건을 어떻게 했는지도 그 행동에 든다')
  })

  it('창작 규정이 없는 룰셋에는 창작 규칙이 실리지 않는다', () => {
    const without = d20StableSections({ ...TK, itemCreation: undefined })
      .map((s) => s.body)
      .join('\n')
    expect(without).not.toContain('아이템 창작')
  })

  it('다른 룰셋은 다른 프롬프트를 만든다', () => {
    const otherText = d20StableSections(OTHER_RULESET)
      .map((s) => s.body)
      .join('\n')
    expect(otherText).not.toBe(tkText)
    expect(otherText).toContain('dex')
    expect(tkText).not.toContain('dex')
  })

  it('룰셋이 같으면 프롬프트 바이트가 같다 — 캐시 프리픽스 안정성', () => {
    expect(stableFingerprint(d20StableSections(TK))).toBe(stableFingerprint(d20StableSections(TK)))
  })

  it('룰셋이 바뀌면 지문이 바뀐다', () => {
    expect(stableFingerprint(d20StableSections(TK))).not.toBe(stableFingerprint(d20StableSections(OTHER_RULESET)))
  })
})

// ── 3. 룰셋 주입이 응답 스키마를 바꾼다 ─────────────────────────────────────


/** JSON Schema 중첩 필드를 any 없이 꺼낸다 */
function at(schema: object, ...path: string[]): unknown {
  let cur: unknown = schema
  for (const key of path) {
    if (typeof cur !== 'object' || cur === null) return undefined
    cur = (cur as Record<string, unknown>)[key]
  }
  return cur
}

describe('룰셋 주입 — 구조화 출력 스키마에 반영된다', () => {
  it('stat enum이 룰셋 능력치와 일치한다', () => {
    const schema = adjudicationSchema(TK)
    expect(at(schema, 'properties', 'diceRoll', 'properties', 'stat', 'enum')).toEqual(
      TK.abilities.map((a) => a.key),
    )
  })

  // 구조화 출력은 minimum/maximum을 지원하지 않으므로(400) 범위는 description으로 전달하고
  // 강제는 검증기가 한다. 스키마에 수치 제약이 들어가면 실호출이 깨진다 — 그것까지 확인한다.
  it('dc 범위가 description으로 전달되고 수치 제약은 들어가지 않는다', () => {
    const schema = adjudicationSchema(TK)
    const desc = at(schema, 'properties', 'diceRoll', 'properties', 'dc', 'description')
    expect(String(desc)).toContain(`${TK.dc.min} 이상 ${TK.dc.max} 이하`)
    expect(at(schema, 'properties', 'diceRoll', 'properties', 'dc', 'minimum')).toBeUndefined()
    expect(at(schema, 'properties', 'diceRoll', 'properties', 'dc', 'maximum')).toBeUndefined()
  })

  it('판정 스키마에는 구 stateChanges가 없다 — 정산은 outcomes 갈래의 effects로', () => {
    expect(at(adjudicationSchema(TK), 'properties', 'stateChanges')).toBeUndefined()
    // effects는 객체 스키마가 아니라 JSON 문자열 배열이다 — 객체로 펼치면($defs 공유 포함)
    // "Schema is too complex" 400 (실호출 확인, decisions/0013). 형태 강제는 검증기 몫
    const branch = at(adjudicationSchema(TK), 'properties', 'outcomes', 'properties', 'success') as object
    expect(at(branch, 'properties', 'effects', 'items', 'type')).toBe('string')
  })

  // 정산 공백 (decisions/0021) — 선택 필드일 때 모델은 아예 판단하지 않는다.
  // required면 빈 배열이라도 "정산 없음"을 능동적으로 결정해야 한다
  it('갈래 effects가 required다 — 정산을 생각 없이 건너뛸 수 없게', () => {
    for (const key of ['success', 'failure']) {
      const branch = at(adjudicationSchema(TK), 'properties', 'outcomes', 'properties', key) as {
        required?: string[]
      }
      expect(branch.required, `outcomes.${key}`).toContain('effects')
      expect(branch.required, `outcomes.${key}`).toContain('narration')
    }
  })

  it('스키마 전체에 구조화 출력 미지원 키워드가 없다', () => {
    const json = JSON.stringify(adjudicationSchema(TK))
    for (const banned of ['minimum', 'maximum', 'multipleOf', 'minLength', 'maxLength']) {
      expect(json, `${banned}가 스키마에 있으면 실호출이 400으로 깨진다`).not.toContain(`"${banned}"`)
    }
  })

  it('스키마가 추가 필드를 막는다 — GM 엔진이 요구한 포맷 준수', () => {
    const schema = adjudicationSchema(TK)
    expect(at(schema, 'additionalProperties')).toBe(false)
  })

  // 스키마가 커지면 API가 400 "Schema is too complex."를 **180초 뒤에** 돌려준다.
  // 실제로 판정 턴이 매번 폴백으로 새고 있었다 (decisions/0009 3차).
  // 아래는 오프라인 조기 경보다 — 진짜 확인은 scripts/live-schema.test.ts(LIVE=1).
  it('판정 스키마가 API 복잡도 한계 근처로 자라지 않는다', () => {
    const count = (node: unknown): number => {
      if (typeof node !== 'object' || node === null) return 0
      if (Array.isArray(node)) return node.reduce((n: number, x) => n + count(x), 0)
      return 1 + Object.values(node).reduce((n: number, x) => n + count(x), 0)
    }
    // 실측: 이 형태(약 60)는 통과, stateChanges + 중첩 leverage까지 넣은 형태(약 110)는 400.
    // 늘려야 한다면 live-schema로 먼저 재고 이 수치를 근거와 함께 올려라.
    expect(count(adjudicationSchema(TK))).toBeLessThan(80)
  })
})

// ── 4. 세계관·시나리오 주입 ─────────────────────────────────────────────────

const WORLD: PromptSection[] = [
  { id: 'setting', title: '세계', body: '버려진 광산을 어설픈 몬스터들이 점거했다.' },
  { id: 'hero', title: '주인공', body: '말빨로 먹고사는 혓바닥 전사.' },
  { id: 'tone', title: '톤', body: '어둡지만 몬스터들의 대화는 허술하고 웃기다.' },
]

const SCHEMA = adjudicationSchema(TK)

function engine(stable: PromptSection[]) {
  const driver = createMockDriver({
    script: sequenceScript([{ verdict: 'reject', narration: SAFE }]),
  })
  const e = createPromptEngine({ driver, stable, policy: { now: () => 0 } })
  return { driver, engine: e }
}

describe('세계관·시나리오 주입', () => {
  it('세계관이 시스템 프롬프트에 실린다', async () => {
    const { driver, engine: e } = engine([...d20StableSections(TK), ...WORLD])
    await e.session().ask({ prompt: '무엇이 보이나', schema: SCHEMA })
    const system = driver.calls[0].system
    expect(system).toContain('버려진 광산')
    expect(system).toContain('혓바닥 전사')
    expect(system).toContain('허술하고 웃기다')
  })

  it('시나리오는 세션별로 갈아끼울 수 있다', async () => {
    const { driver, engine: e } = engine(d20StableSections(TK))
    const a = e.session({ sessionId: 'A', stable: [{ id: 'sc', body: '광산 시나리오' }] })
    const b = e.session({ sessionId: 'B', stable: [{ id: 'sc', body: '설원 시나리오' }] })
    await a.ask({ prompt: 'q', schema: SCHEMA })
    await b.ask({ prompt: 'q', schema: SCHEMA })

    expect(driver.calls[0].system).toContain('광산 시나리오')
    expect(driver.calls[0].system).not.toContain('설원')
    expect(driver.calls[1].system).toContain('설원 시나리오')
  })

  it('세션 시나리오가 달라지면 지문도 달라진다', () => {
    const { engine: e } = engine(d20StableSections(TK))
    const a = e.session({ stable: [{ id: 'sc', body: 'A 시나리오' }] })
    const b = e.session({ stable: [{ id: 'sc', body: 'B 시나리오' }] })
    expect(a.fingerprint).not.toBe(b.fingerprint)
  })

  it('세계관은 매 턴 바이트가 같다 — 캐시가 유지된다', async () => {
    const { driver, engine: e } = engine([...d20StableSections(TK), ...WORLD])
    const s = e.session()
    await s.ask({ prompt: 'q1', schema: SCHEMA })
    await s.ask({ prompt: 'q2', schema: SCHEMA, aux: { hp: 12 } })
    expect(driver.calls[0].system).toBe(driver.calls[1].system)
  })

  it('턴마다 달라지는 상태는 변동 구간에만 들어간다', async () => {
    const { driver, engine: e } = engine([...d20StableSections(TK), ...WORLD])
    const s = e.session()
    await s.ask({ prompt: 'q', schema: SCHEMA, aux: { hp: 12, floor: 2, nodeId: 'f2-n3' } })
    expect(driver.calls[0].system).not.toContain('f2-n3')
    expect(driver.calls[0].messages[0].content).toContain('f2-n3')
  })
})

// ── 5. 주입된 룰이 실제 재요청으로 이어진다 ─────────────────────────────────

describe('주입한 룰 위반 → 사유를 붙여 재요청 → 통과', () => {
  it('DC 범위를 벗어난 응답을 교정시킨다', async () => {
    const driver = createMockDriver({
      script: sequenceScript([
        { verdict: 'approve', narration: SAFE, diceRoll: { required: true, stat: 'tongue', dc: 99 } },
        { verdict: 'approve', narration: SAFE, diceRoll: { required: true, stat: 'tongue', dc: 18 } },
      ]),
    })
    const e = createPromptEngine({
      driver,
      stable: [...d20StableSections(TK), ...WORLD],
      policy: { now: () => 0 },
    })
    const r = await e.session().ask({
      prompt: '설득한다',
      schema: SCHEMA,
      validators: d20GmValidators(TK),
    })

    expect(r.ok).toBe(true)
    expect(r.attempts).toBe(2)
    // 재요청 메시지에 룰셋에서 나온 교정 지시가 실렸는가
    const retry = driver.calls[1].messages.at(-1)!.content
    expect(retry).toContain('RULE_DC_OUT_OF_RANGE')
    expect(retry).toContain(`${TK.dc.min} 이상 ${TK.dc.max} 이하`)
  })

  it('판정 턴의 최상위 effects는 반려된다 — 갈래로 옮기게 교정 (Codex 리뷰 P1 PR #37)', async () => {
    const base = {
      verdict: 'approve',
      narration: SAFE,
      diceRoll: { required: true, stat: 'tongue', dc: 12 },
      outcomes: { success: { narration: SAFE_OUT, effects: [] }, failure: { narration: SAFE_OUT, effects: [] } },
    }
    const driver = createMockDriver({
      script: sequenceScript([
        // 정산을 rejudge 전용 자리(최상위)에 잘못 실은 응답 — 통과시키면 조용히 버려진다
        { ...base, effects: [JSON.stringify({ type: 'stats', changes: { hp: -2 } })] },
        // 교정: 갈래 안으로 이동
        { ...base, outcomes: { success: { narration: SAFE_OUT, effects: [JSON.stringify({ type: 'stats', changes: { hp: -2 } })] }, failure: { narration: SAFE_OUT, effects: [] } } },
      ]),
    })
    const e = createPromptEngine({ driver, stable: d20StableSections(TK), policy: { now: () => 0 } })
    const r = await e.session().ask({
      prompt: '벽을 두드린다',
      aux: { turnType: 'free-action' },
      schema: adjudicationSchema(TK),
      validators: d20RichValidators(TK),
      transform: normalizeAdjudication,
    })
    expect(r.ok).toBe(true)
    expect(driver.calls.length).toBe(2) // 1차 반려 → 교정 재요청
    expect(driver.calls[1].messages.at(-1)!.content).toContain('outcomes.success.effects')
  })

  it('클램프 초과 effects를 교정시킨다 (갈래 번들 — decisions/0013)', async () => {
    const withHp = (hp: number) => ({
      verdict: 'approve',
      narration: SAFE,
      diceRoll: { required: true, stat: 'tongue', dc: 12 },
      outcomes: {
        // effects 전송 표현은 JSON 문자열 배열이다 (schemas.ts effectsAsStrings)
        success: { narration: SAFE_OUT, effects: [JSON.stringify({ type: 'stats', changes: { hp } })] },
        failure: { narration: SAFE_OUT, effects: [] },
      },
    })
    const driver = createMockDriver({
      script: sequenceScript([withHp(-30), withHp(-5)]),
    })
    const e = createPromptEngine({ driver, stable: d20StableSections(TK), policy: { now: () => 0 } })
    const r = await e.session().ask({
      prompt: '뛰어내린다',
      schema: adjudicationSchema(TK),
      validators: d20RichValidators(TK),
      // 실제 호출자(llmGmClient)와 동일 — effects JSON 문자열을 객체로 파싱한 뒤 검증한다
      transform: normalizeAdjudication,
    })

    expect(r.ok).toBe(true)
    expect(driver.calls[1].messages.at(-1)!.content).toContain(`±${TK.stateChange.clamp} 이내`)
  })

  it('끝까지 못 고치면 인카운터 폴백으로 내려간다 (RULES.md 10절)', async () => {
    const fallback = {
      verdict: 'reject' as const,
      narration: '코볼트가 당신의 말을 알아듣지 못한 표정을 짓는다.',
    }
    const driver = createMockDriver({
      script: sequenceScript([
        { verdict: 'approve', narration: SAFE, diceRoll: { required: true, stat: 'strength', dc: 99 } },
      ]),
    })
    const e = createPromptEngine({ driver, stable: d20StableSections(TK), policy: { now: () => 0 } })
    const r = await e.session().ask({
      prompt: '설득',
      schema: SCHEMA,
      validators: d20GmValidators(TK),
      fallback,
    })

    expect(r.ok).toBe(false)
    expect(r.source).toBe('fallback')
    expect(r.value).toEqual(fallback)
    // 폴백 자체는 룰을 지켜야 한다
    expect(runValidators(fallback, d20GmValidators(TK), ctx)).toEqual([])
  })
})
