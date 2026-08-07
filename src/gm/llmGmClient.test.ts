// 프롬프트 엔진이 **실제 GM 엔진에서 그대로 불릴 수 있는가** — 계약 적합성 + 풀 플로우.
//
// mock 드라이버로 LLM 없이 돌린다. 검증 대상은 응답 품질이 아니라 **배선**이다:
//   startNewGame → submitPersuasion → rollPersuasionDice → runEpilogue 가
//   llmGmClient를 통해 끝까지 돌고, core가 기대하는 형태로 값이 도착하는가.
//
// 실호출 검증은 scripts/live-playthrough.test.ts(LIVE=1)가 따로 한다.

import { describe, expect, it } from 'vitest'
import { createMockDriver, createPromptEngine } from '@tongue-knight/prompt-engine'
import { createLlmGmClient } from './llmGmClient'
import { TONGUE_KNIGHT_RULESET as TK } from './ruleset'
import { countSentences } from '@tongue-knight/prompt-engine/presets/d20'
import { createSeededRng } from '@/core/rng'
import { initializeGame } from '@/core/initializeGame'
import { buildGenerateWorldRequest } from './mockGm'
import { createFreeActionStateFor } from '@/core/freeAction'
import { derivePersuasionTurn, rollPersuasionDice, startNewGame, submitPersuasion } from './session'
import type { DriverRequest } from '@tongue-knight/prompt-engine'

const SCENARIO = '버려진 수정 광산. 몬스터들이 나름의 질서로 광산을 운영한다. 마법은 없다.'

/**
 * aux.task / turnType으로 무엇을 묻는지 가려낸다.
 *
 * **뒤에서부터 훑는다** — 재요청은 끝에 사유 메시지가 붙어 aux가 든 원본이 뒤로 밀린다.
 * 마지막 메시지만 보면 재요청이 unknown으로 떨어져 빈 응답을 받는다.
 */
function askedFor(req: DriverRequest): string {
  for (let i = req.messages.length - 1; i >= 0; i--) {
    const content = req.messages[i]?.content ?? ''
    for (const t of ['scenario-flavor', 'scenario-boss', 'scenario', 'persona', 'encounter', 'description', 'clue', 'epilogue']) {
      if (content.includes(`"task": "${t}"`)) return t
    }
    if (content.includes('"turnType"')) return 'turn'
  }
  return 'unknown'
}

function idsOf(req: DriverRequest): string[] {
  for (let i = req.messages.length - 1; i >= 0; i--) {
    const m = (req.messages[i]?.content ?? '').match(/"ids":\s*\[([^\]]*)\]/)
    if (m) return [...m[1].matchAll(/"([^"]+)"/g)].map((x) => x[1])
  }
  return []
}

function stepsFor(req: DriverRequest, nodeId: string): number {
  const last = req.messages[req.messages.length - 1]?.content ?? ''
  const m = new RegExp(`- ${nodeId} \\(\\d+층, (\\d+)단계\\)`).exec(last)
  return m ? Number(m[1]) : 1
}

// 해석은 core(생성이 기다리는 구조)와 flavor(화면 문구)로 나뉘어 나간다
const FLAVOR = {
  title: '수정 광산의 재개발',
  goal: '광산을 되찾는다',
  prologue: ['광산이 문을 닫은 지 세 해.', '당신은 계약서에 서명했다.'],
}

const CORE = {
  floors: [1, 2, 3].map((floor) => ({
    floor,
    theme: `${floor}층 갱도`,
    mood: '축축하다',
    monsterTrend: '엉성한 일꾼들',
  })),
  boss: {
    name: '광산장',
    role: '자칭 경영자',
    belief: '부하들에게 일자리를 줬다',
    cracks: [
      { id: 'recognition', label: '인정욕구', hint: '아무도 고마워하지 않는다' },
      { id: 'ledger', label: '장부', hint: '숫자가 맞지 않는다' },
      { id: 'fear', label: '두려움', hint: '혼자 남는 것' },
    ],
  },
  forbidden: ['마법', '순간이동'],
  props: ['수정 원석', '근무표', '기름등'],
}

/** 무대만 — 해석이 무대·보스로 쪼개져 나가므로 응답도 나뉜다 */
const STAGE = { floors: CORE.floors, forbidden: CORE.forbidden, props: CORE.props }

