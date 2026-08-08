// 월드빌드 게이트 — 생성된 폴백이 게임 규칙을 지키는가.
//
// 폴백은 LLM이 죽었을 때 **실제로 게임에 나가는 응답**이다. RULES.md 10절이
// "인카운터 생성시 fallback 값도 함께 생성됨. 이 값을 이용함. verdict는 주사위 결과로 결정"
// 이라고 정했으므로, 굴림 없는 폴백은 생성 시점에 걸러야 한다. 나중에는 고칠 방법이 없다.
//
// 룰셋은 여기서도 **주입**한다 — 프리셋이 난이도·능력치를 스스로 정하지 않는다는 것이
// 이 패키지의 경계이고, 테스트도 같은 경로로 확인한다.

import { describe, expect, it } from 'vitest'
import { createPromptEngine } from '../../engine'
import { createMockDriver } from '../../provider/mock'
import type { DriverRequest } from '../../provider/driver'
import type { D20Ruleset } from './ruleset'
import { encounterDetailSchema } from './schemas'
import { countSentences, personaTraitsValid } from './validators'
import { buildWorld, type WorldSkeleton } from './worldbuild'

const RULESET: D20Ruleset = {
  id: 'test-d20',
  abilities: [
    { key: 'tongue', label: '말빨' },
    { key: 'grit', label: '깡' },
  ],
  checks: [{ id: 'persuade', ability: 'tongue', label: '설득' }],
  modifier: { base: 10, divisor: 2 },
  dc: { min: 5, max: 30, bands: [{ dc: 15, label: '보통' }] },
  stateChange: { clamp: 5, numericKeys: ['hp'], objectKeys: ['items', 'flags'] },
  inventory: { slots: 6 },
  narration: { maxSentences: 3, maxSentencesEvent: 2, maxLines: 3, maxLineChars: 30 },
  freeAction: { uses: 3, retriesPerUse: 1 },
  features: { advantage: false, criticals: false, proficiency: false, conditions: false },
  resolution: ['해소는 인카운터를 끝내는 것이다.'],
  forbiddenConcepts: [],
  metaTerms: [],
}

const SKELETON: WorldSkeleton = {
  floors: 1,
  monsters: [{ id: 'm1', floor: 1 }],
  boss: { id: 'boss', crackCount: 1 },
  encounters: [{ nodeId: 'n1', floor: 1, kind: 'combat' }],
  descriptions: [],
  clues: [],
}

// 해석은 두 조각으로 나뉘어 나간다 — core(생성이 기다리는 것)와 flavor(화면용).
// 각 스키마를 실제로 만족해야 한다. 구조 검증이 켜져 있으므로 필드가 빠지면
// 여기서부터 재요청으로 떨어진다 (Codex 리뷰 PR #18이 짚은 지점)
const CORE = {
  floors: [{ floor: 1, theme: '입구', mood: '축축하다', monsterTrend: '겁 많은 잡부' }],
  boss: {
    name: '보스',
    role: '광산장',
    belief: '부하들에게 일자리를 줬다',
    cracks: [{ id: 'c1', label: '외로움', hint: '아무도 고마워하지 않는다' }],
  },
  forbidden: ['마법'],
  props: ['곡괭이'],
  ambient: ['먼지가 쌓여 있다.', '눈에 걸리는 것이 없다.', '발소리만 울린다.'],
}

/** 무대만 — 해석이 무대·보스로 쪼개져 나가므로 응답도 나뉜다 */
const STAGE = { floors: CORE.floors, forbidden: CORE.forbidden, props: CORE.props, ambient: CORE.ambient }

const PERSONAS = {
  personas: [
    {
      monsterId: 'm1',
      name: '광부',
      role: '파는 자',
      personality: '무뚝뚝',
      want: '휴식',
      weakness: '허리',
      quirk: '헛기침',
      flaw: '겁많음',
      talkable: true,
      traits: { aggression: 3, caution: 7, whimsy: 2 },
    },
  ],
}

/**
 * 요청의 aux.task로 무엇을 묻는지 가려낸다 (프롬프트 조립에 aux가 들어간다).
 *
 * **마지막 메시지만 보면 안 된다** — 재요청은 끝에 사유 메시지가 붙어서 aux가 든
 * 원본 메시지가 뒤로 밀린다. 뒤에서부터 훑어야 재요청도 같은 작업으로 인식된다
 * (안 그러면 재요청이 default로 떨어져 빈 응답을 받는다).
 */
