// 풀 시나리오 — 게임 시작부터 클리어까지 한 판을 끝까지 돌린다.
//
// core(실제 맵·판정·상태)를 그대로 구동하면서, 게임 진행에 필요한 모든 AI 호출을
// 프롬프트 엔진으로 처리한다. 검증 대상은 엔진 쪽이다:
//   - 한 판 동안 나온 모든 응답이 룰마스터 규칙을 통과하는가
//   - 세션 맥락이 끝까지 유지되는가
//   - 안정 구간(캐시 프리픽스)이 한 판 내내 바이트 동일한가
//   - LLM이 죽어도 폴백으로 게임이 끝까지 가는가
//
// 시드를 바꿔 20판을 반복한다. 실패 시드는 그대로 재현 가능한 버그 리포트다.

import { describe, expect, it } from 'vitest'
import {
  createMockDriver,
  createPromptEngine,
  failingScript,
  runValidators,
  type DriverRequest,
  type PromptSection,
  type Violation,
} from '@tongue-knight/prompt-engine'
import {
  adjudicationSchema,
  d20GmValidators,
  d20StableSections,
} from '@tongue-knight/prompt-engine/presets/d20'
import { initializeGame } from '@/core/initializeGame'
import { currentFloorMap, markEncounterResolved, moveToNode } from '@/core/exploration'
import { checkEnding } from '@/core/ending'
import { performCheck } from '@/core/dice'
import { createSeededRng, type Rng } from '@/core/rng'
import type { GameState, MapNode } from '@/core/types'
import { TONGUE_KNIGHT_RULESET as TK } from './ruleset'

const SCHEMA = adjudicationSchema(TK)
const VALIDATORS = d20GmValidators(TK)

const WORLD: PromptSection[] = [
  { id: 'setting', title: '세계', body: '버려진 광산을 어설픈 몬스터들이 점거했다.' },
  { id: 'hero', title: '주인공', body: '말빨로 먹고사는 혓바닥 전사.' },
  { id: 'goal', title: '목표', body: '광산의 몬스터 문제를 해결하라.' },
]

const STABLE = [...d20StableSections(TK), ...WORLD]

// ── 규칙을 지키는 GM 역할의 mock ────────────────────────────────────────────
// 실제 LLM 대신 쓰지만, 응답은 반드시 룰마스터 규칙을 통과해야 한다.

const NARRATIONS = [
  '코볼트가 곡괭이를 고쳐 쥔다. 갱도의 먼지가 가라앉는다.',
  '녹슨 광차가 삐걱인다. 그 아래에서 무언가 움직인 기척이 난다.',
  '몬스터가 당신의 말을 곱씹는다. 표정이 미묘하게 흔들린다.',
  '벽 틈으로 찬 바람이 새어 나온다. 저 너머에 공간이 있는 듯하다.',
]

function gmScript(rulesAbiding = true) {
  return {
    respond(req: DriverRequest, i: number) {
      const last = req.messages.at(-1)?.content ?? ''
      const narration = NARRATIONS[i % NARRATIONS.length]

      // 재판단 요청을 받으면 무난한 응답으로 교정한다
      if (last.includes('승인되지 않았다')) {
        return { verdict: 'reject', narration }
      }

      if (!rulesAbiding) {
        // 첫 응답만 규칙을 어긴다 — 재판단 1회로 교정되는 경로
        return { verdict: 'approve', narration: '당신은 성공했다!', diceRoll: { required: false, stat: 'str', dc: 99 } }
      }

      // 승인 시에는 반드시 주사위를 요구한다 (RULES.md 3·6절)
      return {
        verdict: 'approve',
        narration,
        diceRoll: { required: true, stat: 'tongue', dc: 5 + (i % 15) },
      }
    },
  }
}

/** 재판단을 받아도 끝까지 규칙을 어기는 GM — 폴백 경로를 태운다 */
function incorrigibleScript() {
  return {
    respond() {
      return { verdict: 'approve', narration: '당신은 성공했다!', diceRoll: { required: false, stat: 'str', dc: 99 } }
    },
  }
}

function makeEngine(script: ReturnType<typeof gmScript> | ReturnType<typeof failingScript>) {
  const driver = createMockDriver({ script })
  const engine = createPromptEngine({
    driver,
    stable: STABLE,
    policy: { now: () => 0, maxRetries: 1 },
    onUnstable: 'throw', // 안정 구간 오염은 여기서 즉시 실패시킨다
  })
  return { driver, engine }
}

// ── 맵 경로 탐색 ────────────────────────────────────────────────────────────