const ROLLABLE_FALLBACK = {
  verdict: 'approve',
  narration: '상대가 잠시 말을 멈춘다.',
  diceRoll: { required: true, stat: 'tongue', dc: 13 },
  outcomes: { success: '상대가 물러선다.', failure: '상대가 코웃음을 친다.' },
}

/**
 * 스키마를 만족하는 응답을 돌려주는 드라이버 — 실제 모델 대신 배선만 통과시킨다.
 * hold는 특정 요청을 붙잡아 두는 훅 — 생성이 아직 진행 중인 상태(타임아웃 경로)를 만든다
 */
function wiringDriver(hold?: (req: DriverRequest) => Promise<void> | void) {
  return createMockDriver({
    script: {
      async respond(req) {
        await hold?.(req)
        switch (askedFor(req)) {
          case 'scenario':
            return STAGE
          case 'scenario-boss':
            return { boss: CORE.boss }
          case 'scenario-flavor':
            return FLAVOR
          case 'persona':
            return {
              personas: idsOf(req).map((id) => ({
                monsterId: id,
                name: `광부 ${id}`,
                role: '갱도 잡부',
                personality: '겁이 많다',
                want: '휴식',
                weakness: '칭찬에 약하다',
                quirk: '헛기침을 한다',
                flaw: '곡괭이를 거꾸로 든다',
                talkable: true,
              })),
            }
          case 'encounter':
            return {
              details: idsOf(req).map((nodeId) => ({
                nodeId,
                intro: '갱도 그늘에서 무언가 움직인다.',
                fallback: ROLLABLE_FALLBACK,
              })),
            }
          case 'description':
            return {
              nodes: idsOf(req).map((nodeId) => ({
                nodeId,
                steps: Array.from({ length: stepsFor(req, nodeId) }, (_, i) => `${i + 1}번째 장면이다.`),
              })),
            }
          case 'clue':
            return {
              clues: idsOf(req).map((clueId) => ({
                clueId,
                crackId: 'recognition',
                text: '벽에 "고맙다는 말 한 번 없었다"고 긁혀 있다.',
              })),
            }
          case 'epilogue':
            return { epilogue: '광산에는 다시 곡괭이 소리가 울린다.' }
          default: {
            // 턴 판정 — approve + 굴림 + 갈래 번들 (effects는 JSON 문자열 — 전송 표현)
            return {
              verdict: 'approve',
              narration: '상대가 눈을 가늘게 뜬다.',
              diceRoll: { required: true, stat: 'tongue', dc: 12 },
              difficulty: 'medium',
              rationale: '말로 풀 여지가 있다',
              outcomes: {
                success: { narration: '상대가 길을 비킨다.', effects: [] },
                failure: { narration: '상대가 등을 돌린다.', effects: [JSON.stringify({ type: 'stats', changes: { hp: -2 } })] },
              },
            }
          }
        }
      },
    },
  })
}

function makeClient(onProgress?: (s: string, d: string) => void, hold?: (req: DriverRequest) => Promise<void> | void) {
  const driver = wiringDriver(hold)
  const engine = createPromptEngine({
    driver,
    stable: [{ id: 'world', title: '세계관', body: SCENARIO }],
    policy: { maxRetries: 1, concurrency: 8, now: () => 0 },
  })
  return { driver, gm: createLlmGmClient({ engine, ruleset: TK, scenario: SCENARIO, chunkSize: 2, onProgress }) }
}

describe('GmClient 계약 적합성', () => {
  it('세 메서드를 모두 구현한다 — mockGm과 교체 가능해야 한다', () => {
    const { gm } = makeClient()
    expect(typeof gm.generateWorld).toBe('function')
    expect(typeof gm.turn).toBe('function')
    expect(typeof gm.epilogue).toBe('function')
  })
})