function taskOf(req: DriverRequest): string {
  for (let i = req.messages.length - 1; i >= 0; i--) {
    const content = req.messages[i]?.content ?? ''
    for (const t of ['scenario-boss', 'scenario', 'persona', 'encounter', 'description', 'clue']) {
      if (content.includes(`"task": "${t}"`)) return t
    }
  }
  return 'unknown'
}

function encounterDetail(fallback: unknown) {
  return {
    details: [
      {
        nodeId: 'n1',
        intro: '광부가 곡괭이를 내려놓는다.',
        // hotspots·choices·leverage는 기본으로 만들지 않는다 (계약이 받지 않는다)
        fallback,
      },
    ],
  }
}

const ROLLABLE = {
  verdict: 'approve',
  narration: '광부가 잠시 망설인다.',
  diceRoll: { required: true, stat: 'tongue', dc: 14 },
  outcomes: { success: '광부가 길을 열어준다.', failure: '광부가 등을 돌린다.' },
}

function idsOf(req: DriverRequest): string[] {
  const last = req.messages[req.messages.length - 1]?.content ?? ''
  const m = last.match(/"ids":\s*\[([^\]]*)\]/)
  if (!m) return []
  return [...m[1].matchAll(/"([^"]+)"/g)].map((x) => x[1])
}

/**
 * 인카운터 폴백만 갈아끼우고 나머지는 정상값을 주는 드라이버.
 * `fixOnRetry`면 첫 응답만 나쁜 값을 주고 재요청에는 정상값을 준다 — 재요청 사유를 보기 위함.
 */
function driverWith(fallback: unknown, fixOnRetry: boolean) {
  let encounterCalls = 0
  return createMockDriver({
    script: {
      respond(req) {
        switch (taskOf(req)) {
          case 'scenario':
            return STAGE
          case 'scenario-boss':
            return { boss: CORE.boss }
          case 'persona':
            // 요청받은 id를 하나도 빠뜨리지 않아야 통과한다 (completeCoverage)
            return { personas: idsOf(req).map((id) => ({ ...PERSONAS.personas[0], monsterId: id })) }
          case 'encounter':
            return encounterDetail(fixOnRetry && encounterCalls++ > 0 ? ROLLABLE : fallback)
          default:
            return { nodes: [], clues: [] }
        }
      },
    },
  })
}

async function runWith(fallback: unknown, fixOnRetry: boolean) {
  const driver = driverWith(fallback, fixOnRetry)
  const engine = createPromptEngine({
    driver,
    stable: [],
    policy: { maxRetries: 1, now: () => 0 },
  })
  const result = await buildWorld({ engine, ruleset: RULESET, scenario: '광산 이야기', skeleton: SKELETON })
  return { result, driver }
}

/** 나쁜 폴백을 냈을 때 엔진이 인카운터 생성에 되돌려 보낸 재요청 사유 */
async function rejudgeReason(fallback: unknown): Promise<string> {
  const { driver } = await runWith(fallback, true)
  const retry = driver.calls
    .filter((c) => c.messages.some((m) => m.content.includes('"task": "encounter"')))
    .flatMap((c) => c.messages)
    .find((m) => m.role === 'user' && m.content.includes('승인되지 않았다'))
  return retry?.content ?? ''
}

/** 끝까지 나쁜 폴백만 낼 때, 그 인카운터가 게임에 들어가는가 */
async function survivesBadFallback(fallback: unknown): Promise<boolean> {
  const { result } = await runWith(fallback, false)
  return result.encounters.some((e) => e.nodeId === 'n1')
}

