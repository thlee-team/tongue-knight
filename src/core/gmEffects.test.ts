// GM effects 채널 스펙 게이트 (RULES.md 10절, decisions/0010)
// - 스키마가 곧 권한: 검증 한도표·흐름형 1개 제한·상태 기준 ID 검증
// - 적용 순서 고정: 정산 → 장면 조작 → 흐름 제어 (수치 정산은 대상별 합산 1회 적용)

import { describe, expect, it } from 'vitest'
import { initializeGame } from './initializeGame'
import { createSeededRng, type Rng } from './rng'
import { checkEnding } from './ending'
import { fleeCombat, performAttack, performMonsterTurn } from './combat'
import { loadSave } from './snapshot'
import { freeActionContextKey, remainingFreeActionUses } from './freeAction'
import { canAdvanceFloor } from './exploration'
import {
  applyEffects,
  effectsFromStateChanges,
  validateEffects,
  type EffectContext,
  type GMEffect,
} from './gmEffects'
import type { GameState, Persona } from './types'
import type { StateChanges } from './stateChanges'

const CTX: EffectContext = { engagedMonsterId: null }
/** 소환수 절차 생성용 주입 rng — 각 호출마다 새로 만들어 테스트 간 독립 유지 */
const rng4 = (): Rng => createSeededRng(7)