// 길이 초과는 반려가 아니라 잘라낸다 — 판정 턴에서 재요청은 왕복 한 번을 통째로 더 쓴다
// (실측 중앙값 13.5초). GM_TIMEOUT_MS는 최초 호출 + 재판단 1회를 함께 담는 예산이므로,
// 길이 때문에 재판단까지 쓰면 규칙 위반으로 쓸 몫이 사라진다.
describe('긴 서술은 잘라서 내보낸다', () => {
  const long = '하나. 둘. 셋. 넷. 다섯. 여섯.'
  // 갈래 서술은 판정 서술과 다른 문자열이어야 한다 (ROLE_OUTCOME_PLACEHOLDER)
  const longBranch = '가. 나. 다. 라. 마. 바.'
  const PLAYER = { stats: { vitality: 10, attack: 10, defense: 10, tongue: 12, luck: 10 }, hp: 20, inventory: [] }

  function driverWithNarration(narration: string) {
    return createMockDriver({
      script: {
        respond(req) {
          if (askedFor(req) !== 'turn') return { nodes: [], clues: [] }
          return {
            verdict: 'approve',
            narration,
            diceRoll: { required: true, stat: 'tongue', dc: 13 },
            outcomes: { success: { narration: longBranch, effects: [] }, failure: { narration: '상대가 등을 돌린다.', effects: [] } },
          }
        },
      },
    })
  }

  it('상한을 넘긴 판정 서술은 잘리고 재요청하지 않는다', async () => {
    const driver = driverWithNarration(long)
    const trims: string[] = []
    const engine = createPromptEngine({ driver, stable: [], policy: { maxRetries: 1, now: () => 0 } })
    const gm = createLlmGmClient({
      engine,
      ruleset: TK,
      scenario: SCENARIO,
      onProgress: (stage, detail) => {
        if (stage === 'turn-trim') trims.push(detail)
      },
    })

    const v = await gm.turn({
      turnId: 't1',
      turnType: 'free-action',
      userInput: '말을 건다',
      player: PLAYER,
      node: { id: 'f1-n1', floor: 1, kind: 'none' },
      discoveredNodeIds: ['f1-n1'],
      resolvedNodeIds: [],
      history: [],
    })

    expect(countSentences(v.narration ?? '')).toBeLessThanOrEqual(TK.narration.maxSentences)
    expect(trims.length, '자른 사실을 알린다').toBe(1)
    const retry = driver.calls
      .flatMap((c) => c.messages)
      .find((m) => m.role === 'user' && m.content.includes('승인되지 않았다'))
    expect(retry, '길이 때문에 재요청하지 않는다').toBeUndefined()
  })

  it('상한 안이면 그대로 둔다', async () => {
    const driver = driverWithNarration('짧다. 그뿐이다.')
    const engine = createPromptEngine({ driver, stable: [], policy: { maxRetries: 1, now: () => 0 } })
    const gm = createLlmGmClient({ engine, ruleset: TK, scenario: SCENARIO })
    const v = await gm.turn({
      turnId: 't2',
      turnType: 'free-action',
      userInput: '말을 건다',
      player: PLAYER,
      node: { id: 'f1-n1', floor: 1, kind: 'none' },
      discoveredNodeIds: ['f1-n1'],
      resolvedNodeIds: [],
      history: [],
    })
    expect(v.narration).toBe('짧다. 그뿐이다.')
  })
})

// 셀프리뷰 P1 (2026-08-06): 이름만 보내면 GM이 시작 소지금 기준으로 잔액을 가정한다 —
// 골드 회수(remove) 수량 판단의 근거는 요청에 실린 현재 잔량이다
describe('턴 요청 aux — 인벤토리 동봉', () => {
  it('인벤토리가 {id, name, type, count}로 실린다 (잔량·회수 id·소모 판단 근거)', async () => {
    const driver = createMockDriver({
      script: {
        respond(req) {
          if (askedFor(req) !== 'turn') return { nodes: [], clues: [] }
          return {
            verdict: 'approve',
            narration: '짧다. 그뿐이다.',
            diceRoll: { required: true, stat: 'tongue', dc: 13 },
            outcomes: { success: { narration: '통했다.', effects: [] }, failure: { narration: '상대가 등을 돌린다.', effects: [] } },
          }
        },
      },
    })
    const engine = createPromptEngine({ driver, stable: [], policy: { maxRetries: 1, now: () => 0 } })
    const gm = createLlmGmClient({ engine, ruleset: TK, scenario: SCENARIO })
    await gm.turn({
      turnId: 't3',
      turnType: 'free-action',
      userInput: '뇌물을 제안한다',
      player: {
        stats: { vitality: 10, attack: 10, defense: 10, tongue: 12, luck: 10 },
        hp: 20,
        inventory: [
          { id: 'gold', name: '골드', type: 'gold', stackable: true, effect: 1, maxCount: 999, count: 7 },
          { id: 'potion-10', name: '회복 물약', type: 'usable', stackable: true, effect: 10, maxCount: 10 },
          null,
        ],
      },
      node: { id: 'f1-n1', floor: 1, kind: 'none' },
      discoveredNodeIds: ['f1-n1'],
      resolvedNodeIds: [],
      history: [],
    })
    const sent = driver.calls.flatMap((c) => c.messages).map((m) => m.content).join('\n')
    expect(sent).toMatch(/"name":\s*"골드"[\s\S]*?"count":\s*7/)
    expect(sent).toMatch(/"name":\s*"회복 물약"[\s\S]*?"count":\s*1/)
    // id — 프롬프트가 "소지품 목록에 실린 id로 회수한다"고 요구한다. 안 실으면 GM이
    // 몇 턴 전에 자기가 지은 id를 기억해야만 회수할 수 있다 (khai 실플레이 2026-08-07)
    expect(sent, '회수 대조용 id').toMatch(/"id":\s*"potion-10"[\s\S]*?"name":\s*"회복 물약"/)
    // type — 소모 판단의 근거. normal도 쓰면 없어진다는 규칙이 성립하려면 GM이 성격을 봐야 한다
    expect(sent, '소모 판단용 type').toMatch(/"name":\s*"회복 물약"[\s\S]*?"type":\s*"usable"/)
  })
})

