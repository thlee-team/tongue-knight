// GM stateChanges 적용 (RULES.md 10절, GMResponse 초안 — PROJECT.md)
// 수용 필드: 스탯(HP 포함) 숫자 변화 / items { add, remove } / flags { [key]: boolean }
// - 스탯(HP 포함) 변화 클램프는 ±5 고정. 범위를 벗어나면 그대로 깎아 적용하지 않고
//   미승인 사유를 붙여 GM에 재판단을 요청한다. 재판단조차 실패하면 reject 처리 (호출자 몫).
// - GM 응답은 외부 입력이므로 키·값의 런타임 검증까지 여기서 한다.

import type { GameState, Item, Stats } from './types'

export const STATE_CHANGE_LIMIT = 5

export type StatChangeKey = keyof Stats | 'hp'

/** GMResponse.stateChanges 형태 (PROJECT.md 초안 + RULES.md 10절 스탯 변화) */
export interface StateChanges extends Partial<Record<StatChangeKey, number>> {
  items?: { add?: string[]; remove?: string[] }
  flags?: Record<string, boolean>
}

const NUMERIC_KEYS: readonly string[] = ['vitality', 'attack', 'defense', 'tongue', 'luck', 'hp']

export interface ChangeViolation {
  key: string
  value: unknown
  reason: 'out-of-range' | 'unknown-key' | 'not-a-number' | 'invalid-shape'
}

export type ValidationResult =
  | { ok: true }
  | {
      ok: false
      violations: ChangeViolation[]
      /** GM 재판단 요청에 붙일 미승인 사유 */
      rejudgeReason: string
    }

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((v) => typeof v === 'string')
}

function isValidItems(value: unknown): boolean {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const items = value as { add?: unknown; remove?: unknown }
  if (items.add !== undefined && !isStringArray(items.add)) return false
  if (items.remove !== undefined && !isStringArray(items.remove)) return false
  return true
}

function isValidFlags(value: unknown): boolean {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  return Object.values(value).every((v) => typeof v === 'boolean')
}

/** GM이 제안한 stateChanges 검증 — 위반 시 재판단 요청 사유를 만들어 반환 */
export function validateStateChanges(changes: StateChanges | Record<string, unknown>): ValidationResult {
  const violations: ChangeViolation[] = []
  for (const [key, value] of Object.entries(changes)) {
    if (NUMERIC_KEYS.includes(key)) {
      if (typeof value !== 'number' || !Number.isFinite(value)) {
        violations.push({ key, value, reason: 'not-a-number' })
      } else if (Math.abs(value) > STATE_CHANGE_LIMIT) {
        violations.push({ key, value, reason: 'out-of-range' })
      }
    } else if (key === 'items') {
      if (!isValidItems(value)) violations.push({ key, value, reason: 'invalid-shape' })
    } else if (key === 'flags') {
      if (!isValidFlags(value)) violations.push({ key, value, reason: 'invalid-shape' })
    } else {
      violations.push({ key, value, reason: 'unknown-key' })
    }
  }
  if (violations.length === 0) return { ok: true }
  const details = violations
    .map((v) => {
      if (v.reason === 'out-of-range') return `${v.key}=${v.value} (허용범위 ±${STATE_CHANGE_LIMIT})`
      if (v.reason === 'unknown-key') return `${v.key} (알 수 없는 키)`
      if (v.reason === 'not-a-number') return `${v.key}=${String(v.value)} (숫자 아님)`
      return `${v.key} (형태 불일치)`
    })
    .join(', ')
  return { ok: false, violations, rejudgeReason: `stateChanges 미승인: ${details}` }
}

/**
 * 검증 통과한 stateChanges를 상태에 적용.
 * - HP는 [0, 생명력] 클램프. 생명력이 줄면 HP 상한도 함께 낮아진다.
 * - 스탯 하한은 0 (음수 방지 — 규칙 미정, core 결정)
 * - items.add: 빈 칸만큼 추가 — 인벤토리 6칸 초과분은 무시된다 (7절, 버리기 선택은 UI 몫)
 * - items.remove: id 또는 이름이 일치하는 첫 슬롯 제거. 없으면 무시
 * - flags: 병합
 */
export function applyStateChanges(state: GameState, changes: StateChanges): GameState {
  const validation = validateStateChanges(changes)
  if (!validation.ok) throw new Error(validation.rejudgeReason)

  const next = structuredClone(state)
  const stats = next.player.stats
  for (const key of ['vitality', 'attack', 'defense', 'tongue', 'luck'] as const) {
    if (changes[key] !== undefined) stats[key] = Math.max(0, stats[key] + changes[key])
  }
  if (changes.hp !== undefined) next.player.hp += changes.hp
  next.player.hp = Math.min(Math.max(0, next.player.hp), stats.vitality)

  for (const name of changes.items?.add ?? []) {
    const slot = next.player.inventory.findIndex((s) => s === null)
    if (slot === -1) break
    // "이름(N)" 표기는 회복량 N인 회복 아이템 (RULES.md 7절 구조화 필드 — GM add 채널의 표기 규칙)
    const heal = name.match(/^(.+?)\s*\((\d+)\)$/)
    const item: Item = heal ? { id: `gm-${name}`, name: heal[1].trim(), heal: Number(heal[2]) } : { id: `gm-${name}`, name }
    next.player.inventory[slot] = item
  }
  for (const name of changes.items?.remove ?? []) {
    const slot = next.player.inventory.findIndex((s) => s !== null && (s.id === name || s.name === name))
    if (slot !== -1) next.player.inventory[slot] = null
  }

  Object.assign(next.flags, changes.flags ?? {})
  return next
}
