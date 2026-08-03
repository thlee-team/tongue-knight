// GM stateChanges 적용 (RULES.md 10절)
// - 스탯(HP 포함) 변화 클램프는 ±5 고정. 범위를 벗어나면 그대로 깎아 적용하지 않고
//   미승인 사유를 붙여 GM에 재판단을 요청한다. 재판단조차 실패하면 reject 처리 (호출자 몫).
// - GM 응답은 외부 입력이므로 키·값의 런타임 검증까지 여기서 한다.

import type { GameState, Stats } from './types'

export const STATE_CHANGE_LIMIT = 5

export type StatChangeKey = keyof Stats | 'hp'
export type StateChanges = Partial<Record<StatChangeKey, number>>

const VALID_KEYS: readonly string[] = ['vitality', 'attack', 'defense', 'tongue', 'luck', 'hp']

export interface ChangeViolation {
  key: string
  value: unknown
  reason: 'out-of-range' | 'unknown-key' | 'not-a-number'
}

export type ValidationResult =
  | { ok: true }
  | {
      ok: false
      violations: ChangeViolation[]
      /** GM 재판단 요청에 붙일 미승인 사유 */
      rejudgeReason: string
    }

/** GM이 제안한 stateChanges 검증 — 위반 시 재판단 요청 사유를 만들어 반환 */
export function validateStateChanges(changes: Record<string, unknown>): ValidationResult {
  const violations: ChangeViolation[] = []
  for (const [key, value] of Object.entries(changes)) {
    if (!VALID_KEYS.includes(key)) {
      violations.push({ key, value, reason: 'unknown-key' })
    } else if (typeof value !== 'number' || !Number.isFinite(value)) {
      violations.push({ key, value, reason: 'not-a-number' })
    } else if (Math.abs(value) > STATE_CHANGE_LIMIT) {
      violations.push({ key, value, reason: 'out-of-range' })
    }
  }
  if (violations.length === 0) return { ok: true }
  const details = violations
    .map((v) =>
      v.reason === 'out-of-range'
        ? `${v.key}=${v.value} (허용범위 ±${STATE_CHANGE_LIMIT})`
        : `${v.key}=${String(v.value)} (${v.reason === 'unknown-key' ? '알 수 없는 키' : '숫자 아님'})`,
    )
    .join(', ')
  return { ok: false, violations, rejudgeReason: `stateChanges 미승인: ${details}` }
}

/**
 * 검증 통과한 stateChanges를 상태에 적용.
 * - HP는 [0, 생명력] 클램프. 생명력이 줄면 HP 상한도 함께 낮아진다.
 * - 스탯 하한은 0 (음수 방지 — 규칙 미정, core 결정)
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
  return next
}
