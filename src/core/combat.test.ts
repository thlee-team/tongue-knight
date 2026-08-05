import { describe, expect, it } from 'vitest'
import { DEFEND_BONUS, fleeCombat, passPlayerTurn, performAttack, performDefend, resolveAttack, rollInitiative, startCombat, type CombatSession } from './combat'
import { isEncounterResolved, moveToNode } from './exploration'
import { initializeGame } from './initializeGame'
import { modifier } from './dice'
import { createSeededRng } from './rng'
import type { GameState } from './types'

/** 해당 시드의 게임 상태에서 전투 인카운터 노드를 찾는다 (없으면 null) */
function tryCombatFixture(seed: number): { state: GameState; nodeId: string; monsterId: string } | null {
  const state = initializeGame({ rng: createSeededRng(seed), log: () => {} })
  for (const floor of state.map) {
    for (const node of floor.nodes) {
      if (node.content.type === 'encounter' && node.content.kind === 'combat') {
        return { state, nodeId: node.id, monsterId: node.content.monsterId! }
      }
    }
  }
  return null
}

function combatFixture(): { state: GameState; nodeId: string; monsterId: string } {
  for (let seed = 0; seed < 100; seed++) {
    const fixture = tryCombatFixture(seed)
    if (fixture) return fixture
  }
  throw new Error('전투 인카운터가 있는 시드를 찾지 못함')
}

describe('resolveAttack — 스펙 게이트 (시드 fan-out, RULES.md 4절)', () => {
  it('시드 50개: A = d20 + 수정치, B = A − 방어력(원값), B ≤ 0이면 회피', () => {
    for (let seed = 0; seed < 50; seed++) {
      const rng = createSeededRng(seed)
      for (let i = 0; i < 20; i++) {
        const attack = 1 + Math.floor(rng() * 20)
        const defense = Math.floor(rng() * 25)
        const result = resolveAttack(rng, attack, defense)
        const ctx = `seed=${seed} attack=${attack} defense=${defense}`
        expect(result.attackValue, ctx).toBe(result.roll + modifier(attack))
        expect(result.damage, ctx).toBe(Math.max(0, result.attackValue - defense))
        expect(result.evaded, ctx).toBe(result.damage === 0)
      }
    }
  })

  it('방어력은 수정치 공식 없이 원값 그대로 감산된다 (4절)', () => {
    // 방어력 15: 수정치 공식이면 +2 감산이지만, 원값 감산이면 roll+0-15
    for (let seed = 0; seed < 30; seed++) {
      const result = resolveAttack(createSeededRng(seed), 10, 15)
      expect(result.damage, `seed=${seed}`).toBe(Math.max(0, result.roll - 15))
    }
  })
})

describe('rollInitiative — 스펙 게이트 (시드 fan-out, RULES.md 4절)', () => {
  it('시드 200개: 큰 굴림이 주도권을 잡고, 동점은 재굴림된다', () => {
    let sawPlayerFirst = false
    let sawMonsterFirst = false
    let sawReroll = false
    for (let seed = 0; seed < 200; seed++) {
      const result = rollInitiative(createSeededRng(seed))
      const ctx = `seed=${seed}`
      expect(result.playerRoll, ctx).not.toBe(result.monsterRoll)
      expect(result.first, ctx).toBe(result.playerRoll > result.monsterRoll ? 'player' : 'monster')
      if (result.first === 'player') sawPlayerFirst = true
      else sawMonsterFirst = true
      if (result.rerolls > 0) sawReroll = true
    }
    expect(sawPlayerFirst).toBe(true)
    expect(sawMonsterFirst).toBe(true)
    expect(sawReroll).toBe(true) // 1/20 확률 — 200 시드면 실질 보장
  })
})

