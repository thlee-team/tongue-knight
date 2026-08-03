import { describe, expect, it } from 'vitest'
import { FALLBACK_DC, FIXED_EPILOGUE, runEpilogue, runPersuasion, startNewGame, type WorldNarrative } from './session'
import { createMockGm } from './mockGm'
import type { GmClient, GMTurnRequest, GMTurnResponse } from './types'
import { createFreeActionState } from '@/core/freeAction'
import { isEncounterResolved } from '@/core/exploration'
import { initializeGame } from '@/core/initializeGame'
import { createSeededRng } from '@/core/rng'
import type { GameState } from '@/core/types'

function newGame(seed = 42): GameState {
  return initializeGame({ rng: createSeededRng(seed), log: () => {} })
}

/** 교섭 인카운터 노드에 서 있는 상태 + 대상 몬스터 id(전투 몬스터 차용) 구성 */
function negotiationFixture(): { state: GameState; monsterId: string } {
  for (let seed = 0; seed < 100; seed++) {
    const state = newGame(seed)
    for (const floor of state.map) {
      const node = floor.nodes.find((n) => n.content.type === 'encounter' && n.content.kind === 'negotiation')
      const monsterId = Object.keys(state.monsters).find((id) => id !== state.boss.monsterId)
      if (node && monsterId) {
        return { state: { ...state, currentFloor: floor.floor, currentNodeId: node.id }, monsterId }
      }
    }
  }
  throw new Error('교섭 인카운터가 있는 시드를 찾지 못함')
}

/** turnType별 응답을 지정하는 스텁 GM (지정 없는 턴은 mock GM 위임) */
function stubGm(overrides: Partial<Record<GMTurnRequest['turnType'], (req: GMTurnRequest) => GMTurnResponse>>): GmClient {
  const mock = createMockGm()
  return {
    generateWorld: (req) => mock.generateWorld(req),
    epilogue: (req) => mock.epilogue(req),
    turn: (req) => {
      const handler = overrides[req.turnType]
      if (handler) return Promise.resolve(handler(req))
      return mock.turn(req)
    },
  }
}

const APPROVE_DC1 = (req: GMTurnRequest): GMTurnResponse => ({
  turnId: req.turnId,
  verdict: 'approve',
  narration: '좋다, 해보아라.',
  diceRoll: { required: true, stat: 'tongue', dc: 1 }, // 무조건 통과 (GM의 권한 — RULES.md 2절)
})

describe('startNewGame', () => {
  it('페르소나가 반영되고 서사 데이터가 채워진다', async () => {
    const { state, narrative } = await startNewGame(createMockGm(), createSeededRng(42))
    expect(Object.values(state.monsters).every((m) => m.persona !== null)).toBe(true)
    expect(Object.keys(narrative.encounterDetails).length).toBeGreaterThan(0)
    expect(Object.keys(narrative.descriptionDetails).length).toBeGreaterThan(0)
    expect(Object.keys(narrative.clueTexts)).toHaveLength(state.clues.length)
  })

  it('generateWorld 실패 시 mock GM이 최종 안전망이 된다 (RULES.md 10절)', async () => {
    const broken: GmClient = {
      ...createMockGm(),
      generateWorld: () => Promise.reject(new Error('LLM down')),
    }
    const { state, narrative } = await startNewGame(broken, createSeededRng(42))
    expect(Object.values(state.monsters).every((m) => m.persona !== null)).toBe(true)
    expect(Object.keys(narrative.encounterDetails).length).toBeGreaterThan(0)
  })
})

