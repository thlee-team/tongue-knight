// GM 행위(effects) 채널 (RULES.md 10절, decisions/0010)
// - 스키마가 곧 권한: 이 유니온에 없는 행위는 GM이 표현할 수 없다.
// - 검증은 후보 목록과 무관하게 **상태 기준**으로 한다 (LLM ID 환각 방어의 최종선).
//   위반은 사유를 모아 재판단(rejudge) 요청으로 — stateChanges ±5 프로토콜의 일반화.
// - 적용 순서는 배열 순서와 무관하게 정산 → 장면 조작 → 흐름 제어로 core가 고정한다
//   (teleport와 hp 정산이 함께 오면 순서가 결과를 바꾸므로).
// - 흐름 제어형(spawn-encounter/teleport/ending)은 응답당 최대 1개.

import type { EndingInfo, GameState, Persona, TriggeredEncounter } from './types'
import { sanitizeTraits } from './monsterAi'
import type { Rng } from './rng'
import { resolveActiveEncounter, teleportToNode } from './exploration'
import { createBalancedMonster } from './contentPlacement'
import {
  STATE_CHANGE_LIMIT,
  applyStateChanges,
  isValidItemSpec,
  itemStackViolations,
  type ItemSpec,
  type StatChangeKey,
  type StateChanges,
} from './stateChanges'

export const STUN_TURNS_MIN = 1
export const STUN_TURNS_MAX = 3

export type GMEffect =
  // ── 정산형 ──
  | { type: 'stats'; changes: Partial<Record<StatChangeKey, number>> }
  | { type: 'items'; add?: ItemSpec[]; remove?: ItemSpec[] }
  | { type: 'flags'; set: Record<string, boolean> }
  | { type: 'note'; text: string }
  // ── 장면 조작형 ──
  | { type: 'adjust-monster-hp'; monsterId: string; delta: number }
  | { type: 'stun-monster'; monsterId: string; turns: number }
  | { type: 'resolve-encounter' }
  | { type: 'reveal-nodes'; nodeIds: string[] }
  // ── 흐름 제어형 (응답당 최대 1개) ──
  /**
   * 소환은 노드에 준비된 것과 무관한 **독립 인카운터** — 몬스터도 인트로도 초기화 생성물을
   * 재사용하지 않고 GM이 스폰 시점에 전부 창조한다 (khai 결정 2026-08-04·05 — 기존 개체
   * 재사용은 원본 인카운터와 상태를 공유해 모순 발생).
   * GM은 페르소나(서사)·돌입 서술(intro)을 제시하고 스탯·드랍은 core가 절차 생성한다
   * (RULES.md 4절 역할 분담)
   */
  | { type: 'spawn-encounter'; persona: Persona; intro: string }
  | { type: 'teleport'; nodeId: string }
  | { type: 'ending'; ending: EndingInfo }

const FLOW_TYPES: readonly string[] = ['spawn-encounter', 'teleport', 'ending']
const SCENE_TYPES: readonly string[] = ['adjust-monster-hp', 'stun-monster', 'resolve-encounter', 'reveal-nodes']