describe('시작 생성 (startNewGame 경유)', () => {
  it('core 뼈대의 모든 대상에 생성물이 붙는다', async () => {
    const { gm } = makeClient()
    const { state, narrative } = await startNewGame(gm, createSeededRng(7))

    // 페르소나 — 모든 몬스터에 붙었는가
    const monsterIds = Object.keys(state.monsters)
    expect(monsterIds.length).toBeGreaterThan(0)
    for (const id of monsterIds) {
      expect(state.monsters[id].persona, `${id} 페르소나 없음`).not.toBeNull()
      expect(state.monsters[id].persona?.habit, `${id} habit 매핑 실패`).toBeTruthy()
    }

    // 인카운터 디테일 — 폴백이 주사위를 탈 수 있어야 한다 (RULES.md 10절)
    const details = Object.values(narrative.encounterDetails)
    expect(details.length).toBeGreaterThan(0)
    for (const d of details) {
      expect(d.intro).toBeTruthy()
      expect(d.fallback.verdict).toBe('approve')
      expect(d.fallback.diceRoll?.required).toBe(true)
      expect(d.fallback.diceRoll?.dc).toBeGreaterThanOrEqual(1)
    }

    // 프롤로그 — ali의 PrologueContent와 동형
    expect(narrative.prologue.title).toBe('수정 광산의 재개발')
    expect(narrative.prologue.paragraphs.length).toBeGreaterThan(0)
    expect(narrative.prologue.objective).toBe('광산을 되찾는다')
  })

  it('묘사 노드 서술 개수가 core의 후속 체인 길이와 일치한다', async () => {
    const { gm } = makeClient()
    const { state, narrative } = await startNewGame(gm, createSeededRng(11))

    for (const floor of state.map) {
      for (const node of floor.nodes) {
        if (node.content.type !== 'description') continue
        const steps = narrative.descriptionDetails[node.id]
        if (!steps) continue // 생성 실패분은 core가 폴백으로 메운다
        expect(steps.length, `${node.id} 서술 개수 불일치`).toBeGreaterThan(0)
      }
    }
  })

  // 실호출에서 인카운터 8개 중 7개만 생성됐다. 빠진 노드를 그대로 두면 그 자리는
  // 게임 내내 하드코딩 안전망으로 돌아간다 — 빠진 것만 mock으로 메운다.
  it('생성이 일부 빠지면 그 자리만 mock으로 메운다', async () => {
    const driver = createMockDriver({
      script: {
        respond(req) {
          switch (askedFor(req)) {
            case 'scenario':
              return STAGE
            case 'scenario-boss':
              return { boss: CORE.boss }
            case 'scenario-flavor':
              return FLAVOR
            case 'encounter':
              return { details: [] } // 인카운터를 통째로 실패시킨다
            case 'persona':
              return {
                personas: idsOf(req).map((id) => ({
                  monsterId: id,
                  name: `광부 ${id}`,
                  role: '잡부',
                  personality: '겁많음',
                  want: '휴식',
                  weakness: '칭찬',
                  quirk: '헛기침',
                  flaw: '곡괭이',
                  talkable: true,
                })),
              }
            default:
              return { nodes: [], clues: [] }
          }
        },
      },
    })
    const engine = createPromptEngine({ driver, stable: [], policy: { maxRetries: 0, now: () => 0 } })
    const filled: string[] = []
    const gm = createLlmGmClient({
      engine,
      ruleset: TK,
      scenario: SCENARIO,
      onProgress: (stage, detail) => stage === 'fill' && filled.push(detail),
    })

    const { state, narrative } = await startNewGame(gm, createSeededRng(13))

    // 인카운터 노드마다 디테일이 있어야 한다 — 하나도 빠지면 안 된다
    const encounterNodes = state.map
      .flatMap((f) => f.nodes)
      .filter((n) => n.content.type === 'encounter' || n.content.type === 'boss')
    for (const n of encounterNodes) {
      expect(narrative.encounterDetails[n.id], `${n.id} 디테일이 비었다`).toBeDefined()
    }
    expect(filled.length, '메운 사실을 알리지 않았다').toBeGreaterThan(0)

    // 묘사 서술 개수도 core의 체인 길이와 맞아야 한다
    for (const floor of state.map) {
      for (const node of floor.nodes) {
        if (node.content.type !== 'description') continue
        expect(narrative.descriptionDetails[node.id], `${node.id} 서술이 비었다`).toBeDefined()
      }
    }
  })

  it('진행 상황을 흘려준다 — 로딩 화면이 실제 진행률을 쓸 수 있다', async () => {
    const stages: string[] = []
    const { gm } = makeClient((stage) => stages.push(stage))
    await startNewGame(gm, createSeededRng(3))
    expect(stages).toContain('scenario')
    expect(stages).toContain('craft')
  })
})

