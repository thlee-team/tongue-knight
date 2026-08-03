import { describe, expect, it } from 'vitest'
import {
  FREE_ACTION_RETRIES,
  FREE_ACTION_USES,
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

  it('approve → 주사위 대기 → 주사위 종료 시 사용 1회 차감', () => {
    let fa = submitAttempt(createFreeActionState())
    expect(fa.phase).toBe('awaiting-verdict')
    fa = applyVerdict(fa, 'approve')
    expect(fa.phase).toBe('awaiting-dice') // diceRoll 필수 — 바로 idle로 못 감
    fa = completeDiceRoll(fa)
    expect(fa).toEqual({ phase: 'idle', usesLeft: FREE_ACTION_USES - 1, retriesLeft: null })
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

  it('사용횟수는 노드별로 상태에 영속된다 — 재진입 리필 파밍 방지 (RULES.md 3절)', () => {
    let state = initializeGame({ rng: createSeededRng(42), log: () => {} })
    const nodeId = state.currentNodeId
    expect(remainingFreeActionUses(state, nodeId)).toBe(FREE_ACTION_USES)
    expect(createFreeActionStateFor(state, nodeId).usesLeft).toBe(FREE_ACTION_USES)

    state = recordFreeActionUse(state, nodeId)
    state = recordFreeActionUse(state, nodeId)
    // 재진입 세션은 소비 이력만큼 차감된 채 시작한다
    expect(createFreeActionStateFor(state, nodeId)).toEqual({ phase: 'idle', usesLeft: 1, retriesLeft: null })
    // 소진 후에는 0 미만으로 내려가지 않는다
    state = recordFreeActionUse(state, nodeId)
    state = recordFreeActionUse(state, nodeId)
    expect(remainingFreeActionUses(state, nodeId)).toBe(0)
    // 다른 노드는 독립 (인카운터/묘사당 별도 3회)
    expect(remainingFreeActionUses(state, 'other-node')).toBe(FREE_ACTION_USES)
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
