// 전투 (RULES.md 4절)
// - 턴제 교환, 몬스터도 주사위를 굴린다 (몬스터 스탯 적용)
// - AP(Action Point, decisions/0017): 턴 시작 시 3, 이월 없음. 비용은 AP_COST.
//   AP가 0이 되거나 대기를 선언하면 턴 종료. 잔여 AP 미달 행동은 불가
// - 공격치 A = d20 + ⌊(공격자 공격력 − 10) / 2⌋
// - 피해 B = A − 피격자 방어력 (방어력은 수정치 공식을 타지 않고 원값 감산)
// - B ≤ 0 → 회피, B > 0 → B만큼 피해
// - 주도권: 동시 굴림, 큰 쪽이 주도권, 동점 재굴림
// - 몬스터 턴 행동은 성격 수치 가중 추첨 (monsterAi — LLM 없이 결정, decisions/0017)
// - 방어 태세는 양측 대칭: 다음 **실제 공격 1회**에 방어력 +5, 공격을 받아야 소모
// - 도망 등으로 한번 벗어나면 해당 인카운터는 해소 (재발동 없음)
// 전투 중 설득(자유행동)은 GM 영역 — core는 freeAction 모듈로 별도 처리.
// (설득의 3 AP는 approve 시점 차감 — 주사위 대기 중 턴 종료 유예는 스토어가 관장, 3절)

import type { GameState } from './types'
import { modifier, performCheck, rollD20, type CheckResult } from './dice'
import { decideMonsterAction, DEFAULT_TRAITS, type MonsterAction } from './monsterAi'
import { markEncounterResolved, resolveSpawnedEncounter } from './exploration'
import type { Rng } from './rng'

export type CombatSide = 'player' | 'monster'
export type CombatStatus = 'ongoing' | 'player-won' | 'player-dead' | 'fled'

/** AP 소비 행동 (RULES.md 4절 비용표) — 대기(0)는 선언 즉시 턴 종료 */
export type CombatActionKind = 'attack' | 'defend' | 'item' | 'flee' | 'free-action' | 'wait'

/** 턴 시작 시 주어지는 AP (RULES.md 4절, decisions/0017) — 이월 없음 */
export const TURN_AP = 3

/** 행동별 AP 비용 (RULES.md 4절 비용표) */
export const AP_COST: Record<CombatActionKind, number> = {
  attack: 3,
  defend: 2,
  item: 1,
  flee: 2,
  'free-action': 3,
  wait: 0,
}

export interface CombatSession {
  nodeId: string
  monsterId: string
  turn: CombatSide
  /** 현재 턴 주체의 잔여 AP — 턴 교대 시 TURN_AP로 리셋 */
  ap: number
  status: CombatStatus
  /**
   * 플레이어 방어 태세 (RULES.md 4절) — 몬스터의 다음 **실제 공격 1회**에 방어력
   * +DEFEND_BONUS. 공격을 받아야 소모되므로 기절 스킵 턴에는 유지된다
   */
  defendActive?: boolean
  /** 몬스터 방어 태세 — 플레이어와 대칭 (다음 실제 공격 1회, decisions/0017) */
  monsterDefendActive?: boolean
  /** 몬스터 연속 우물쭈물 횟수 — idle 가중치 감쇠 입력 (monsterAi) */
  monsterIdleStreak?: number
  /**
   * GM 소환 전투의 하위 식별자 (TriggeredEncounter.spawned.id) — 있으면 승리·도망 해소가
   * 노드가 아니라 소환 pending만 걷어낸다 (노드에 원래 배치된 조우 보존 — RULES.md 10절)
   */
  spawnId?: string
}

/** 잔여 AP로 해당 행동이 가능한가 — UI 활성화·스토어 가드 공용 */
export function canAfford(combat: CombatSession, action: CombatActionKind): boolean {
  return combat.ap >= AP_COST[action]
}