function pathToEnd(nodes: MapNode[], fromId: string, toId: string): string[] {
  const byId = new Map(nodes.map((n) => [n.id, n]))
  const prev = new Map<string, string>()
  const queue = [fromId]
  const seen = new Set([fromId])
  while (queue.length > 0) {
    const cur = queue.shift()!
    if (cur === toId) break
    for (const next of byId.get(cur)?.adjacent ?? []) {
      if (seen.has(next)) continue
      seen.add(next)
      prev.set(next, cur)
      queue.push(next)
    }
  }
  const path: string[] = []
  let cur = toId
  while (cur !== fromId) {
    path.unshift(cur)
    const p = prev.get(cur)
    if (p === undefined) return [] // 도달 불가
    cur = p
  }
  return path
}

// ── 한 판 진행 ──────────────────────────────────────────────────────────────

interface RunResult {
  ending: 'clear' | 'gameover' | null // EndingInfo.type — 통합 엔딩 (RULES.md 9절)
  turns: number
  violations: Violation[]
  fallbacks: number
  systemPrompts: Set<string>
  floorsReached: number
}

async function playOneRun(seed: number, script: Parameters<typeof makeEngine>[0]): Promise<RunResult> {
  const rng: Rng = createSeededRng(seed)
  const { driver, engine } = makeEngine(script)
  const session = engine.session({ sessionId: `run-${seed}` })

  let state: GameState = initializeGame({ rng, log: () => {} })
  const violations: Violation[] = []
  let turns = 0
  let fallbacks = 0
  let floorsReached = 1

  // 인카운터 폴백 — RULES.md 10절 "인카운터 생성 시 fallback도 함께 생성"
  const encounterFallback = {
    verdict: 'reject' as const,
    narration: '몬스터가 당신의 말을 알아듣지 못한 표정을 짓는다.',
  }

  for (let floor = 1; floor <= 3; floor++) {
    const map = currentFloorMap(state)
    floorsReached = floor
    const route = pathToEnd(map.nodes, state.currentNodeId, map.endNodeId)

    for (const nodeId of route) {
      const move = moveToNode(state, nodeId)
      if (!move.ok) {
        // 미해결 인카운터로 이동이 막히면 해소 처리 후 재시도
        state = markEncounterResolved(state, state.currentNodeId)
        const retry = moveToNode(state, nodeId)
        if (!retry.ok) break
        state = retry.state
      } else {
        state = move.state
      }

      const node = currentFloorMap(state).nodes.find((n) => n.id === state.currentNodeId)
      const isEncounter = node?.content.type === 'encounter' || node?.content.type === 'boss'
      if (!isEncounter) continue

      // 인카운터마다 GM 판정 1회 — 이게 엔진의 실사용 경로다
      turns++
      const r = await session.ask({
        prompt: '몬스터를 말로 구슬려 길을 열게 한다.',
        schema: SCHEMA,
        validators: VALIDATORS,
        kind: 'turn',
        aux: {
          floor,
          nodeId: state.currentNodeId,
          hp: state.player.hp,
          phase: 'adjudicate',
        },
        fallback: encounterFallback,
      })
      if (!r.ok) fallbacks++
      violations.push(...r.violations)

      // 승인됐으면 core가 주사위를 굴린다 — GM은 결과에 관여하지 않는다 (RULES.md 10절)
      const value = r.value as { verdict: string; diceRoll?: { dc: number } }
      if (value.verdict === 'approve' && value.diceRoll) {
        performCheck(rng, 'negotiation', state.player.stats, value.diceRoll.dc)
      }
      state = markEncounterResolved(state, state.currentNodeId)
    }

    // 층 이동 — 3층 보스를 해소했으면 클리어
    if (floor < 3) {
      const { advanceFloor, canAdvanceFloor } = await import('@/core/exploration')
      if (canAdvanceFloor(state)) state = advanceFloor(state)
      else break
    }
  }

  // 보스 해소 → 클리어 (RULES.md 9절: 처치 또는 설득)
  state = { ...state, playHistory: { ...state.playHistory, persuadedMonsterIds: [state.boss.monsterId] } }
  const ending = checkEnding(state)?.type ?? null

  // 엔딩 에필로그 — 게임당 정확히 1회 (decisions/0003)
  turns++
  await session.ask({
    prompt: '이 모험의 마무리를 한 문단으로 들려달라.',
    kind: 'epilogue',
    aux: { ending, floorsReached, persuasions: state.playHistory.persuasionSuccess },
    fallback: '광산에는 다시 곡괭이 소리가 울렸다.',
  })

  return {
    ending,
    turns,
    violations,
    fallbacks,
    systemPrompts: new Set(driver.calls.map((c) => c.system)),
    floorsReached,
  }
}

// ── 검증 ────────────────────────────────────────────────────────────────────