describe('턴 판정 (submitPersuasion → rollPersuasionDice)', () => {
  it('승인 → 굴림 대기 → 굴림 → 결과까지 끝까지 돈다', async () => {
    const { gm, driver } = makeClient()
    const rng = createSeededRng(21)
    const { state, narrative } = await startNewGame(gm, rng)
    const callsAfterWorld = driver.calls.length

    const { turnType, monsterId } = derivePersuasionTurn(state, null)
    const submitted = await submitPersuasion({
      gm,
      rng,
      state,
      narrative,
      freeAction: createFreeActionStateFor(state),
      turnType,
      monsterId,
      userInput: '근무표를 보여달라고 말을 건다',
      turnId: 't1',
    })

    expect(submitted.verdict).toBe('approve')
    expect(submitted.pendingRoll, '승인이면 굴림 대기가 있어야 한다').toBeDefined()
    expect(submitted.pendingRoll!.dc).toBeGreaterThanOrEqual(1)
    expect(submitted.narrations[0]).toBeTruthy()

    const rolled = await rollPersuasionDice({
      gm,
      rng,
      state: submitted.state,
      narrative,
      freeAction: submitted.freeAction,
      pendingRoll: submitted.pendingRoll!,
      turnId: 't1',
    })

    expect(rolled.check.total).toBeGreaterThan(0)
    expect(rolled.narrations.length).toBeGreaterThan(0)
    // 실제로 엔진을 통해 GM을 불렀는가 (mock GM 폴백으로 샌 게 아닌가)
    expect(driver.calls.length).toBeGreaterThan(callsAfterWorld)
  })

  it('턴 요청이 프롬프트에 실제로 실린다 — 유저 입력·노드·페르소나', async () => {
    const { gm, driver } = makeClient()
    const rng = createSeededRng(5)
    const { state, narrative } = await startNewGame(gm, rng)
    const before = driver.calls.length

    const { turnType, monsterId } = derivePersuasionTurn(state, null)
    await submitPersuasion({
      gm,
      rng,
      state,
      narrative,
      freeAction: createFreeActionStateFor(state),
      turnType,
      monsterId,
      userInput: '수정 원석을 굴려 시선을 돌린다',
      turnId: 't2',
    })

    const turnCall = driver.calls[before]
    const body = turnCall.messages.map((m) => m.content).join('\n')
    expect(body).toContain('수정 원석을 굴려 시선을 돌린다')
    expect(body, '보조 맥락에 턴 유형이 실려야 한다').toContain('"turnType"')
    expect(body, '자유행동 잔여가 실려야 한다').toContain('usesLeft')
    expect(turnCall.system, '룰·세계관이 안정 구간에 실려야 한다').toContain('수정 광산')
    expect(turnCall.schema, '구조화 출력 스키마가 실려야 한다').toBeDefined()

    // 지도는 판 내내 불변이라 **안정 구간**에 (캐시 프리픽스), 발견 여부는 매 턴 바뀌므로
    // **변동 구간**에 (decisions/0024). 뒤바뀌면 캐시가 매 턴 깨지거나 규율이 굳는다
    expect(turnCall.system, '지도가 안정 구간에 실려야 한다').toContain('던전 지도')
    for (const node of state.map.flatMap((f) => f.nodes)) {
      expect(turnCall.system, `${node.id}가 지도에 없다`).toContain(node.id)
    }
    expect(body, '발견 목록은 변동 구간에 실려야 한다').toContain('discoveredNodeIds')
    expect(body, '해소 목록도 변동 구간에 — 비어 있어도 싣는다').toContain('resolvedNodeIds')
  })

  // 갈래 번들의 어댑터 통과 검증 — effects JSON 문자열(전송 표현)이 파싱된 객체로 전달된다
  it('갈래 번들이 계약으로 전달된다 — effects 문자열은 객체로 파싱 (decisions/0013)', async () => {
    const driver = createMockDriver({
      script: {
        respond() {
          return {
            verdict: 'approve',
            narration: '광부가 눈을 가늘게 뜬다.',
            diceRoll: { required: true, stat: 'tongue', dc: 12 },
            difficulty: 'medium',
            outcomes: {
              success: { narration: '길이 열린다.', effects: [JSON.stringify({ type: 'items', add: [{ id: 'crystal-shard', name: '수정 조각', type: 'normal', stackable: true, desc: '희미하게 빛나는 조각. 쓰임새는 모른다.' }] })] },
              failure: { narration: '등을 돌린다.', effects: [] },
            },
          }
        },
      },
    })
    const engine = createPromptEngine({ driver, stable: [], policy: { maxRetries: 1, now: () => 0 } })
    const gm = createLlmGmClient({ engine, ruleset: TK, scenario: SCENARIO })

    const r = await gm.turn({
      turnId: 'd1',
      turnType: 'combat-persuasion',
      userInput: '근무표를 들이민다',
      player: { stats: { vitality: 10, attack: 10, defense: 10, tongue: 12, luck: 10 }, hp: 20, inventory: [] },
      node: { id: 'n1', floor: 1, kind: 'boss' },
      discoveredNodeIds: ['f1-n1'],
      resolvedNodeIds: [],
      history: [],
    })
    expect(r.outcomes).toEqual({
      success: { narration: '길이 열린다.', effects: [{ type: 'items', add: [{ id: 'crystal-shard', name: '수정 조각', type: 'normal', stackable: true, desc: '희미하게 빛나는 조각. 쓰임새는 모른다.' }] }] },
      // 빈 effects는 계약으로 넘기지 않는다 — GM이 "정산 없음"을 명시해도 소비자에겐 같다
      failure: { narration: '등을 돌린다.' },
    })
  })

  // d20 GM은 굴리기 전에 "성공하면 A, 실패하면 B"를 정한다. 판정 응답이 그걸 번들로 담으므로
  // 굴림은 core가 갈래를 고를 뿐이다 — GM 호출 0회 (decisions/0013).
  it('굴림 단계는 GM을 호출하지 않는다 — 판정 응답 번들에서 갈래 선택', async () => {
    const { gm, driver } = makeClient()
    const rng = createSeededRng(31)
    const { state, narrative } = await startNewGame(gm, rng)
    const { turnType, monsterId } = derivePersuasionTurn(state, null)

    const submitted = await submitPersuasion({
      gm,
      rng,
      state,
      narrative,
      freeAction: createFreeActionStateFor(state),
      turnType,
      monsterId,
      userInput: '근무표를 들이민다',
      turnId: 'reuse-1',
    })
    const callsAfterVerdict = driver.calls.length

    const rolled = await rollPersuasionDice({
      gm,
      rng,
      state: submitted.state,
      narrative,
      freeAction: submitted.freeAction,
      pendingRoll: submitted.pendingRoll!,
      turnId: 'reuse-1',
    })

    expect(driver.calls.length, '결과 통보에 GM을 다시 부르면 안 된다').toBe(callsAfterVerdict)
    // 굴림 결과에 맞는 쪽이 나와야 한다 (mock 드라이버가 준 outcomes)
    expect(rolled.narrations.at(-1)).toBe(rolled.success ? '상대가 길을 비킨다.' : '상대가 등을 돌린다.')
  })

  it('재판단(rejudge) 응답의 교정 effects가 계약으로 전달된다 (셀프리뷰 P1 — 죽은 채널 방지)', async () => {
    const driver = createMockDriver({
      script: {
        respond() {
          return {
            verdict: 'approve',
            narration: '다시 보니 그 정도는 아니었다.',
            diceRoll: { required: true, stat: 'tongue', dc: 12 },
            outcomes: { success: { narration: '통한다.', effects: [] }, failure: { narration: '빗나간다.', effects: [] } },
            // 교정된 정산 — 최상위 effects는 rejudge 응답 전용 채널 (decisions/0013)
            effects: [JSON.stringify({ type: 'stats', changes: { hp: -3 } })],
          }
        },
      },
    })
    const engine = createPromptEngine({ driver, stable: [], policy: { maxRetries: 1, now: () => 0 } })
    const gm = createLlmGmClient({ engine, ruleset: TK, scenario: SCENARIO })
    const r = await gm.turn({
      turnId: 'rj1',
      turnType: 'rejudge',
      rejudge: {
        reason: 'effects 미승인: stats.hp=-9 (허용범위 ±5)',
        previous: { verdict: 'approve', narration: '바위가 무너진다.', effects: [{ type: 'stats', changes: { hp: -9 } }] },
      },
      player: { stats: { vitality: 10, attack: 10, defense: 10, tongue: 12, luck: 10 }, hp: 20, inventory: [] },
      node: { id: 'n1', floor: 1, kind: 'boss' },
      discoveredNodeIds: ['f1-n1'],
      resolvedNodeIds: [],
      history: [],
    })
    // 어댑터가 최상위 effects를 계약으로 옮겨야 session이 교정 정산을 적용할 수 있다
    expect(r.effects).toEqual([{ type: 'stats', changes: { hp: -3 } }])
  })

  it('대화 스냅샷 왕복 — 복원한 클라이언트가 이전 대화 맥락을 기억한다 (RULES 9절, 0013 후속)', async () => {
    const first = makeClient()
    await first.gm.turn({
      turnId: 'm1',
      turnType: 'combat-persuasion',
      userInput: '근무표를 들이민다',
      player: { stats: { vitality: 10, attack: 10, defense: 10, tongue: 12, luck: 10 }, hp: 20, inventory: [] },
      node: { id: 'n1', floor: 1, kind: 'boss' },
      discoveredNodeIds: ['f1-n1'],
      resolvedNodeIds: [],
      history: [],
    })
    const snap = first.gm.snapshotConversation!()
    expect(snap).not.toBeNull()

    // 새로고침 재현 — 새 드라이버·새 엔진·새 클라이언트
    const second = makeClient()
    second.gm.restoreConversation!(snap)
    await second.gm.turn({
      turnId: 'm2',
      turnType: 'combat-persuasion',
      userInput: '아까 하던 근무표 이야기를 이어간다',
      player: { stats: { vitality: 10, attack: 10, defense: 10, tongue: 12, luck: 10 }, hp: 20, inventory: [] },
      node: { id: 'n1', floor: 1, kind: 'boss' },
      discoveredNodeIds: ['f1-n1'],
      resolvedNodeIds: [],
      history: [],
    })
    // 이전 판의 대화(유저 입력)가 새 클라이언트의 프롬프트에 이력으로 실린다
    const body = second.driver.calls
      .at(-1)!
      .messages.map((m) => m.content)
      .join('\n')
    expect(body).toContain('근무표를 들이민다')
  })

  // 이어하기는 generateWorld 없이 턴부터 시작한다 — 지도를 스냅샷에 안 실으면 그 판은
  // GM이 끝까지 지도를 모른 채 판정한다 (decisions/0024). 세계 해석(brief)과 같은 함정이다
  it('스냅샷이 지도까지 나른다 — 새로고침으로 이어한 판도 지도를 안다 (decisions/0024)', async () => {
    const first = makeClient()
    const { state } = await startNewGame(first.gm, createSeededRng(9))
    const snap = first.gm.snapshotConversation!()

    const second = makeClient()
    second.gm.restoreConversation!(snap)
    const before = second.driver.calls.length
    await second.gm.turn({
      turnId: 'r1',
      turnType: 'free-action',
      userInput: '주위를 둘러본다',
      player: { stats: { vitality: 10, attack: 10, defense: 10, tongue: 12, luck: 10 }, hp: 20, inventory: [] },
      node: { id: state.currentNodeId, floor: 1, kind: 'none' },
      discoveredNodeIds: state.discoveredNodeIds,
      resolvedNodeIds: [],
      history: [],
    })
    const system = second.driver.calls[before].system ?? ''
    expect(system, '복원한 판에 지도가 없다').toContain('던전 지도')
    expect(system).toContain(state.map[0].endNodeId)
  })

  // 세계 생성은 70초 안팎이라 타임아웃이 실제로 난다 — 그러면 session.ts는 mock 세계로
  // 게임을 시작하고 첫 턴이 곧바로 온다(gm.generateWorld는 아직 돌고 있다). 지도 대입이
  // buildWorld **뒤에** 있으면 그 판의 턴 세션이 지도 없이 굳어 끝까지 복구되지 않는다
  it('생성이 끝나기 전에 턴이 와도 지도는 실린다 — 타임아웃 폴백 경로 (Codex 리뷰 P1 PR #51)', async () => {
    let release!: () => void
    const held = new Promise<void>((r) => {
      release = r
    })
    const { gm, driver } = makeClient(undefined, (req) => (askedFor(req) === 'scenario' ? held : undefined))
    const state = initializeGame({ rng: createSeededRng(4), log: () => {} })
    const pending = gm.generateWorld(buildGenerateWorldRequest(state))

    const MARK = '붙잡힌 사이에 들어온 턴'
    await gm.turn({
      turnId: 'g1',
      turnType: 'free-action',
      userInput: MARK,
      player: { stats: { vitality: 10, attack: 10, defense: 10, tongue: 12, luck: 10 }, hp: 20, inventory: [] },
      node: { id: state.currentNodeId, floor: 1, kind: 'none' },
      discoveredNodeIds: state.discoveredNodeIds,
      resolvedNodeIds: [],
      history: [],
    })

    const turnCall = driver.calls.find((c) => c.messages.some((m) => m.content.includes(MARK)))!
    expect(turnCall.system, '생성 완료 전에 굳은 세션에 지도가 없다').toContain('던전 지도')
    release()
    await pending.catch(() => {})
  })

  it('엔진이 실패하면 던진다 — session.ts의 폴백 계층이 받아야 한다', async () => {
    const driver = createMockDriver({
      script: {
        respond() {
          return { verdict: '몰라' } // 스키마 위반 — 재요청해도 같다
        },
      },
    })
    const engine = createPromptEngine({ driver, stable: [], policy: { maxRetries: 0, now: () => 0 } })
    const gm = createLlmGmClient({ engine, ruleset: TK, scenario: SCENARIO })

    await expect(
      gm.turn({
        turnId: 'x',
        turnType: 'free-action',
        userInput: '문을 민다',
        player: { stats: { vitality: 10, attack: 10, defense: 10, tongue: 10, luck: 10 }, hp: 20, inventory: [] },
        node: { id: 'n1', floor: 1, kind: 'boss' },
        discoveredNodeIds: ['f1-n1'],
        resolvedNodeIds: [],
        history: [],
      }),
    ).rejects.toThrow()
  })
})