/**
 * 플레이어 행동의 AP 차감 — 잔여가 남으면 턴 유지. 0이 되어도 여기서 턴을 넘기지 않는다
 * (공격은 해소와 함께, 아이템·설득은 호출자가 시점을 관장 — 주사위 대기 유예 등)
 */
export function spendAp(combat: CombatSession, action: CombatActionKind): CombatSession {
  if (combat.status !== 'ongoing') throw new Error(`종결된 전투에서 AP 소비 시도: ${combat.status}`)
  if (combat.turn !== 'player') throw new Error('플레이어 턴이 아닌데 AP 소비 시도')
  if (!canAfford(combat, action)) throw new Error(`AP 부족: ${action} (잔여 ${combat.ap})`)
  return { ...combat, ap: combat.ap - AP_COST[action] }
}

/** 턴 교대 — AP 리셋 (이월 없음) */
function handTurnTo(combat: CombatSession, side: CombatSide): CombatSession {
  return { ...combat, turn: side, ap: TURN_AP }
}

export interface InitiativeResult {
  playerRoll: number
  monsterRoll: number
  first: CombatSide
  /** 동점으로 재굴림한 횟수 */
  rerolls: number
}

export interface AttackResult {
  attacker: CombatSide
  roll: number
  /** A = d20 + 공격 수정치 */
  attackValue: number
  /** 피해 계산에 실제 쓰인 피격자 방어력 — 방어 태세 보정 포함 (로그 표기용) */
  defense: number
  /** B = A − 방어력 (0 미만은 0으로 절사) */
  damage: number
  evaded: boolean
}

/** 방어 태세의 방어력 보정 (RULES.md 4절) */
export const DEFEND_BONUS = 5

/** 주도권 결정 — 동시 굴림, 동점이면 차이가 날 때까지 재굴림 */
export function rollInitiative(rng: Rng): InitiativeResult {
  let rerolls = 0
  for (;;) {
    const playerRoll = rollD20(rng)
    const monsterRoll = rollD20(rng)
    if (playerRoll !== monsterRoll) {
      return { playerRoll, monsterRoll, first: playerRoll > monsterRoll ? 'player' : 'monster', rerolls }
    }
    rerolls++
  }
}

/** 전투 세션 시작 (인카운터 발동 시). spawnId는 GM 소환 전투일 때만 */
export function startCombat(rng: Rng, nodeId: string, monsterId: string, spawnId?: string): {
  combat: CombatSession
  initiative: InitiativeResult
} {
  const initiative = rollInitiative(rng)
  return {
    combat: { nodeId, monsterId, turn: initiative.first, ap: TURN_AP, status: 'ongoing', ...(spawnId ? { spawnId } : {}) },
    initiative,
  }
}

/** 단일 공격 해소 — 명중 판정 없이 한 굴림으로 피해까지 확정 (플레이어·몬스터 동일 공식) */
export function resolveAttack(rng: Rng, attackerAttack: number, defenderDefense: number): Omit<AttackResult, 'attacker'> {
  const roll = rollD20(rng)
  const attackValue = roll + modifier(attackerAttack)
  const damage = Math.max(0, attackValue - defenderDefense)
  return { roll, attackValue, defense: defenderDefense, damage, evaded: damage === 0 }
}

export interface AttackStep {
  state: GameState
  combat: CombatSession
  result: AttackResult
}