describe('전투 진행 — 스펙 게이트 (시드 fan-out, RULES.md 4절)', () => {
  it('시드 40개: 턴제 교환으로 유한하게 종결되고 HP·해소 불변식을 지킨다', () => {
    let exercised = 0
    for (let seed = 0; seed < 40; seed++) {
      const fixture = tryCombatFixture(seed)
      if (!fixture) continue
      exercised++
      const ctx = `seed=${seed}`
      const rng = createSeededRng(seed * 1000 + 1)
      let { combat } = startCombat(rng, fixture.nodeId, fixture.monsterId)
      let current = fixture.state

      let guard = 300
      while (combat.status === 'ongoing' && guard-- > 0) {
        const prevTurn = combat.turn
        const step = performAttack(current, combat, rng)
        current = step.state
        combat = step.combat
        expect(step.result!.attacker, ctx).toBe(prevTurn) // 기절 미사용 픽스처 — 스킵 없음
        expect(current.player.hp, ctx).toBeGreaterThanOrEqual(0)
        expect(current.monsters[fixture.monsterId].hp, ctx).toBeGreaterThanOrEqual(0)
        if (combat.status === 'ongoing') expect(combat.turn, ctx).not.toBe(prevTurn) // 턴 교대
      }
      expect(guard, ctx).toBeGreaterThan(0) // 유한 종결

      if (combat.status === 'player-won') {
        expect(current.monsters[fixture.monsterId].hp, ctx).toBe(0)
        expect(current.player.hp, ctx).toBeGreaterThan(0)
        expect(isEncounterResolved(current, fixture.nodeId), ctx).toBe(true) // 처치 = 해소
        expect(current.playHistory.defeatedMonsterIds, ctx).toContain(fixture.monsterId)
        // 사전 생성된 처치 드랍이 노드에 남는다 (RULES.md 7절)
        const node = current.map.flatMap((f) => f.nodes).find((n) => n.id === fixture.nodeId)!
        for (const drop of current.monsters[fixture.monsterId].drops) {
          expect(node.treasure.map((t) => t.id), ctx).toContain(drop.id)
        }
      } else {
        expect(combat.status, ctx).toBe('player-dead')
        expect(current.player.hp, ctx).toBe(0)
      }
    }
    expect(exercised).toBeGreaterThanOrEqual(10) // 전투 시드가 충분히 시행됐는지
  })

  it('도망하면 인카운터가 해소되고(재발동 없음) 몬스터 HP는 유지된다 (4절)', () => {
    const { state, nodeId, monsterId } = combatFixture()
    const rng = createSeededRng(5)
    const { combat } = startCombat(rng, nodeId, monsterId)
    const fled = fleeCombat(state, combat)
    expect(fled.combat.status).toBe('fled')
    expect(isEncounterResolved(fled.state, nodeId)).toBe(true)
    expect(fled.state.monsters[monsterId].hp).toBe(state.monsters[monsterId].hp)
  })

  it('보스전 도망은 보스 노드를 해소하지 않고 직전 노드로 후퇴한다 (RULES.md 9절 — 소프트락 방지)', () => {
    const base = initializeGame({ rng: createSeededRng(42), log: () => {} })
    const floor3 = base.map[2]
    const bossNodeId = floor3.endNodeId
    // 3층 시작 노드에서 보스 노드로 진입한 상황을 구성
    const staged: GameState = { ...base, currentFloor: 3, currentNodeId: floor3.startNodeId }
    const entered = isEncounterResolved(staged, bossNodeId)
    expect(entered).toBe(false)

    const rng = createSeededRng(11)
    const { combat } = startCombat(rng, bossNodeId, base.boss.monsterId)
    const moved = { ...staged, currentNodeId: bossNodeId }
    const fled = fleeCombat(moved, combat)

    expect(fled.combat.status).toBe('fled')
    expect(isEncounterResolved(fled.state, bossNodeId)).toBe(false) // 해소 안 됨
    expect(fled.state.currentNodeId).toBe(floor3.startNodeId) // 직전(시작) 노드로 후퇴
    // 재진입하면 보스전이 다시 발동한다 — 클리어 수단 유지
    const reentered = moveToNode(fled.state, bossNodeId)
    expect(reentered.ok).toBe(true)
    expect(reentered.triggered).toMatchObject({ kind: 'boss', monsterId: base.boss.monsterId })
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

describe('플레이어 턴 소비형 고정행동 — 스펙 게이트 (RULES.md 4절: 방어·대기·아이템 사용)', () => {
  /** 플레이어 턴의 진행 중 세션 */
  function playerTurnCombat(): { state: GameState; combat: CombatSession } {
    const { state, nodeId, monsterId } = combatFixture()
    return { state, combat: { nodeId, monsterId, turn: 'player', status: 'ongoing' } }
  }

  it('passPlayerTurn — 상태 변화 없이 턴만 몬스터로 넘긴다 (대기·전투 중 아이템 사용)', () => {
    const { combat } = playerTurnCombat()
    const passed = passPlayerTurn(combat)
    expect(passed).toEqual({ ...combat, turn: 'monster' })
  })

  it('플레이어 턴이 아니거나 종결된 전투에는 턴 소비를 시도할 수 없다', () => {
    const { combat } = playerTurnCombat()
    expect(() => passPlayerTurn({ ...combat, turn: 'monster' })).toThrow()
    expect(() => passPlayerTurn({ ...combat, status: 'fled' })).toThrow()
    expect(() => performDefend({ ...combat, turn: 'monster' })).toThrow()
  })

  it('시드 50개: 방어 태세는 다음 몬스터 공격 1회에 방어력 +5로 계산되고, 공격을 받으면 소모된다', () => {
    for (let seed = 0; seed < 50; seed++) {
      const { state, combat } = playerTurnCombat()
      const ctx = `seed=${seed}`
      const defended = performDefend(combat)
      expect(defended.defendActive, ctx).toBe(true)
      expect(defended.turn, ctx).toBe('monster')

      // 같은 시드의 비교 굴림 — 방어 유무만 다르게 두 번 계산해 방어력 반영을 실측한다
      const plain = performAttack(state, { ...defended, defendActive: undefined }, createSeededRng(seed))
      const guarded = performAttack(state, defended, createSeededRng(seed))
      expect(guarded.result!.defense, ctx).toBe(state.player.stats.defense + DEFEND_BONUS)
      expect(plain.result!.defense, ctx).toBe(state.player.stats.defense)
      expect(guarded.result!.damage, ctx).toBe(Math.max(0, plain.result!.attackValue - guarded.result!.defense))
      // 실제 공격을 받았으니 태세는 소모 — 다음 공격에는 적용되지 않는다
      expect(guarded.combat.defendActive, ctx).toBeUndefined()
    }
  })

  it('기절 스킵 턴에는 방어 태세가 유지된다 — 실제 공격 1회를 받아야 소모 (RULES.md 10절 연계)', () => {
    const { state, combat } = playerTurnCombat()
    const stunned = structuredClone(state)
    stunned.monsters[combat.monsterId].stunnedTurns = 1
    const defended = performDefend(combat)
    const step = performAttack(stunned, defended, createSeededRng(3))
    expect(step.stunSkipped).toBeDefined()
    expect(step.combat.defendActive).toBe(true) // 공격을 받지 않아 태세 유지
    // 스킵 후 턴은 플레이어 — 대기로 넘겨받은 몬스터의 실제 공격에 소모된다
    const next = performAttack(step.state, passPlayerTurn(step.combat), createSeededRng(4))
    expect(next.result!.defense).toBe(state.player.stats.defense + DEFEND_BONUS)
    expect(next.combat.defendActive).toBeUndefined()
  })
})