/** GM이 창조해 제시하는 소환수 페르소나 픽스처 (LORE.md 4절 구조) */
const SPAWN_PERSONA: Persona = {
  name: '뼈다귀 스켈레톤 덜그럭',
  role: '파묻힌 광부의 유해',
  personality: '잠을 깨우면 몹시 언짢아한다',
  want: '도로 흙 속에서 자는 것',
  weakness: '자장가 비슷한 소리에 약하다',
  habit: '턱뼈를 딱딱 부딪친다',
  flaw: '자기 갈비뼈 개수를 세다 만다',
  traits: { aggression: 6, caution: 2, whimsy: 6 },
}
/** 소환 돌입 서술 — 독립 인카운터라 노드 인트로 대신 GM이 스폰 시점에 제공 */
const SPAWN_INTRO = '흙더미가 들썩이더니 뼈다귀 손이 불쑥 튀어나온다.'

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
    const spawn = validateEffects(state, [{ type: 'spawn-encounter', persona: SPAWN_PERSONA, intro: SPAWN_INTRO }], engaged)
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

  it('spawn-encounter는 페르소나 7필드·돌입 서술이 전부 있어야 한다 — 소환은 GM이 전부 창조 (khai 결정)', () => {
    const state = newGame()
    const missingPersona = validateEffects(
      state,
      [{ type: 'spawn-encounter', persona: { name: '덜그럭' } as unknown as Persona, intro: SPAWN_INTRO }],
      CTX,
    )
    expect(missingPersona.ok).toBe(false)
    if (!missingPersona.ok) expect(missingPersona.rejudgeReason).toContain('persona')
    const missingIntro = validateEffects(
      state,
      [{ type: 'spawn-encounter', persona: SPAWN_PERSONA, intro: '  ' } as GMEffect],
      CTX,
    )
    expect(missingIntro.ok).toBe(false)
    if (!missingIntro.ok) expect(missingIntro.rejudgeReason).toContain('intro')
    expect(validateEffects(state, [{ type: 'spawn-encounter', persona: SPAWN_PERSONA, intro: SPAWN_INTRO }], CTX).ok).toBe(true)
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

  it('flags.set이 배열이면 검증 단계에서 위반이다 — 적용 단계 예외로 새지 않게 (Codex 리뷰 PR #30)', () => {
    const result = validateEffects(newGame(), [{ type: 'flags', set: [true] } as unknown as GMEffect], CTX)
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.rejudgeReason).toContain('flags')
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
      rng4(),
    )
    expect(next.player.hp).toBe(state.player.hp - 3)
    expect(next.currentNodeId).toBe(target)
    expect(next.currentFloor).toBe(2)
    expect(next.discoveredNodeIds).toContain(target)
    expect(next.playHistory.reachedFloor).toBe(2)
  })

  it('수치 정산은 대상별 합산을 1회만 적용한다 — 분할 순서로 클램프가 왜곡되지 않는다 (Codex 리뷰 PR #30)', () => {
    const state = newGame() // 시작 HP = 생명력(상한)
    expect(state.player.hp).toBe(state.player.stats.vitality)
    // 상한에서 [+5, -5]: 순차 적용이면 +5가 클램프되어 순 -5가 된다 — 합산 0이어야 한다
    const plusFirst = applyEffects(
      state,
      [
        { type: 'stats', changes: { hp: 5 } },
        { type: 'stats', changes: { hp: -5 } },
      ],
      CTX,
      rng4(),
    ).state
    expect(plusFirst.player.hp).toBe(state.player.hp)
    // 몬스터도 동일 — 상한(생명력)에서 [+5, -5] 합산 0
    const monsterId = normalMonsterId(state)
    const adjusted = applyEffects(
      state,
      [
        { type: 'adjust-monster-hp', monsterId, delta: 5 },
        { type: 'adjust-monster-hp', monsterId, delta: -5 },
      ],
      CTX,
      rng4(),
    ).state
    expect(adjusted.monsters[monsterId].hp).toBe(state.monsters[monsterId].hp)
  })

  it('adjust-monster-hp는 하한 1 — GM 약화로는 처치할 수 없다', () => {
    const state = newGame()
    const monsterId = normalMonsterId(state)
    let current = state
    for (let i = 0; i < 10; i++) {
      current = applyEffects(current, [{ type: 'adjust-monster-hp', monsterId, delta: -5 }], CTX, rng4()).state
    }
    expect(current.monsters[monsterId].hp).toBe(1)
    // 상한은 생명력 — 과회복 불가
    const healed = applyEffects(current, [{ type: 'adjust-monster-hp', monsterId, delta: 5 }], CTX, rng4()).state
    expect(healed.monsters[monsterId].hp).toBeLessThanOrEqual(healed.monsters[monsterId].stats.vitality)
  })

  it('stun-monster: 몬스터 턴이 스킵되고 잔여 턴이 줄어든다 (주사위 미소비)', () => {
    const rng = createSeededRng(7)
    const state = structuredClone(newGame())
    const monsterId = normalMonsterId(state)
    // 기절 소진 후 행동을 결정적으로 — 항상 공격 (공격성 10·나머지 0, decisions/0017)
    state.monsters[monsterId].persona = { ...SPAWN_PERSONA, traits: { aggression: 10, caution: 0, whimsy: 0 } }
    const stunned = applyEffects(state, [{ type: 'stun-monster', monsterId, turns: 2 }], CTX, rng4()).state
    const combat = { nodeId: stunned.currentNodeId, monsterId, turn: 'monster' as const, ap: 3, status: 'ongoing' as const }

    const step1 = performMonsterTurn(stunned, combat, rng)
    expect(step1.stunSkipped).toEqual({ monsterId, remaining: 1 })
    expect(step1.result).toBeUndefined()
    expect(step1.combat.turn).toBe('player')

    const step2 = performMonsterTurn(step1.state, { ...step1.combat, turn: 'monster' }, rng)
    expect(step2.stunSkipped).toEqual({ monsterId, remaining: 0 })

    // 기절 소진 후에는 정상 공격
    const step3 = performMonsterTurn(step2.state, { ...step2.combat, turn: 'monster' }, rng)
    expect(step3.stunSkipped).toBeUndefined()
    expect(step3.result!.attacker).toBe('monster')
  })

  it('resolve-encounter: 현재 노드가 해소되고 pending 인카운터도 풀린다', () => {
    const state = structuredClone(newGame())
    const monsterId = normalMonsterId(state)
    state.pendingFollowUpEncounter = { kind: 'combat', nodeId: state.currentNodeId, monsterId }
    const { state: next } = applyEffects(state, [{ type: 'resolve-encounter' }], CTX, rng4())
    expect(next.resolvedNodeIds).toContain(state.currentNodeId)
    expect(next.pendingFollowUpEncounter).toBeNull()
  })

  it('reveal-nodes: fog 제거 — 발견 목록에 중복 없이 추가된다', () => {
    const state = newGame()
    const hidden = state.map[2].nodes.map((n) => n.id)
    const { state: next } = applyEffects(state, [{ type: 'reveal-nodes', nodeIds: [...hidden, hidden[0]] }], CTX, rng4())
    for (const id of hidden) expect(next.discoveredNodeIds).toContain(id)
    expect(next.discoveredNodeIds.filter((id) => id === hidden[0])).toHaveLength(1)
  })

  it('spawn-encounter: GM 페르소나 + core 절차 스탯의 신규 개체가 등록되고 전투가 발동한다', () => {
    const state = newGame()
    const before = Object.keys(state.monsters).length
    const { state: next, triggered } = applyEffects(state, [{ type: 'spawn-encounter', persona: SPAWN_PERSONA, intro: SPAWN_INTRO }], CTX, rng4())
    // 신규 개체 — 초기화 몬스터를 재사용하지 않으므로 원본 인카운터와 상태를 공유하지 않는다
    expect(Object.keys(next.monsters)).toHaveLength(before + 1)
    const spawnedId = triggered!.monsterId!
    expect(state.monsters[spawnedId]).toBeUndefined()
    const spawned = next.monsters[spawnedId]
    expect(spawned.persona).toEqual(SPAWN_PERSONA) // 페르소나는 GM 제시
    expect(spawned.hp).toBe(spawned.stats.vitality) // 스탯·드랍은 절차 생성 (RULES.md 4절)
    // spawned 표식 + GM 돌입 서술 동봉 — 소비자가 노드 준비 인트로를 재사용하지 않는 근거
    expect(triggered).toEqual({
      kind: 'combat',
      nodeId: state.currentNodeId,
      monsterId: spawnedId,
      spawned: { id: spawnedId, intro: SPAWN_INTRO },
    })
    expect(next.pendingFollowUpEncounter).toEqual(triggered)
  })

  it('소환 인카운터는 자유행동 컨텍스트도 독립이다 — 같은 노드 재소환이 잔여 횟수를 물려받지 않는다 (Codex 리뷰 PR #30)', () => {
    const state = structuredClone(newGame())
    // 이 노드의 체류·후속 컨텍스트를 이미 소진한 상황
    state.freeActionUsed[state.currentNodeId] = 3
    state.freeActionUsed[`${state.currentNodeId}#follow-up`] = 3
    const first = applyEffects(state, [{ type: 'spawn-encounter', persona: SPAWN_PERSONA, intro: SPAWN_INTRO }], CTX, rng4()).state
    const firstKey = freeActionContextKey(first)
    expect(firstKey).toContain('#spawn-') // 소환 개체 id 포함 컨텍스트
    expect(remainingFreeActionUses(first)).toBe(3) // 새 인카운터 = 새 3회
    // 첫 소환을 소진·해소한 뒤 같은 노드에 재소환 — 또 다른 독립 컨텍스트
    const consumed = structuredClone(first)
    consumed.freeActionUsed[firstKey] = 3
    consumed.pendingFollowUpEncounter = null
    const second = applyEffects(consumed, [{ type: 'spawn-encounter', persona: SPAWN_PERSONA, intro: SPAWN_INTRO }], CTX, rng4()).state
    expect(freeActionContextKey(second)).not.toBe(firstKey)
    expect(remainingFreeActionUses(second)).toBe(3)
  })

  it('spawn-encounter ID는 기존과 충돌하지 않고, 같은 시드면 재현된다', () => {
    const state = newGame()
    const first = applyEffects(state, [{ type: 'spawn-encounter', persona: SPAWN_PERSONA, intro: SPAWN_INTRO }], CTX, rng4())
    const again = applyEffects(state, [{ type: 'spawn-encounter', persona: SPAWN_PERSONA, intro: SPAWN_INTRO }], CTX, rng4())
    expect(first.triggered!.monsterId).toBe(again.triggered!.monsterId) // 결정적
    // 소환된 상태에서 또 소환하면(다음 턴) 새 ID
    const resolved = { ...first.state, pendingFollowUpEncounter: null }
    const second = applyEffects(resolved, [{ type: 'spawn-encounter', persona: SPAWN_PERSONA, intro: SPAWN_INTRO }], CTX, rng4())
    expect(second.triggered!.monsterId).not.toBe(first.triggered!.monsterId)
  })

  it('소환 전투 해소(처치·도망)는 노드와 분리된다 — 원래 배치 조우가 보존된다 (khai 결정 2026-08-05)', () => {
    // 미해소 전투 노드 위에서 소환된 전투를 구성 (원래 배치 조우 보존 검증)
    const base = newGame()
    const encounterNode = base.map
      .flatMap((f) => f.nodes)
      .find((n) => n.content.type === 'encounter' && n.content.kind === 'combat')!
    const floor = base.map.find((f) => f.nodes.some((n) => n.id === encounterNode.id))!
    const staged = { ...base, currentFloor: floor.floor, currentNodeId: encounterNode.id }
    const { state: spawned, triggered } = applyEffects(
      staged,
      [{ type: 'spawn-encounter', persona: SPAWN_PERSONA, intro: SPAWN_INTRO }],
      CTX,
      rng4(),
    )
    const spawnId = triggered!.kind !== 'boss' ? triggered!.spawned!.id : ''
    const combat = { nodeId: encounterNode.id, monsterId: triggered!.monsterId!, turn: 'player' as const, ap: 3, status: 'ongoing' as const, spawnId }

    // 처치: 소환 pending만 소멸 — 노드는 미해소 그대로 (원래 교섭이 이어진다)
    const weakened = structuredClone(spawned)
    weakened.monsters[combat.monsterId].hp = 1
    weakened.player.stats.attack = 20 // 최소 굴림에도 확정 처치 (d20≥1 + 수정치5 > 방어 최대)
    const win = performAttack(weakened, combat, createSeededRng(3))
    expect(win.combat.status).toBe('player-won')
    expect(win.state.pendingFollowUpEncounter).toBeNull() // 소환 해소 = pending 소멸
    expect(win.state.resolvedNodeIds).not.toContain(encounterNode.id) // 원래 배치 조우 보존

    // 도망: 동일 — 해당 소환만 해소 (RULES.md 4절의 전투 이탈 해소는 소환 인스턴스에 적용).
    // 도망 굴림(4절 개정) 도입으로 성공 시드를 찾아 검증한다
    let fled = fleeCombat(createSeededRng(11), spawned, combat)
    for (let seed = 12; !fled.check.success && seed < 60; seed++) {
      fled = fleeCombat(createSeededRng(seed), spawned, combat)
    }
    expect(fled.check.success).toBe(true)
    expect(fled.state.pendingFollowUpEncounter).toBeNull()
    expect(fled.state.resolvedNodeIds).not.toContain(encounterNode.id)
  })

  it('소환 pending 중에는 층 이동 불가 — pending이 층을 넘어 스냅샷에 박제되지 않는다 (셀프리뷰)', () => {
    const state = structuredClone(newGame())
    state.currentNodeId = state.map[0].endNodeId // 1층 사다리 위
    expect(canAdvanceFloor(state)).toBe(true)
    const { state: spawned } = applyEffects(
      state,
      [{ type: 'spawn-encounter', persona: SPAWN_PERSONA, intro: SPAWN_INTRO }],
      CTX,
      rng4(),
    )
    expect(canAdvanceFloor(spawned)).toBe(false) // moveToNode와 같은 원칙 — core가 강제
  })

  it('중복 resolve-encounter는 1회만 적용된다 — 2번째가 노드로 낙하하지 않는다 (Codex 리뷰 PR #30)', () => {
    const state = newGame()
    const { state: spawned } = applyEffects(
      state,
      [{ type: 'spawn-encounter', persona: SPAWN_PERSONA, intro: SPAWN_INTRO }],
      CTX,
      rng4(),
    )
    const { state: resolved } = applyEffects(
      spawned,
      [{ type: 'resolve-encounter' }, { type: 'resolve-encounter' }],
      CTX,
      rng4(),
    )
    expect(resolved.pendingFollowUpEncounter).toBeNull() // 소환은 해소
    expect(resolved.resolvedNodeIds).not.toContain(state.currentNodeId) // 노드는 보존
  })

  it('보스 노드 위 소환수는 resolve-encounter로 해소할 수 있다 — 보스 차단은 노드 대상에만 (Codex 리뷰 PR #30)', () => {
    const state = structuredClone(newGame())
    state.currentFloor = 3
    state.currentNodeId = state.map[2].endNodeId // 보스 노드
    const { state: spawned } = applyEffects(
      state,
      [{ type: 'spawn-encounter', persona: SPAWN_PERSONA, intro: SPAWN_INTRO }],
      CTX,
      rng4(),
    )
    expect(validateEffects(spawned, [{ type: 'resolve-encounter' }], CTX).ok).toBe(true) // 소환 대상 — 허용
    const { state: resolved } = applyEffects(spawned, [{ type: 'resolve-encounter' }], CTX, rng4())
    expect(resolved.pendingFollowUpEncounter).toBeNull() // 소환만 해소
    expect(resolved.resolvedNodeIds).not.toContain(state.currentNodeId) // 보스 인카운터 보존
    // 소환이 없는 보스 노드는 여전히 차단
    expect(validateEffects(resolved, [{ type: 'resolve-encounter' }], CTX).ok).toBe(false)
  })

  it('resolve-encounter가 소환 pending을 해소해도 노드의 원래 조우는 남는다', () => {
    const state = newGame()
    const { state: spawned } = applyEffects(
      state,
      [{ type: 'spawn-encounter', persona: SPAWN_PERSONA, intro: SPAWN_INTRO }],
      CTX,
      rng4(),
    )
    const { state: resolved } = applyEffects(spawned, [{ type: 'resolve-encounter' }], CTX, rng4())
    expect(resolved.pendingFollowUpEncounter).toBeNull()
    expect(resolved.resolvedNodeIds).not.toContain(state.currentNodeId)
  })

  it('같은 노드로의 teleport도 teleported 플래그가 선다 — 세션 정리 기준 (Codex 리뷰 PR #30)', () => {
    const state = newGame()
    const result = applyEffects(state, [{ type: 'teleport', nodeId: state.currentNodeId }], CTX, rng4())
    expect(result.teleported).toBe(true)
    expect(result.state.currentNodeId).toBe(state.currentNodeId)
  })

  it('teleport로 미해소 인카운터 노드에 떨어지면 인카운터가 발동한다 (진입 시맨틱)', () => {
    const state = newGame()
    const encounterNode = state.map
      .flatMap((f) => f.nodes)
      .find((n) => n.content.type === 'encounter' && n.content.kind === 'combat')!
    const { state: next, triggered } = applyEffects(state, [{ type: 'teleport', nodeId: encounterNode.id }], CTX, rng4())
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
    const first = applyEffects(state, [{ type: 'teleport', nodeId: floor2First }], CTX, rng4()).state
    expect(first.saves.floorStart[2]?.currentNodeId).toBe(floor2First)
    // 이 층에서 gameover가 나도 "이 층 처음에서" 로드가 성립한다
    expect(loadSave(first, 'floor-start').currentNodeId).toBe(floor2First)
    // 재순간이동은 층 처음이 아니다 — 기존 슬롯 유지
    const second = applyEffects(first, [{ type: 'teleport', nodeId: floor2Second }], CTX, rng4()).state
    expect(second.saves.floorStart[2]?.currentNodeId).toBe(floor2First)
  })

  it('ending: gmEnding이 저장되고 checkEnding이 최우선으로 반환한다 (decisions/0011)', () => {
    const state = newGame()
    const { state: next } = applyEffects(
      state,
      [{ type: 'ending', ending: { type: 'gameover', cause: '겁에 질려 광산을 떠났다' } }],
      CTX,
      rng4(),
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
      rng4(),
    )
    expect(next.notes).toContain('그르목은 장부를 못 읽는다')
    expect(next.player.inventory.some((s) => s?.name === '회복 물약' && s.effect === 5)).toBe(true)
    expect(next.flags.promisedPeace).toBe(true)
  })

  // RULES.md 7절 재화·중첩 — effects items 채널의 수량 객체 표기 (khai 결정 2026-08-05)
  it('items 수량 객체 {name, count}가 effects 채널로 검증·적용된다 (골드 지급·회수)', () => {
    const state = newGame()
    const gold = () => state.player.inventory.find((s) => s?.name === '골드')

    const paid = applyEffects(
      state,
      [{ type: 'items', add: [{ name: '골드', count: 5 }] }],
      CTX,
      rng4(),
    )
    const goldAfter = paid.state.player.inventory.find((s) => s?.name === '골드')
    expect(goldAfter?.count).toBe((gold()?.count ?? 0) + 5)

    const spent = applyEffects(
      paid.state,
      [{ type: 'items', remove: [{ name: '골드', count: 4 }] }],
      CTX,
      rng4(),
    )
    const goldSpent = spent.state.player.inventory.find((s) => s?.name === '골드')
    expect(goldSpent?.count).toBe((goldAfter?.count ?? 0) - 4)
  })

  it('items 객체 표기의 형태 위반은 재판단으로 반려된다 (count 0·name 없음)', () => {
    const state = newGame()
    for (const bad of [[{ name: '골드', count: 0 }], [{ count: 3 }]]) {
      const validation = validateEffects(state, [{ type: 'items', add: bad }] as never, CTX)
      expect(validation.ok, JSON.stringify(bad)).toBe(false)
    }
  })

  // RULES.md 7절 스택 상한 (khai 결정 2026-08-06) — effects 채널도 같은 한도를 강제
  it('스택 상한을 넘는 지급은 effects 검증에서 반려된다 (골드 999·포션 10)', () => {
    const state = newGame()
    const over = validateEffects(state, [{ type: 'items', add: [{ name: '골드', count: 1000 }] }] as never, CTX)
    expect(over.ok).toBe(false)
    if (!over.ok) expect(over.rejudgeReason).toContain('스택 상한')
    const fine = validateEffects(state, [{ type: 'items', add: [{ name: '골드', count: 999 }] }] as never, CTX)
    expect(fine.ok).toBe(true)
  })

  it('시드 대량 주입: 어느 판이든 teleport 진입 시맨틱 불변식이 성립한다', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const state = newGame(seed)
      const pick = createSeededRng(seed * 101)
      const nodes = state.map.flatMap((f) => f.nodes)
      const target = nodes[Math.floor(pick() * nodes.length)]
      const { state: next } = applyEffects(state, [{ type: 'teleport', nodeId: target.id }], CTX, rng4())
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
    const { state: next } = applyEffects(state, effects, CTX, rng4())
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
