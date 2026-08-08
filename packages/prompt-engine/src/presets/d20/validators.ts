// d20 룰마스터 역할 검증기.
//
// d20에서 GM은 **판정자이지 해결자가 아니다** — ① 굴림이 필요한지 판단하고
// ② 능력치와 DC를 지정하고 ③ 결과를 서술할 뿐, 성패 확정은 규칙(주사위)이 한다.
// 아래 검증기는 그 역할 경계를 기계로 지킨다.
//
// 엔진 코어는 이 파일을 모른다. 호출자가 validators로 주입해 쓴다.

import type { Validator, ValidatorContext, Violation } from '../../validate/types'
import type { D20Ruleset } from './ruleset'
import { hasAbility } from './ruleset'

/** 검증 대상 응답의 최소 형태 — 호출자 스키마가 이보다 넓어도 된다 */
export interface AdjudicationLike {
  verdict?: unknown
  narration?: unknown
  diceRoll?: { required?: unknown; stat?: unknown; dc?: unknown } | unknown
  stateChanges?: Record<string, unknown> | unknown
}

/**
 * 턴 국면. aux.phase로 전달한다.
 * - 'adjudicate': 행동 타당성 판정 턴. 결과를 확정하면 위반이다.
 * - 'narrate': core가 굴린 결과를 통보받아 서술하는 턴. 결과 확정 서술이 정당하다.
 */
export type TurnPhase = 'adjudicate' | 'narrate'

