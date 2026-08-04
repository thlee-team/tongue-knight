// GM effects 채널 스펙 게이트 (RULES.md 10절, decisions/0010)
// - 스키마가 곧 권한: 검증 한도표·흐름형 1개 제한·상태 기준 ID 검증
// - 적용 순서 고정: 정산 → 장면 조작 → 흐름 제어

import { describe, expect, it } from 'vitest'
import { initializeGame } from './initializeGame'
import { createSeededRng } from './rng'
import { checkEnding } from './ending'
import { performAttack } from './combat'
import { loadSave } from './snapshot'
import {
  applyEffects,
  effectsFromStateChanges,
  validateEffects,
  type EffectContext,
  type GMEffect,
} from './gmEffects'
import type { GameState } from './types'
import type { StateChanges } from './stateChanges'

const CTX: EffectContext = { engagedMonsterId: null }

function newGame(seed = 42): GameState {
  return initializeGame({ rng: createSeededRng(seed), log: () => {} })
}

function normalMonsterId(state: GameState): string {
  return Object.keys(state.monsters).find((id) => id !== state.boss.monsterId)!
}

describe('validateEffects (RULES.md 10절 한도표)', () => {
  it('stats ±5 초과·알 수 없는 키는 재판단 사유가 된다', () => {
    const result = validateEffects(newGame(), [{ type: 'stats', changes: { hp: -6, xp: 3 } } as unknown as GMEffect], CTX)
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.rejudgeReason).toContain('hp=-6')
      expect(result.rejudgeReason).toContain('xp')
    }
  })

  it('알 수 없는 행위 타입은 위반이다 (스키마가 곧 권한)', () => {
    const result = validateEffects(newGame(), [{ type: 'grant-wish' } as unknown as GMEffect], CTX)
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.rejudgeReason).toContain('grant-wish')
  })

  it('흐름 제어형(spawn/teleport/ending)은 응답당 최대 1개다', () => {
    const state = newGame()
    const nodeId = state.map[0].nodes[1].id
    const result = validateEffects(
      state,
      [
        { type: 'teleport', nodeId },
        { type: 'ending', ending: { type: 'clear', cause: 'gm' } },
      ],
      CTX,
    )
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.rejudgeReason).toContain('최대 1개')
  })

  it('실재하지 않는 몬스터·노드 ID는 상태 기준으로 걸러진다 (환각 방어)', () => {
    const result = validateEffects(
      newGame(),
      [
        { type: 'stun-monster', monsterId: 'm-ghost', turns: 2 },
        { type: 'reveal-nodes', nodeIds: ['f9-n9'] },
      ],
      CTX,
    )
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.rejudgeReason).toContain('m-ghost')
      expect(result.rejudgeReason).toContain('f9-n9')
    }
  })

  it('전투 중에는 spawn·teleport가 불가하다', () => {
    const state = newGame()
    const engaged: EffectContext = { engagedMonsterId: normalMonsterId(state) }
    const spawn = validateEffects(state, [{ type: 'spawn-encounter', monsterId: normalMonsterId(state) }], engaged)
    const teleport = validateEffects(state, [{ type: 'teleport', nodeId: state.map[0].nodes[1].id }], engaged)
    expect(spawn.ok).toBe(false)
    expect(teleport.ok).toBe(false)
  })

  it('같은 대상 정산을 여러 effect로 쪼개도 응답 합산으로 ±5가 강제된다 (Codex 리뷰 PR #30)', () => {
    const state = newGame()
    const monsterId = normalMonsterId(state)
    const split = validateEffects(
      state,
      [
        { type: 'stats', changes: { hp: -5 } },
        { type: 'stats', changes: { hp: -5 } },
      ],
      CTX,
    )
    expect(split.ok).toBe(false)
    if (!split.ok) expect(split.rejudgeReason).toContain('합산')
    const monsterSplit = validateEffects(
      state,
      [
        { type: 'adjust-monster-hp', monsterId, delta: -5 },
        { type: 'adjust-monster-hp', monsterId, delta: -4 },
      ],
      CTX,
    )
    expect(monsterSplit.ok).toBe(false)
    // 합산이 ±5 이내면 분할 자체는 허용된다
    expect(validateEffects(state, [{ type: 'stats', changes: { hp: -3 } }, { type: 'stats', changes: { hp: -2 } }], CTX).ok).toBe(true)
  })

  it('현재 조우 중인 상대는 소환할 수 없다 — 설득 해소 직후 재등장 모순 방지 (Codex 리뷰 PR #30)', () => {
    const state = newGame()
    const monsterId = normalMonsterId(state)
    const result = validateEffects(
      state,
      [{ type: 'spawn-encounter', monsterId }],
      { engagedMonsterId: null, opponentMonsterId: monsterId },
    )
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.rejudgeReason).toContain('현재 조우 중인 상대')
  })

  it('보스 노드의 resolve-encounter는 위반이다 — 클리어 수단 소실 소프트락 방지', () => {
    const state = structuredClone(newGame())
    state.currentFloor = 3
    state.currentNodeId = state.map[2].endNodeId // 보스 노드
    const result = validateEffects(state, [{ type: 'resolve-encounter' }], CTX)
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.rejudgeReason).toContain('보스')
  })

  it('stats.changes가 객체가 아니면 형태 위반이다 (적용 단계 예외 방지)', () => {
    const result = validateEffects(newGame(), [{ type: 'stats' } as unknown as GMEffect], CTX)
    expect(result.ok).toBe(false)
  })

  it('보스·쓰러진 몬스터는 소환할 수 없다', () => {
    const state = structuredClone(newGame())
    const deadId = normalMonsterId(state)
    state.monsters[deadId].hp = 0
    expect(validateEffects(state, [{ type: 'spawn-encounter', monsterId: state.boss.monsterId }], CTX).ok).toBe(false)
    expect(validateEffects(state, [{ type: 'spawn-encounter', monsterId: deadId }], CTX).ok).toBe(false)
  })
})