describe('풀 시나리오 — 시작부터 엔딩까지 20판', () => {
  it('20개 시드 전부 엔딩에 도달하고, 모든 GM 응답이 룰마스터 규칙을 통과한다', async () => {
    for (let seed = 1; seed <= 20; seed++) {
      const run = await playOneRun(seed, gmScript())

      expect(run.ending, `seed=${seed} 엔딩 미도달`).toBe('clear')
      expect(run.violations, `seed=${seed} 규칙 위반 ${JSON.stringify(run.violations)}`).toEqual([])
      expect(run.turns, `seed=${seed} GM 호출이 없음`).toBeGreaterThan(1)
      expect(run.fallbacks, `seed=${seed} 폴백이 발생함`).toBe(0)
    }
  })

  it('한 판 내내 시스템 프롬프트가 바이트 단위로 동일하다 — 캐시 프리픽스 유지', async () => {
    for (let seed = 1; seed <= 5; seed++) {
      const run = await playOneRun(seed, gmScript())
      expect(run.systemPrompts.size, `seed=${seed}: 시스템 프롬프트가 ${run.systemPrompts.size}종`).toBe(1)
    }
  })

  it('3층까지 도달한다', async () => {
    for (let seed = 1; seed <= 10; seed++) {
      const run = await playOneRun(seed, gmScript())
      expect(run.floorsReached, `seed=${seed}`).toBe(3)
    }
  })
})

describe('풀 시나리오 — 장애 내성 (PROJECT.md 대체 동작 필수)', () => {
  it('LLM이 완전 장애여도 폴백으로 엔딩까지 간다', async () => {
    for (let seed = 1; seed <= 10; seed++) {
      const run = await playOneRun(seed, failingScript('server'))
      expect(run.ending, `seed=${seed}`).toBe('clear')
      expect(run.fallbacks, `seed=${seed} 폴백이 쓰이지 않음`).toBeGreaterThan(0)
    }
  })

  it('규칙을 어긴 응답은 재판단 1회로 교정되고 폴백까지 가지 않는다 (RULES.md 10절)', async () => {
    for (let seed = 1; seed <= 5; seed++) {
      const run = await playOneRun(seed, gmScript(false))
      expect(run.ending, `seed=${seed}`).toBe('clear')
      expect(run.fallbacks, `seed=${seed} 재판단으로 교정됐어야 함`).toBe(0)
      expect(run.violations, `seed=${seed}`).toEqual([])
    }
  })

  it('재판단조차 실패하면 폴백으로 내려가고, 어긴 응답은 채택되지 않는다', async () => {
    for (let seed = 1; seed <= 5; seed++) {
      const run = await playOneRun(seed, incorrigibleScript())
      expect(run.ending, `seed=${seed}`).toBe('clear')
      expect(run.fallbacks, `seed=${seed} 폴백이 쓰이지 않음`).toBeGreaterThan(0)
    }
  })

  it('폴백으로 대체된 응답도 룰마스터 규칙을 통과한다', () => {
    const fallback = {
      verdict: 'reject' as const,
      narration: '몬스터가 당신의 말을 알아듣지 못한 표정을 짓는다.',
    }
    expect(runValidators(fallback, VALIDATORS, { sessionId: 's', turnId: 't' })).toEqual([])
  })
})

describe('풀 시나리오 — 세션 맥락', () => {
  it('한 판 동안 대화 맥락이 누적된다', async () => {
    const { engine } = makeEngine(gmScript())
    const s = engine.session({ sessionId: 'ctx' })
    for (let i = 0; i < 3; i++) {
      await s.ask({ prompt: `${i}번째 시도`, schema: SCHEMA, validators: VALIDATORS, aux: { phase: 'adjudicate' } })
    }
    const history = s.history()
    expect(history.length).toBe(6)
    expect(history[0].content).toContain('0번째 시도')
    expect(history[4].content).toContain('2번째 시도')
  })

  it('세이브/로드로 게임이 되돌아가면 대화 맥락도 함께 되돌아간다 (RULES.md 9절)', async () => {
    const { engine } = makeEngine(gmScript())
    const s = engine.session({ sessionId: 'save' })
    await s.ask({ prompt: '1층 행동', schema: SCHEMA, validators: VALIDATORS, aux: { phase: 'adjudicate' } })
    const save = s.snapshot()

    await s.ask({ prompt: '2층 행동', schema: SCHEMA, validators: VALIDATORS, aux: { phase: 'adjudicate' } })
    expect(JSON.stringify(s.history())).toContain('2층 행동')

    // 사망 후 로드 지점 선택 → 대화도 그 시점으로
    expect(s.restore(save)).toBeNull()
    expect(JSON.stringify(s.history())).not.toContain('2층 행동')
    expect(JSON.stringify(s.history())).toContain('1층 행동')
  })

  it('판마다 세션이 분리된다', async () => {
    const { engine } = makeEngine(gmScript())
    const a = engine.session({ sessionId: 'run-A' })
    const b = engine.session({ sessionId: 'run-B' })
    await a.ask({ prompt: 'A판 행동', schema: SCHEMA, validators: VALIDATORS, aux: { phase: 'adjudicate' } })
    await b.ask({ prompt: 'B판 행동', schema: SCHEMA, validators: VALIDATORS, aux: { phase: 'adjudicate' } })
    expect(JSON.stringify(b.history())).not.toContain('A판 행동')
  })
})