// 한 보스가 이름 두 개를 갖고 있었다 (brief.boss.name ↔ personas[boss].name).
// 프롬프트로 "그대로 따르라"고만 하면 모델이 안 따를 때 막을 것이 없다 — 이름은 해석이
// 이미 정한 값이라 물어볼 것이 없고, 코드가 덮어쓰는 것이 맞다 (Codex 리뷰 P1)
describe('보스 이름은 해석 결과를 따른다', () => {
  it('모델이 다른 이름을 내도 해석 결과로 덮어쓴다', async () => {
    const driver = createMockDriver({
      script: {
        respond(req) {
          switch (taskOf(req)) {
            case 'scenario':
              return STAGE
            case 'scenario-boss':
              return { boss: CORE.boss }
            case 'persona':
              // 모델이 제멋대로 지은 이름 — 해석의 '보스'와 다르다
              return {
                personas: idsOf(req).map((id) => ({ ...PERSONAS.personas[0], monsterId: id, name: '엉뚱한 이름' })),
              }
            default:
              return { nodes: [], clues: [] }
          }
        },
      },
    })
    const engine = createPromptEngine({ driver, stable: [], policy: { maxRetries: 1, now: () => 0 } })
    const result = await buildWorld({ engine, ruleset: RULESET, scenario: '광산 이야기', skeleton: SKELETON })

    const boss = result.personas.find((p) => p.monsterId === 'boss')
    expect(boss?.name, '보스 페르소나가 없다').toBeDefined()
    expect(boss?.name).toBe(CORE.boss.name)
    expect(result.brief?.boss.name).toBe(boss?.name)

    // 잡부는 덮어쓰지 않는다 — 이름을 정해 준 적이 없다
    const mob = result.personas.find((p) => p.monsterId === 'm1')
    expect(mob?.name).toBe('엉뚱한 이름')
  })
})

describe('생성된 폴백 (RULES.md 10절)', () => {
  it('주사위를 탈 수 있는 폴백은 그대로 통과한다', async () => {
    const { result } = await runWith(ROLLABLE, false)
    expect(result.issues.map((i) => i.code)).toEqual([])
    expect(result.encounters[0].fallback).toMatchObject(ROLLABLE)
  })

  // 아래 넷은 구조 검증(SCHEMA_*)이 먼저 잡는다 — 폴백 스키마가 approve·diceRoll·outcomes를
  // 필수로 못 박고 있기 때문이다. 어느 계층이 잡든 굴림 없는 폴백이 게임에 들어가지
  // 않는다는 결과는 같고, 재요청 사유가 어디를 고쳐야 하는지 가리키면 된다.
  it('reject로 굳힌 폴백은 재요청된다 — 자유행동이 굴려보지도 못하고 잘린다', async () => {
    const reason = await rejudgeReason({ verdict: 'reject', narration: '아무 일도 없다.' })
    expect(reason).toContain('fallback.verdict')
    expect(reason).toContain('approve')
  })

  it('approve인데 diceRoll이 없으면 재요청된다', async () => {
    const noRoll = { verdict: ROLLABLE.verdict, narration: ROLLABLE.narration, outcomes: ROLLABLE.outcomes }
    expect(await rejudgeReason(noRoll)).toContain('fallback.diceRoll')
  })

  it('성공·실패 서술이 없으면 재요청된다 — 굴림 결과를 서술할 수 없다', async () => {
    const noOutcomes = {
      verdict: ROLLABLE.verdict,
      narration: ROLLABLE.narration,
      diceRoll: ROLLABLE.diceRoll,
    }
    expect(await rejudgeReason(noOutcomes)).toContain('fallback.outcomes')
  })

  it('룰셋에 없는 능력치를 쓰면 재요청된다', async () => {
    const alien = { ...ROLLABLE, diceRoll: { required: true, stat: '마법', dc: 14 } }
    expect(await rejudgeReason(alien)).toContain('fallback.diceRoll.stat')
  })

  // 아래 둘은 스키마로 표현할 수 없어 **룰마스터 검증기만** 잡을 수 있다.
  // dc는 스키마상 그냥 integer이고, 빈 문자열도 스키마상으로는 정상 string이다.
  it('룰셋 DC 범위를 벗어나면 재요청된다 — 스키마는 잡지 못하는 지점', async () => {
    const outOfRange = { ...ROLLABLE, diceRoll: { required: true, stat: 'tongue', dc: 99 } }
    expect(await rejudgeReason(outOfRange)).toContain('RULE_DC_OUT_OF_RANGE')
  })

  it('성공·실패 서술이 빈 문자열이면 재요청된다 — 스키마는 잡지 못하는 지점', async () => {
    const blank = { ...ROLLABLE, outcomes: { success: '  ', failure: '' } }
    expect(await rejudgeReason(blank)).toContain('WB_FALLBACK_NO_OUTCOMES')
  })

  it('재요청해도 고쳐지지 않으면 그 인카운터는 게임에 들어가지 않는다', async () => {
    // 규칙을 어긴 폴백을 들이느니 빼는 게 낫다 — core의 하드코딩 안전망이 대신 받는다
    expect(await survivesBadFallback({ verdict: 'reject', narration: '아무 일도 없다.' })).toBe(false)
    const { result } = await runWith({ verdict: 'reject', narration: '아무 일도 없다.' }, false)
    expect(result.issues.map((i) => i.code)).toContain('WB_MISSING_ENCOUNTER')
  })
})