/** 플레이어 공격 (3 AP — 턴 전체). 해소와 함께 턴 교대, 처치 시 상태 종결 */
export function performAttack(state: GameState, combat: CombatSession, rng: Rng): AttackStep {
  if (combat.turn !== 'player') throw new Error('몬스터 턴의 공격은 performMonsterTurn 소관')
  let nextCombat = spendAp(combat, 'attack')

  let next = structuredClone(state)
  const monster = next.monsters[combat.monsterId]
  // 몬스터 방어 태세는 실제 공격 1회를 받아야 소모된다 — 회피돼도 소모 (플레이어와 대칭)
  const defense = monster.stats.defense + (combat.monsterDefendActive ? DEFEND_BONUS : 0)
  delete nextCombat.monsterDefendActive
  const result = { attacker: 'player' as const, ...resolveAttack(rng, next.player.stats.attack, defense) }
  monster.hp = Math.max(0, monster.hp - result.damage)
  if (monster.hp === 0) {
    nextCombat.status = 'player-won'
    next.playHistory.defeatedMonsterIds.push(monster.id)
    // 사전 생성된 처치 드랍을 노드에 남긴다 (RULES.md 7절) — 회수는 pickupTreasure
    const node = next.map.flatMap((f) => f.nodes).find((n) => n.id === combat.nodeId)
    if (node) node.treasure.push(...monster.drops)
    // 소환 전투 해소는 노드가 아니라 소환 pending만 — 원래 배치 조우 보존 (RULES.md 10절)
    next = combat.spawnId ? resolveSpawnedEncounter(next, combat.spawnId) : markEncounterResolved(next, combat.nodeId)
  } else {
    nextCombat = handTurnTo(nextCombat, 'monster') // 공격 3 = 턴 전체 — AP 0으로 자동 대기
  }
  return { state: next, combat: nextCombat, result }
}

export interface MonsterTurnStep {
  state: GameState
  combat: CombatSession
  /** 성격 수치 추첨으로 고른 행동 — stunSkipped 턴에는 없다 (decisions/0017) */
  action?: MonsterAction
  /** action이 attack일 때만 존재 */
  result?: AttackResult
  /** 몬스터가 기절(GM stun-monster)로 턴을 넘겼다 — 잔여 턴 감소 후 반환 (RULES.md 10절) */
  stunSkipped?: { monsterId: string; remaining: number }
}

/**
 * 몬스터 턴 전체 해소 — 행동은 성격 수치 가중 추첨 (monsterAi, LLM 미경유).
 * 공격(3)·우물쭈물(0)은 그대로 턴 종료, 방어(2)는 잔여 1 AP로 가능한 행동이 없어
 * 자동 대기 — 어느 쪽이든 몬스터 턴은 행동 1개로 끝난다 (RULES.md 4절)
 */
export function performMonsterTurn(state: GameState, combat: CombatSession, rng: Rng): MonsterTurnStep {
  if (combat.status !== 'ongoing') throw new Error(`종결된 전투에 몬스터 턴 시도: ${combat.status}`)
  if (combat.turn !== 'monster') throw new Error('몬스터 턴이 아닌데 몬스터 턴 시도')

  const next = structuredClone(state)
  const monster = next.monsters[combat.monsterId]
  let nextCombat: CombatSession = { ...combat }

  // 기절한 몬스터는 턴을 스킵한다 — 주사위 미소비 (같은 시드의 이후 굴림이 밀리지 않게 명시)
  if ((monster.stunnedTurns ?? 0) > 0) {
    monster.stunnedTurns = (monster.stunnedTurns ?? 0) - 1
    return {
      state: next,
      combat: handTurnTo(nextCombat, 'player'),
      stunSkipped: { monsterId: monster.id, remaining: monster.stunnedTurns },
    }
  }

  const traits = monster.persona?.traits ?? DEFAULT_TRAITS
  const hpRatio = monster.hp / monster.stats.vitality
  const action = decideMonsterAction(traits, hpRatio, combat.monsterIdleStreak ?? 0, rng)

  if (action === 'attack') {
    delete nextCombat.monsterIdleStreak
    // 플레이어 방어 태세는 실제 공격 1회를 받아야 소모된다 — 회피돼도 소모 (태세가 회피를 만든 것)
    const defense = next.player.stats.defense + (combat.defendActive ? DEFEND_BONUS : 0)
    delete nextCombat.defendActive
    const result = { attacker: 'monster' as const, ...resolveAttack(rng, monster.stats.attack, defense) }
    next.player.hp = Math.max(0, next.player.hp - result.damage)
    if (next.player.hp === 0) {
      nextCombat.status = 'player-dead' // 엔딩 처리는 ending 모듈 몫
    } else {
      nextCombat = handTurnTo(nextCombat, 'player')
    }
    return { state: next, combat: nextCombat, action, result }
  }

  if (action === 'defend') {
    delete nextCombat.monsterIdleStreak
    nextCombat.monsterDefendActive = true
    return { state: next, combat: handTurnTo(nextCombat, 'player'), action }
  }

  // idle — 우물쭈물. 연속 횟수를 기록해 다음 턴 idle 가중치를 감쇠한다 (monsterAi)
  nextCombat.monsterIdleStreak = (combat.monsterIdleStreak ?? 0) + 1
  return { state: next, combat: handTurnTo(nextCombat, 'player'), action }
}

