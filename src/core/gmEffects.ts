// GM 행위(effects) 채널 (RULES.md 10절, decisions/0010)
// - 스키마가 곧 권한: 이 유니온에 없는 행위는 GM이 표현할 수 없다.
// - 검증은 후보 목록과 무관하게 **상태 기준**으로 한다 (LLM ID 환각 방어의 최종선).
//   위반은 사유를 모아 재판단(rejudge) 요청으로 — stateChanges ±5 프로토콜의 일반화.
// - 적용 순서는 배열 순서와 무관하게 정산 → 장면 조작 → 흐름 제어로 core가 고정한다
//   (teleport와 hp 정산이 함께 오면 순서가 결과를 바꾸므로).
// - 흐름 제어형(spawn-encounter/teleport/ending)은 응답당 최대 1개.

import type { EndingInfo, GameState, TriggeredEncounter } from './types'
import { markEncounterResolved, teleportToNode } from './exploration'
import {
  STATE_CHANGE_LIMIT,
  applyStateChanges,
  type StatChangeKey,
  type StateChanges,
} from './stateChanges'

export const STUN_TURNS_MIN = 1
export const STUN_TURNS_MAX = 3

export type GMEffect =
  // ── 정산형 ──
  | { type: 'stats'; changes: Partial<Record<StatChangeKey, number>> }
  | { type: 'items'; add?: string[]; remove?: string[] }
  | { type: 'flags'; set: Record<string, boolean> }
  | { type: 'note'; text: string }
  // ── 장면 조작형 ──
  | { type: 'adjust-monster-hp'; monsterId: string; delta: number }
  | { type: 'stun-monster'; monsterId: string; turns: number }
  | { type: 'resolve-encounter' }
  | { type: 'reveal-nodes'; nodeIds: string[] }
  // ── 흐름 제어형 (응답당 최대 1개) ──
  | { type: 'spawn-encounter'; monsterId: string }
  | { type: 'teleport'; nodeId: string }
  | { type: 'ending'; ending: EndingInfo }

const FLOW_TYPES: readonly string[] = ['spawn-encounter', 'teleport', 'ending']
const SCENE_TYPES: readonly string[] = ['adjust-monster-hp', 'stun-monster', 'resolve-encounter', 'reveal-nodes']

/** 검증 컨텍스트 — core 상태 밖의 세션 정보 (전투 세션은 스토어 소유라 인자로 받는다) */
export interface EffectContext {
  /** 진행 중 전투의 상대 몬스터 (없으면 null) — spawn/teleport 차단 근거 */
  engagedMonsterId: string | null
  /**
   * 현재 설득 턴의 조우 상대 (교섭·전투 설득의 monsterId, 없으면 null) —
   * "현재 조우 아닌 몬스터"만 소환 가능 (RULES.md 10절, Codex 리뷰 PR #30)
   */
  opponentMonsterId?: string | null
}

export type EffectValidation =
  | { ok: true }
  | { ok: false; violations: string[]; rejudgeReason: string }

/**
 * GM effects 검증 — 위반 시 재판단 사유를 만들어 반환 (RULES.md 10절 한도표).
 * GM 응답은 외부 입력이므로 런타임 형태 검증까지 여기서 한다 (unknown 타입 포함).
 */