describe('에필로그', () => {
  // 실호출에서 잡힌 결함: 에필로그 세션에 시나리오가 없어 모델이 이 세계에 없는
  // 인물("돈 키호테")을 지어냈다.
  it('시나리오가 안정 구간에 실린다 — 없는 인물을 지어내지 않게', async () => {
    const { gm, driver } = makeClient()
    await gm.epilogue({
      ending: { type: 'gameover', cause: 'player-death' },
      history: {
        persuasionSuccess: 0,
        persuasionFail: 2,
        approvedActions: [],
        reachedFloor: 1,
        defeatedMonsterIds: [],
        persuadedMonsterIds: [],
      },
    })
    const call = driver.calls.at(-1)!
    expect(call.system, '에필로그 프롬프트에 시나리오가 없다').toContain('수정 광산')
  })

  it('엔딩 문구를 돌려준다', async () => {
    const { gm } = makeClient()
    const r = await gm.epilogue({
      ending: { type: 'clear', cause: 'boss-persuaded' },
      history: {
        persuasionSuccess: 3,
        persuasionFail: 1,
        approvedActions: ['근무표를 들이밀었다'],
        reachedFloor: 3,
        defeatedMonsterIds: [],
        persuadedMonsterIds: ['m1'],
      },
    })
    expect(r.epilogue).toBeTruthy()
  })
})