/**
 * 대기 — 선언 즉시 턴 종료 (0 AP, RULES.md 4절). 아이템·설득으로 AP가 0이 된 뒤의
 * 자동 턴 종료도 이 함수를 탄다 (호출자가 시점을 관장 — 주사위 대기 유예 등)
 */
export function passPlayerTurn(combat: CombatSession): CombatSession {
  if (combat.status !== 'ongoing') throw new Error(`종결된 전투에 턴 소비 시도: ${combat.status}`)
  if (combat.turn !== 'player') throw new Error('플레이어 턴이 아닌데 턴 소비 시도')
  return handTurnTo(combat, 'monster')
}

/**
 * 방어 (RULES.md 4절) — 2 AP. 다음 몬스터 공격 1회에 방어력 +DEFEND_BONUS.
 * 턴을 여기서 넘기지 않는다 — 첫 행동 방어(잔여 1 AP)는 아이템 사용 여지가 남고,
 * 아이템(1)→방어(2) 조합으로 AP가 0이 되면 스토어가 자동 대기로 턴을 종료한다
 * (자동 턴 종료는 AP 0에서만 — 잔여 1로 쓸 행동이 없으면 유저가 대기를 선언)
 */
export function performDefend(combat: CombatSession): CombatSession {
  return { ...spendAp(combat, 'defend'), defendActive: true }
}

/** 도망 판정 DC — d20 + 운 수정치 ≥ 10 (RULES.md 4절 개정, ali 확정 2026-08-07) */
export const FLEE_DC = 10

/**
 * 도망 (2 AP) — **운 판정 성공 시에만** 이탈한다 (4절 개정, ali 확정 2026-08-07):
 * `d20 + 운 수정치 ≥ FLEE_DC`. 실패하면 AP만 소모하고 전투가 지속된다 (AP 소진 시
 * 자동 턴 전환은 기존 규약 — 스토어 소유). 성공 시 해당 인카운터는 해소 판정 (기존 4절).
 * **보스전에는 이탈이 없다** (9절 개정 — UI가 버튼을 내리지만 core도 가드한다).
 * 잔여 AP < 2면 이번 턴에는 도망칠 수 없다 (spendAp가 거부)
 */
export function fleeCombat(
  rng: Rng,
  state: GameState,
  combat: CombatSession,
): { state: GameState; combat: CombatSession; check: CheckResult } {
  if (combat.monsterId === state.boss.monsterId) {
    throw new Error('보스전에는 이탈이 없다 (RULES.md 9절)')
  }
  const spent = spendAp(combat, 'flee')
  const check = performCheck(rng, 'flee', state.player.stats, FLEE_DC)
  if (!check.success) {
    // 실패 — 퇴로가 막혔다: AP만 소모, 전투 지속 (턴 전환은 AP 규약대로 스토어가)
    return { state, combat: spent, check }
  }
  const fled: CombatSession = { ...spent, status: 'fled' }
  // 소환 전투 도망도 해당 소환만 해소 — 노드에 원래 배치된 조우는 남는다 (RULES.md 10절)
  return {
    state: combat.spawnId ? resolveSpawnedEncounter(state, combat.spawnId) : markEncounterResolved(state, combat.nodeId),
    combat: fled,
    check,
  }
}