// 길이 초과는 반려가 아니라 잘라낸다 — 반려하면 재요청 한 번(약 13초)이 임계 경로에
// 얹히고, 재요청도 실패하면 그 노드를 통째로 잃는다. 다만 **잘라도 되는 것만** 자른다.
describe('긴 intro는 잘라내고 규칙 위반은 반려한다', () => {
  const fiveOk = '하나. 둘. 셋. 넷. 다섯.'
  const sevenLong = '하나. 둘. 셋. 넷. 다섯. 여섯. 일곱.'

  async function runIntro(intro: string) {
    const trims: string[] = []
    const driver = createMockDriver({
      script: {
        respond(req) {
          switch (taskOf(req)) {
            case 'scenario':
              return STAGE
            case 'scenario-boss':
              return { boss: CORE.boss }
            case 'persona':
              return { personas: idsOf(req).map((id) => ({ ...PERSONAS.personas[0], monsterId: id })) }
            case 'encounter': {
              const d = encounterDetail(ROLLABLE)
              d.details[0].intro = intro
              return d
            }
            default:
              return { nodes: [], clues: [] }
          }
        },
      },
    })
    const engine = createPromptEngine({ driver, stable: [], policy: { maxRetries: 1, now: () => 0 } })
    const result = await buildWorld({
      engine,
      ruleset: RULESET,
      scenario: '광산 이야기',
      skeleton: SKELETON,
      onProgress: (stage, detail) => {
        if (stage === 'craft-trim') trims.push(detail)
      },
    })
    return { result, driver, trims }
  }

  it('상한을 넘긴 intro는 잘려서 들어간다 — 재요청하지 않는다', async () => {
    // RULESET.narration.maxSentencesEvent = 2
    const { result, driver, trims } = await runIntro(sevenLong)
    expect(countSentences(result.encounters[0].intro)).toBeLessThanOrEqual(RULESET.narration.maxSentencesEvent)
    // 문장 중간이 아니라 종결부호에서 잘린다
    expect(result.encounters[0].intro).toBe('하나. 둘.')
    expect(trims.length, '자른 사실을 알린다 — 조용히 바꾸지 않는다').toBe(1)
    const retry = driver.calls
      .flatMap((c) => c.messages)
      .find((m) => m.role === 'user' && m.content.includes('승인되지 않았다'))
    expect(retry, '길이 때문에 재요청하지 않는다').toBeUndefined()
  })

  it('상한 안이면 그대로 둔다', async () => {
    const { result, trims } = await runIntro('하나. 둘.')
    expect(result.encounters[0].intro).toBe('하나. 둘.')
    expect(trims.length).toBe(0)
  })

  // 폴백 서술도 장면 묘사다 — intro만 자르고 여기를 반려로 두면, 잘라내면 그만인
  // 한 문장 때문에 노드를 통째로 잃는다 (haiku 실플레이에서 실제로 그랬다, 2026-08-08)
  it('긴 폴백 서술도 잘라낸다 — 한 문장 때문에 노드를 잃지 않는다', async () => {
    const long = { ...ROLLABLE, narration: '하나. 둘. 셋. 넷. 다섯.' }
    const { result, driver, trims } = await runFallback(long)

    const narration = (result.encounters[0].fallback as { narration?: string }).narration ?? ''
    expect(countSentences(narration)).toBeLessThanOrEqual(RULESET.narration.maxSentences)
    expect(trims.some((t) => t.includes('fallback.narration')), '자른 사실을 알린다').toBe(true)
    const retry = driver.calls
      .flatMap((c) => c.messages)
      .find((m) => m.role === 'user' && m.content.includes('TONE_TOO_LONG'))
    expect(retry, '폴백 길이로 재요청하지 않는다').toBeUndefined()
  })

  /** intro는 정상이고 폴백만 갈아끼운다 */
  async function runFallback(fallback: unknown) {
    const trims: string[] = []
    const driver = createMockDriver({
      script: {
        respond(req) {
          switch (taskOf(req)) {
            case 'scenario':
              return STAGE
            case 'scenario-boss':
              return { boss: CORE.boss }
            case 'persona':
              return { personas: idsOf(req).map((id) => ({ ...PERSONAS.personas[0], monsterId: id })) }
            case 'encounter':
              return encounterDetail(fallback)
            default:
              return { nodes: [], clues: [] }
          }
        },
      },
    })
    const engine = createPromptEngine({ driver, stable: [], policy: { maxRetries: 1, now: () => 0 } })
    const result = await buildWorld({
      engine,
      ruleset: RULESET,
      scenario: '광산 이야기',
      skeleton: SKELETON,
      onProgress: (stage, detail) => {
        if (stage === 'craft-trim') trims.push(detail)
      },
    })
    return { result, driver, trims }
  }

  it('규칙 위반은 여전히 반려한다 — 자르기가 삼키면 안 된다', async () => {
    // 길이는 맞지만 폴백이 굴림을 못 탄다
    const reason = await rejudgeReason({ verdict: 'reject', narration: '아무 일도 없다.' })
    expect(reason).toContain('fallback.verdict')
  })

  it('소수점은 문장 끝으로 세지 않는다', async () => {
    const { result, trims } = await runIntro('깊이는 3.5미터다. 밧줄이 필요하다.')
    expect(trims.length, '2문장이므로 자르지 않는다').toBe(0)
    expect(result.encounters[0].intro).toBe('깊이는 3.5미터다. 밧줄이 필요하다.')
  })

  void fiveOk
})

