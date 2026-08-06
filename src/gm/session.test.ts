import { describe, expect, it } from 'vitest'
import {
  FALLBACK_BOSS_DC,
  FALLBACK_DC,
  derivePersuasionTurn,
  rollPersuasionDice,
  runEpilogue,
  runPersuasion,
  startNewGame,
  submitPersuasion,
  type WorldNarrative,
} from './session'
import { FALLBACK_EPILOGUES, FALLBACK_EXPLORE_NARRATION, FALLBACK_PROLOGUE } from './fallbackContent'
import { createMockGm } from './mockGm'
import type { GmClient, GMOutcome, GMTurnRequest, GMTurnResponse } from './types'
import { createFreeActionState, remainingFreeActionUses } from '@/core/freeAction'
import { isEncounterResolved } from '@/core/exploration'
import { loadSave } from '@/core/snapshot'
import { initializeGame } from '@/core/initializeGame'
import { createSeededRng } from '@/core/rng'
import type { GameState } from '@/core/types'

function newGame(seed = 42): GameState {
  return initializeGame({ rng: createSeededRng(seed), log: () => {} })
}

/** 전투 인카운터 노드에 서 있는 상태 + 대상 몬스터 id — 인카운터 설득은 전투 중 설득이다
 * (교섭 인카운터 폐지 — khai 결정 2026-08-05) */