export function validateEffects(
  state: GameState,
  effects: GMEffect[] | unknown[],
  ctx: EffectContext,
): EffectValidation {
  const violations: string[] = []
  let flowCount = 0
  // 같은 대상의 정산을 여러 effect로 쪼개 ±5를 우회하지 못하게 응답 전체를 합산 검증한다
  // (개별 검사를 통과한 값만 합산 — Codex 리뷰 PR #30)
  const statTotals: Record<string, number> = {}
  const monsterHpTotals: Record<string, number> = {}

  for (const raw of effects) {
    const effect = raw as GMEffect
    if (typeof effect !== 'object' || effect === null || typeof effect.type !== 'string') {
      violations.push(`형태 불일치: ${JSON.stringify(raw)}`)
      continue
    }
    if (FLOW_TYPES.includes(effect.type)) flowCount++

    switch (effect.type) {
      case 'stats': {
        if (typeof effect.changes !== 'object' || effect.changes === null) {
          violations.push('stats.changes (형태 불일치 — 객체가 아님)')
          break
        }
        for (const [key, value] of Object.entries(effect.changes)) {
          if (!['vitality', 'attack', 'defense', 'tongue', 'luck', 'hp'].includes(key)) {
            violations.push(`stats.${key} (알 수 없는 키)`)
          } else if (typeof value !== 'number' || !Number.isFinite(value)) {
            violations.push(`stats.${key}=${String(value)} (숫자 아님)`)
          } else if (Math.abs(value) > STATE_CHANGE_LIMIT) {
            violations.push(`stats.${key}=${value} (허용범위 ±${STATE_CHANGE_LIMIT})`)
          } else {
            statTotals[key] = (statTotals[key] ?? 0) + value
          }
        }
        break
      }
      case 'items': {
        const lists = [effect.add, effect.remove]
        if (lists.some((l) => l !== undefined && !(Array.isArray(l) && l.every((v) => typeof v === 'string')))) {
          violations.push('items (형태 불일치 — 문자열 배열이 아님)')
        }
        break
      }
      case 'flags': {
        const set = effect.set
        if (typeof set !== 'object' || set === null || Object.values(set).some((v) => typeof v !== 'boolean')) {
          violations.push('flags.set (형태 불일치 — boolean 맵이 아님)')
        }
        break
      }
      case 'note': {
        if (typeof effect.text !== 'string' || effect.text.trim().length === 0) violations.push('note.text (빈 문구)')
        break
      }
      case 'adjust-monster-hp': {
        const monster = state.monsters[effect.monsterId]
        if (!monster) violations.push(`adjust-monster-hp: 알 수 없는 몬스터 '${effect.monsterId}'`)
        else if (monster.hp === 0) violations.push(`adjust-monster-hp: 이미 쓰러진 몬스터 '${effect.monsterId}'`)
        if (typeof effect.delta !== 'number' || !Number.isFinite(effect.delta) || Math.abs(effect.delta) > STATE_CHANGE_LIMIT) {
          violations.push(`adjust-monster-hp.delta=${String(effect.delta)} (허용범위 ±${STATE_CHANGE_LIMIT})`)
        } else {
          monsterHpTotals[effect.monsterId] = (monsterHpTotals[effect.monsterId] ?? 0) + effect.delta
        }
        break
      }
      case 'stun-monster': {
        if (!state.monsters[effect.monsterId]) violations.push(`stun-monster: 알 수 없는 몬스터 '${effect.monsterId}'`)
        if (!Number.isInteger(effect.turns) || effect.turns < STUN_TURNS_MIN || effect.turns > STUN_TURNS_MAX) {
          violations.push(`stun-monster.turns=${String(effect.turns)} (허용범위 ${STUN_TURNS_MIN}~${STUN_TURNS_MAX})`)
        }
        break
      }
      case 'resolve-encounter': {
        // 보스 인카운터를 effect로 해소하면 클리어 수단 없이 보스 노드가 잠겨 소프트락이
        // 된다 (보스 종결은 전투·설득 또는 ending 행위로) — 그 외 대상 없음은 no-op 허용
        const targetId = state.pendingFollowUpEncounter?.nodeId ?? state.currentNodeId
        const target = state.map.flatMap((f) => f.nodes).find((n) => n.id === targetId)
        if (target?.content.type === 'boss') {
          violations.push('resolve-encounter: 보스 인카운터는 해소 불가 (전투·설득·ending으로 종결)')
        }
        break
      }
      case 'reveal-nodes': {
        const all = new Set(state.map.flatMap((f) => f.nodes.map((n) => n.id)))
        if (!Array.isArray(effect.nodeIds) || effect.nodeIds.length === 0) {
          violations.push('reveal-nodes.nodeIds (빈 목록)')
        } else {
          for (const id of effect.nodeIds) if (!all.has(id)) violations.push(`reveal-nodes: 알 수 없는 노드 '${id}'`)
        }
        break
      }
      case 'spawn-encounter': {
        const monster = state.monsters[effect.monsterId]
        if (!monster) violations.push(`spawn-encounter: 알 수 없는 몬스터 '${effect.monsterId}'`)
        else if (monster.hp === 0) violations.push(`spawn-encounter: 이미 쓰러진 몬스터 '${effect.monsterId}'`)
        else if (monster.id === state.boss.monsterId) violations.push('spawn-encounter: 보스는 소환 불가 (보스전은 보스 노드에서만)')
        if (ctx.engagedMonsterId) violations.push('spawn-encounter: 전투 중에는 소환 불가')
        else if (effect.monsterId === ctx.opponentMonsterId) {
          // 교섭 성공으로 설득 처리된 상대가 같은 턴에 전투로 재등장하는 모순 방지
          violations.push(`spawn-encounter: 현재 조우 중인 상대 '${effect.monsterId}'는 소환 불가`)
        }
        if (state.pendingFollowUpEncounter) violations.push('spawn-encounter: 미해소 인카운터가 이미 대기 중')
        break
      }
      case 'teleport': {
        if (!state.map.some((f) => f.nodes.some((n) => n.id === effect.nodeId))) {
          violations.push(`teleport: 알 수 없는 노드 '${effect.nodeId}'`)
        }
        if (ctx.engagedMonsterId) violations.push('teleport: 전투 중에는 이동 불가')
        if (state.pendingFollowUpEncounter) violations.push('teleport: 미해소 인카운터가 대기 중')
        break
      }
      case 'ending': {
        const ending = effect.ending
        if (
          typeof ending !== 'object' ||
          ending === null ||
          (ending.type !== 'clear' && ending.type !== 'gameover') ||
          typeof ending.cause !== 'string'
        ) {
          violations.push('ending (형태 불일치 — type: clear|gameover, cause: string)')
        }
        break
      }
      default: {
        violations.push(`${(effect as { type: string }).type} (알 수 없는 행위)`)
      }
    }
  }

  for (const [key, total] of Object.entries(statTotals)) {
    if (Math.abs(total) > STATE_CHANGE_LIMIT) violations.push(`stats.${key} 합산 ${total} (허용범위 ±${STATE_CHANGE_LIMIT})`)
  }
  for (const [monsterId, total] of Object.entries(monsterHpTotals)) {
    if (Math.abs(total) > STATE_CHANGE_LIMIT) {
      violations.push(`adjust-monster-hp '${monsterId}' 합산 ${total} (허용범위 ±${STATE_CHANGE_LIMIT})`)
    }
  }
  if (flowCount > 1) violations.push(`흐름 제어형 행위 ${flowCount}개 (응답당 최대 1개)`)
  if (violations.length === 0) return { ok: true }
  return { ok: false, violations, rejudgeReason: `effects 미승인: ${violations.join(', ')}` }
}