describe('runPersuasion — 설득 사이클 (RULES.md 3·6·10절)', () => {
  it('approve + 주사위 성공: 이력 기록·인카운터 해소·설득 몬스터 기록·사용 1회 차감', async () => {
    const { state, monsterId } = negotiationFixture()
    const gm = stubGm({
      'free-action': APPROVE_DC1,
      negotiation: APPROVE_DC1,
    })
    const result = await runPersuasion({
      gm,
      rng: createSeededRng(1),
      state,
      narrative: null,
      freeAction: createFreeActionState(),
      turnType: 'negotiation',
      userInput: '통행세 대신 반짝이는 돌 이야기를 들려주겠다고 제안한다',
      turnId: 't1',
      monsterId,
    })
    expect(result.verdict).toBe('approve')
    expect(result.check!.dc).toBe(1)
    expect(result.success).toBe(true)
    expect(result.state.playHistory.persuasionSuccess).toBe(1)
    expect(result.state.playHistory.approvedActions).toHaveLength(1)
    expect(isEncounterResolved(result.state, state.currentNodeId)).toBe(true)
    expect(result.state.playHistory.persuadedMonsterIds).toContain(monsterId)
    expect(result.freeAction).toEqual({ phase: 'idle', usesLeft: 2, retriesLeft: null })
    expect(result.narrations.length).toBeGreaterThanOrEqual(2) // verdict + dice-result 서술
  })

  it('reject: 재시도 가능 상태로 전환되고 상태는 변하지 않는다', async () => {
    const { state, monsterId } = negotiationFixture()
    const gm = stubGm({
      negotiation: (req) => ({ turnId: req.turnId, verdict: 'reject', narration: '어림도 없다.' }),
    })
    const result = await runPersuasion({
      gm,
      rng: createSeededRng(1),
      state,
      narrative: null,
      freeAction: createFreeActionState(),
      turnType: 'negotiation',
      userInput: '그냥 지나가게 해달라고 정중히 부탁한다',
      turnId: 't1',
      monsterId,
    })
    expect(result.verdict).toBe('reject')
    expect(result.success).toBe(false)
    expect(result.freeAction.phase).toBe('rejected')
    expect(result.freeAction.retriesLeft).toBe(2)
    expect(result.state.playHistory.persuasionSuccess).toBe(0)
    expect(isEncounterResolved(result.state, state.currentNodeId)).toBe(false)
  })

  it('approve + 주사위 실패: 실패 이력만 기록, 인카운터 미해소', async () => {
    const { state, monsterId } = negotiationFixture()
    const gm = stubGm({
      negotiation: (req) => ({
        turnId: req.turnId,
        verdict: 'approve',
        narration: '해보아라.',
        diceRoll: { required: true, stat: 'tongue', dc: 30 }, // 말빨 10(수정치 0)으론 도달 불가
      }),
    })
    const result = await runPersuasion({
      gm,
      rng: createSeededRng(2),
      state,
      narrative: null,
      freeAction: createFreeActionState(),
      turnType: 'negotiation',
      userInput: '아무 근거 없이 최강의 전사라고 주장해본다',
      turnId: 't1',
      monsterId,
    })
    expect(result.verdict).toBe('approve')
    expect(result.success).toBe(false)
    expect(result.state.playHistory.persuasionFail).toBe(1)
    expect(isEncounterResolved(result.state, state.currentNodeId)).toBe(false)
    expect(result.freeAction.usesLeft).toBe(2) // approve는 사용 1회 소비
  })

  it('GM 실패 시 사전 생성 fallback → 없으면 하드코딩 DC (폴백 계층)', async () => {
    const { state, monsterId } = negotiationFixture()
    const throwing = stubGm({
      negotiation: () => {
        throw new Error('LLM down')
      },
    })
    // 사전 생성 fallback 있음 — 인카운터 디테일의 DC 사용
    const narrative: WorldNarrative = {
      encounterDetails: {
        [state.currentNodeId]: {
          intro: '...',
          fallback: { verdict: 'approve', narration: '준비된 응답.', diceRoll: { required: true, stat: 'tongue', dc: 7 } },
        },
      },
      descriptionDetails: {},
      clueTexts: {},
    }
    const withPrepared = await runPersuasion({
      gm: throwing,
      rng: createSeededRng(3),
      state,
      narrative,
      freeAction: createFreeActionState(),
      turnType: 'negotiation',
      userInput: '길을 비켜주면 좋은 일이 생길 거라고 말한다',
      turnId: 't1',
      monsterId,
    })
    expect(withPrepared.check!.dc).toBe(7)

    // 사전 생성 fallback 없음 — 하드코딩 최종 안전망
    const withoutPrepared = await runPersuasion({
      gm: throwing,
      rng: createSeededRng(3),
      state,
      narrative: null,
      freeAction: createFreeActionState(),
      turnType: 'negotiation',
      userInput: '길을 비켜주면 좋은 일이 생길 거라고 말한다',
      turnId: 't1',
      monsterId,
    })
    expect(withoutPrepared.check!.dc).toBe(FALLBACK_DC)
  })

  it('turnId 불일치 응답은 폐기하고 폴백으로 진행한다', async () => {
    const { state, monsterId } = negotiationFixture()
    const gm = stubGm({
      negotiation: () => ({ turnId: 'stale-turn', verdict: 'reject', narration: '지나간 턴의 응답' }),
    })
    const result = await runPersuasion({
      gm,
      rng: createSeededRng(4),
      state,
      narrative: null,
      freeAction: createFreeActionState(),
      turnType: 'negotiation',
      userInput: '오래된 지도를 보여주며 아는 척을 한다',
      turnId: 't1',
      monsterId,
    })
    // stale reject가 아니라 폴백(approve + FALLBACK_DC)이 적용됐어야 한다
    expect(result.verdict).toBe('approve')
    expect(result.check!.dc).toBe(FALLBACK_DC)
  })

  it('stateChanges ±5 위반 → 재판단 1회 반영, 재위반이면 미적용 (RULES.md 10절)', async () => {
    const { state, monsterId } = negotiationFixture()
    const base = {
      rng: createSeededRng(1),
      state,
      narrative: null,
      freeAction: createFreeActionState(),
      turnType: 'negotiation' as const,
      userInput: '아주 그럴듯한 조건을 제시한다',
      turnId: 't1',
      monsterId,
    }

    // 재판단이 유효값을 주는 경우 — 반영
    const rejudged = await runPersuasion({
      ...base,
      gm: stubGm({
        negotiation: APPROVE_DC1,
        'dice-result': (req) => ({ turnId: req.turnId, verdict: 'approve', narration: '됐다!', stateChanges: { hp: -10 } }),
        rejudge: (req) => ({ turnId: req.turnId, verdict: 'approve', narration: '정정한다.', stateChanges: { hp: -3 } }),
      }),
    })
    expect(rejudged.state.player.hp).toBe(state.player.hp - 3)

    // 재판단조차 위반 — 미적용 (reject 처리)
    const rejectedTwice = await runPersuasion({
      ...base,
      gm: stubGm({
        negotiation: APPROVE_DC1,
        'dice-result': (req) => ({ turnId: req.turnId, verdict: 'approve', narration: '됐다!', stateChanges: { hp: -10 } }),
        rejudge: (req) => ({ turnId: req.turnId, verdict: 'approve', narration: '고집한다.', stateChanges: { hp: -99 } }),
      }),
    })
    expect(rejectedTwice.state.player.hp).toBe(state.player.hp)
  })
})

describe('runEpilogue', () => {
  it('GM 실패 시 고정 문구 폴백 (PROJECT.md 엔딩 시점 생성)', async () => {
    const broken: GmClient = { ...createMockGm(), epilogue: () => Promise.reject(new Error('LLM down')) }
    const state = newGame()
    expect(await runEpilogue(broken, state, 'clear')).toBe(FIXED_EPILOGUE.clear)
    expect(await runEpilogue(broken, state, 'death')).toBe(FIXED_EPILOGUE.death)
  })
})
