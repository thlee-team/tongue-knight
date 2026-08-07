// GM stateChanges 적용 (RULES.md 10절, GMResponse 초안 — PROJECT.md)
// 수용 필드: 스탯(HP 포함) 숫자 변화 / items { add, remove } / flags { [key]: boolean }
// - 스탯(HP 포함) 변화 클램프는 ±5 고정. 범위를 벗어나면 그대로 깎아 적용하지 않고
//   미승인 사유를 붙여 GM에 재판단을 요청한다. 재판단조차 실패하면 reject 처리 (호출자 몫).
// - GM 응답은 외부 입력이므로 키·값의 런타임 검증까지 여기서 한다.

import type { GameState, Item, ItemType, Stats } from './types'
import { itemCount, stacksWith } from './inventory'
import { CREATED_ID_PREFIX, resolveItemDef, stackLimit } from './itemCatalog'

const ITEM_TYPES: readonly ItemType[] = ['gold', 'usable', 'normal']

export const STATE_CHANGE_LIMIT = 5

export type StatChangeKey = keyof Stats | 'hp'

/**
 * items add/remove 항목 — 문자열 또는 구조화 객체 (RULES.md 7절 재화·중첩, khai 결정 2026-08-05).
 * - 문자열: 기존 표기 그대로 — "이름(N)"은 회복량 N인 회복 아이템, 수량은 1.
 *   "골드(10)"이 회복 아이템으로 오인되는 충돌 때문에 수량은 문자열로 표현할 수 없다.
 * - 객체: 아이템 정의 그대로 — { id?, name, type?, effect?, stackable?, maxCount?, desc?, count? }
 *   (khai 결정 2026-08-07, decisions/0025). id는 GM이 짓되 `gm-` 네임스페이스로 들어간다.
 *   heal은 `type:'usable' + effect`의 구 표기 (mock·폴백·"이름(N)" 문자열 경로).
 *   창작 아이템에만 쓰이고 카탈로그 품목에서는 통째로 버려진다.
 *   여기서 **정의 누락을 반려하지 않는다**: mock·폴백 GM은 이름만으로 지급하는데 core가
 *   막으면 mock만으로 도는 전체 플로우가 죽는다. 누락은 LLM 응답 관문인 엔진 검증기
 *   (RULE_ITEM_DESCRIPTION)가 재요청으로 잡는다. core가 막는 것은 **상태를 망가뜨리는
 *   값**뿐이다 — 재화 창작(type:'gold')과 형태 위반
 */
export type ItemSpec =
  | string
  | {
      id?: string
      name: string
      count?: number
      type?: ItemType
      effect?: number
      stackable?: boolean
      maxCount?: number
      desc?: string
      heal?: number
    }

/** GMResponse.stateChanges 형태 (PROJECT.md 초안 + RULES.md 10절 스탯 변화) */
export interface StateChanges extends Partial<Record<StatChangeKey, number>> {
  items?: { add?: ItemSpec[]; remove?: ItemSpec[] }
  flags?: Record<string, boolean>
}

const NUMERIC_KEYS: readonly string[] = ['vitality', 'attack', 'defense', 'tongue', 'luck', 'hp']

export interface ChangeViolation {
  key: string
  value: unknown
  reason: 'out-of-range' | 'unknown-key' | 'not-a-number' | 'invalid-shape' | 'stack-limit'
}

export type ValidationResult =
  | { ok: true }
  | {
      ok: false
      violations: ChangeViolation[]
      /** GM 재판단 요청에 붙일 미승인 사유 */
      rejudgeReason: string
    }

/** "이름(N)" 회복량 표기 — add·remove 해석과 검증이 같은 규칙을 쓴다 */
const HEAL_NOTATION = /^(.+?)\s*\((\d+)\)$/

/**
 * items 항목 검증 — 문자열 또는 { name, count?, heal? } 객체.
 * count·heal 모두 1 이상 정수 (heal 0·소수는 회복 규칙에 없다 — 셀프리뷰 P2).
 * 문자열의 "이름(0)" 표기도 같은 이유로 거부한다
 */