/** 검증 컨텍스트 — core 상태 밖의 세션 정보 (전투 세션은 스토어 소유라 인자로 받는다) */
// opponentMonsterId(조우 상대 재소환 차단)는 소환이 신규 생성 모델로 바뀌며 불필요해져 제거
export interface EffectContext {
  /** 진행 중 전투의 상대 몬스터 (없으면 null) — spawn/teleport 차단 근거 */
  engagedMonsterId: string | null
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
        // 항목: 문자열 또는 { name, count?, heal? } (RULES.md 7절 재화·중첩 — 수량 표기)
        const lists = [effect.add, effect.remove]
        if (lists.some((l) => l !== undefined && !(Array.isArray(l) && l.every(isValidItemSpec)))) {
          violations.push('items (형태 불일치 — 항목은 문자열 또는 {name, count?, heal?} 객체)')
          break
        }
        // 지급 수량은 종류별 스택 상한 이내 (khai 2026-08-06 — 포션 10·골드 999·미정의 10)
        for (const message of itemStackViolations(effect.add ?? [])) violations.push(`items: ${message}`)
        break
      }
      case 'flags': {
        const set = effect.set
        // 배열도 typeof 'object'라 새는데, 적용기(applyStateChanges)는 배열을 거절해 예외가
        // 된다 — 재판단 경로로 보내려면 최초 검증에서 걸러야 한다 (Codex 리뷰 PR #30)
        if (typeof set !== 'object' || set === null || Array.isArray(set) || Object.values(set).some((v) => typeof v !== 'boolean')) {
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
        const target = state.monsters[effect.monsterId]
        if (!target) violations.push(`stun-monster: 알 수 없는 몬스터 '${effect.monsterId}'`)
        else if (target.hp === 0) violations.push(`stun-monster: 이미 쓰러진 몬스터 '${effect.monsterId}'`)
        if (!Number.isInteger(effect.turns) || effect.turns < STUN_TURNS_MIN || effect.turns > STUN_TURNS_MAX) {
          violations.push(`stun-monster.turns=${String(effect.turns)} (허용범위 ${STUN_TURNS_MIN}~${STUN_TURNS_MAX})`)
        }
        break
      }
      case 'resolve-encounter': {
        // 활성 대상이 소환 pending이면 해소는 소환만 걷어낸다 — 보스 노드 위 소환수도
        // 해소 가능해야 한다 (소환 독립 — Codex 리뷰 PR #30)
        const pending = state.pendingFollowUpEncounter
        if (pending && pending.kind !== 'boss' && pending.spawned) break
        // 보스 인카운터를 effect로 해소하면 클리어 수단 없이 보스 노드가 잠겨 소프트락이
        // 된다 (보스 종결은 전투·설득 또는 ending 행위로) — 그 외 대상 없음은 no-op 허용
        const targetId = pending?.nodeId ?? state.currentNodeId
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
        // 소환수는 GM이 창조하는 신규 개체 — 페르소나 7필드가 전부 채워져야 한다 (LORE.md 4절)
        if (!isValidPersona(effect.persona)) {
          violations.push('spawn-encounter.persona (형태 불일치 — name/role/personality/want/weakness/habit/flaw 필수)')
        }
        // 독립 인카운터 — 노드의 준비 인트로를 재사용하지 않으므로 돌입 서술도 GM 몫
        if (typeof effect.intro !== 'string' || effect.intro.trim().length === 0) {
          violations.push('spawn-encounter.intro (빈 돌입 서술 — 소환 장면 묘사 필수)')
        }
        if (ctx.engagedMonsterId) violations.push('spawn-encounter: 전투 중에는 소환 불가')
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
  /**
   * teleport 발생 여부 — 같은 노드로의 순간이동도 재진입이라, 위치 비교가 아니라 이 플래그로
   * 이전 세션(함정 등)을 정리해야 한다 (Codex 리뷰 PR #30)
   */
  teleported: boolean
}

/**
 * 검증 통과한 effects를 상태에 적용. 순서는 정산 → 장면 조작 → 흐름 제어로 고정.
 * rng는 spawn-encounter의 소환수 절차 생성용 (RULES.md 4절 — 스탯은 코드 몫).
 * 엔딩(gmEnding)·발동 인카운터의 후처리는 호출자(세션·스토어) 몫.
 */
export function applyEffects(state: GameState, effects: GMEffect[], ctx: EffectContext, rng: Rng): AppliedEffects {
  const validation = validateEffects(state, effects, ctx)
  if (!validation.ok) throw new Error(validation.rejudgeReason)

  // 수치 정산은 대상별 합산을 1회만 적용한다 — 분할분을 순차 적용하면 중간값이 상한/하한
  // 클램프에 걸려 합산이 같아도 순서에 따라 결과가 달라진다 (Codex 리뷰 PR #30)
  const statSum: Partial<Record<StatChangeKey, number>> = {}
  const monsterHpSum: Record<string, number> = {}
  for (const effect of effects) {
    if (effect.type === 'stats') {
      for (const [key, value] of Object.entries(effect.changes)) {
        statSum[key as StatChangeKey] = (statSum[key as StatChangeKey] ?? 0) + (value as number)
      }
    } else if (effect.type === 'adjust-monster-hp') {
      monsterHpSum[effect.monsterId] = (monsterHpSum[effect.monsterId] ?? 0) + effect.delta
    }
  }
  let statsApplied = false
  let resolveApplied = false
  const monstersAdjusted = new Set<string>()

  const ordered = [...effects].sort((a, b) => phaseOf(a) - phaseOf(b))
  let next = structuredClone(state)
  let triggered: TriggeredEncounter | null = null
  let teleported = false

  for (const effect of ordered) {
    switch (effect.type) {
      case 'stats':
        if (!statsApplied) {
          statsApplied = true
          next = applyStateChanges(next, statSum as StateChanges)
        }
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
        if (monstersAdjusted.has(effect.monsterId)) break
        monstersAdjusted.add(effect.monsterId)
        const monster = next.monsters[effect.monsterId]
        // 하한 1 — GM 약화로는 처치 불가, 끝내려면 resolve-encounter (RULES.md 10절)
        monster.hp = Math.min(Math.max(1, monster.hp + monsterHpSum[effect.monsterId]), monster.stats.vitality)
        break
      }
      case 'stun-monster':
        // 덮어쓰기 시맨틱 — 재지정 시 잔여 턴을 갱신 (누적 아님)
        next.monsters[effect.monsterId].stunnedTurns = effect.turns
        break
      case 'resolve-encounter':
        // 소환 pending은 pending 소멸이 곧 해소 — 노드에 원래 배치된 조우는 보존 (RULES.md 10절).
        // 응답당 1회만 적용 — 중복 resolve의 2번째가 pending 소멸 후 노드로 낙하해
        // 원래 조우를 무단 해소하는 것을 막는다 (Codex 리뷰 PR #30)
        if (!resolveApplied) {
          resolveApplied = true
          next = resolveActiveEncounter(next)
        }
        break
      case 'reveal-nodes':
        for (const id of effect.nodeIds) {
          if (!next.discoveredNodeIds.includes(id)) next.discoveredNodeIds.push(id)
        }
        break
      case 'spawn-encounter': {
        // GM이 창조한 신규 개체 — 스탯·드랍은 초기화와 같은 절차 생성, 페르소나는 GM 제시.
        // 전역 몬스터 목록에 등록되므로 살펴보기·설득·처치 기록이 기존 개체와 동일하게 동작
        let n = Object.keys(next.monsters).length
        let monsterId = `m-gm-${n}`
        while (next.monsters[monsterId]) monsterId = `m-gm-${++n}`
        const monster = createBalancedMonster(rng, monsterId)
        // 소환수 traits도 GM 생성 — 누락·범위 밖은 여기서 보정한다 (decisions/0017 폴백)
        monster.persona = { ...structuredClone(effect.persona), traits: sanitizeTraits(effect.persona.traits) }
        next.monsters[monsterId] = monster
        // spawned 표식 + GM 돌입 서술 동봉 — 소비자(로그·장면 서술·폴백)가 노드 준비물 대신 쓴다
        const spawned: TriggeredEncounter = {
          kind: 'combat',
          nodeId: next.currentNodeId,
          monsterId,
          // 하위 식별자(id) — 해소 상태를 노드와 분리하는 키. 소환수와 1:1이라 monsterId 사용
          spawned: { id: monsterId, intro: effect.intro.trim() },
        }
        // pending 재사용 — 해소 전 이동 차단·해소 경로가 묘사 후속 인카운터와 동형 (core/followUp)
        next.pendingFollowUpEncounter = spawned
        triggered = spawned
        break
      }
      case 'teleport': {
        const moved = teleportToNode(next, effect.nodeId)
        next = moved.state
        triggered = moved.triggered ?? null
        teleported = true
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
  return { state: next, triggered, teleported }
}

function phaseOf(effect: GMEffect): number {
  if (FLOW_TYPES.includes(effect.type)) return 2
  if (SCENE_TYPES.includes(effect.type)) return 1
  return 0
}

const PERSONA_FIELDS = ['name', 'role', 'personality', 'want', 'weakness', 'habit', 'flaw'] as const

/**
 * 소환수 페르소나 형태 검증 — 7필드 전부 비어 있지 않은 문자열 (LORE.md 4절 구조).
 * traits는 검증하지 않는다 — 누락·범위 밖은 적용 시 sanitizeTraits가 보정하므로
 * 반려(rejudge 왕복) 사유가 아니다 (decisions/0017 폴백 방침)
 */
function isValidPersona(value: unknown): value is Persona {
  if (typeof value !== 'object' || value === null) return false
  const persona = value as Record<string, unknown>
  return PERSONA_FIELDS.every((field) => typeof persona[field] === 'string' && (persona[field] as string).trim().length > 0)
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
  if (changes.items !== undefined) {
    const items = changes.items as { add?: ItemSpec[]; remove?: ItemSpec[] } | unknown
    if (typeof items === 'object' && items !== null && !Array.isArray(items)) {
      effects.push({ type: 'items', add: (items as { add?: ItemSpec[] }).add, remove: (items as { remove?: ItemSpec[] }).remove })
    } else {
      // 형태 불일치를 조용히 버리지 않고 검증으로 넘긴다 — add가 비배열이라 items 위반으로
      // 재판단된다 (구 validateStateChanges의 invalid-shape와 동등한 방어 유지)
      effects.push({ type: 'items', add: items } as unknown as GMEffect)
    }
  }
  if (changes.flags) effects.push({ type: 'flags', set: changes.flags })
  return effects
}