export interface AppliedEffects {
  state: GameState
  /** spawn-encounter·teleport가 발동시킨 인카운터 — 스토어가 세션 시작(onTriggered)으로 소비 */
  triggered: TriggeredEncounter | null
}

/**
 * 검증 통과한 effects를 상태에 적용. 순서는 정산 → 장면 조작 → 흐름 제어로 고정.
 * 엔딩(gmEnding)·발동 인카운터의 후처리는 호출자(세션·스토어) 몫.
 */
export function applyEffects(state: GameState, effects: GMEffect[], ctx: EffectContext): AppliedEffects {
  const validation = validateEffects(state, effects, ctx)
  if (!validation.ok) throw new Error(validation.rejudgeReason)

  const ordered = [...effects].sort((a, b) => phaseOf(a) - phaseOf(b))
  let next = structuredClone(state)
  let triggered: TriggeredEncounter | null = null

  for (const effect of ordered) {
    switch (effect.type) {
      case 'stats':
        next = applyStateChanges(next, effect.changes as StateChanges)
        break
      case 'items':
        next = applyStateChanges(next, { items: { add: effect.add, remove: effect.remove } })
        break
      case 'flags':
        next = applyStateChanges(next, { flags: effect.set })
        break
      case 'note':
        next.notes.push(effect.text.trim())
        break
      case 'adjust-monster-hp': {
        const monster = next.monsters[effect.monsterId]
        // 하한 1 — GM 약화로는 처치 불가, 끝내려면 resolve-encounter (RULES.md 10절)
        monster.hp = Math.min(Math.max(1, monster.hp + effect.delta), monster.stats.vitality)
        break
      }
      case 'stun-monster':
        // 덮어쓰기 시맨틱 — 재지정 시 잔여 턴을 갱신 (누적 아님)
        next.monsters[effect.monsterId].stunnedTurns = effect.turns
        break
      case 'resolve-encounter':
        next = markEncounterResolved(next, next.pendingFollowUpEncounter?.nodeId ?? next.currentNodeId)
        break
      case 'reveal-nodes':
        for (const id of effect.nodeIds) {
          if (!next.discoveredNodeIds.includes(id)) next.discoveredNodeIds.push(id)
        }
        break
      case 'spawn-encounter': {
        const spawned: TriggeredEncounter = { kind: 'combat', nodeId: next.currentNodeId, monsterId: effect.monsterId }
        // pending 재사용 — 해소 전 이동 차단·해소 경로가 묘사 후속 인카운터와 동형 (core/followUp)
        next.pendingFollowUpEncounter = spawned
        triggered = spawned
        break
      }
      case 'teleport': {
        const moved = teleportToNode(next, effect.nodeId)
        next = moved.state
        triggered = moved.triggered ?? null
        break
      }
      case 'ending':
        next.gmEnding = structuredClone(effect.ending)
        break
      default: {
        const exhaustive: never = effect
        throw new Error(`알 수 없는 effect: ${JSON.stringify(exhaustive)}`)
      }
    }
  }
  return { state: next, triggered }
}

function phaseOf(effect: GMEffect): number {
  if (FLOW_TYPES.includes(effect.type)) return 2
  if (SCENE_TYPES.includes(effect.type)) return 1
  return 0
}

/**
 * 구 stateChanges → effects 변환 어댑터 (decisions/0010 전환 절차 1단계).
 * ray의 프롬프트 스키마 전환이 끝나면 stateChanges 인터페이스와 함께 제거된다.
 */
export function effectsFromStateChanges(changes: StateChanges): GMEffect[] {
  const effects: GMEffect[] = []
  const stats: Partial<Record<StatChangeKey, number>> = {}
  // items/flags 외 키는 전부 stats로 넘긴다 — 알 수 없는 키를 여기서 걸러 버리면
  // 구 채널의 환각 방어(unknown-key → 재판단)가 조용한 무시로 약화된다
  for (const [key, value] of Object.entries(changes)) {
    if (key === 'items' || key === 'flags') continue
    stats[key as StatChangeKey] = value as number
  }
  if (Object.keys(stats).length > 0) effects.push({ type: 'stats', changes: stats })
  if (changes.items) effects.push({ type: 'items', add: changes.items.add, remove: changes.items.remove })
  if (changes.flags) effects.push({ type: 'flags', set: changes.flags })
  return effects
}