function encounterFixture(): { state: GameState; monsterId: string } {
  for (let seed = 0; seed < 100; seed++) {
    const state = newGame(seed)
    for (const floor of state.map) {
      const node = floor.nodes.find((n) => n.content.type === 'encounter' && n.content.kind === 'combat')
      if (node && node.content.type === 'encounter' && node.content.monsterId) {
        // 설득 상대는 배치 시점에 노드에 배정된 몬스터다 (contentPlacement)
        return { state: { ...state, currentFloor: floor.floor, currentNodeId: node.id }, monsterId: node.content.monsterId }
      }
    }
  }
  throw new Error('전투 인카운터가 있는 시드를 찾지 못함')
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

/**
 * DC 1 승인 + 갈래 번들 — 정산은 판정 응답의 outcomes에 실린다 (decisions/0013).
 * DC 1이라 성공 확정 — success 갈래가 적용 경로다
 */
const approveWithOutcomes =
  (success: GMOutcome, failure: GMOutcome = { narration: '빗나갔다.' }) =>
  (req: GMTurnRequest): GMTurnResponse => ({
    ...APPROVE_DC1(req),
    outcomes: { success, failure },
  })

describe('startNewGame', () => {
  it('페르소나가 반영되고 서사 데이터가 채워진다', async () => {
    const { state, narrative } = await startNewGame(createMockGm(), createSeededRng(42))
    expect(Object.values(state.monsters).every((m) => m.persona !== null)).toBe(true)
    expect(Object.keys(narrative.encounterDetails).length).toBeGreaterThan(0)
    // 프롤로그 — 당분간 하드코딩 (ali-0803d, khai 승인 2026-08-04)
    expect(narrative.prologue).toEqual(FALLBACK_PROLOGUE)
    expect(Object.keys(narrative.descriptionDetails).length).toBeGreaterThan(0)
    expect(Object.keys(narrative.clueTexts)).toHaveLength(state.clues.length)
  })

  it('페르소나는 세이브 슬롯에도 반영된다 — 처음부터/층 처음 로드 후에도 유지 (RULES.md 9절)', async () => {
    const { state } = await startNewGame(createMockGm(), createSeededRng(42))
    const fromStart = loadSave(state, 'game-start')
    expect(Object.values(fromStart.monsters).every((m) => m.persona !== null)).toBe(true)
    const fromFloor = loadSave(state, 'floor-start')
    expect(Object.values(fromFloor.monsters).every((m) => m.persona !== null)).toBe(true)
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
    const { state, monsterId } = encounterFixture()
    const gm = stubGm({
      'free-action': APPROVE_DC1,
      'combat-persuasion': APPROVE_DC1,
    })
    const result = await runPersuasion({
      gm,
      rng: createSeededRng(1),
      state,
      narrative: null,
      freeAction: createFreeActionState(),
      turnType: 'combat-persuasion',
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
    expect(result.state.freeActionUsed[state.currentNodeId]).toBe(1) // 소비가 상태에 영속 기록
    expect(result.narrations.length).toBeGreaterThanOrEqual(2) // verdict 서술 + 갈래 서술
  })

  it('reject: 재시도 가능 상태로 전환되고 상태는 변하지 않는다', async () => {
    const { state, monsterId } = encounterFixture()
    const gm = stubGm({
      'combat-persuasion': (req) => ({ turnId: req.turnId, verdict: 'reject', narration: '어림도 없다.' }),
    })
    const result = await runPersuasion({
      gm,
      rng: createSeededRng(1),
      state,
      narrative: null,
      freeAction: createFreeActionState(),
      turnType: 'combat-persuasion',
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
    const { state, monsterId } = encounterFixture()
    const gm = stubGm({
      'combat-persuasion': (req) => ({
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
      turnType: 'combat-persuasion',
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
    const { state, monsterId } = encounterFixture()
    const throwing = stubGm({
      'combat-persuasion': () => {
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
      ambientTexts: [],
      prologue: FALLBACK_PROLOGUE,
    }
    const withPrepared = await runPersuasion({
      gm: throwing,
      rng: createSeededRng(3),
      state,
      narrative,
      freeAction: createFreeActionState(),
      turnType: 'combat-persuasion',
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
      turnType: 'combat-persuasion',
      userInput: '길을 비켜주면 좋은 일이 생길 거라고 말한다',
      turnId: 't1',
      monsterId,
    })
    expect(withoutPrepared.check!.dc).toBe(FALLBACK_DC)
  })

  it('해소된 노드의 자유행동 폴백은 준비된 인카운터 폴백을 쓰지 않는다 (Codex 리뷰 PR #25)', async () => {
    const { state } = encounterFixture()
    const resolved = structuredClone(state)
    resolved.resolvedNodeIds.push(resolved.currentNodeId)
    const throwing = stubGm({
      'free-action': () => {
        throw new Error('LLM down')
      },
    })
    // 같은 노드 ID에 상대를 전제한 준비 폴백이 있어도 탐사 장면(해소된 노드)에서는 선택 금지
    const narrative: WorldNarrative = {
      encounterDetails: {
        [state.currentNodeId]: {
          intro: '...',
          fallback: { verdict: 'approve', narration: '상대가 코웃음 친다.', diceRoll: { required: true, stat: 'tongue', dc: 7 } },
        },
      },
      descriptionDetails: {},
      clueTexts: {},
      ambientTexts: [],
      prologue: FALLBACK_PROLOGUE,
    }
    const result = await runPersuasion({
      gm: throwing,
      rng: createSeededRng(3),
      state: resolved,
      narrative,
      freeAction: createFreeActionState(),
      turnType: 'free-action',
      userInput: '무너진 벽 틈을 살펴보며 쓸 만한 것을 찾는다',
      turnId: 't1',
    })
    expect(result.check!.dc).toBe(FALLBACK_DC) // 준비 폴백(DC 7)이 아니라 탐사 최종 안전망
    expect(result.narrations[0]).toBe(FALLBACK_EXPLORE_NARRATION) // 상대를 전제하지 않는 전용 서술
  })

  it('turnId 불일치 응답은 폐기하고 폴백으로 진행한다', async () => {
    const { state, monsterId } = encounterFixture()
    const gm = stubGm({
      'combat-persuasion': () => ({ turnId: 'stale-turn', verdict: 'reject', narration: '지나간 턴의 응답' }),
    })
    const result = await runPersuasion({
      gm,
      rng: createSeededRng(4),
      state,
      narrative: null,
      freeAction: createFreeActionState(),
      turnType: 'combat-persuasion',
      userInput: '오래된 지도를 보여주며 아는 척을 한다',
      turnId: 't1',
      monsterId,
    })
    // stale reject가 아니라 폴백(approve + FALLBACK_DC)이 적용됐어야 한다
    expect(result.verdict).toBe('approve')
    expect(result.check!.dc).toBe(FALLBACK_DC)
  })

  it('stateChanges ±5 위반 → 재판단 1회 반영, 재위반이면 미적용 (RULES.md 10절)', async () => {
    const { state, monsterId } = encounterFixture()
    const base = {
      rng: createSeededRng(1),
      state,
      narrative: null,
      freeAction: createFreeActionState(),
      turnType: 'combat-persuasion' as const,
      userInput: '아주 그럴듯한 조건을 제시한다',
      turnId: 't1',
      monsterId,
    }

    // 갈래 정산이 ±5를 위반 (hp -10) — 적용 시점 검증이 재판단으로 보낸다
    const violating = approveWithOutcomes({ narration: '됐다!', effects: [{ type: 'stats', changes: { hp: -10 } }] })

    // 재판단이 유효값을 주는 경우 — 반영, 정상 approve 흐름 유지.
    // 재판단 응답의 구 stateChanges는 어댑터 변환으로 같은 경로에 오른다 (전환기 호환)
    const rejudged = await runPersuasion({
      ...base,
      gm: stubGm({
        'combat-persuasion': violating,
        rejudge: (req) => ({ turnId: req.turnId, verdict: 'approve', narration: '정정한다.', stateChanges: { hp: -3 } }),
      }),
    })
    expect(rejudged.state.player.hp).toBe(state.player.hp - 3)
    expect(rejudged.verdict).toBe('approve')
    expect(rejudged.success).toBe(true)

    // 재판단조차 위반 — 최종 reject: 미적용 + 성공 기록·해소 취소 (RULES.md 10절)
    const rejectedTwice = await runPersuasion({
      ...base,
      gm: stubGm({
        'combat-persuasion': violating,
        rejudge: (req) => ({ turnId: req.turnId, verdict: 'approve', narration: '고집한다.', stateChanges: { hp: -99 } }),
      }),
    })
    expect(rejectedTwice.state.player.hp).toBe(state.player.hp)
    expect(rejectedTwice.verdict).toBe('reject')
    // 최초 GM verdict는 approve로 보존 — 첫 서술(승인 문구)의 연출 cue용 (Codex 리뷰 PR #22)
    expect(rejectedTwice.gmVerdict).toBe('approve')
    expect(rejectedTwice.success).toBe(false)
    expect(rejectedTwice.state.playHistory.persuasionSuccess).toBe(0)
    expect(rejectedTwice.state.playHistory.persuasionFail).toBe(1)
    expect(isEncounterResolved(rejectedTwice.state, state.currentNodeId)).toBe(false)
    expect(rejectedTwice.freeAction.usesLeft).toBe(2) // 사용은 소비됨
  })

  it('재판단에서 GM이 명시적으로 reject하면 정산이 유효해도 최종 거절이다', async () => {
    const { state, monsterId } = encounterFixture()
    const result = await runPersuasion({
      gm: stubGm({
        'combat-persuasion': approveWithOutcomes({ narration: '됐다!', effects: [{ type: 'stats', changes: { hp: -10 } }] }),
        rejudge: (req) => ({ turnId: req.turnId, verdict: 'reject', narration: '다시 보니 무리다.', stateChanges: { hp: -3 } }),
      }),
      rng: createSeededRng(1),
      state,
      narrative: null,
      freeAction: createFreeActionState(),
      turnType: 'combat-persuasion',
      userInput: '아주 그럴듯한 조건을 제시한다',
      turnId: 't1',
      monsterId,
    })
    expect(result.state.player.hp).toBe(state.player.hp) // 유효 범위여도 미적용
    expect(result.verdict).toBe('reject')
    expect(result.success).toBe(false)
    expect(isEncounterResolved(result.state, state.currentNodeId)).toBe(false)
  })

  it('재판단에서 변화를 철회(approve + 정산 없음)하면 변화 없이 승인이 유지된다', async () => {
    const { state, monsterId } = encounterFixture()
    const result = await runPersuasion({
      gm: stubGm({
        'combat-persuasion': approveWithOutcomes({ narration: '됐다!', effects: [{ type: 'stats', changes: { hp: -10 } }] }),
        rejudge: (req) => ({ turnId: req.turnId, verdict: 'approve', narration: '피해는 없던 것으로 하자.' }),
      }),
      rng: createSeededRng(1),
      state,
      narrative: null,
      freeAction: createFreeActionState(),
      turnType: 'combat-persuasion',
      userInput: '아주 그럴듯한 조건을 제시한다',
      turnId: 't1',
      monsterId,
    })
    expect(result.state.player.hp).toBe(state.player.hp) // 변화 철회
    expect(result.verdict).toBe('approve') // 승인 유지 (DC 1 — 주사위 성공)
    expect(result.success).toBe(true)
    expect(isEncounterResolved(result.state, state.currentNodeId)).toBe(true)
  })

  it('재판단 응답의 turnId 불일치는 폐기하고 최종 reject 처리한다', async () => {
    const { state, monsterId } = encounterFixture()
    const result = await runPersuasion({
      gm: stubGm({
        'combat-persuasion': approveWithOutcomes({ narration: '됐다!', effects: [{ type: 'stats', changes: { hp: -10 } }] }),
        rejudge: () => ({ turnId: 'stale-rejudge', verdict: 'approve', narration: '늦은 응답', stateChanges: { hp: -3 } }),
      }),
      rng: createSeededRng(1),
      state,
      narrative: null,
      freeAction: createFreeActionState(),
      turnType: 'combat-persuasion',
      userInput: '아주 그럴듯한 조건을 제시한다',
      turnId: 't1',
      monsterId,
    })
    expect(result.state.player.hp).toBe(state.player.hp) // 늦은 응답의 stateChanges 미반영
    expect(result.verdict).toBe('reject')
    expect(result.success).toBe(false)
  })

  it('판정 스탯은 GM 제안과 무관하게 말빨로 고정된다 (RULES.md 2·6절)', async () => {
    const { state, monsterId } = encounterFixture()
    const tuned = structuredClone(state)
    tuned.player.stats.tongue = 20 // 수정치 +5
    tuned.player.stats.luck = 1 // 수정치 -5 — GM이 luck을 시켜도 쓰이면 안 된다
    const result = await runPersuasion({
      gm: stubGm({
        'combat-persuasion': (req) => ({
          turnId: req.turnId,
          verdict: 'approve',
          narration: '운에 맡겨보아라.',
          diceRoll: { required: true, stat: 'luck', dc: 10 },
        }),
      }),
      rng: createSeededRng(5),
      state: tuned,
      narrative: null,
      freeAction: createFreeActionState(),
      turnType: 'combat-persuasion',
      userInput: '상대의 약점을 짚으며 조건을 제시한다',
      turnId: 't1',
      monsterId,
    })
    expect(result.check!.kind).toBe('negotiation')
    expect(result.check!.modifier).toBe(5) // 말빨 20 기준 — luck(-5)이 아니다
  })
})

describe('GM 턴 요청의 노드 유형 — pending 후속 인카운터 우선', () => {
  it('묘사 후속 전투 대기 중에는 node.kind가 combat으로 전달된다', async () => {
    const state = structuredClone(newGame())
    state.pendingFollowUpEncounter = { kind: 'combat', nodeId: state.currentNodeId, monsterId: 'm-x' }
    let capturedKind: string | null = null
    await runPersuasion({
      gm: stubGm({
        'free-action': (req) => {
          capturedKind = req.node.kind
          return { turnId: req.turnId, verdict: 'reject', narration: '어림없다.' }
        },
      }),
      rng: createSeededRng(1),
      state,
      narrative: null,
      freeAction: createFreeActionState(),
      turnType: 'free-action',
      userInput: '길을 열어주면 좋은 정보를 주겠다고 제안한다',
      turnId: 't1',
      monsterId: 'm-x',
    })
    expect(capturedKind).toBe('combat') // 노드 유형(description)이 아니라 pending 우선
  })
})

describe('자유행동과 활성 함정·보스 컨텍스트', () => {
  /** 함정 인카운터 노드에 서 있는 상태 */
  function trapFixture(): GameState {
    for (let seed = 0; seed < 100; seed++) {
      const state = newGame(seed)
      for (const floor of state.map) {
        const node = floor.nodes.find((n) => n.content.type === 'encounter' && n.content.kind === 'trap')
        if (node) return { ...state, currentFloor: floor.floor, currentNodeId: node.id }
      }
    }
    throw new Error('함정 인카운터 시드를 찾지 못함')
  }

  it('활성 함정에서 자유행동 성공 시 함정이 해소된다 (RULES.md 3절 — 결과 적용)', async () => {
    const state = trapFixture()
    const result = await runPersuasion({
      gm: stubGm({ 'free-action': APPROVE_DC1 }),
      rng: createSeededRng(1),
      state,
      narrative: null,
      freeAction: createFreeActionState(),
      turnType: 'free-action',
      userInput: '벽을 짚고 함정 위를 훌쩍 뛰어넘는다',
      turnId: 't1',
    })
    expect(result.success).toBe(true)
    expect(isEncounterResolved(result.state, state.currentNodeId)).toBe(true) // 함정 우회 성공 — 해소
  })

  it('활성 함정이 없는 자유행동 성공은 현재 노드를 해소하지 않는다', async () => {
    const state = newGame() // 시작 노드 — 해소할 인카운터 없음
    const result = await runPersuasion({
      gm: stubGm({ 'free-action': APPROVE_DC1 }),
      rng: createSeededRng(1),
      state,
      narrative: null,
      freeAction: createFreeActionState(),
      turnType: 'free-action',
      userInput: '천장을 살펴보며 광맥의 흔적을 찾는다',
      turnId: 't1',
    })
    expect(result.success).toBe(true)
    expect(result.state.resolvedNodeIds).not.toContain(state.currentNodeId)
  })

  it('보스 설득의 하드코딩 폴백은 DC 18을 유지한다 (장애 판에서 난이도 급락 방지)', async () => {
    const base = newGame()
    const atBoss: GameState = { ...base, currentFloor: 3, currentNodeId: base.map[2].endNodeId }
    const throwing = stubGm({
      'combat-persuasion': () => {
        throw new Error('LLM down')
      },
    })
    const result = await runPersuasion({
      gm: throwing,
      rng: createSeededRng(2),
      state: atBoss,
      narrative: null,
      freeAction: createFreeActionState(),
      turnType: 'combat-persuasion',
      userInput: '부하들의 불평을 들려주며 흔든다',
      turnId: 't1',
      monsterId: atBoss.boss.monsterId,
    })
    expect(result.check!.dc).toBe(FALLBACK_BOSS_DC)
  })
})

describe('derivePersuasionTurn — 턴 유형 판정 (pending 우선)', () => {
  it('후속 인카운터 대기 중에는 pending 대상이 동봉된 free-action이다 (교섭 인카운터 폐지)', () => {
    const state = structuredClone(newGame())
    state.pendingFollowUpEncounter = { kind: 'combat', nodeId: state.currentNodeId, monsterId: 'm-x' }
    expect(derivePersuasionTurn(state, null)).toEqual({ turnType: 'free-action', monsterId: 'm-x' })
  })

  it('전투 중이면 combat-persuasion이 최우선이다', () => {
    const state = structuredClone(newGame())
    state.pendingFollowUpEncounter = { kind: 'combat', nodeId: state.currentNodeId, monsterId: 'm-x' }
    expect(derivePersuasionTurn(state, 'm-y')).toEqual({ turnType: 'combat-persuasion', monsterId: 'm-y' })
  })

  it('전투 세션 밖은 보스 노드 포함 전부 free-action — 인카운터 설득은 세션의 combat-persuasion 몫 (decisions/0015)', () => {
    const { state, monsterId } = encounterFixture()
    void monsterId
    expect(derivePersuasionTurn(state, null).turnType).toBe('free-action')

    // 보스도 예외 없음 — 미해소 보스 노드에 서면 항상 전투가 발동해 있어 세션 밖 분기가 없다
    const atBoss = structuredClone(state)
    atBoss.currentFloor = 3
    atBoss.currentNodeId = atBoss.map[2].endNodeId
    expect(derivePersuasionTurn(atBoss, null)).toEqual({ turnType: 'free-action' })
    expect(derivePersuasionTurn(atBoss, atBoss.boss.monsterId)).toEqual({
      turnType: 'combat-persuasion',
      monsterId: atBoss.boss.monsterId,
    })

    const atStart = structuredClone(state)
    atStart.currentNodeId = atStart.map[atStart.currentFloor - 1].startNodeId
    expect(derivePersuasionTurn(atStart, null).turnType).toBe('free-action')
  })

  it('해소된 교섭·보스 노드는 free-action이다 — 떠난 상대와 교섭 재유도 금지 (RULES.md 3절 가능 시점)', () => {
    const { state } = encounterFixture()
    const resolved = structuredClone(state)
    resolved.resolvedNodeIds.push(resolved.currentNodeId)
    expect(derivePersuasionTurn(resolved, null)).toEqual({ turnType: 'free-action' }) // monsterId 없음

    const atBoss = structuredClone(state)
    atBoss.currentFloor = 3
    atBoss.currentNodeId = atBoss.map[2].endNodeId
    atBoss.resolvedNodeIds.push(atBoss.currentNodeId)
    expect(derivePersuasionTurn(atBoss, null)).toEqual({ turnType: 'free-action' })
  })
})

describe('submitPersuasion / rollPersuasionDice — 주사위 대기 분리 (RULES.md 3절)', () => {
  it('approve는 사용을 즉시 차감하고 굴림 대기로 멈춘다 — 굴림은 별도 호출로 완결', async () => {
    const { state, monsterId } = encounterFixture()
    const submitted = await submitPersuasion({
      gm: stubGm({ 'combat-persuasion': APPROVE_DC1 }),
      rng: createSeededRng(1),
      state,
      narrative: null,
      freeAction: createFreeActionState(),
      turnType: 'combat-persuasion',
      userInput: '지나가게 해주면 좋은 소문을 내주겠다',
      turnId: 't1',
      monsterId,
    })
    expect(submitted.verdict).toBe('approve')
    expect(submitted.freeAction).toMatchObject({ phase: 'awaiting-dice', usesLeft: 2 }) // 승인 시점 차감
    expect(remainingFreeActionUses(submitted.state)).toBe(2) // 소비 이력도 승인 시점에 영속
    expect(submitted.pendingRoll).toMatchObject({ dc: 1, turnType: 'combat-persuasion', monsterId })
    expect(isEncounterResolved(submitted.state, state.currentNodeId)).toBe(false) // 굴리기 전 — 미해소

    const rolled = await rollPersuasionDice({
      gm: stubGm({}),
      rng: createSeededRng(1),
      state: submitted.state,
      narrative: null,
      freeAction: submitted.freeAction,
      pendingRoll: submitted.pendingRoll!,
      turnId: 't2',
    })
    expect(rolled.check.dc).toBe(1)
    expect(rolled.success).toBe(true)
    expect(rolled.freeAction).toEqual({ phase: 'idle', usesLeft: 2, retriesLeft: null }) // 추가 차감 없음
    expect(remainingFreeActionUses(rolled.state)).toBe(2)
    expect(isEncounterResolved(rolled.state, state.currentNodeId)).toBe(true)
    expect(rolled.state.playHistory.persuadedMonsterIds).toContain(monsterId)
  })

  it('reject는 차감 없이 재시도 가능 상태로 — pendingRoll 없음', async () => {
    const { state, monsterId } = encounterFixture()
    const submitted = await submitPersuasion({
      gm: stubGm({ 'combat-persuasion': (req) => ({ turnId: req.turnId, verdict: 'reject', narration: '어림도 없다.' }) }),
      rng: createSeededRng(1),
      state,
      narrative: null,
      freeAction: createFreeActionState(),
      turnType: 'combat-persuasion',
      userInput: '허무맹랑한 제안',
      turnId: 't1',
      monsterId,
    })
    expect(submitted.verdict).toBe('reject')
    expect(submitted.pendingRoll).toBeUndefined()
    expect(submitted.freeAction).toMatchObject({ phase: 'rejected', usesLeft: 3 }) // 아직 미차감
    expect(remainingFreeActionUses(submitted.state)).toBe(3)
  })

  it('굴림은 GM을 호출하지 않는다 — 판정 응답 번들에서 core가 갈래를 고른다 (decisions/0013)', async () => {
    const { state, monsterId } = encounterFixture()
    let turnCalls = 0
    const bundle = approveWithOutcomes({ narration: '문이 스르르 열린다.' })
    const countingGm: GmClient = {
      ...createMockGm(),
      turn: (req) => {
        turnCalls++
        return Promise.resolve(bundle(req))
      },
    }
    const submitted = await submitPersuasion({
      gm: countingGm,
      rng: createSeededRng(1),
      state,
      narrative: null,
      freeAction: createFreeActionState(),
      turnType: 'combat-persuasion',
      userInput: '지나가게 해주면 좋은 소문을 내주겠다',
      turnId: 't1',
      monsterId,
    })
    expect(turnCalls).toBe(1) // 판정 1회
    expect(submitted.pendingRoll?.turnId).toBe('t1') // 판정 턴 식별자가 대기 정보에 실린다
    expect(submitted.pendingRoll?.outcomes.success.narration).toBe('문이 스르르 열린다.')

    const rolled = await rollPersuasionDice({
      gm: countingGm,
      rng: createSeededRng(1),
      state: submitted.state,
      narrative: null,
      freeAction: submitted.freeAction,
      pendingRoll: submitted.pendingRoll!,
      turnId: 't2',
    })
    expect(turnCalls).toBe(1) // 굴림 단계 추가 호출 0 — 갈래 선택은 core 몫
    expect(rolled.success).toBe(true) // DC 1
    expect(rolled.narrations).toContain('문이 스르르 열린다.') // 성공 갈래 서술 채택
  })

  it('awaiting-dice 상태가 아니면 rollPersuasionDice는 던진다', async () => {
    const { state, monsterId } = encounterFixture()
    await expect(
      rollPersuasionDice({
        gm: createMockGm(),
        rng: createSeededRng(1),
        state,
        narrative: null,
        freeAction: createFreeActionState(), // idle
        pendingRoll: {
          dc: 10,
          turnId: 't1',
          turnType: 'combat-persuasion',
          monsterId,
          userInput: 'x',
          outcomes: { success: { narration: 's' }, failure: { narration: 'f' } },
        },
        turnId: 't1',
      }),
    ).rejects.toThrow()
  })
})

describe('runEpilogue', () => {
  it('GM 실패 시 범용 폴백 변형 중 하나를 출력한다 (엔딩별 풀)', async () => {
    const broken: GmClient = { ...createMockGm(), epilogue: () => Promise.reject(new Error('LLM down')) }
    const state = newGame()
    expect(FALLBACK_EPILOGUES.clear).toContain(await runEpilogue(broken, state, { type: 'clear', cause: 'boss-persuaded' }))
    expect(FALLBACK_EPILOGUES.gameover).toContain(await runEpilogue(broken, state, { type: 'gameover', cause: 'player-death' }))
  })

  it('폴백 선택은 플레이 이력에 따라 다른 변형이 나오고, 같은 이력이면 결정적이다', async () => {
    const broken: GmClient = { ...createMockGm(), epilogue: () => Promise.reject(new Error('LLM down')) }
    const picks = new Set<string>()
    for (let n = 0; n < 20; n++) {
      const state = newGame()
      state.playHistory.persuasionSuccess = n // 이력이 다르면 변형이 갈릴 수 있다
      picks.add(await runEpilogue(broken, state, { type: 'clear', cause: 'boss-persuaded' }))
    }
    expect(picks.size).toBeGreaterThan(1) // 항상 같은 문구만 나오면 다양성이 없다
    for (const pick of picks) expect(FALLBACK_EPILOGUES.clear).toContain(pick)
    // 같은 이력 → 같은 문구 (결정적 — 게임 RNG 미소비, 재현 가능)
    const same = newGame()
    expect(await runEpilogue(broken, same, { type: 'gameover', cause: 'player-death' })).toBe(await runEpilogue(broken, same, { type: 'gameover', cause: 'player-death' }))
  })
})

describe('GM 호출 타임아웃 — pending인 채 매달리면 폴백으로 (영구 busy 방지)', () => {
  const NEVER = () => new Promise<never>(() => {}) // 영원히 pending

  it('generateWorld가 매달리면 mock GM 최종 안전망으로 시작한다', async () => {
    const hanging: GmClient = { ...createMockGm(), generateWorld: NEVER }
    const { state, narrative } = await startNewGame(hanging, createSeededRng(42), undefined, 20)
    expect(Object.values(state.monsters).every((m) => m.persona !== null)).toBe(true)
    expect(Object.keys(narrative.encounterDetails).length).toBeGreaterThan(0)
  })

  it('turn이 매달리면 폴백 응답으로 설득 사이클이 완결된다', async () => {
    const { state, monsterId } = encounterFixture()
    const hanging: GmClient = { ...createMockGm(), turn: NEVER }
    const result = await runPersuasion({
      gm: hanging,
      rng: createSeededRng(3),
      state,
      narrative: null,
      freeAction: createFreeActionState(),
      turnType: 'combat-persuasion',
      userInput: '길을 비켜주면 좋은 일이 생길 거라고 말한다',
      turnId: 't1',
      monsterId,
      timeoutMs: 20,
    })
    expect(result.verdict).toBe('approve') // 하드코딩 폴백 (verdict는 주사위로 결정)
    expect(result.check!.dc).toBe(FALLBACK_DC)
  })

  it('epilogue가 매달리면 범용 폴백으로 넘어간다', async () => {
    const hanging: GmClient = { ...createMockGm(), epilogue: NEVER }
    expect(FALLBACK_EPILOGUES.clear).toContain(await runEpilogue(hanging, newGame(), { type: 'clear', cause: 'boss-persuaded' }, undefined, 20))
  })
})

describe('GM effects 채널 (RULES.md 10절, decisions/0010)', () => {
  it('판정 요청에 effects 대상 후보(candidates)가 동봉된다', async () => {
    const state = newGame()
    let seen: GMTurnRequest | null = null
    const gm = stubGm({
      'free-action': (req) => {
        seen = req
        return APPROVE_DC1(req)
      },
    })
    await runPersuasion({
      gm, rng: createSeededRng(1), state, narrative: null,
      freeAction: createFreeActionState(), turnType: 'free-action',
      userInput: '주변을 크게 소리치며 살펴본다', turnId: 't1',
    })
    expect(seen!.candidates).toBeDefined()
    const totalNodes = state.map.flatMap((f) => f.nodes).length
    expect(seen!.candidates!.nodes).toHaveLength(totalNodes)
    // 장면 조작(약화·기절) 대상 후보 — 보스·현재 조우 상대 포함 (소환은 목록 무관 — GM 창조)
    expect(seen!.candidates!.monsters).toContain(state.boss.monsterId)
  })

  it('판정 요청에 발견·해소 노드 목록이 동봉된다 — 지도 열람 범위의 기준선 (decisions/0024)', async () => {
    const state = newGame()
    // 한 곳을 해소한 판 — 끝난 인카운터를 GM이 아직 있는 것처럼 쓰지 않게 하는 통로다
    state.resolvedNodeIds = [state.map[0].nodes[1].id]
    let seen: GMTurnRequest | null = null
    const gm = stubGm({
      'free-action': (req) => {
        seen = req
        return APPROVE_DC1(req)
      },
    })
    await runPersuasion({
      gm, rng: createSeededRng(1), state, narrative: null,
      freeAction: createFreeActionState(), turnType: 'free-action',
      userInput: '주위를 살핀다', turnId: 't1',
    })
    // 시작 노드는 언제나 발견 상태다 (initializeGame) — 목록이 비면 규율의 기준선이 사라진다
    expect(seen!.discoveredNodeIds).toEqual(state.discoveredNodeIds)
    expect(seen!.discoveredNodeIds.length).toBeGreaterThan(0)
    expect(seen!.resolvedNodeIds).toEqual(state.resolvedNodeIds)
  })

  it('기록된 flags·노트가 다음 판정 요청에 동봉된다 — 기억 읽기 통로 (decisions/0013 후속)', async () => {
    const state = newGame()
    // GM이 앞선 턴에 effects(flags·note)로 새겨 둔 상태를 재현
    state.flags = { koboldWarned: true }
    state.notes = ['코볼트에게 경고를 남겼다']
    let seen: GMTurnRequest | null = null
    const gm = stubGm({
      'free-action': (req) => {
        seen = req
        return APPROVE_DC1(req)
      },
    })
    await runPersuasion({
      gm, rng: createSeededRng(1), state, narrative: null,
      freeAction: createFreeActionState(), turnType: 'free-action',
      userInput: '지난번에 경고했던 것을 다시 짚는다', turnId: 't1',
    })
    expect(seen!.flags).toEqual({ koboldWarned: true })
    expect(seen!.notes).toContain('코볼트에게 경고를 남겼다')
  })

  it('빈 flags·노트는 요청에서 생략된다 (토큰 절약)', async () => {
    const state = newGame()
    let seen: GMTurnRequest | null = null
    const gm = stubGm({
      'free-action': (req) => {
        seen = req
        return APPROVE_DC1(req)
      },
    })
    await runPersuasion({
      gm, rng: createSeededRng(1), state, narrative: null,
      freeAction: createFreeActionState(), turnType: 'free-action',
      userInput: '주변을 크게 소리치며 살펴본다', turnId: 't1',
    })
    expect(seen!.flags).toBeUndefined()
    expect(seen!.notes).toBeUndefined()
  })

  it('teleport effect가 적용된다 — 위치·층·발견이 진입 시맨틱으로 갱신', async () => {
    const state = newGame()
    const target = state.map[1].startNodeId // 2층 시작 노드 — 인카운터 없음 (발동 없음)
    const gm = stubGm({
      'free-action': approveWithOutcomes({
        narration: '공간이 접힌다.',
        effects: [{ type: 'teleport', nodeId: target }],
      }),
    })
    const result = await runPersuasion({
      gm, rng: createSeededRng(1), state, narrative: null,
      freeAction: createFreeActionState(), turnType: 'free-action',
      userInput: '벽의 균열에 대고 이동 주문을 왼다', turnId: 't1',
    })
    expect(result.success).toBe(true)
    expect(result.state.currentNodeId).toBe(target)
    expect(result.state.currentFloor).toBe(2)
    expect(result.state.discoveredNodeIds).toContain(target)
    expect(result.triggered).toBeNull()
  })

  it('spawn-encounter effect — GM 창조 페르소나로 신규 몬스터가 등록되고 전투가 발동한다', async () => {
    const state = newGame()
    const persona = {
      name: '뼈다귀 스켈레톤 덜그럭',
      role: '파묻힌 광부의 유해',
      personality: '잠을 깨우면 몹시 언짢아한다',
      want: '도로 흙 속에서 자는 것',
      weakness: '자장가 비슷한 소리에 약하다',
      habit: '턱뼈를 딱딱 부딪친다',
      flaw: '자기 갈비뼈 개수를 세다 만다',
      traits: { aggression: 6, caution: 2, whimsy: 6 },
    }
    const gm = stubGm({
      'free-action': approveWithOutcomes({
        narration: '땅속에서 뼈 소리가 난다.',
        effects: [{ type: 'spawn-encounter', persona, intro: '흙더미가 들썩이더니 뼈다귀 손이 불쑥 튀어나온다.' }],
      }),
    })
    const result = await runPersuasion({
      gm, rng: createSeededRng(1), state, narrative: null,
      freeAction: createFreeActionState(), turnType: 'free-action',
      userInput: '괜히 땅을 한번 파본다', turnId: 't1',
    })
    const monsterId = result.triggered!.monsterId!
    expect(state.monsters[monsterId]).toBeUndefined() // 초기화 개체 재사용 아님 (khai 결정)
    expect(result.state.monsters[monsterId].persona).toEqual(persona)
    // spawned 표식 + GM 돌입 서술 — 노드 준비 인트로를 재사용하지 않는 독립 인카운터
    expect(result.triggered).toEqual({
      kind: 'combat',
      nodeId: state.currentNodeId,
      monsterId,
      spawned: { id: monsterId, intro: '흙더미가 들썩이더니 뼈다귀 손이 불쑥 튀어나온다.' },
    })
    expect(result.state.pendingFollowUpEncounter).toEqual(result.triggered)
  })

  it('ending effect — GM 강제 엔딩이 결과 ending으로 반환된다 (decisions/0011)', async () => {
    const state = newGame()
    const gm = stubGm({
      'free-action': approveWithOutcomes({
        narration: '당신은 광산을 등졌다.',
        effects: [{ type: 'ending', ending: { type: 'gameover', cause: '겁에 질려 광산을 떠났다' } }],
      }),
    })
    const result = await runPersuasion({
      gm, rng: createSeededRng(1), state, narrative: null,
      freeAction: createFreeActionState(), turnType: 'free-action',
      userInput: '너무 무서워서 도망가고 싶다고 빈다', turnId: 't1',
    })
    expect(result.ending).toEqual({ type: 'gameover', cause: '겁에 질려 광산을 떠났다' })
  })

  it('한도 위반 effects는 재판단으로 가고, 철회(정산 없음)면 승인은 유지된다', async () => {
    const state = newGame()
    let rejudged = false
    const gm = stubGm({
      'free-action': approveWithOutcomes({
        narration: '강한 힘이 몰아친다.',
        effects: [{ type: 'stats', changes: { hp: -9 } }], // ±5 위반
      }),
      rejudge: (req) => {
        rejudged = true
        expect(req.turnType === 'rejudge' && req.rejudge.reason).toContain('hp=-9')
        return { turnId: req.turnId, verdict: 'approve', narration: '아니, 그 정도는 아니었다.' }
      },
    })
    const result = await runPersuasion({
      gm, rng: createSeededRng(1), state, narrative: null,
      freeAction: createFreeActionState(), turnType: 'free-action',
      userInput: '천장을 곡괭이로 힘껏 두드린다', turnId: 't1',
    })
    expect(rejudged).toBe(true)
    expect(result.verdict).toBe('approve')
    expect(result.state.player.hp).toBe(state.player.hp) // 위반 정산 미적용
  })

  it('빈 갈래 effects = 정산 없음, 판정 응답의 최상위 정산은 읽히지 않는다 (verdict 시점 정산 금지)', async () => {
    const state = newGame()
    const gm = stubGm({
      'free-action': (req) => ({
        ...APPROVE_DC1(req),
        outcomes: { success: { narration: '아무 일도 없었다.', effects: [] }, failure: { narration: '빗나갔다.' } },
        // 판정 응답의 최상위 정산은 갈래 확정 전이므로 무시되어야 한다 (RULES.md 10절)
        effects: [{ type: 'stats', changes: { hp: -3 } }],
        stateChanges: { hp: -3 },
      }),
    })
    const result = await runPersuasion({
      gm, rng: createSeededRng(1), state, narrative: null,
      freeAction: createFreeActionState(), turnType: 'free-action',
      userInput: '벽을 괜히 한번 두드려 본다', turnId: 't1',
    })
    expect(result.state.player.hp).toBe(state.player.hp)
  })

  it('갈래 effects가 배열이 아니면 예외 없이 재판단으로 반려된다 — busy 잠김 방지 (Codex 리뷰 PR #30)', async () => {
    const state = newGame()
    let rejudged = false
    const gm = stubGm({
      'free-action': approveWithOutcomes({
        narration: '무언가 이상하다.',
        effects: { length: 1 } as unknown as never, // 배열 아님 — 잘못된 LLM/중계 응답
      }),
      rejudge: (req) => {
        rejudged = true
        return { turnId: req.turnId, verdict: 'approve', narration: '없던 일로 하자.' }
      },
    })
    const result = await runPersuasion({
      gm, rng: createSeededRng(1), state, narrative: null,
      freeAction: createFreeActionState(), turnType: 'free-action',
      userInput: '천장의 균열을 유심히 살펴본다', turnId: 't1',
    })
    expect(rejudged).toBe(true)
    expect(result.verdict).toBe('approve')
    expect(result.state.player.hp).toBe(state.player.hp)
  })

  it('갈래 effects: null은 "없음"으로 취급된다 — 예외 없이 서술만 진행 (관대한 파싱)', async () => {
    const state = newGame()
    const gm = stubGm({
      'free-action': approveWithOutcomes({
        narration: '돌부리에 긁힐 뻔했지만 무사하다.',
        effects: null as unknown as never,
      }),
    })
    const result = await runPersuasion({
      gm, rng: createSeededRng(1), state, narrative: null,
      freeAction: createFreeActionState(), turnType: 'free-action',
      userInput: '어두운 갱도 안쪽으로 발을 내딛는다', turnId: 't1',
    })
    expect(result.verdict).toBe('approve')
    expect(result.state.player.hp).toBe(state.player.hp)
  })

  it('설득 성공과 resolve-encounter가 함께 와도 노드의 원래 조우는 보존된다 (셀프리뷰)', async () => {
    // 미해소 교섭 노드 위에서 소환된 전투 중 설득 성공 — GM이 "물러난다" 서술과 함께
    // resolve-encounter를 동봉하는 그럴듯한 응답
    const { state: negoState, monsterId: negoMonster } = encounterFixture()
    const spawned = structuredClone(negoState)
    const summonId = 'm-gm-test'
    spawned.monsters[summonId] = { ...structuredClone(spawned.monsters[negoMonster]), id: summonId }
    spawned.pendingFollowUpEncounter = {
      kind: 'combat',
      nodeId: spawned.currentNodeId,
      monsterId: summonId,
      spawned: { id: summonId, intro: '흙이 들썩인다.' },
    }
    const result = await rollPersuasionDice({
      gm: stubGm({}), rng: createSeededRng(1), state: spawned, narrative: null,
      freeAction: { phase: 'awaiting-dice', usesLeft: 2, retriesLeft: null },
      pendingRoll: {
        dc: 1, turnId: 't9', turnType: 'combat-persuasion', monsterId: summonId, userInput: '항복을 받아낸다',
        outcomes: {
          success: { narration: '소환수가 물러난다.', effects: [{ type: 'resolve-encounter' }] },
          failure: { narration: '소환수가 이빨을 드러낸다.' },
        },
      },
      turnId: 't9',
    })
    expect(result.success).toBe(true)
    expect(result.state.pendingFollowUpEncounter).toBeNull() // 소환은 해소됐다
    expect(result.state.resolvedNodeIds).not.toContain(negoState.currentNodeId) // 원래 교섭 보존
  })

  it('갈래 effects로 수치·아이템 정산이 함께 적용된다', async () => {
    const state = newGame()
    const gm = stubGm({
      'free-action': approveWithOutcomes({
        narration: '은빛이 반짝인다.',
        effects: [
          { type: 'stats', changes: { hp: -2 } },
          { type: 'items', add: ['은 조각'] },
        ],
      }),
    })
    const result = await runPersuasion({
      gm, rng: createSeededRng(1), state, narrative: null,
      freeAction: createFreeActionState(), turnType: 'free-action',
      userInput: '바닥 자갈을 헤집어 은맥을 찾는다', turnId: 't1',
    })
    expect(result.state.player.hp).toBe(state.player.hp - 2)
    expect(result.state.player.inventory.some((s) => s?.name === '은 조각')).toBe(true)
  })
})