describe('applyEffects (RULES.md 10절)', () => {
  it('적용 순서는 배열 순서와 무관하게 정산 → 장면 → 흐름이다', () => {
    const state = newGame()
    const target = state.map[1].nodes[0].id // 2층 노드 (시작 층 밖)
    // 흐름(teleport)을 정산(hp)보다 앞에 넣어도 hp가 먼저 적용된다
    const { state: next } = applyEffects(
      state,
      [
        { type: 'teleport', nodeId: target },
        { type: 'stats', changes: { hp: -3 } },
      ],
      CTX,
    )
    expect(next.player.hp).toBe(state.player.hp - 3)
    expect(next.currentNodeId).toBe(target)
    expect(next.currentFloor).toBe(2)
    expect(next.discoveredNodeIds).toContain(target)
    expect(next.playHistory.reachedFloor).toBe(2)
  })

  it('adjust-monster-hp는 하한 1 — GM 약화로는 처치할 수 없다', () => {
    const state = newGame()
    const monsterId = normalMonsterId(state)
    let current = state
    for (let i = 0; i < 10; i++) {
      current = applyEffects(current, [{ type: 'adjust-monster-hp', monsterId, delta: -5 }], CTX).state
    }
    expect(current.monsters[monsterId].hp).toBe(1)
    // 상한은 생명력 — 과회복 불가
    const healed = applyEffects(current, [{ type: 'adjust-monster-hp', monsterId, delta: 5 }], CTX).state
    expect(healed.monsters[monsterId].hp).toBeLessThanOrEqual(healed.monsters[monsterId].stats.vitality)
  })

  it('stun-monster: 몬스터 턴이 스킵되고 잔여 턴이 줄어든다 (주사위 미소비)', () => {
    const rng = createSeededRng(7)
    const state = newGame()
    const monsterId = normalMonsterId(state)
    const stunned = applyEffects(state, [{ type: 'stun-monster', monsterId, turns: 2 }], CTX).state
    const combat = { nodeId: stunned.currentNodeId, monsterId, turn: 'monster' as const, status: 'ongoing' as const }

    const step1 = performAttack(stunned, combat, rng)
    expect(step1.stunSkipped).toEqual({ monsterId, remaining: 1 })
    expect(step1.result).toBeUndefined()
    expect(step1.combat.turn).toBe('player')

    const step2 = performAttack(step1.state, { ...step1.combat, turn: 'monster' }, rng)
    expect(step2.stunSkipped).toEqual({ monsterId, remaining: 0 })

    // 기절 소진 후에는 정상 공격
    const step3 = performAttack(step2.state, { ...step2.combat, turn: 'monster' }, rng)
    expect(step3.stunSkipped).toBeUndefined()
    expect(step3.result!.attacker).toBe('monster')
  })

  it('resolve-encounter: 현재 노드가 해소되고 pending 인카운터도 풀린다', () => {
    const state = structuredClone(newGame())
    const monsterId = normalMonsterId(state)
    state.pendingFollowUpEncounter = { kind: 'combat', nodeId: state.currentNodeId, monsterId }
    const { state: next } = applyEffects(state, [{ type: 'resolve-encounter' }], CTX)
    expect(next.resolvedNodeIds).toContain(state.currentNodeId)
    expect(next.pendingFollowUpEncounter).toBeNull()
  })

  it('reveal-nodes: fog 제거 — 발견 목록에 중복 없이 추가된다', () => {
    const state = newGame()
    const hidden = state.map[2].nodes.map((n) => n.id)
    const { state: next } = applyEffects(state, [{ type: 'reveal-nodes', nodeIds: [...hidden, hidden[0]] }], CTX)
    for (const id of hidden) expect(next.discoveredNodeIds).toContain(id)
    expect(next.discoveredNodeIds.filter((id) => id === hidden[0])).toHaveLength(1)
  })

  it('spawn-encounter: 현재 노드에 전투가 발동하고 pending으로 이동이 차단된다', () => {
    const state = newGame()
    const monsterId = normalMonsterId(state)
    const { state: next, triggered } = applyEffects(state, [{ type: 'spawn-encounter', monsterId }], CTX)
    expect(triggered).toEqual({ kind: 'combat', nodeId: state.currentNodeId, monsterId })
    expect(next.pendingFollowUpEncounter).toEqual(triggered)
  })

  it('teleport로 미해소 인카운터 노드에 떨어지면 인카운터가 발동한다 (진입 시맨틱)', () => {
    const state = newGame()
    const encounterNode = state.map
      .flatMap((f) => f.nodes)
      .find((n) => n.content.type === 'encounter' && n.content.kind === 'combat')!
    const { state: next, triggered } = applyEffects(state, [{ type: 'teleport', nodeId: encounterNode.id }], CTX)
    expect(next.currentNodeId).toBe(encounterNode.id)
    expect(triggered?.kind).toBe('combat')
    // 진입 스냅샷 저장 — 로드 지점 갱신 (RULES.md 9절)
    expect(next.saves.lastNodeEntry.currentNodeId).toBe(encounterNode.id)
  })

  it('미방문 층으로 teleport하면 floor-start 세이브가 생긴다 — gameover 후 로드 예외 방지 (Codex 리뷰 PR #30)', () => {
    const state = newGame()
    const floor2First = state.map[1].nodes[0].id
    const floor2Second = state.map[1].nodes[1].id
    expect(state.saves.floorStart[2]).toBeUndefined() // 사다리로 간 적 없음
    const first = applyEffects(state, [{ type: 'teleport', nodeId: floor2First }], CTX).state
    expect(first.saves.floorStart[2]?.currentNodeId).toBe(floor2First)
    // 이 층에서 gameover가 나도 "이 층 처음에서" 로드가 성립한다
    expect(loadSave(first, 'floor-start').currentNodeId).toBe(floor2First)
    // 재순간이동은 층 처음이 아니다 — 기존 슬롯 유지
    const second = applyEffects(first, [{ type: 'teleport', nodeId: floor2Second }], CTX).state
    expect(second.saves.floorStart[2]?.currentNodeId).toBe(floor2First)
  })

  it('ending: gmEnding이 저장되고 checkEnding이 최우선으로 반환한다 (decisions/0011)', () => {
    const state = newGame()
    const { state: next } = applyEffects(
      state,
      [{ type: 'ending', ending: { type: 'gameover', cause: '겁에 질려 광산을 떠났다' } }],
      CTX,
    )
    expect(checkEnding(next)).toEqual({ type: 'gameover', cause: '겁에 질려 광산을 떠났다' })
  })

  it('note·items·flags 정산이 적용된다', () => {
    const state = newGame()
    const { state: next } = applyEffects(
      state,
      [
        { type: 'note', text: '그르목은 장부를 못 읽는다' },
        { type: 'items', add: ['회복 물약(5)'] },
        { type: 'flags', set: { promisedPeace: true } },
      ],
      CTX,
    )
    expect(next.notes).toContain('그르목은 장부를 못 읽는다')
    expect(next.player.inventory.some((s) => s?.name === '회복 물약' && s.heal === 5)).toBe(true)
    expect(next.flags.promisedPeace).toBe(true)
  })

  it('시드 대량 주입: 어느 판이든 teleport 진입 시맨틱 불변식이 성립한다', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const state = newGame(seed)
      const pick = createSeededRng(seed * 101)
      const nodes = state.map.flatMap((f) => f.nodes)
      const target = nodes[Math.floor(pick() * nodes.length)]
      const { state: next } = applyEffects(state, [{ type: 'teleport', nodeId: target.id }], CTX)
      const floor = state.map.find((f) => f.nodes.some((n) => n.id === target.id))!
      expect(next.currentNodeId, `seed=${seed}`).toBe(target.id)
      expect(next.currentFloor, `seed=${seed}`).toBe(floor.floor)
      expect(next.discoveredNodeIds, `seed=${seed}`).toContain(target.id)
      expect(next.playHistory.reachedFloor, `seed=${seed}`).toBeGreaterThanOrEqual(floor.floor)
    }
  })
})

describe('effectsFromStateChanges (전환 어댑터 — decisions/0010)', () => {
  it('구 stateChanges가 동등한 effects로 변환·적용된다', () => {
    const state = newGame()
    const effects = effectsFromStateChanges({
      hp: -2,
      tongue: 1,
      items: { add: ['은 조각'], remove: [] },
      flags: { angeredKang: true },
    })
    expect(effects).toHaveLength(3)
    const { state: next } = applyEffects(state, effects, CTX)
    expect(next.player.hp).toBe(state.player.hp - 2)
    expect(next.player.stats.tongue).toBe(state.player.stats.tongue + 1)
    expect(next.player.inventory.some((s) => s?.name === '은 조각')).toBe(true)
    expect(next.flags.angeredKang).toBe(true)
  })

  it('빈 stateChanges는 빈 effects다', () => {
    expect(effectsFromStateChanges({})).toHaveLength(0)
  })

  it('구 채널의 알 수 없는 키도 stats로 넘어가 재판단 대상이 된다 (환각 방어 유지)', () => {
    const effects = effectsFromStateChanges({ xp: 3 } as unknown as StateChanges)
    const result = validateEffects(newGame(), effects, CTX)
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.rejudgeReason).toContain('xp')
  })
})
