// GM stateChanges 적용 (RULES.md 10절, GMResponse 초안 — PROJECT.md)
// 수용 필드: 스탯(HP 포함) 숫자 변화 / items { add, remove } / flags { [key]: boolean }
// - 스탯(HP 포함) 변화 클램프는 ±5 고정. 범위를 벗어나면 그대로 깎아 적용하지 않고
//   미승인 사유를 붙여 GM에 재판단을 요청한다. 재판단조차 실패하면 reject 처리 (호출자 몫).
// - GM 응답은 외부 입력이므로 키·값의 런타임 검증까지 여기서 한다.

import type { GameState, Item, Stats } from './types'
import { itemCount, stacksWith } from './inventory'
import { resolveItemDef } from './itemCatalog'

export const STATE_CHANGE_LIMIT = 5

export type StatChangeKey = keyof Stats | 'hp'

/**
 * items add/remove 항목 — 문자열 또는 구조화 객체 (RULES.md 7절 재화·중첩, khai 결정 2026-08-05).
 * - 문자열: 기존 표기 그대로 — "이름(N)"은 회복량 N인 회복 아이템, 수량은 1.
 *   "골드(10)"이 회복 아이템으로 오인되는 충돌 때문에 수량은 문자열로 표현할 수 없다.
 * - 객체: { name, count?, heal? } — 수량·회복량을 구조화로. count 없으면 1.
 */
export type ItemSpec = string | { name: string; count?: number; heal?: number }

/** GMResponse.stateChanges 형태 (PROJECT.md 초안 + RULES.md 10절 스탯 변화) */
export interface StateChanges extends Partial<Record<StatChangeKey, number>> {
  items?: { add?: ItemSpec[]; remove?: ItemSpec[] }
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

/** items 항목 검증 — 문자열 또는 { name, count?, heal? } 객체 (count는 1 이상 정수) */
export function isValidItemSpec(value: unknown): value is ItemSpec {
  if (typeof value === 'string') return value.trim().length > 0
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const spec = value as { name?: unknown; count?: unknown; heal?: unknown }
  if (typeof spec.name !== 'string' || spec.name.trim().length === 0) return false
  if (spec.count !== undefined && !(Number.isInteger(spec.count) && (spec.count as number) >= 1)) return false
  if (spec.heal !== undefined && !(typeof spec.heal === 'number' && Number.isFinite(spec.heal) && spec.heal > 0)) return false
  return true
}

function isSpecArray(value: unknown): value is ItemSpec[] {
  return Array.isArray(value) && value.every(isValidItemSpec)
}

function isValidItems(value: unknown): boolean {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const items = value as { add?: unknown; remove?: unknown }
  if (items.add !== undefined && !isSpecArray(items.add)) return false
  if (items.remove !== undefined && !isSpecArray(items.remove)) return false
  return true
}

/**
 * ItemSpec → Item 해석 — 카탈로그 우선, 없으면 신규 ID 발급 (itemCatalog.resolveItemDef).
 * 문자열의 "이름(N)" 표기는 회복량 N (RULES.md 7절 — GM add 채널의 기존 표기 유지)
 */
export function resolveItemSpec(spec: ItemSpec): Item {
  if (typeof spec === 'string') {
    const heal = spec.match(/^(.+?)\s*\((\d+)\)$/)
    const def = heal ? resolveItemDef(heal[1].trim(), Number(heal[2])) : resolveItemDef(spec)
    return { ...def }
  }
  const def = resolveItemDef(spec.name, spec.heal)
  return spec.count !== undefined && spec.count !== 1 ? { ...def, count: spec.count } : { ...def }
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
 * - items.add: 중첩 가능한 슬롯 우선 병합, 없으면 빈 칸 — 병합도 빈 칸도 없으면 그 항목만 무시
 *   (7절, 버리기 선택은 UI 몫)
 * - items.remove: id 또는 이름이 일치하는 슬롯에서 수량 차감 (문자열=1개, 객체=count개).
 *   보유가 부족하면 있는 만큼 제거, 없으면 무시 (khai 결정 2026-08-05 — GM 서사는 소비를 전제)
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

  for (const spec of changes.items?.add ?? []) {
    const item = resolveItemSpec(spec)
    const stackSlot = next.player.inventory.findIndex((s) => s !== null && stacksWith(s, item))
    if (stackSlot !== -1) {
      const existing = next.player.inventory[stackSlot]!
      existing.count = itemCount(existing) + itemCount(item)
      continue
    }
    // 만석이어도 뒤 항목이 기존 스택에 병합될 수 있으므로 중단하지 않고 항목만 건너뛴다
    const slot = next.player.inventory.findIndex((s) => s === null)
    if (slot !== -1) next.player.inventory[slot] = item
  }
  for (const spec of changes.items?.remove ?? []) {
    const target = typeof spec === 'string' ? { name: spec, count: 1 } : { name: spec.name, count: spec.count ?? 1 }
    let remaining = target.count
    for (let slot = 0; slot < next.player.inventory.length && remaining > 0; slot++) {
      const s = next.player.inventory[slot]
      if (s === null || (s.id !== target.name && s.name !== target.name)) continue
      const removed = Math.min(itemCount(s), remaining)
      remaining -= removed
      const left = itemCount(s) - removed
      if (left > 0) s.count = left
      else next.player.inventory[slot] = null
    }
  }

  Object.assign(next.flags, changes.flags ?? {})
  return next
}