function phaseOf(ctx: ValidatorContext): TurnPhase {
  return ctx.aux?.phase === 'narrate' ? 'narrate' : 'adjudicate'
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

/** "이름(회복량)" 문자열 표기 — core(stateChanges.HEAL_NOTATION)와 같은 규칙 */
const HEAL_NOTATION = /^(.+?)\s*\((\d+)\)$/

/**
 * items add/remove 항목 — 문자열("이름", 회복 아이템은 "이름(회복량)") 또는
 * 아이템 정의 객체 {name, count?, type?, effect?, stackable?, maxCount?, desc?}
 * (RULES 7절 재화·중첩 + 창작 정의).
 * core 검증(isValidItemSpec)과 기준 일치 — 어긋나면 엔진 통과 후 core 반려로 왕복만 낭비된다.
 * 수치는 전부 1 이상 정수, 문자열의 "이름(0)" 표기도 거부 (core와 동일).
 * desc는 있으면 비지 않은 문자열 — 길이·회복량 한계는 여기서 보지 않는다 (코어가 클램프)
 */
function isItemSpec(v: unknown): boolean {
  if (typeof v === 'string') {
    if (v.trim().length === 0) return false
    const heal = v.match(HEAL_NOTATION)
    return heal === null || Number(heal[2]) >= 1
  }
  if (!isRecord(v)) return false
  if (typeof v.name !== 'string' || v.name.trim().length === 0) return false
  for (const key of ['count', 'heal', 'effect', 'maxCount']) {
    const n = v[key]
    if (n !== undefined && !(Number.isInteger(n) && (n as number) >= 1)) return false
  }
  // 재화(gold)도 쓸 수 있다 — 게임 코어가 그 판의 재화 품목 하나로 수렴시킨다
  if (v.type !== undefined && v.type !== 'usable' && v.type !== 'normal' && v.type !== 'gold') return false
  if (v.stackable !== undefined && typeof v.stackable !== 'boolean') return false
  if (v.desc !== undefined && (typeof v.desc !== 'string' || v.desc.trim().length === 0)) return false
  return true
}

/** add 항목에서 정의 필드를 뽑는다 — 문자열 표기와 객체 표기를 한 형태로 */
function readItemSpec(spec: unknown): {
  id?: string
  name: string
  heal?: number
  type?: string
  effect?: number
  stackable?: boolean
  desc?: string
} | null {
  if (typeof spec === 'string') {
    const m = spec.match(HEAL_NOTATION)
    return m ? { name: m[1].trim(), heal: Number(m[2]) } : { name: spec.trim() }
  }
  if (!isRecord(spec) || typeof spec.name !== 'string') return null
  return {
    id: typeof spec.id === 'string' ? spec.id : undefined,
    name: spec.name,
    heal: typeof spec.heal === 'number' ? spec.heal : undefined,
    type: typeof spec.type === 'string' ? spec.type : undefined,
    effect: typeof spec.effect === 'number' ? spec.effect : undefined,
    stackable: typeof spec.stackable === 'boolean' ? spec.stackable : undefined,
    desc: typeof spec.desc === 'string' ? spec.desc : undefined,
  }
}

/**
 * 카탈로그 매칭 — core(itemCatalog.resolveItemDef)와 **같은 기준이어야 한다**.
 * 이름 일치 + (효과값이 usable 선언과 함께 왔을 때만 effect 일치까지).
 *
 * 효과값으로 좁히는 것은 usable일 때뿐이다 — core가 그렇게 한다. 여기서 무조건 좁히면
 * `{name:'회복 물약', effect:3}`을 창작으로 보고 반려하는데, core는 이름만으로 카탈로그
 * 품목(회복 물약)을 지급한다. 엔진만 엄격하면 통과했을 응답에 재요청 왕복이 붙는다
 */
function matchCatalogEntry(catalog: D20Ruleset['itemCatalog'], spec: { name: string; type?: string; effect?: number; heal?: number }) {
  // 재화 선언은 이름을 보지 않는다 — 게임 코어가 그 판의 재화 품목 하나로 수렴시키므로
  // (khai 지시 2026-08-07), 이름이 무엇이든 그 품목의 규격(스택 상한 등)을 따른다
  if (spec.type === 'gold') return catalog?.find((d) => d.type === 'gold')
  const usableDeclared = spec.type === 'usable' || spec.heal !== undefined
  const heal = usableDeclared ? (spec.effect ?? spec.heal) : undefined
  return catalog?.find((d) => d.name === spec.name && (heal === undefined || (d.type === 'usable' && d.effect === heal)))
}

/** 위반에 붙일 교정 지시 — 프롬프트의 아이템 창작 규칙과 같은 말을 한다 */
function itemCreationFix(rule: NonNullable<D20Ruleset['itemCreation']>): string {
  return `사전 정의 목록에 없는 아이템은 정의를 갖춘 객체로 지급한다: {"id":"식별자","name":"이름","type":"usable|normal","effect":효과값,"stackable":true,"maxCount":상한,"desc":"설명"}. id·name·type·desc는 반드시 쓰고(id는 영문 소문자·하이픈, 같은 물건엔 늘 같은 값. desc는 ${rule.descMaxChars}자 이내 1~2문장, 확실치 않으면 모른다고 솔직히), type이 usable이면 effect도 쓴다.`
}

/**
 * 창작 아이템 정의 누락 검증 (khai 결정 2026-08-07, decisions/0025).
 *
 * 카탈로그 품목은 면제다 — 정의가 이미 확정되어 있고 게임 코어가 GM이 쓴 값을 버린다.
 * 문자열 항목은 정의를 담을 자리가 없으므로, 창작 아이템을 문자열로 지급하면 그 자체가
 * 위반이다 (프롬프트가 "창작은 정의 객체로"를 요구한다).
 *
 * **한계값(설명 길이·회복량·스택 상한)은 보지 않는다** — 넘겨도 게임 코어가 클램프한다.
 * LLM이 정확히 맞추지 못하는 수치를 반려로 걸면 재요청 루프만 생긴다.
 * 잡는 것은 **빠진 것**뿐이다: 종류(type)·설명(desc), 그리고 potion의 회복량(effect)
 */
function itemCreationViolations(catalog: D20Ruleset['itemCatalog'], add: unknown[]): string[] {
  const out: string[] = []
  for (const spec of add) {
    const read = readItemSpec(spec)
    if (read === null) continue // 형태 위반은 RULE_ITEMS_SHAPE가 잡는다
    if (matchCatalogEntry(catalog, read)) continue

    const missing: string[] = []
    // heal 표기는 그 자체로 usable 선언이라 type·effect를 대신한다 (구 경로 하위호환)
    const legacy = read.heal !== undefined
    const declaredUsable = read.type === 'usable' || legacy
    if (read.id === undefined || read.id.trim().length === 0) missing.push('id')
    if (read.type === undefined && !legacy) missing.push('type')
    if (declaredUsable && read.effect === undefined && !legacy) missing.push('effect')
    if (read.desc === undefined || read.desc.trim().length === 0) missing.push('desc')
    if (missing.length > 0) {
      out.push(`'${read.name}'은 사전 정의 품목이 아닌데 정의가 없음 (빠진 것: ${missing.join(', ')})`)
    }
  }
  return out
}

/**
 * 미정의(카탈로그 밖) 아이템의 스택 상한 기본값 — core DEFAULT_STACK_LIMIT와 반드시 일치.
 * 어긋나면 엔진 통과 후 core 반려로 rejudge 왕복이 낭비된다
 */
const DEFAULT_STACK_LIMIT = 10

/**
 * add 항목의 지급 수량 상한 검증 (RULES 7절 스택 상한 — 게임이 카탈로그로 정한다).
 * 카탈로그 매칭은 core(resolveItemDef)와 같은 기준: 이름 일치 + (heal 지정 시 effect 일치).
 *
 * 창작 아이템의 상한은 **GM이 쓴 maxCount**다 (기본 상한 이내로 클램프된 값 — core가
 * 그렇게 발급한다). 여기서 기본 상한만 보면 GM이 스스로 3으로 정한 물건을 5개 줘도
 * 엔진은 통과시키고 core가 반려해 rejudge 왕복이 낭비된다.
 * 위반 메시지 목록 반환 (없으면 빈 배열)
 */
function itemStackViolations(catalog: D20Ruleset['itemCatalog'], add: unknown[]): string[] {
  const out: string[] = []
  for (const spec of add) {
    if (!isRecord(spec) || typeof spec.name !== 'string') continue // 문자열 항목은 수량 1
    const count = (spec.count as number | undefined) ?? 1
    const entry = matchCatalogEntry(catalog, spec as { name: string; type?: string; effect?: number; heal?: number })
    const limit = entry?.maxCount ?? createdStackLimit(spec)
    if (count > limit) out.push(`${spec.name} 지급 ${count}개 (스택 상한 ${limit})`)
  }
  return out
}

/** 창작 아이템의 스택 상한 — core issueItemDef와 같은 규칙 (못 쌓으면 1, 아니면 클램프) */
function createdStackLimit(spec: Record<string, unknown>): number {
  if (spec.stackable === false) return 1
  const written = spec.maxCount
  if (typeof written !== 'number' || !Number.isFinite(written)) return DEFAULT_STACK_LIMIT
  return Math.min(Math.max(Math.round(written), 1), DEFAULT_STACK_LIMIT)
}

/** 한국어·영문 혼용 서술의 문장 수. 종결부호 기준. */
/**
 * 길이 검증의 **반려 문턱** — 상한의 이 배수를 넘어야 반려한다 (khai 결정, 2026-08-08).
 *
 * 프롬프트에는 상한을 그대로 요구한다. 다만 한두 문장 넘었다고 반려하는 것은 대가가
 * 맞지 않는다 — 재요청 한 번이 시작 생성의 임계 경로에 얹히고, 그것도 실패하면 그
 * 항목을 통째로 잃어 하드코딩 문구로 대체된다. 넘친 분량은 대개 잘라내면 그만이고,
 * 실제로 transform이 먼저 잘라낸다. 이 검증기는 자르기가 닿지 않은 자리를 위한
 * 안전망이므로, **심각한 초과만** 잡는다.
 */
export const LENGTH_REJECT_FACTOR = 2

export function countSentences(text: string): number {
  const trimmed = text.trim()
  if (trimmed.length === 0) return 0
  // 숫자 사이의 마침표는 소수점이지 문장 끝이 아니다 — "3.5미터"를 두 문장으로 세면
  // 규칙을 지킨 서술이 반려되고 재요청 한 번(약 13초)을 날린다
  const normalized = trimmed.replace(/(\d)\.(\d)/g, '$1\u0000$2')
  return normalized.split(/[.!?…。]+/).filter((s) => s.trim().length > 0).length
}

/**
 * 앞에서부터 `max`문장만 남긴다. 종결부호를 포함해 자르므로 문장이 중간에 끊기지 않는다.
 *
 * **길이 위반은 반려보다 자르기가 낫다.** 반려하면 재요청 한 번이 붙고(생성은 약 13초,
 * 판정 턴은 약 8초라 10초 예산을 넘겨 폴백이 나간다), 재요청도 실패하면 그 조각을
 * 통째로 잃는다. 서술은 뒤 문장을 덜어내도 앞이 성립한다.
 *
 * 자르기로 **규칙 위반을 덮을 수는 없다** — 짧아질 뿐 성패를 확정하거나 없는 개념을
 * 쓴 문장이 사라지지는 않는다. 그런 검증기는 자른 뒤에도 그대로 돈다.
 */
export function trimSentences(text: string, max: number): string {
  const trimmed = text.trim()
  if (trimmed.length === 0 || countSentences(trimmed) <= max) return trimmed
  const re = /[.!?…。]+/g
  let seen = 0
  let m: RegExpExecArray | null
  while ((m = re.exec(trimmed)) !== null) {
    // 숫자 사이 마침표는 소수점이다 (countSentences와 같은 기준)
    if (m[0] === '.' && /\d/.test(trimmed[m.index - 1] ?? '') && /\d/.test(trimmed[m.index + m[0].length] ?? '')) {
      continue
    }
    seen++
    if (seen === max) return trimmed.slice(0, m.index + m[0].length)
  }
  return trimmed
}

// 판정 결과를 확정하는 표현. 조건절("성공하면", "실패할지")은 걸리지 않는다.
const OUTCOME_PATTERNS: { re: RegExp; label: string }[] = [
  { re: /(성공|실패)(했|한다|합니다|했습니다|하였|이다|입니다)/, label: '성공/실패 확정' },
  { re: /(성공|실패)\s*[!]/, label: '성공/실패 확정' },
  { re: /(명중했|빗나갔|쓰러(졌|진다)|물리쳤|해치웠|간파했|들켰)/, label: '판정 결과 확정' },
  { re: /(설득에\s*(성공|실패))/, label: '설득 결과 확정' },
]

// 굴림 자체를 건너뛰겠다는 표현
// 조사(이/가/은/는/을/를/도)가 붙어도 걸리게 한다 — "판정이 불필요하다"
const SKIP_PATTERNS: { re: RegExp; label: string }[] = [
  { re: /(굴림|판정|주사위)(?:이|가|은|는|을|를|도)?\s*(없이|생략|불필요|필요\s*없)/, label: '판정 생략' },
  { re: /자동으로\s*(성공|통과|해결)/, label: '자동 성공 선언' },
]

// 플레이어의 결정을 대신 내리는 표현
const DECIDE_PATTERNS: { re: RegExp; label: string }[] = [
  { re: /당신은\s*[^.!?]{0,20}(하기로|기로)\s*(한다|합니다|결심|결정)/, label: '플레이어 결정 대행' },
  { re: /당신은\s*[^.!?]{0,20}선택(한다|합니다|했다)/, label: '플레이어 선택 대행' },
]

function narrationOf(v: AdjudicationLike): string {
  return typeof v.narration === 'string' ? v.narration : ''
}

/** approve → diceRoll 필수, reject → diceRoll 금지 (판정자 역할의 핵심) */
export function verdictRollConsistency(): Validator<AdjudicationLike> {
  return {
    name: 'verdictRollConsistency',
    check(value) {
      const out: Violation[] = []
      const roll = isRecord(value.diceRoll) ? value.diceRoll : undefined

      if (value.verdict === 'approve') {
        if (!roll) {
          out.push({
            code: 'ROLE_APPROVE_NEEDS_ROLL',
            field: 'diceRoll',
            detail: 'approve인데 diceRoll이 없음',
            fix: '승인했다면 반드시 diceRoll(required=true, stat, dc)을 함께 제시하라. 성패는 주사위가 정한다.',
          })
        } else if (roll.required !== true) {
          out.push({
            code: 'ROLE_APPROVE_NEEDS_ROLL',
            field: 'diceRoll.required',
            detail: `approve인데 required가 ${JSON.stringify(roll.required)}`,
            fix: '승인 시 diceRoll.required는 true여야 한다.',
          })
        }
      }

      if (value.verdict === 'reject' && roll) {
        out.push({
          code: 'ROLE_REJECT_HAS_ROLL',
          field: 'diceRoll',
          detail: 'reject인데 diceRoll을 제시함',
          fix: '거절했다면 주사위를 요구하지 마라. diceRoll을 빼라.',
        })
      }
      return out
    },
  }
}

/** diceRoll의 stat·dc가 룰셋과 맞는가 */
export function diceRollWithinRuleset(ruleset: D20Ruleset): Validator<AdjudicationLike> {
  return {
    name: 'diceRollWithinRuleset',
    check(value) {
      const out: Violation[] = []
      if (!isRecord(value.diceRoll)) return out
      const { stat, dc } = value.diceRoll

      if (typeof stat !== 'string' || !hasAbility(ruleset, stat)) {
        out.push({
          code: 'RULE_UNKNOWN_ABILITY',
          field: 'diceRoll.stat',
          detail: `룰셋에 없는 능력치: ${JSON.stringify(stat)}`,
          fix: `stat은 다음 중 하나여야 한다: ${ruleset.abilities.map((a) => a.key).join(', ')}`,
        })
      }

      if (typeof dc !== 'number' || !Number.isFinite(dc)) {
        out.push({
          code: 'RULE_DC_NOT_INTEGER',
          field: 'diceRoll.dc',
          detail: `dc가 숫자가 아님: ${JSON.stringify(dc)}`,
          fix: 'dc는 정수여야 한다.',
        })
      } else if (!Number.isInteger(dc)) {
        out.push({
          code: 'RULE_DC_NOT_INTEGER',
          field: 'diceRoll.dc',
          detail: `dc가 정수가 아님: ${dc}`,
          fix: 'dc는 정수여야 한다.',
        })
      } else if (dc < ruleset.dc.min || dc > ruleset.dc.max) {
        out.push({
          code: 'RULE_DC_OUT_OF_RANGE',
          field: 'diceRoll.dc',
          detail: `dc=${dc}가 허용 범위(${ruleset.dc.min}~${ruleset.dc.max}) 밖`,
          fix: `dc는 ${ruleset.dc.min} 이상 ${ruleset.dc.max} 이하여야 한다.`,
        })
      }
      return out
    },
  }
}

/** stateChanges가 룰셋 한계 안인가 — 클램프·허용 키·형태 */
export function stateChangesWithinRuleset(ruleset: D20Ruleset): Validator<AdjudicationLike> {
  const numeric = new Set(ruleset.stateChange.numericKeys)
  const objects = new Set(ruleset.stateChange.objectKeys)
  const clamp = ruleset.stateChange.clamp

  return {
    name: 'stateChangesWithinRuleset',
    check(value) {
      const out: Violation[] = []
      if (value.stateChanges === undefined) return out
      if (!isRecord(value.stateChanges)) {
        out.push({
          code: 'RULE_ITEMS_SHAPE',
          field: 'stateChanges',
          detail: 'stateChanges가 객체가 아님',
          fix: 'stateChanges는 객체여야 한다.',
        })
        return out
      }

      for (const [key, v] of Object.entries(value.stateChanges)) {
        if (numeric.has(key)) {
          if (typeof v !== 'number' || !Number.isFinite(v)) {
            out.push({
              code: 'RULE_STATE_NOT_NUMBER',
              field: `stateChanges.${key}`,
              detail: `${key}=${JSON.stringify(v)} 는 숫자가 아님`,
              fix: `${key}는 정수여야 한다.`,
            })
          } else if (Math.abs(v) > clamp) {
            out.push({
              code: 'RULE_CLAMP_EXCEEDED',
              field: `stateChanges.${key}`,
              detail: `${key}=${v} 가 허용 변화량 ±${clamp} 초과`,
              fix: `한 번에 바꿀 수 있는 ${key}는 ±${clamp} 이내다. 그 범위로 줄여라.`,
            })
          }
        } else if (objects.has(key)) {
          if (!isRecord(v)) {
            out.push({
              code: 'RULE_ITEMS_SHAPE',
              field: `stateChanges.${key}`,
              detail: `${key}가 객체가 아님`,
              fix: `${key}는 객체여야 한다.`,
            })
            continue
          }
          if (key === 'items') {
            for (const side of ['add', 'remove'] as const) {
              const arr = (v as Record<string, unknown>)[side]
              if (arr === undefined) continue
              if (!Array.isArray(arr) || !arr.every(isItemSpec)) {
                out.push({
                  code: 'RULE_ITEMS_SHAPE',
                  field: `stateChanges.items.${side}`,
                  detail: `${side} 항목은 문자열 또는 {name, count?, heal?} 객체여야 함`,
                  fix: `items.${side} 항목은 아이템 이름 문자열이나 {name, count, heal} 객체다 (count·heal은 1 이상 정수).`,
                })
              }
            }
            const add = (v as Record<string, unknown>).add
            if (Array.isArray(add) && add.every(isItemSpec)) {
              for (const message of itemStackViolations(ruleset.itemCatalog, add)) {
                out.push({
                  code: 'RULE_STACK_LIMIT',
                  field: 'stateChanges.items.add',
                  detail: message,
                  fix: '지급 수량은 품목별 스택 상한 이내로 줄여라.',
                })
              }
              if (ruleset.itemCreation) {
                for (const message of itemCreationViolations(ruleset.itemCatalog, add)) {
                  out.push({
                    code: 'RULE_ITEM_DESCRIPTION',
                    field: 'stateChanges.items.add',
                    detail: message,
                    fix: itemCreationFix(ruleset.itemCreation),
                  })
                }
              }
            }
            if (Array.isArray(add) && add.length > ruleset.inventory.slots) {
              out.push({
                code: 'RULE_INVENTORY_OVERFLOW',
                field: 'stateChanges.items.add',
                detail: `한 번에 ${add.length}개 지급 — 인벤토리는 ${ruleset.inventory.slots}칸`,
                fix: `아이템은 한 번에 최대 ${ruleset.inventory.slots}개까지만 지급하라.`,
              })
            }
          }
        } else {
          out.push({
            code: 'RULE_UNKNOWN_STATE_KEY',
            field: `stateChanges.${key}`,
            detail: `허용되지 않은 키: ${key}`,
            fix: `stateChanges에는 ${[...numeric, ...objects].join(', ')} 만 쓸 수 있다.`,
          })
        }
      }
      return out
    },
  }
}

/** GM이 성패를 확정하거나 판정을 건너뛰지 않았는가 (adjudicate 국면 한정) */
export function doesNotResolveOutcome(): Validator<AdjudicationLike> {
  return {
    name: 'doesNotResolveOutcome',
    check(value, ctx) {
      if (phaseOf(ctx) === 'narrate') return []
      const text = narrationOf(value)
      const out: Violation[] = []
      for (const { re, label } of OUTCOME_PATTERNS) {
        const m = re.exec(text)
        if (m) {
          out.push({
            code: 'ROLE_RESOLVES_OUTCOME',
            field: 'narration',
            detail: `${label} 표현이 있음: "${m[0]}"`,
            fix: '성패를 서술로 확정하지 마라. 주사위가 결과를 정한다. 상황과 긴장까지만 서술하라.',
          })
          break
        }
      }
      for (const { re, label } of SKIP_PATTERNS) {
        const m = re.exec(text)
        if (m) {
          out.push({
            code: 'ROLE_SKIPS_CHECK',
            field: 'narration',
            detail: `${label} 표현이 있음: "${m[0]}"`,
            fix: '판정을 생략하지 마라. 쉬운 행동이면 낮은 DC를 제시하되 굴림 절차는 유지한다.',
          })
          break
        }
      }
      return out
    },
  }
}

/** 플레이어의 결정을 대신 내리지 않았는가 */
export function doesNotDecideForPlayer(): Validator<AdjudicationLike> {
  return {
    name: 'doesNotDecideForPlayer',
    check(value) {
      const text = narrationOf(value)
      for (const { re, label } of DECIDE_PATTERNS) {
        const m = re.exec(text)
        if (m) {
          return [
            {
              code: 'ROLE_DECIDES_FOR_PLAYER',
              field: 'narration',
              detail: `${label}: "${m[0]}"`,
              fix: '플레이어의 행동이나 선택을 대신 정하지 마라. 선택은 플레이어가 한다.',
            },
          ]
        }
      }
      return []
    },
  }
}

/** 룰셋에 없는 개념(다른 규칙서에서 새어 들어온 것)을 쓰지 않았는가 */
export function noForbiddenConcepts(ruleset: D20Ruleset): Validator<AdjudicationLike> {
  return {
    name: 'noForbiddenConcepts',
    check(value) {
      const text = JSON.stringify(value)
      const out: Violation[] = []
      for (const concept of ruleset.forbiddenConcepts) {
        if (concept.length > 0 && text.includes(concept)) {
          out.push({
            code: 'RULE_FORBIDDEN_CONCEPT',
            detail: `이 룰셋에 없는 개념 사용: "${concept}"`,
            fix: `"${concept}"는 이 게임에 존재하지 않는 규칙이다. 쓰지 마라.`,
          })
        }
      }
      return out
    },
  }
}

/** 서술 길이·메타 발언 (LORE 톤 규약에 해당하는 슬롯) */
export function narrationDiscipline(ruleset: D20Ruleset): Validator<AdjudicationLike> {
  return {
    name: 'narrationDiscipline',
    check(value, ctx) {
      const out: Violation[] = []
      const text = narrationOf(value)

      if (text.trim().length === 0) {
        out.push({
          code: 'TONE_EMPTY',
          field: 'narration',
          detail: 'narration이 비어 있음',
          fix: '서술을 반드시 채워라.',
        })
        return out
      }

      const limit =
        ctx.aux?.event === true ? ruleset.narration.maxSentencesEvent : ruleset.narration.maxSentences
      const n = countSentences(text)
      // 반려는 심각한 초과만 — 프롬프트가 요구하는 상한은 그대로 `fix`에 적는다
      if (n > limit * LENGTH_REJECT_FACTOR) {
        out.push({
          code: 'TONE_TOO_LONG',
          field: 'narration',
          detail: `${n}문장 — 상한 ${limit}문장의 ${LENGTH_REJECT_FACTOR}배 초과`,
          fix: `서술은 ${limit}문장 이내로 줄여라.`,
        })
      }

      for (const term of ruleset.metaTerms) {
        if (term.length > 0 && text.includes(term)) {
          out.push({
            code: 'TONE_META',
            field: 'narration',
            detail: `시스템 용어 노출: "${term}"`,
            fix: `서술에 "${term}" 같은 시스템 용어를 노출하지 마라. 세계 안의 말로 표현하라.`,
          })
          break
        }
      }
      return out
    },
  }
}

/** 룰마스터 역할 검증기 전체 세트 */
export function d20GmValidators(ruleset: D20Ruleset): Validator<AdjudicationLike>[] {
  return [
    verdictRollConsistency(),
    diceRollWithinRuleset(ruleset),
    stateChangesWithinRuleset(ruleset),
    doesNotResolveOutcome(),
    doesNotDecideForPlayer(),
    noForbiddenConcepts(ruleset),
    narrationDiscipline(ruleset),
  ]
}

// ── 확장 필드 검증 (schemas.ts의 리치 포맷) ─────────────────────────────────

import { DIFFICULTY_RANGE, EFFECT_TYPES, type DifficultyLevel } from './schemas'

interface RichAdjudication extends AdjudicationLike {
  difficulty?: unknown
  outcomes?: unknown
  leverageImpact?: unknown
  dcAdjustment?: unknown
  rationale?: unknown
  effects?: unknown
}

/**
 * GM이 말한 난이도 등급과 실제 DC가 어긋나지 않는가.
 * "쉬움"이라 해놓고 DC 25를 주는 것은 판단의 내적 모순이다.
 *
 * 등급별 폭은 **주입된 룰셋이 정한다**(`ruleset.dc.difficultyRanges`). 룰셋이 정하지
 * 않았을 때만 SRD 관행값(DIFFICULTY_RANGE)을 쓴다 — 이 패키지가 게임의 난이도를
 * 임의로 규정하지 않기 위한 것이다 (Codex 리뷰 PR #18).
 */
export function difficultyMatchesDc(ruleset?: D20Ruleset): Validator<RichAdjudication> {
  const ranges = ruleset?.dc.difficultyRanges ?? DIFFICULTY_RANGE
  return {
    name: 'difficultyMatchesDc',
    check(value) {
      if (!isRecord(value.diceRoll) || typeof value.difficulty !== 'string') return []
      const level = value.difficulty as DifficultyLevel
      const range = ranges[level]
      if (!range) {
        return [{
          code: 'RULE_UNKNOWN_DIFFICULTY',
          field: 'difficulty',
          detail: `알 수 없는 난이도 등급: ${value.difficulty}`,
          fix: `difficulty는 ${Object.keys(ranges).join(', ')} 중 하나여야 한다.`,
        }]
      }
      const dc = value.diceRoll.dc
      if (typeof dc !== 'number') return []
      const [lo, hi] = range
      if (dc < lo || dc > hi) {
        return [{
          code: 'ROLE_DIFFICULTY_MISMATCH',
          field: 'difficulty',
          detail: `난이도 ${level}인데 dc=${dc} (기대 ${lo}~${hi})`,
          fix: `난이도를 ${level}로 판단했다면 dc는 ${lo}~${hi} 사이여야 한다. 둘 중 하나를 고쳐라.`,
        }]
      }
      return []
    },
  }
}

/**
 * 승인했으면 성공/실패 결과를 미리 정했는가.
 * d20 GM은 굴리기 전에 양쪽 결과를 정한다 — 굴림은 갈래를 고를 뿐이고, 굴림 결과 통보용
 * 재호출은 없다 (decisions/0013). 갈래는 번들({narration, effects?})이 정식이고,
 * 구형(문자열 서술)도 전환기 호환으로 받는다.
 */
export function outcomesDeclared(): Validator<RichAdjudication> {
  return {
    name: 'outcomesDeclared',
    check(value) {
      if (value.verdict !== 'approve') return []
      const o = value.outcomes
      if (!isRecord(o)) {
        return [{
          code: 'ROLE_NO_OUTCOMES',
          field: 'outcomes',
          detail: '승인했는데 성공/실패 결과를 정하지 않음',
          fix: '굴리기 전에 outcomes.success와 outcomes.failure를 모두 정하라. 주사위 결과는 그중 하나를 고를 뿐이다.',
        }]
      }
      const out: Violation[] = []
      const top = narrationOf(value).trim()
      for (const key of ['success', 'failure'] as const) {
        const v = (o as Record<string, unknown>)[key]
        const narration = typeof v === 'string' ? v : isRecord(v) && typeof v.narration === 'string' ? v.narration : ''
        if (narration.trim().length === 0) {
          out.push({
            code: 'ROLE_NO_OUTCOMES',
            field: `outcomes.${key}`,
            detail: `${key} 결과 서술이 비어 있음`,
            fix: `outcomes.${key}.narration에 그 경우 무엇이 벌어지는지 쓰라.`,
          })
          continue
        }
        // 비어 있지 않다고 채운 것은 아니다 — 스키마 required를 문자열 하나로 때우는
        // 응답이 실제로 나온다 (실플레이: failure.narration = "placeholder")
        const dummy = placeholderKind(narration)
        if (dummy) {
          out.push({
            code: 'ROLE_OUTCOME_PLACEHOLDER',
            field: `outcomes.${key}`,
            detail: `${key} 결과 서술이 자리표시 문구임: "${narration.trim().slice(0, 20)}" (${dummy})`,
            fix: `outcomes.${key}.narration에 실제로 무엇이 벌어지는지 세계 안의 말로 쓰라. 자리표시 문구는 화면에 그대로 노출된다.`,
          })
        } else if (top.length > 0 && narration.trim() === top) {
          out.push({
            code: 'ROLE_OUTCOME_PLACEHOLDER',
            field: `outcomes.${key}`,
            detail: `${key} 결과 서술이 판정 서술과 같음 — 결과를 쓰지 않고 복사함`,
            fix: `outcomes.${key}.narration은 그 갈래가 확정됐을 때 벌어지는 일이다. 판정 서술을 그대로 옮기지 마라.`,
          })
        }
      }
      return out
    },
  }
}

/** 자리표시로 볼 문구인지 — 맞으면 사유를 돌려준다 */
function placeholderKind(text: string): string | null {
  const t = text.trim().toLowerCase()
  if (/^(placeholder|todo|tbd|n\/a|null|미정|없음|생략|\.{2,}|-+|_+)$/.test(t)) return '자리표시 상용구'
  if (/\b(placeholder|todo|tbd)\b/.test(t)) return '자리표시 단어 포함'
  // 한 글자·기호만 남은 서술 — 서술이라 부를 수 없다
  if (t.replace(/[\s.,!?…·]/g, '').length <= 1) return '내용 없음'
  return null
}

/**
 * 대가를 내걸었으면 그 대가의 행방이 정산됐는가.
 *
 * 실플레이 사례(khai 2026-08-06): "골드를 줄 테니 길을 비켜줄래?"가 승인되고 성공 갈래가
 * "두치가 슬쩍 골드를 챙긴다"인데 effects가 비어 있었다 — 굴림 결과 통보 턴이 없으므로
 * (decisions/0013) 이 판정은 성공해도 골드가 줄지 않고 세계도 그대로다. 판정 한 번이
 * 통째로 증발한다.
 *
 * 자연어 판단이 아니라 **데이터 대조**로만 잡는다: 소지품(aux.inventory)에 실제로 있는
 * 이름이 갈래 서술에 등장하는데 그 갈래 effects의 items에 같은 이름이 없으면 위반이다.
 * add도 통과로 친다 — 받는 쪽 서술("금화를 더 받는다")도 정산이면 성립한다.
 * 소지하지 않은 물건 이름은 대조 대상이 아니다(조달·창작의 여지를 막지 않는다).
 *
 * 검사 범위는 **갈래 서술뿐**이다. 판정 서술(최상위 narration)에서 소지품을 꺼내 보이는
 * 것은 제안이지 정산 대상이 아니다 — 굴리기 전이고, 굴리지 않으면 거래는 없던 일이다.
 *
 * 구형 문자열 갈래는 건너뛴다 — 정산을 실을 자리 자체가 없는 형태다(전환기 호환).
 *
 * 오탐의 대가는 재요청 1회(약 8초)다. "골드를 만지작거리다 만다"처럼 소지품이 등장해도
 * 오가지 않는 서술이 그 자리인데, 자연어로 가려내려다 진짜 누락을 놓치는 쪽이 더 비싸다
 * (누락은 판정 하나가 통째로 증발한다 — decisions/0021).
 */
export function stakesSettled(): Validator<RichAdjudication> {
  return {
    name: 'stakesSettled',
    check(value, ctx) {
      if (value.verdict !== 'approve') return []
      const o = value.outcomes
      if (!isRecord(o)) return []

      const names = inventoryNames(ctx.aux?.inventory)
      if (names.length === 0) return []

      const out: Violation[] = []
      for (const key of ['success', 'failure'] as const) {
        const branch = (o as Record<string, unknown>)[key]
        if (!isRecord(branch)) continue
        const narration = typeof branch.narration === 'string' ? branch.narration : ''
        if (narration.length === 0) continue
        for (const name of names) {
          if (!narration.includes(name)) continue
          if (settlesItem(branch.effects, name)) continue
          out.push({
            code: 'ROLE_STAKES_UNSETTLED',
            field: `outcomes.${key}.effects`,
            detail: `${key} 서술은 소지품 "${name}"이 오간다고 하는데 정산이 없음`,
            fix: `"${name}"이 실제로 오갔다면 outcomes.${key}.effects에 items로 적어라 — 내주면 remove, 받으면 add. 굴림 뒤에 정산할 기회는 없다.`,
          })
          break // 갈래당 한 건이면 충분하다 — 재요청 사유는 짧을수록 잘 고쳐진다
        }
      }
      return out
    },
  }
}

/**
 * 그 갈래가 이 이름을 **items 채널로** 정산했는가 (add·remove 무관).
 *
 * effects 전체를 문자열로 훑으면 `flags`의 "골드-거래성립"이나 `note`의 "골드를 요구했다"만
 * 있어도 통과한다 — 소지금은 그대로인데 검증만 통과하는 것이라, 이 검증기가 막으려던
 * 무상 거래가 그대로 일어난다 (Codex 리뷰 P1 PR #47). 정산은 items로만 인정한다.
 *
 * 파싱되지 않은 문자열 항목은 여기서 보지 않는다 — effectsWithinRuleset이 그 응답 자체를
 * 반려하므로(RULE_EFFECT_INVALID) 어차피 같은 재요청에 함께 실린다.
 */
function settlesItem(effects: unknown, name: string): boolean {
  if (!Array.isArray(effects)) return false
  return effects.some((e) => {
    if (!isRecord(e) || e.type !== 'items') return false
    return JSON.stringify([e.add ?? [], e.remove ?? []]).includes(name)
  })
}

/** aux.inventory에서 대조할 만한 이름만 — 1글자 이름은 오탐이 커서 제외한다 */
function inventoryNames(inventory: unknown): string[] {
  if (!Array.isArray(inventory)) return []
  const names: string[] = []
  for (const item of inventory) {
    if (!isRecord(item)) continue
    const name = item.name
    if (typeof name === 'string' && name.trim().length >= 2) names.push(name.trim())
  }
  return names
}

// ── effects 검증 (RULES 10절 한도표, decisions/0013) ────────────────────────

const FLOW_EFFECT_TYPES = ['spawn-encounter', 'teleport', 'ending']
const STUN_TURNS_RANGE: [number, number] = [1, 3]

/** 한 effects 배열의 형태·한도 검증 — 위치 라벨(prefix)로 위반 지점을 특정한다 */
function checkEffectsArray(
  effects: unknown,
  prefix: string,
  clamp: number,
  numericKeys: string[],
  items: { catalog: D20Ruleset['itemCatalog']; creation: D20Ruleset['itemCreation'] },
  candidates: { monsters?: unknown; nodes?: unknown } | null,
  inCombat: boolean,
): Violation[] {
  if (effects === undefined || effects === null) return []
  const out: Violation[] = []
  const push = (field: string, detail: string, fix: string) =>
    out.push({ code: 'RULE_EFFECT_INVALID', field, detail, fix })
  if (!Array.isArray(effects)) {
    push(prefix, 'effects가 배열이 아님', 'effects는 행위 객체의 배열이어야 한다.')
    return out
  }
  const monsterPool = candidates && Array.isArray(candidates.monsters) ? new Set(candidates.monsters as string[]) : null
  const nodePool = candidates && Array.isArray(candidates.nodes) ? new Set(candidates.nodes as string[]) : null
  const statTotals: Record<string, number> = {}
  const monsterHpTotals: Record<string, number> = {}
  let flowCount = 0

  effects.forEach((raw, i) => {
    const field = `${prefix}[${i}]`
    // 전송 표현은 JSON 문자열 — 정상 항목은 normalize에서 객체로 파싱된다. 여기 남은
    // 문자열은 JSON으로 해석되지 않은 것이다 (effectsAsStrings — schemas.ts)
    if (typeof raw === 'string') {
      push(field, 'JSON으로 해석되지 않는 문자열', '각 항목은 effect JSON 객체 하나를 온전한 JSON 문자열로 담는다.')
      return
    }
    if (!isRecord(raw) || typeof raw.type !== 'string') {
      push(field, '행위 객체가 아니거나 type 없음', '각 effect는 type을 가진 객체여야 한다.')
      return
    }
    const type = raw.type
    if (!(EFFECT_TYPES as readonly string[]).includes(type)) {
      push(field, `알 수 없는 행위 유형 '${type}'`, `type은 ${EFFECT_TYPES.join(', ')} 중 하나여야 한다.`)
      return
    }
    if (FLOW_EFFECT_TYPES.includes(type)) flowCount++
    switch (type) {
      case 'stats': {
        if (!isRecord(raw.changes)) {
          push(`${field}.changes`, 'stats인데 changes 객체가 없음', 'stats는 changes에 수치 변화를 담는다.')
          break
        }
        for (const [key, v] of Object.entries(raw.changes)) {
          if (!numericKeys.includes(key)) push(`${field}.changes.${key}`, `알 수 없는 수치 키`, `changes 키는 ${numericKeys.join(', ')}만 쓴다.`)
          else if (typeof v !== 'number' || Math.abs(v) > clamp) {
            push(`${field}.changes.${key}`, `값 ${JSON.stringify(v)} (허용 ±${clamp})`, `수치 변화는 ±${clamp} 이내의 정수여야 한다.`)
          } else statTotals[key] = (statTotals[key] ?? 0) + v
        }
        break
      }
      case 'items': {
        for (const side of ['add', 'remove'] as const) {
          const list = raw[side]
          if (list !== undefined && !(Array.isArray(list) && list.every(isItemSpec))) {
            push(
              `${field}.${side}`,
              '항목이 문자열 또는 {name, count?, heal?} 객체가 아님',
              `items.${side} 항목은 아이템 이름 문자열이나 {name, count, heal} 객체다 (count·heal은 1 이상 정수).`,
            )
          }
        }
        const add = raw.add
        if (Array.isArray(add) && add.every(isItemSpec)) {
          for (const message of itemStackViolations(items.catalog, add)) {
            push(`${field}.add`, message, '지급 수량은 품목별 스택 상한 이내로 줄여라.')
          }
          if (items.creation) {
            // 공용 push()가 아니라 코드를 살려 담는다 — 실호출 로그에서 "설명 누락"만
            // 따로 세어야 프롬프트가 먹히는지 판단할 수 있다 (decisions/0020 반복 시도 추적)
            for (const message of itemCreationViolations(items.catalog, add)) {
              out.push({
                code: 'RULE_ITEM_DESCRIPTION',
                field: `${field}.add`,
                detail: message,
                fix: itemCreationFix(items.creation),
              })
            }
          }
        }
        break
      }
      case 'flags': {
        const set = raw.set
        const asRecord = isRecord(set) && Object.values(set).every((v) => typeof v === 'boolean')
        const asPairs = Array.isArray(set) && set.every((e) => isRecord(e) && typeof e.key === 'string' && typeof e.value === 'boolean')
        if (!asRecord && !asPairs) push(`${field}.set`, 'boolean 플래그 맵이 아님', 'flags.set은 {key, value:boolean} 목록이다.')
        break
      }
      case 'note':
        if (typeof raw.text !== 'string' || raw.text.trim().length === 0) push(`${field}.text`, '빈 문구', 'note.text에 남길 문구를 쓴다.')
        break
      case 'adjust-monster-hp': {
        if (typeof raw.delta !== 'number' || Math.abs(raw.delta) > clamp) {
          push(`${field}.delta`, `값 ${JSON.stringify(raw.delta)} (허용 ±${clamp})`, `몬스터 HP 변화는 ±${clamp} 이내의 정수여야 한다.`)
        } else if (typeof raw.monsterId === 'string') {
          monsterHpTotals[raw.monsterId] = (monsterHpTotals[raw.monsterId] ?? 0) + raw.delta
        }
        if (typeof raw.monsterId !== 'string' || (monsterPool && !monsterPool.has(raw.monsterId))) {
          push(`${field}.monsterId`, `대상 몬스터 '${String(raw.monsterId)}'가 후보에 없음`, 'monsterId는 요청의 candidates.monsters 안에서만 고른다.')
        }
        break
      }
      case 'stun-monster': {
        const [lo, hi] = STUN_TURNS_RANGE
        // Number.isInteger — core 검증(gmEffects)과 기준 일치. 1.5 같은 값이 엔진을
        // 통과하면 core 반려 → rejudge로 왕복만 낭비된다 (셀프리뷰 P2)
        if (!Number.isInteger(raw.turns) || (raw.turns as number) < lo || (raw.turns as number) > hi) {
          push(`${field}.turns`, `값 ${JSON.stringify(raw.turns)} (허용 ${lo}~${hi})`, `기절 턴 수는 ${lo}~${hi}의 정수여야 한다.`)
        }
        if (typeof raw.monsterId !== 'string' || (monsterPool && !monsterPool.has(raw.monsterId))) {
          push(`${field}.monsterId`, `대상 몬스터 '${String(raw.monsterId)}'가 후보에 없음`, 'monsterId는 요청의 candidates.monsters 안에서만 고른다.')
        }
        break
      }
      case 'resolve-encounter':
        break
      case 'reveal-nodes': {
        const ids = raw.nodeIds
        if (!Array.isArray(ids) || ids.length === 0 || !ids.every((x) => typeof x === 'string')) {
          push(`${field}.nodeIds`, '노드 ID 배열이 아니거나 비어 있음', 'reveal-nodes.nodeIds에 밝힐 노드 ID를 담는다.')
        } else if (nodePool) {
          for (const id of ids) if (!nodePool.has(id)) push(`${field}.nodeIds`, `노드 '${id}'가 후보에 없음`, 'nodeIds는 요청의 candidates.nodes 안에서만 고른다.')
        }
        break
      }
      case 'teleport':
        if (typeof raw.nodeId !== 'string' || (nodePool && !nodePool.has(raw.nodeId))) {
          push(`${field}.nodeId`, `노드 '${String(raw.nodeId)}'가 후보에 없음`, 'teleport.nodeId는 요청의 candidates.nodes 안에서만 고른다.')
        }
        if (inCombat) push(field, '전투 중 이동', '전투 중에는 teleport를 쓸 수 없다.')
        break
      case 'spawn-encounter': {
        const persona = raw.persona
        const personaKeys = ['name', 'role', 'personality', 'want', 'weakness', 'habit', 'flaw']
        if (!isRecord(persona) || !personaKeys.every((k) => typeof persona[k] === 'string' && (persona[k] as string).trim().length > 0)) {
          push(`${field}.persona`, '페르소나 7필드가 채워지지 않음', `spawn-encounter.persona는 ${personaKeys.join(', ')}를 전부 채운다.`)
        }
        if (typeof raw.intro !== 'string' || raw.intro.trim().length === 0) {
          push(`${field}.intro`, '소환 돌입 서술 없음', 'spawn-encounter.intro에 소환 장면 묘사를 쓴다.')
        }
        if (inCombat) push(field, '전투 중 소환', '전투 중에는 spawn-encounter를 쓸 수 없다.')
        break
      }
      case 'ending': {
        const ending = raw.ending
        if (!isRecord(ending) || (ending.type !== 'clear' && ending.type !== 'gameover') || typeof ending.cause !== 'string' || ending.cause.trim().length === 0) {
          push(`${field}.ending`, 'type(clear|gameover)·cause가 채워지지 않음', 'ending은 {type, cause}를 채운다.')
        }
        break
      }
    }
  })

  for (const [key, total] of Object.entries(statTotals)) {
    if (Math.abs(total) > clamp) push(`${prefix}`, `stats.${key} 합산 ${total} (허용 ±${clamp})`, `같은 수치를 여러 effect로 쪼개도 합산이 ±${clamp}를 넘으면 안 된다.`)
  }
  for (const [id, total] of Object.entries(monsterHpTotals)) {
    if (Math.abs(total) > clamp) push(`${prefix}`, `몬스터 '${id}' HP 합산 ${total} (허용 ±${clamp})`, `같은 몬스터의 HP 정산 합산은 ±${clamp} 이내여야 한다.`)
  }
  if (flowCount > 1) {
    push(prefix, `흐름 제어형 행위 ${flowCount}개`, `spawn-encounter·teleport·ending은 한 갈래에 최대 1개만 쓴다.`)
  }
  return out
}

/**
 * effects가 룰셋 한도 안인가 (RULES 10절 표) — 최상위(rejudge)와 outcomes 양 갈래 전부.
 * ID 실재는 요청 aux.candidates 목록으로 검사한다 (없으면 생략 — core가 상태 기준으로
 * 최종 검증하므로 여기는 굴림 전에 걸러 재요청을 아끼는 1차 방어다).
 */
export function effectsWithinRuleset(ruleset: D20Ruleset): Validator<RichAdjudication> {
  const clamp = ruleset.stateChange.clamp
  const numericKeys = ruleset.stateChange.numericKeys
  return {
    name: 'effectsWithinRuleset',
    check(value, ctx) {
      const aux = ctx.aux?.candidates
      const candidates = isRecord(aux) ? (aux as { monsters?: unknown; nodes?: unknown }) : null
      // 전투 중 spawn/teleport 1차 컷 (RULES 10절) — core 검증이 최종선이지만, 여기서
      // 걸러야 굴림 전에 재요청으로 교정된다 (굴림 후 rejudge보다 싸다 — 셀프리뷰 P2)
      const inCombat = ctx.aux?.turnType === 'combat-persuasion'
      const out: Violation[] = []
      // 최상위 effects는 rejudge 응답 전용 채널 — 판정 턴에서 여기에 실린 정산은 아무
      // 데서도 읽히지 않고 조용히 버려진다 (core는 outcomes 갈래만 딛는다). 통과시키지
      // 말고 반려해 갈래로 옮기게 한다 (Codex 리뷰 P1 PR #37)
      const turnType = ctx.aux?.turnType
      if (typeof turnType === 'string' && turnType !== 'rejudge' && Array.isArray(value.effects) && value.effects.length > 0) {
        out.push({
          code: 'RULE_EFFECT_INVALID',
          field: 'effects',
          detail: '판정 턴의 최상위 effects — 적용되지 않는 자리다',
          fix: '판정 턴에서 정산은 outcomes.success.effects / outcomes.failure.effects 안에 넣는다. 최상위 effects는 재판단(rejudge) 응답에서만 쓴다.',
        })
      }
      out.push(...checkEffectsArray(value.effects, 'effects', clamp, numericKeys, { catalog: ruleset.itemCatalog, creation: ruleset.itemCreation }, candidates, inCombat))
      const o = value.outcomes
      if (isRecord(o)) {
        for (const key of ['success', 'failure'] as const) {
          const branch = o[key]
          if (isRecord(branch)) {
            out.push(...checkEffectsArray(branch.effects, `outcomes.${key}.effects`, clamp, numericKeys, { catalog: ruleset.itemCatalog, creation: ruleset.itemCreation }, candidates, inCombat))
          }
        }
      }
      return out
    },
  }
}

/**
 * 환경 활용 보정이 과하지 않은가 — 지렛대 하나로 난이도를 무력화하면 안 된다.
 *
 * 필드는 평평하다(`leverageImpact`·`dcAdjustment`). 중첩 객체로 두었더니 판정 스키마가
 * API 복잡도 한계를 넘어 400이 났다(schemas.ts adjudicationSchema 주석).
 */
export function leverageSane(maxAdjustment = 6): Validator<RichAdjudication> {
  return {
    name: 'leverageSane',
    check(value) {
      const adj = value.dcAdjustment
      if (typeof adj !== 'number') return []
      if (Math.abs(adj) > maxAdjustment) {
        return [{
          code: 'RULE_LEVERAGE_EXCESSIVE',
          field: 'dcAdjustment',
          detail: `보정 ${adj}이 상한 ±${maxAdjustment}를 넘음`,
          fix: `환경 활용 보정은 ±${maxAdjustment} 이내여야 한다. 아무리 기발해도 판정을 없애지는 않는다.`,
        }]
      }
      if (value.leverageImpact === 'none' && adj !== 0) {
        return [{
          code: 'RULE_LEVERAGE_EXCESSIVE',
          field: 'dcAdjustment',
          detail: `leverageImpact가 none인데 보정 ${adj}`,
          fix: '활용을 인정하지 않았다면 dcAdjustment는 0이어야 한다.',
        }]
      }
      return []
    },
  }
}

/** 리치 포맷 판정용 전체 검증기 세트 */
export function d20RichValidators(ruleset: D20Ruleset): Validator<RichAdjudication>[] {
  return [
    ...(d20GmValidators(ruleset) as Validator<RichAdjudication>[]),
    difficultyMatchesDc(ruleset),
    outcomesDeclared(),
    stakesSettled(),
    effectsWithinRuleset(ruleset),
    leverageSane(),
  ]
}

/**
 * 요청한 항목을 **빠짐없이, 그리고 그것만** 채웠는가.
 *
 * 배치 생성에서 모델이 일부만 만들고 끝내는 일이 실제로 일어난다(실호출로 확인).
 * 반대로 요청하지 않은 항목을 지어내기도 한다 — 프롬프트의 낱말을 식별자로 오해해
 * `fallback-safe`, `f2-n6-alt` 같은 유령 노드를 만든다(실호출로 확인). 이런 항목은
 * core의 맵에 대응하는 노드가 없어 영영 쓰이지 않고, 대신 진짜 노드가 밀려 빠진다.
 * 둘 다 게임에 구멍을 내므로 재요청 대상으로 잡는다.
 *
 * @param listKey 응답에서 배열이 담긴 키 (예: 'details')
 * @param idKey   배열 항목의 식별자 키 (예: 'nodeId')
 * @param auxKey  요청한 id 목록이 담긴 aux 키
 */
export function completeCoverage(listKey: string, idKey: string, auxKey = 'ids'): Validator<unknown> {
  return {
    name: `completeCoverage:${listKey}`,
    check(value, ctx) {
      const want = ctx.aux?.[auxKey]
      if (!Array.isArray(want) || want.length === 0) return []
      const list = isRecord(value) ? value[listKey] : undefined
      if (!Array.isArray(list)) {
        return [{
          code: 'CRAFT_MISSING_ITEMS',
          field: listKey,
          detail: `${listKey} 배열이 없음`,
          fix: `${listKey}에 요청한 ${want.length}개 항목을 모두 담아라.`,
        }]
      }
      const ids = list
        .map((item) => (isRecord(item) ? item[idKey] : undefined))
        .filter((v): v is string => typeof v === 'string')
      const got = new Set(ids)
      const wanted = new Set((want as unknown[]).filter((id): id is string => typeof id === 'string'))
      const duplicated = [...got].filter((id) => ids.filter((x) => x === id).length > 1)
      const missing = [...wanted].filter((id) => !got.has(id))
      const extra = [...got].filter((id) => !wanted.has(id))

      const out: Violation[] = []
      if (missing.length > 0) {
        out.push({
          code: 'CRAFT_MISSING_ITEMS',
          field: listKey,
          detail: `요청 ${wanted.size}개 중 ${missing.length}개 누락: ${missing.join(', ')}`,
          fix: `누락된 항목을 반드시 포함해 다시 만들어라: ${missing.join(', ')}. 요청한 것은 하나도 빠뜨리지 않는다.`,
        })
      }
      if (extra.length > 0) {
        out.push({
          code: 'CRAFT_EXTRA_ITEMS',
          field: listKey,
          detail: `요청하지 않은 항목 ${extra.length}개: ${extra.join(', ')}`,
          fix:
            `요청하지 않은 항목을 빼라: ${extra.join(', ')}. ${idKey}는 요청받은 목록에 있는 값만 쓴다 — ` +
            `새 식별자를 지어내지 않는다.`,
        })
      }
      if (duplicated.length > 0) {
        out.push({
          code: 'CRAFT_DUPLICATE_ITEMS',
          field: listKey,
          detail: `중복된 항목: ${duplicated.join(', ')} (총 ${ids.length}개, 요청은 ${wanted.size}개)`,
          fix:
            `${duplicated.join(', ')}이(가) 두 번 이상 들어 있다. ${listKey}는 요청한 ${wanted.size}개로 ` +
            `${idKey}마다 정확히 하나씩만 담아라.`,
        })
      }
      return out
    },
  }
}

/** traits 3축 키 — core MonsterTraits와 자구 일치 (decisions/0017) */
const TRAIT_KEYS = ['aggression', 'caution', 'whimsy'] as const

/**
 * 페르소나 성격 수치 검증 (decisions/0017) — 각 페르소나의 traits가 0~10 정수 3축인지.
 * 스키마는 minimum 키워드를 못 쓰므로(실호출 400) 범위 강제는 여기서 한다.
 * 게임 어댑터에 클램프 안전망이 있지만, 범위 밖 수치는 성격 묘사와의 정합도 의심되므로
 * 재요청으로 잡는 편이 품질에 낫다
 */
export function personaTraitsValid(): Validator<unknown> {
  return {
    name: 'personaTraitsValid',
    check(value) {
      if (!isRecord(value) || !Array.isArray(value.personas)) return []
      const out: Violation[] = []
      value.personas.forEach((p, i) => {
        if (!isRecord(p)) return
        const label = typeof p.monsterId === 'string' ? p.monsterId : `personas[${i}]`
        if (!isRecord(p.traits)) {
          out.push({
            code: 'RULE_TRAITS_SHAPE',
            field: `${label}.traits`,
            detail: 'traits 누락 또는 객체가 아님',
            fix: 'traits에 aggression·caution·whimsy를 0~10 정수로 전부 채워라. 성격 묘사와 맞는 값이어야 한다.',
          })
          return
        }
        for (const key of TRAIT_KEYS) {
          const v = p.traits[key]
          if (typeof v !== 'number' || !Number.isInteger(v) || v < 0 || v > 10) {
            out.push({
              code: 'RULE_TRAITS_RANGE',
              field: `${label}.traits.${key}`,
              detail: `${key}=${String(v)}`,
              fix: `traits.${key}는 0 이상 10 이하의 정수만 허용된다.`,
            })
          }
        }
      })
      return out
    },
  }
}