// 씬 묘사도 나레이션 패널에 그대로 나가는 텍스트다 (LORE 7절 서술 길이 상한) —
// 상한 없이 두면 한 문단짜리 긴 서술이 나온다. intro와 같은 잣대: 반려 대신 잘라낸다.
describe('긴 씬 묘사 단계는 잘라낸다', () => {
  const DESC_SKELETON: WorldSkeleton = {
    ...SKELETON,
    encounters: [],
    descriptions: [{ nodeId: 'd1', floor: 1, steps: 2 }],
  }

  async function runSteps(steps: string[]) {
    const trims: string[] = []
    const driver = createMockDriver({
      script: {
        respond(req) {
          switch (taskOf(req)) {
            case 'scenario':
              return STAGE
            case 'scenario-boss':
              return { boss: CORE.boss }
            case 'persona':
              return { personas: idsOf(req).map((id) => ({ ...PERSONAS.personas[0], monsterId: id })) }
            case 'description':
              return { nodes: [{ nodeId: 'd1', steps }] }
            default:
              return { nodes: [], clues: [] }
          }
        },
      },
    })
    const engine = createPromptEngine({ driver, stable: [], policy: { maxRetries: 1, now: () => 0 } })
    const result = await buildWorld({
      engine,
      ruleset: RULESET,
      scenario: '광산 이야기',
      skeleton: DESC_SKELETON,
      onProgress: (stage, detail) => {
        if (stage === 'craft-trim') trims.push(detail)
      },
    })
    return { result, driver, trims }
  }

  it('상한을 넘긴 단계는 잘려서 들어간다 — 재요청하지 않는다', async () => {
    // RULESET.narration.maxSentencesEvent = 2
    const { result, driver, trims } = await runSteps(['하나. 둘. 셋. 넷.', '괜찮다.'])
    expect(result.descriptions[0].steps[0]).toBe('하나. 둘.')
    expect(result.descriptions[0].steps[1], '상한 안인 단계는 건드리지 않는다').toBe('괜찮다.')
    expect(trims.length, '자른 사실을 알린다 — 조용히 바꾸지 않는다').toBe(1)
    const retry = driver.calls
      .flatMap((c) => c.messages)
      .find((m) => m.role === 'user' && m.content.includes('승인되지 않았다'))
    expect(retry, '길이 때문에 재요청하지 않는다').toBeUndefined()
  })

  it('상한 안이면 그대로 둔다', async () => {
    const { result, trims } = await runSteps(['하나. 둘.', '괜찮다.'])
    expect(result.descriptions[0].steps).toEqual(['하나. 둘.', '괜찮다.'])
    expect(trims.length).toBe(0)
  })

  // 실플레이(haiku, 2026-08-08)에서 요청 1단계에 4단계가 왔고, 내용은 멀쩡한데 개수만
  // 넘쳐서 노드 4개를 통째로 잃었다 — 그 자리는 게임 내내 하드코딩 문구가 나갔다
  it('단계 수가 넘치면 앞에서부터 요청한 만큼만 쓴다 — 노드를 잃지 않는다', async () => {
    const { result, driver, trims } = await runSteps(['첫째.', '둘째.', '셋째.', '넷째.'])

    expect(result.descriptions[0].steps).toEqual(['첫째.', '둘째.'])
    expect(trims.some((t) => t.includes('2단계로 줄임')), '자른 사실을 알린다').toBe(true)
    const retry = driver.calls
      .flatMap((c) => c.messages)
      .find((m) => m.role === 'user' && m.content.includes('승인되지 않았다'))
    expect(retry, '개수 초과로 재요청하지 않는다').toBeUndefined()
  })

  // 모자란 쪽은 지어낼 수 없다 — 자르기와 대칭이 아니다
  it('단계 수가 모자라면 그대로 반려한다', async () => {
    const { driver } = await runSteps(['하나뿐이다.'])
    const retry = driver.calls
      .flatMap((c) => c.messages)
      .find((m) => m.role === 'user' && m.content.includes('WB_STEP_COUNT'))
    expect(retry, '모자란 단계는 재요청으로 채운다').toBeTruthy()
  })
})

