import { describe, expect, it } from 'vitest'
import { fleeCombat, performAttack, resolveAttack, rollInitiative, startCombat } from './combat'
import { isEncounterResolved } from './exploration'
import { initializeGame } from './initializeGame'
import { modifier } from './dice'
import { createSeededRng } from './rng'
import type { GameState } from './types'

/** 전투 인카운터가 있는 시드의 게임 상태와 해당 노드를 찾는다 */
function combatFixture(startSeed = 0): { state: GameState; nodeId: string; monsterId: string } {
  for (let seed = startSeed; seed < startSeed + 100; seed++) {
    const state = initializeGame({ rng: createSeededRng(seed), log: () => {} })
    for (const floor of state.map) {
      for (const node of floor.nodes) {
        if (node.content.type === 'encounter' && node.content.kind === 'combat') {
          return { state, nodeId: node.id, monsterId: node.content.monsterId! }
        }
      }
    }
  }
  throw new Error('전투 인카운터가 있는 시드를 찾지 못함')
}

describe('resolveAttack', () => {
  it('A = d20 + 수정치, B = A − 방어력(원값), B ≤ 0이면 회피', () => {
    const rng = createSeededRng(1)
    for (let i = 0; i < 300; i++) {
      const attack = 1 + Math.floor(rng() * 20)
      const defense = Math.floor(rng() * 25)
      const result = resolveAttack(rng, attack, defense)
      expect(result.attackValue).toBe(result.roll + modifier(attack))
      expect(result.damage).toBe(Math.max(0, result.attackValue - defense))
      expect(result.evaded).toBe(result.damage === 0)
    }
  })

  it('방어력은 수정치 공식 없이 원값 그대로 감산된다', () => {
    // 방어력 15: 수정치 공식이면 +2 감산이지만, 원값 감산이면 roll+0-15
    const rng = createSeededRng(2)
    const result = resolveAttack(rng, 10, 15)
    expect(result.damage).toBe(Math.max(0, result.roll - 15))
  })
})

describe('rollInitiative', () => {
  it('큰 굴림이 선공을 갖고, 동점은 재굴림된다', () => {
    let sawPlayerFirst = false
    let sawMonsterFirst = false
    let sawReroll = false
    for (let seed = 0; seed < 200; seed++) {
      const result = rollInitiative(createSeededRng(seed))
      expect(result.playerRoll).not.toBe(result.monsterRoll)
      expect(result.first).toBe(result.playerRoll > result.monsterRoll ? 'player' : 'monster')
      if (result.first === 'player') sawPlayerFirst = true
      else sawMonsterFirst = true
      if (result.rerolls > 0) sawReroll = true
    }
    expect(sawPlayerFirst).toBe(true)
    expect(sawMonsterFirst).toBe(true)
    expect(sawReroll).toBe(true) // 1/20 확률 — 200 시드면 실질 보장
  })
})

describe('전투 진행', () => {
  it('턴제 교환으로 종결까지 진행된다 (처치 시 해소·이력 기록)', () => {
    const { state, nodeId, monsterId } = combatFixture()
    const rng = createSeededRng(99)
    let { combat } = startCombat(rng, nodeId, monsterId)
    let current = state

    let guard = 200
    while (combat.status === 'ongoing' && guard-- > 0) {
      const prevTurn = combat.turn
      const step = performAttack(current, combat, rng)
      current = step.state
      combat = step.combat
      expect(step.result.attacker).toBe(prevTurn)
      if (combat.status === 'ongoing') expect(combat.turn).not.toBe(prevTurn) // 턴 교대
    }
    expect(guard).toBeGreaterThan(0)

    if (combat.status === 'player-won') {
      expect(current.monsters[monsterId].hp).toBe(0)
      expect(current.player.hp).toBeGreaterThan(0)
      expect(isEncounterResolved(current, nodeId)).toBe(true)
      expect(current.playHistory.defeatedMonsterIds).toContain(monsterId)
    } else {
      expect(combat.status).toBe('player-dead')
      expect(current.player.hp).toBe(0)
    }
  })

  it('도망하면 인카운터가 해소되고 몬스터 HP는 유지된다', () => {
    const { state, nodeId, monsterId } = combatFixture()
    const rng = createSeededRng(5)
    const { combat } = startCombat(rng, nodeId, monsterId)
    const fled = fleeCombat(state, combat)
    expect(fled.combat.status).toBe('fled')
    expect(isEncounterResolved(fled.state, nodeId)).toBe(true)
    expect(fled.state.monsters[monsterId].hp).toBe(state.monsters[monsterId].hp)
  })

  it('종결된 전투에는 공격/도망을 시도할 수 없다', () => {
    const { state, nodeId, monsterId } = combatFixture()
    const rng = createSeededRng(7)
    const { combat } = startCombat(rng, nodeId, monsterId)
    const fled = fleeCombat(state, combat)
    expect(() => performAttack(fled.state, fled.combat, rng)).toThrow()
    expect(() => fleeCombat(fled.state, fled.combat)).toThrow()
  })
})
