import { describe, expect, it } from 'vitest'
import {
  FREE_ACTION_RETRIES,
  FREE_ACTION_USES,
  abandonPendingDice,
  abandonUse,
  applyVerdict,
  canAttempt,
  completeDiceRoll,
  createFreeActionState,
  createFreeActionStateFor,
  recordFreeActionUse,
  remainingFreeActionUses,
  submitAttempt,
  submitRetry,
  type FreeActionState,
} from './freeAction'
import { initializeGame } from './initializeGame'
import { createSeededRng } from './rng'

describe('자유행동 상태기계 (RULES.md 3절)', () => {
  it('초기 상태: 사용 3회, 시도 가능', () => {
    const fa = createFreeActionState()
    expect(fa.usesLeft).toBe(FREE_ACTION_USES)
    expect(canAttempt(fa)).toBe(true)
  })

  it('approve 시점에 사용 1회 즉시 차감 — 주사위 종료는 추가 차감 없음 (RULES.md 3절)', () => {
    let fa = submitAttempt(createFreeActionState())
    expect(fa.phase).toBe('awaiting-verdict')
    fa = applyVerdict(fa, 'approve')
    expect(fa.phase).toBe('awaiting-dice') // diceRoll 필수 — 굴림 확정은 유저의 결정
    expect(fa.usesLeft).toBe(FREE_ACTION_USES - 1) // 승인 = 사용 확정 (승인 낚시 파밍 방지)
    fa = completeDiceRoll(fa)
    expect(fa).toEqual({ phase: 'idle', usesLeft: FREE_ACTION_USES - 1, retriesLeft: null })
  })

  it('주사위 대기 중에도 남은 횟수가 있으면 새 제안 제출 가능 — 소진 시 불가 (RULES.md 3절)', () => {
    let fa = applyVerdict(submitAttempt(createFreeActionState()), 'approve')
    expect(fa.phase).toBe('awaiting-dice')
    expect(canAttempt(fa)).toBe(true) // 남은 2회 — 대기 굴림 파기하고 재제안 가능
    fa = submitAttempt(fa)
    expect(fa).toEqual({ phase: 'awaiting-verdict', usesLeft: FREE_ACTION_USES - 1, retriesLeft: FREE_ACTION_RETRIES })

    // 3회 전부 승인받아 소진 → 대기 중 재제안 불가 (굴리거나 이탈만)
    let exhausted = createFreeActionState()
    for (let i = 0; i < FREE_ACTION_USES; i++) exhausted = applyVerdict(submitAttempt(exhausted), 'approve')
    expect(exhausted).toEqual({ phase: 'awaiting-dice', usesLeft: 0, retriesLeft: FREE_ACTION_RETRIES })
    expect(canAttempt(exhausted)).toBe(false)
    expect(() => submitAttempt(exhausted)).toThrow()
  })

  it('reject → 재시도 2회까지 같은 사용횟수 안에서 가능', () => {
    let fa = submitAttempt(createFreeActionState())
    fa = applyVerdict(fa, 'reject')
    expect(fa.phase).toBe('rejected')
    expect(fa.retriesLeft).toBe(FREE_ACTION_RETRIES)

    fa = submitRetry(fa) // 재시도 1
    expect(fa.retriesLeft).toBe(1)
    fa = applyVerdict(fa, 'reject')
    fa = submitRetry(fa) // 재시도 2 (마지막)
    expect(fa.retriesLeft).toBe(0)
    fa = applyVerdict(fa, 'reject') // 재시도 소진 → 사용 차감, 선택지 복귀
    expect(fa).toEqual({ phase: 'idle', usesLeft: FREE_ACTION_USES - 1, retriesLeft: null })
  })

  it('reject 후 재시도에서 approve를 받을 수 있다 (같은 사용횟수)', () => {
    let fa = submitAttempt(createFreeActionState())
    fa = applyVerdict(fa, 'reject')
    fa = submitRetry(fa)
    fa = applyVerdict(fa, 'approve')
    expect(fa.phase).toBe('awaiting-dice')
    fa = completeDiceRoll(fa)
    expect(fa.usesLeft).toBe(FREE_ACTION_USES - 1) // 사용은 1회만 차감
  })

  it('재시도 포기 시에도 사용횟수가 차감된다', () => {
    let fa = submitAttempt(createFreeActionState())
    fa = applyVerdict(fa, 'reject')
    fa = abandonUse(fa)
    expect(fa).toEqual({ phase: 'idle', usesLeft: FREE_ACTION_USES - 1, retriesLeft: null })
  })

  it('사용 3회 소진 시 자유행동 선택지가 사라진다', () => {
    let fa = createFreeActionState()
    for (let use = 0; use < FREE_ACTION_USES; use++) {
      fa = submitAttempt(fa)
      // 각 사용: 최초 입력 + 재시도 2회 전부 reject
      for (let retry = 0; retry < FREE_ACTION_RETRIES; retry++) {
        fa = applyVerdict(fa, 'reject')
        fa = submitRetry(fa)
      }
      fa = applyVerdict(fa, 'reject')
      expect(fa.phase).toBe('idle')
      expect(fa.usesLeft).toBe(FREE_ACTION_USES - use - 1)
    }
    expect(canAttempt(fa)).toBe(false)
    expect(() => submitAttempt(fa)).toThrow()
  })

  it('사용횟수는 상태에 영속된다 — 재진입 리필 파밍 방지 (RULES.md 3절)', () => {
    let state = initializeGame({ rng: createSeededRng(42), log: () => {} })
    expect(remainingFreeActionUses(state)).toBe(FREE_ACTION_USES)

    state = recordFreeActionUse(state)
    state = recordFreeActionUse(state)
    // 재진입 세션은 소비 이력만큼 차감된 채 시작한다
    expect(createFreeActionStateFor(state)).toEqual({ phase: 'idle', usesLeft: 1, retriesLeft: null })
    // 소진 후에는 0 미만으로 내려가지 않는다
    state = recordFreeActionUse(state)
    state = recordFreeActionUse(state)
    expect(remainingFreeActionUses(state)).toBe(0)
  })

  it('같은 노드라도 인카운터/묘사/후속 인카운터는 사용횟수가 분리된다 (RULES.md 3절 — 각 3회)', () => {
    // 시작 노드(비묘사) 컨텍스트 소진
    let state = initializeGame({ rng: createSeededRng(42), log: () => {} })
    for (let i = 0; i < FREE_ACTION_USES; i++) state = recordFreeActionUse(state)
    expect(remainingFreeActionUses(state)).toBe(0)

    // 같은 노드의 후속 인카운터 컨텍스트는 독립 3회
    const withPending = structuredClone(state)
    withPending.pendingFollowUpEncounter = { kind: 'negotiation', nodeId: state.currentNodeId, monsterId: 'm-x' }
    expect(remainingFreeActionUses(withPending)).toBe(FREE_ACTION_USES)

    // 묘사 노드: 묘사에서 3회를 다 써도 후속 인카운터는 3회로 시작한다
    for (let seed = 0; seed < 100; seed++) {
      const game = initializeGame({ rng: createSeededRng(seed), log: () => {} })
      for (const floor of game.map) {
        const node = floor.nodes.find((n) => n.content.type === 'description')
        if (!node) continue
        let atDescription = { ...game, currentFloor: floor.floor, currentNodeId: node.id }
        for (let i = 0; i < FREE_ACTION_USES; i++) atDescription = recordFreeActionUse(atDescription)
        expect(remainingFreeActionUses(atDescription)).toBe(0) // 묘사 소진

        const followUp = structuredClone(atDescription)
        followUp.pendingFollowUpEncounter = { kind: 'negotiation', nodeId: node.id, monsterId: 'm-x' }
        expect(remainingFreeActionUses(followUp)).toBe(FREE_ACTION_USES) // 후속은 별도 3회
        expect(createFreeActionStateFor(followUp).usesLeft).toBe(FREE_ACTION_USES)
        return
      }
    }
    throw new Error('묘사 노드 시드를 찾지 못함')
  })

  it('대기 굴림 파기(abandonPendingDice) — 추가 차감 없이 idle 복귀 (RULES.md 3절 파기 기준)', () => {
    const awaiting = applyVerdict(submitAttempt(createFreeActionState()), 'approve')
    expect(abandonPendingDice(awaiting)).toEqual({ phase: 'idle', usesLeft: FREE_ACTION_USES - 1, retriesLeft: null })
    expect(() => abandonPendingDice(createFreeActionState())).toThrow() // awaiting-dice에서만
  })

  it('잘못된 phase 전이는 던진다', () => {
    const idle = createFreeActionState()
    expect(() => applyVerdict(idle, 'approve')).toThrow()
    expect(() => submitRetry(idle)).toThrow()
    expect(() => completeDiceRoll(idle)).toThrow()
    expect(() => abandonUse(idle)).toThrow()

    const awaiting: FreeActionState = submitAttempt(idle)
    expect(() => submitAttempt(awaiting)).toThrow()
    expect(() => completeDiceRoll(awaiting)).toThrow()
  })
})