// 인카운터는 시작 생성에서 가장 느린 배치다. 계약이 받지 않는 필드를 만들면 그만큼
// 느려지는데, 버려지므로 결과물만 봐서는 알 수 없다 — 스키마에서 못 박는다.
describe('인카운터는 계약이 쓰는 것만 만든다', () => {
  const fieldsOf = (schema: ReturnType<typeof encounterDetailSchema>) => {
    const details = (schema.properties as { details: { items: { required: string[] } } }).details
    return details.items.required
  }

  it('기본은 intro와 fallback뿐이다 — 나머지는 어댑터가 버린다', () => {
    expect(fieldsOf(encounterDetailSchema(RULESET))).toEqual(['nodeId', 'intro', 'fallback'])
  })

  it('rich를 켜면 RULES 3절 선택지·살펴보기용 필드가 돌아온다', () => {
    expect(fieldsOf(encounterDetailSchema(RULESET, true))).toEqual([
      'nodeId', 'intro', 'hotspots', 'choices', 'leverage', 'fallback',
    ])
  })
})

describe('요청한 항목만 만든다', () => {
  /** 인카운터 응답을 마음대로 바꾸는 드라이버 */
  function withEncounters(make: (real: ReturnType<typeof encounterDetail>) => object) {
    return createMockDriver({
      script: {
        respond(req) {
          switch (taskOf(req)) {
            case 'scenario':
              return STAGE
            case 'scenario-boss':
              return { boss: CORE.boss }
            case 'persona':
              return { personas: idsOf(req).map((id) => ({ ...PERSONAS.personas[0], monsterId: id })) }
            case 'encounter':
              return make(encounterDetail(ROLLABLE))
            default:
              return { nodes: [], clues: [] }
          }
        },
      },
    })
  }

  async function encountersFrom(driver: ReturnType<typeof createMockDriver>) {
    const engine = createPromptEngine({ driver, stable: [], policy: { maxRetries: 1, now: () => 0 } })
    return buildWorld({ engine, ruleset: RULESET, scenario: '광산 이야기', skeleton: SKELETON })
  }

  const retryOf = (driver: ReturnType<typeof createMockDriver>) =>
    driver.calls
      .filter((c) => c.messages.some((m) => m.content.includes('"task": "encounter"')))
      .flatMap((c) => c.messages)
      .find((m) => m.role === 'user' && m.content.includes('승인되지 않았다'))

  // 실호출에서 모델이 'fallback-safe', 'f2-n6-alt' 같은 유령 노드를 지어냈다.
  // core의 맵에 없는 노드라 영영 쓰이지 않는다 — 재요청 대신 버린다(재요청은 그 노드를
  // 통째로 잃을 위험이 있고, 지어낸 항목은 버려도 잃을 게 없다).
  it('요청하지 않은 노드는 버린다', async () => {
    const driver = withEncounters((real) => ({
      details: [...real.details, { ...real.details[0], nodeId: 'fallback-safe' }],
    }))
    const result = await encountersFrom(driver)

    expect(result.encounters.map((e) => e.nodeId)).toEqual(['n1'])
    expect(result.issues).toEqual([])
    expect(retryOf(driver), '버리면 되는 것으로 재요청하지 않는다').toBeUndefined()
  })

  // 실호출에서 인카운터 9건 중 5건이 같은 노드를 두 벌 담았다. 반려하면 재요청 한 번을
  // 쓰고, 그래도 반복되면 그 노드를 잃는다 — 실제로 게임에 빈 자리가 생겼다.
  it('같은 노드를 중복해서 만들면 하나만 남긴다', async () => {
    const driver = withEncounters((real) => ({ details: [...real.details, ...real.details] }))
    const result = await encountersFrom(driver)

    expect(result.encounters.map((e) => e.nodeId)).toEqual(['n1'])
    expect(result.issues).toEqual([])
    expect(retryOf(driver), '중복은 버리면 그만이다 — 재요청하지 않는다').toBeUndefined()
  })

  it('정리한 뒤에도 요청한 것이 없으면 그때는 재요청한다', async () => {
    // 형태는 멀쩡하되 요청하지 않은 id — 정리 단계에서 버려지고 남는 게 없다
    const driver = withEncounters((real) => ({
      details: [{ ...real.details[0], nodeId: '엉뚱한노드' }],
    }))
    const result = await encountersFrom(driver)

    expect(retryOf(driver)?.content ?? '').toContain('CRAFT_MISSING_ITEMS')
    expect(result.issues.map((i) => i.code)).toContain('WB_MISSING_ENCOUNTER')
  })
})