export function isValidItemSpec(value: unknown): value is ItemSpec {
  if (typeof value === 'string') {
    if (value.trim().length === 0) return false
    const heal = value.match(HEAL_NOTATION)
    return heal === null || Number(heal[2]) >= 1
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const spec = value as Record<string, unknown>
  if (typeof spec.name !== 'string' || spec.name.trim().length === 0) return false
  for (const key of ['count', 'heal', 'effect', 'maxCount'] as const) {
    const v = spec[key]
    if (v !== undefined && !(Number.isInteger(v) && (v as number) >= 1)) return false
  }
  if (spec.type !== undefined && !ITEM_TYPES.includes(spec.type as ItemType)) return false
  if (spec.stackable !== undefined && typeof spec.stackable !== 'boolean') return false
  if (spec.id !== undefined && (typeof spec.id !== 'string' || spec.id.trim().length === 0)) return false
  // desc는 있으면 비지 않은 문자열이어야 한다. 길이 상한 초과는 형태 위반이 아니다 —
  // 자르기로 흡수한다 (itemCatalog.ITEM_DESC_MAX_CHARS)
  if (spec.desc !== undefined && (typeof spec.desc !== 'string' || spec.desc.trim().length === 0)) return false
  return true
}

/**
 * 지급 수량의 스택 상한 검증 (RULES.md 7절 — khai 결정 2026-08-06: 포션 10·골드 999,
 * 미정의 기본 10). 형태 검증을 통과한 add 항목에 적용 — 위반 메시지 목록 반환
 */
export function itemStackViolations(add: ItemSpec[]): string[] {
  const out: string[] = []
  for (const spec of add) {
    const item = resolveItemSpec(spec)
    const limit = stackLimit(item)
    if (itemCount(item) > limit) out.push(`${item.name} 지급 ${itemCount(item)}개 (스택 상한 ${limit})`)
  }
  return out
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
    const heal = spec.match(HEAL_NOTATION)
    const def = heal ? resolveItemDef({ name: heal[1].trim(), heal: Number(heal[2]) }) : resolveItemDef({ name: spec })
    return { ...def }
  }
  const def = resolveItemDef(spec)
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
      if (!isValidItems(value)) {
        violations.push({ key, value, reason: 'invalid-shape' })
      } else {
        // 형태가 유효할 때만 상한 검증 — 지급 수량은 종류별 스택 상한 이내 (khai 2026-08-06)
        const add = (value as { add?: ItemSpec[] }).add ?? []
        for (const message of itemStackViolations(add)) {
          violations.push({ key: 'items', value: message, reason: 'stack-limit' })
        }
      }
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
      if (v.reason === 'stack-limit') return `items: ${String(v.value)}`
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
      // 보유+지급 합산이 상한을 넘으면 상한에서 클램프 — 초과분 무시 (7절 스택 상한)
      existing.count = Math.min(itemCount(existing) + itemCount(item), stackLimit(existing))
      continue
    }
    // 만석이어도 뒤 항목이 기존 스택에 병합될 수 있으므로 중단하지 않고 항목만 건너뛴다
    const slot = next.player.inventory.findIndex((s) => s === null)
    if (slot !== -1) next.player.inventory[slot] = item
  }
  for (const spec of changes.items?.remove ?? []) {
    // 문자열 remove도 add와 같은 "이름(N)" 해석을 탄다 (셀프리뷰 P2 — GM이 지급 때 쓴
    // 표기 그대로 회수해도 매칭되도록). 매칭 후보: 원문·해석된 ID·해석된 이름
    const resolved = resolveItemSpec(typeof spec === 'string' ? spec : { ...spec, count: undefined })
    const raw = typeof spec === 'string' ? spec : spec.name
    // **ID를 적었으면 그것만 본다** (Codex 리뷰 P1 PR #52): 이름은 같고 ID가 다른 물건이
    // 둘 있을 때(이번 계약이 허용한다) 이름으로 찾으면 앞 슬롯이 먼저 걸려 엉뚱한 것이
    // 차감된다. ID를 안 적은 경로는 종전대로 이름까지 본다
    // **ID를 적었으면 ID 공간에서만 찾는다** — 키는 언제나 하나다 (Codex 리뷰 P1 PR #53).
    // 이름에서 해석한 ID를 함께 후보로 두면 id와 name이 어긋난 회수 하나가 **두 품목을
    // 차례로 비운다** (`{id:'gold', name:'회복 물약', count:5}` → 골드도 물약도 사라진다).
    //
    // 적힌 ID를 그대로 쓰되, 맞는 슬롯이 없을 때만 `gm-` 네임스페이스 형태로 한 번 더 본다
    // — GM이 자기가 지은 ID를 접두 없이 되쓸 수 있기 때문이다. 이름으로 해석한 ID는 쓰지
    // 않는다: GM이 카탈로그 ID를 정확히 적고 이름만 흘려 썼을 때("potion-10" + "물약")
    // 이름 매칭이 빗나가 `gm-potion-10`이 발급되고 회수가 조용히 증발한다 (셀프리뷰 P1)
    const written = typeof spec === 'string' ? undefined : spec.id?.trim().replace(/\s+/g, '-')
    const byId = written
      ? next.player.inventory.some((s) => s?.id === written)
        ? written
        : `${CREATED_ID_PREFIX}${written}`
      : undefined
    const keys = new Set(byId ? [byId] : [raw, resolved.id, resolved.name])
    let remaining = typeof spec === 'string' ? 1 : (spec.count ?? 1)
    for (let slot = 0; slot < next.player.inventory.length && remaining > 0; slot++) {
      const s = next.player.inventory[slot]
      if (s === null || (!keys.has(s.id) && !keys.has(s.name))) continue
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
