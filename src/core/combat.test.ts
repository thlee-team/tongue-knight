import { describe, expect, it } from 'vitest'
import {
  AP_COST,
  canAfford,
  DEFEND_BONUS,
  FLEE_DC,
  fleeCombat,
  passPlayerTurn,
  performAttack,
  performDefend,
  performMonsterTurn,
  resolveAttack,
  rollInitiative,
  spendAp,
  startCombat,
  TURN_AP,
  type CombatSession,
} from './combat'
import { isEncounterResolved } from './exploration'
import { initializeGame } from './initializeGame'
import { modifier } from './dice'
import { createSeededRng } from './rng'
import type { GameState, MonsterTraits, Persona } from './types'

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

/** 성격 수치를 지정한 시험용 페르소나 — 극단값으로 몬스터 행동을 결정적으로 만든다 */
function traitsPersona(traits: MonsterTraits): Persona {
  return { name: '시험 개체', role: '시험', personality: '-', want: '-', weakness: '-', habit: '-', flaw: '-', traits }
}

/** 몬스터가 항상 공격하도록 고정한 상태 (공격성 10·신중함 0·변덕 0 → 가중치 12:0:0) */
function withAlwaysAttack(state: GameState, monsterId: string): GameState {
  const next = structuredClone(state)
  next.monsters[monsterId].persona = traitsPersona({ aggression: 10, caution: 0, whimsy: 0 })
  return next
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

describe('AP 경제 — 스펙 게이트 (RULES.md 4절 비용표, decisions/0017)', () => {
  function playerTurnCombat(): { state: GameState; combat: CombatSession } {
    const { state, nodeId, monsterId } = combatFixture()
    return { state, combat: { nodeId, monsterId, turn: 'player', ap: TURN_AP, status: 'ongoing' } }
  }

  it('전투 시작 시 AP는 3이다 (턴 시작 리셋·이월 없음)', () => {
    const { nodeId, monsterId } = combatFixture()
    const { combat } = startCombat(createSeededRng(1), nodeId, monsterId)
    expect(combat.ap).toBe(TURN_AP)
  })

  it('비용표 — 공격 3 / 방어 2 / 아이템 1 / 도망 2 / 자유행동 3 / 대기 0', () => {
    expect(AP_COST).toEqual({ attack: 3, defend: 2, item: 1, flee: 2, 'free-action': 3, wait: 0 })
  })

  it('spendAp는 비용만큼 차감하고, 잔여 미달 행동은 거부한다', () => {
    const { combat } = playerTurnCombat()
    const afterDefend = spendAp(combat, 'defend')
    expect(afterDefend.ap).toBe(1)
    expect(canAfford(afterDefend, 'item')).toBe(true)
    expect(canAfford(afterDefend, 'attack')).toBe(false)
    expect(canAfford(afterDefend, 'flee')).toBe(false)
    expect(canAfford(afterDefend, 'free-action')).toBe(false)
    expect(() => spendAp(afterDefend, 'attack')).toThrow()
    expect(spendAp(afterDefend, 'item').ap).toBe(0)
  })

  it('몬스터 턴·종결 전투에서는 AP를 소비할 수 없다', () => {
    const { combat } = playerTurnCombat()
    expect(() => spendAp({ ...combat, turn: 'monster' }, 'item')).toThrow()
    expect(() => spendAp({ ...combat, status: 'fled' }, 'item')).toThrow()
  })

  it('아이템 사용(1 AP) 후 도망(2 AP)이 같은 턴에 가능하다 — 조합 확인 (판정 성공 시 이탈)', () => {
    const { state, combat } = playerTurnCombat()
    const afterItem = spendAp(combat, 'item')
    expect(afterItem.ap).toBe(2)
    // 성공 시드 탐색 — 도망은 운 판정 (4절 개정). 성공 케이스로 조합을 확인한다
    for (let seed = 0; seed < 50; seed++) {
      const fled = fleeCombat(createSeededRng(seed), state, afterItem)
      if (fled.check.success) {
        expect(fled.combat.status).toBe('fled')
        return
      }
    }
    throw new Error('시드 50개에서 도망 성공이 없다 — DC·수정치 확인')
  })

  it('잔여 AP < 2면 도망칠 수 없다 (fleeCombat도 비용을 문다)', () => {
    const { state, combat } = playerTurnCombat()
    const afterDefend = spendAp(combat, 'defend') // 잔여 1
    expect(() => fleeCombat(createSeededRng(1), state, afterDefend)).toThrow()
  })

  it('passPlayerTurn(대기)은 턴을 넘기며 AP를 리셋한다', () => {
    const { combat } = playerTurnCombat()
    const passed = passPlayerTurn(spendAp(combat, 'item'))
    expect(passed.turn).toBe('monster')
    expect(passed.ap).toBe(TURN_AP)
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
      let current = fixture.state // persona 없음 → DEFAULT_TRAITS로 행동 결정

      let guard = 300
      while (combat.status === 'ongoing' && guard-- > 0) {
        if (combat.turn === 'player') {
          const step = performAttack(current, combat, rng)
          current = step.state
          combat = step.combat
          expect(step.result.attacker, ctx).toBe('player')
          if (combat.status === 'ongoing') expect(combat.turn, ctx).toBe('monster')
        } else {
          const step = performMonsterTurn(current, combat, rng)
          current = step.state
          combat = step.combat
          expect(step.action, ctx).toBeDefined() // 기절 미사용 픽스처 — 스킵 없음
          if (step.action === 'attack') expect(step.result!.attacker, ctx).toBe('monster')
          else expect(step.result, ctx).toBeUndefined()
          if (combat.status === 'ongoing') expect(combat.turn, ctx).toBe('player')
        }
        expect(combat.status !== 'ongoing' || combat.ap === TURN_AP, ctx).toBe(true) // 턴 교대 시 AP 리셋
        expect(current.player.hp, ctx).toBeGreaterThanOrEqual(0)
        expect(current.monsters[fixture.monsterId].hp, ctx).toBeGreaterThanOrEqual(0)
      }
      expect(guard, ctx).toBeGreaterThan(0) // 유한 종결 — idle 감쇠·공격 하한이 보장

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

  it('도망 굴림 스펙 게이트 — d20+운 ≥ DC 10, 성공만 이탈·해소, 실패는 AP만 소모 (4절 개정)', () => {
    // RULES.md 4절 개정 (ali 확정 2026-08-07): 도망은 운 판정 성공 시에만 이탈.
    // 시드 대량 주입 (decisions/0004) — 성공/실패 양쪽 경로와 판정식 정합을 검증한다
    const { state, nodeId, monsterId } = combatFixture()
    let successes = 0
    let failures = 0
    for (let seed = 0; seed < 200; seed++) {
      const combat: CombatSession = { nodeId, monsterId, turn: 'player', ap: TURN_AP, status: 'ongoing' }
      const fled = fleeCombat(createSeededRng(seed), state, combat)
      const ctx = `시드 ${seed}`
      expect(fled.check.kind, ctx).toBe('flee')
      expect(fled.check.dc, ctx).toBe(FLEE_DC)
      // 판정식 정합 — d20 + 운 수정치 (2절 수정치 공식)
      expect(fled.check.total, ctx).toBe(fled.check.roll + fled.check.modifier)
      expect(fled.check.success, ctx).toBe(fled.check.total >= FLEE_DC)
      expect(fled.combat.ap, ctx).toBe(TURN_AP - 2) // 성공·실패 모두 2 AP 소모
      if (fled.check.success) {
        successes++
        expect(fled.combat.status, ctx).toBe('fled')
        expect(isEncounterResolved(fled.state, nodeId), ctx).toBe(true) // 이탈 = 해소 (4절)
        expect(fled.state.monsters[monsterId].hp, ctx).toBe(state.monsters[monsterId].hp)
      } else {
        failures++
        expect(fled.combat.status, ctx).toBe('ongoing') // 실패 — 전투 지속
        expect(fled.state, ctx).toBe(state) // 상태 불변 (AP는 세션 소유)
        expect(isEncounterResolved(fled.state, nodeId), ctx).toBe(false)
      }
    }
    expect(successes).toBeGreaterThan(0) // 두 경로 모두 시행됐는지
    expect(failures).toBeGreaterThan(0)
  })

  it('보스전에는 이탈이 없다 — fleeCombat이 거부한다 (RULES.md 9절 개정, ali 확정 2026-08-07)', () => {
    const base = initializeGame({ rng: createSeededRng(42), log: () => {} })
    const floor3 = base.map[2]
    const bossNodeId = floor3.endNodeId
    const staged: GameState = { ...base, currentFloor: 3, currentNodeId: bossNodeId }
    const combat: CombatSession = { nodeId: bossNodeId, monsterId: base.boss.monsterId, turn: 'player', ap: TURN_AP, status: 'ongoing' }
    expect(() => fleeCombat(createSeededRng(1), staged, combat)).toThrow()
  })

  it('종결된 전투에는 공격/도망/몬스터 턴을 시도할 수 없다', () => {
    const { state, nodeId, monsterId } = combatFixture()
    const rng = createSeededRng(7)
    const combat: CombatSession = { nodeId, monsterId, turn: 'player', ap: TURN_AP, status: 'ongoing' }
    let fled = fleeCombat(createSeededRng(11), state, combat)
    for (let seed = 12; !fled.check.success && seed < 60; seed++) {
      fled = fleeCombat(createSeededRng(seed), state, combat)
    }
    expect(fled.combat.status).toBe('fled')
    expect(() => performAttack(fled.state, fled.combat, rng)).toThrow()
    expect(() => fleeCombat(rng, fled.state, fled.combat)).toThrow()
    expect(() => performMonsterTurn(fled.state, { ...fled.combat, turn: 'monster' }, rng)).toThrow()
  })
})

describe('몬스터 턴 — 성격 수치 행동 (RULES.md 4절, decisions/0017)', () => {
  function monsterTurnCombat(): { state: GameState; combat: CombatSession } {
    const { state, nodeId, monsterId } = combatFixture()
    return { state, combat: { nodeId, monsterId, turn: 'monster', ap: TURN_AP, status: 'ongoing' } }
  }

  it('플레이어 턴에는 몬스터 턴을 수행할 수 없다', () => {
    const { state, combat } = monsterTurnCombat()
    expect(() => performMonsterTurn(state, { ...combat, turn: 'player' }, createSeededRng(1))).toThrow()
  })

  it('공격성 10·나머지 0이면 항상 공격한다 (가중치 12:0:0 — 결정적)', () => {
    const { state, combat } = monsterTurnCombat()
    const staged = withAlwaysAttack(state, combat.monsterId)
    for (let seed = 0; seed < 30; seed++) {
      const step = performMonsterTurn(staged, combat, createSeededRng(seed))
      expect(step.action, `seed=${seed}`).toBe('attack')
      expect(step.result!.attacker, `seed=${seed}`).toBe('monster')
    }
  })

  it('방어를 고르면 몬스터 방어 태세가 서고 턴이 넘어온다 (잔여 1 AP 자동 대기)', () => {
    const { state, combat } = monsterTurnCombat()
    const staged = structuredClone(state)
    // 신중함 극단 + 빈사 — defend 가중치 20 vs attack 2 (idle 0). 방어가 나오는 시드를 찾는다
    staged.monsters[combat.monsterId].persona = traitsPersona({ aggression: 0, caution: 10, whimsy: 0 })
    staged.monsters[combat.monsterId].hp = 1
    const step = (() => {
      for (let seed = 0; seed < 50; seed++) {
        const attempt = performMonsterTurn(staged, combat, createSeededRng(seed))
        if (attempt.action === 'defend') return attempt
      }
      throw new Error('방어가 나오는 시드를 찾지 못함')
    })()
    expect(step.combat.monsterDefendActive).toBe(true)
    expect(step.combat.turn).toBe('player')
    expect(step.combat.ap).toBe(TURN_AP)
    expect(step.result).toBeUndefined()

    // 몬스터 방어 태세는 플레이어의 다음 실제 공격 1회에 +5, 공격을 받으면 소모 (대칭 규약)
    const plain = performAttack(staged, { ...step.combat, monsterDefendActive: undefined }, createSeededRng(9))
    const guarded = performAttack(staged, step.combat, createSeededRng(9))
    expect(guarded.result.defense).toBe(staged.monsters[combat.monsterId].stats.defense + DEFEND_BONUS)
    expect(plain.result.defense).toBe(staged.monsters[combat.monsterId].stats.defense)
    expect(guarded.combat.monsterDefendActive).toBeUndefined()
  })

  it('우물쭈물(idle)은 연속 횟수를 누적하고, 공격·방어가 나오면 리셋된다', () => {
    const { state, combat } = monsterTurnCombat()
    const staged = structuredClone(state)
    staged.monsters[combat.monsterId].persona = traitsPersona({ aggression: 0, caution: 0, whimsy: 10 })
    const idleStep = (() => {
      for (let seed = 0; seed < 50; seed++) {
        const attempt = performMonsterTurn(staged, combat, createSeededRng(seed))
        if (attempt.action === 'idle') return attempt
      }
      throw new Error('idle이 나오는 시드를 찾지 못함')
    })()
    expect(idleStep.combat.monsterIdleStreak).toBe(1)
    expect(idleStep.combat.turn).toBe('player')
    expect(idleStep.result).toBeUndefined()
    expect(idleStep.state.player.hp).toBe(staged.player.hp) // 무행동 — 상태 불변

    // 공격이 나오면 누적이 리셋된다
    const attackState = withAlwaysAttack(staged, combat.monsterId)
    const afterAttack = performMonsterTurn(attackState, { ...combat, monsterIdleStreak: 3 }, createSeededRng(2))
    expect(afterAttack.action).toBe('attack')
    expect(afterAttack.combat.monsterIdleStreak).toBeUndefined()
  })

  it('기절한 몬스터는 행동 추첨 없이 턴을 스킵한다 (RULES.md 10절 — 주사위 미소비)', () => {
    const { state, combat } = monsterTurnCombat()
    const stunned = structuredClone(state)
    stunned.monsters[combat.monsterId].stunnedTurns = 1
    const step = performMonsterTurn(stunned, combat, createSeededRng(3))
    expect(step.stunSkipped).toEqual({ monsterId: combat.monsterId, remaining: 0 })
    expect(step.action).toBeUndefined()
    expect(step.combat.turn).toBe('player')
  })
})

describe('플레이어 고정행동 — 스펙 게이트 (RULES.md 4절: 방어·대기)', () => {
  /** 플레이어 턴의 진행 중 세션 */
  function playerTurnCombat(): { state: GameState; combat: CombatSession } {
    const { state, nodeId, monsterId } = combatFixture()
    return { state, combat: { nodeId, monsterId, turn: 'player', ap: TURN_AP, status: 'ongoing' } }
  }

  it('passPlayerTurn — 상태 변화 없이 턴만 몬스터로 넘긴다 (대기)', () => {
    const { combat } = playerTurnCombat()
    const passed = passPlayerTurn(combat)
    expect(passed).toEqual({ ...combat, turn: 'monster', ap: TURN_AP })
  })

  it('플레이어 턴이 아니거나 종결된 전투에는 턴 소비를 시도할 수 없다', () => {
    const { combat } = playerTurnCombat()
    expect(() => passPlayerTurn({ ...combat, turn: 'monster' })).toThrow()
    expect(() => passPlayerTurn({ ...combat, status: 'fled' })).toThrow()
    expect(() => performDefend({ ...combat, turn: 'monster' })).toThrow()
  })

  it('시드 50개: 방어 태세(2 AP)는 다음 몬스터 공격 1회에 방어력 +5로 계산되고, 공격을 받으면 소모된다', () => {
    for (let seed = 0; seed < 50; seed++) {
      const { state, combat } = playerTurnCombat()
      const ctx = `seed=${seed}`
      const defended = performDefend(combat)
      expect(defended.defendActive, ctx).toBe(true)
      expect(defended.turn, ctx).toBe('player') // 잔여 1 AP — 아이템 사용 여지, 턴 유지
      expect(defended.ap, ctx).toBe(1)

      // 같은 시드의 비교 굴림 — 방어 유무만 다르게 두 번 계산해 방어력 반영을 실측한다.
      // 몬스터는 항상 공격하도록 고정 (성격 추첨 배제)
      const staged = withAlwaysAttack(state, combat.monsterId)
      const monsterTurn = passPlayerTurn(defended)
      const plain = performMonsterTurn(staged, { ...monsterTurn, defendActive: undefined }, createSeededRng(seed))
      const guarded = performMonsterTurn(staged, monsterTurn, createSeededRng(seed))
      expect(guarded.result!.defense, ctx).toBe(state.player.stats.defense + DEFEND_BONUS)
      expect(plain.result!.defense, ctx).toBe(state.player.stats.defense)
      expect(guarded.result!.damage, ctx).toBe(Math.max(0, plain.result!.attackValue - guarded.result!.defense))
      // 실제 공격을 받았으니 태세는 소모 — 다음 공격에는 적용되지 않는다
      expect(guarded.combat.defendActive, ctx).toBeUndefined()
    }
  })

  it('기절 스킵 턴에는 방어 태세가 유지된다 — 실제 공격 1회를 받아야 소모 (RULES.md 10절 연계)', () => {
    const { state, combat } = playerTurnCombat()
    const stunned = withAlwaysAttack(state, combat.monsterId)
    stunned.monsters[combat.monsterId].stunnedTurns = 1
    const defended = performDefend(combat)
    const step = performMonsterTurn(stunned, passPlayerTurn(defended), createSeededRng(3))
    expect(step.stunSkipped).toBeDefined()
    expect(step.combat.defendActive).toBe(true) // 공격을 받지 않아 태세 유지
    // 스킵 후 턴은 플레이어 — 대기로 넘겨받은 몬스터의 실제 공격에 소모된다
    const next = performMonsterTurn(step.state, passPlayerTurn(step.combat), createSeededRng(4))
    expect(next.result!.defense).toBe(state.player.stats.defense + DEFEND_BONUS)
    expect(next.combat.defendActive).toBeUndefined()
  })
})