describe('난이도 밴드는 주입된 룰셋을 따른다', () => {
  it('룰셋이 difficultyRanges를 주면 그 폭으로 검사한다', async () => {
    // 이 게임에서는 medium이 12~13이라고 선언한다 — 프리셋의 SRD 관행값(10~18)이 아니라
    const narrow: D20Ruleset = {
      ...RULESET,
      dc: { ...RULESET.dc, difficultyRanges: { medium: [12, 13] } },
    }
    const { d20RichValidators } = await import('./validators')
    const value = {
      verdict: 'approve',
      narration: '.',
      difficulty: 'medium',
      diceRoll: { required: true, stat: 'tongue', dc: 16 },
    }

    const ctx = { sessionId: '', turnId: '' }
    const withDefault = d20RichValidators(RULESET).flatMap((v) => v.check(value, ctx))
    const withInjected = d20RichValidators(narrow).flatMap((v) => v.check(value, ctx))

    expect(withDefault.map((v) => v.code)).not.toContain('ROLE_DIFFICULTY_MISMATCH')
    expect(withInjected.map((v) => v.code)).toContain('ROLE_DIFFICULTY_MISMATCH')
  })
})

describe('personaTraitsValid — 성격 수치 거부 경로 (decisions/0017, 셀프리뷰 P2)', () => {
  const CTX = { sessionId: 's', turnId: 't' }
  const persona = (traits?: unknown) => ({
    monsterId: 'm1', name: 'n', role: 'r', personality: 'p', want: 'w',
    weakness: 'wk', quirk: 'q', flaw: 'f', talkable: true,
    ...(traits !== undefined ? { traits } : {}),
  })

  it('유효 수치(0~10 정수 3축)는 통과한다', () => {
    const ok = personaTraitsValid().check({ personas: [persona({ aggression: 0, caution: 10, whimsy: 5 })] }, CTX)
    expect(ok).toEqual([])
  })

  it('traits 누락·비객체는 RULE_TRAITS_SHAPE로 반려한다', () => {
    const missing = personaTraitsValid().check({ personas: [persona()] }, CTX)
    expect(missing.map((v) => v.code)).toContain('RULE_TRAITS_SHAPE')
    const nonObject = personaTraitsValid().check({ personas: [persona(7)] }, CTX)
    expect(nonObject.map((v) => v.code)).toContain('RULE_TRAITS_SHAPE')
  })

  it('범위 밖·소수·비수치 축은 RULE_TRAITS_RANGE로 반려한다 (스키마 minimum 공백을 메운다)', () => {
    const bad = personaTraitsValid().check(
      { personas: [persona({ aggression: 15, caution: -3, whimsy: 7.5 })] },
      CTX,
    )
    expect(bad.map((v) => v.code)).toEqual(['RULE_TRAITS_RANGE', 'RULE_TRAITS_RANGE', 'RULE_TRAITS_RANGE'])
    const nonNumeric = personaTraitsValid().check({ personas: [persona({ aggression: '7', caution: 5, whimsy: 5 })] }, CTX)
    expect(nonNumeric.map((v) => v.code)).toContain('RULE_TRAITS_RANGE')
  })
})
