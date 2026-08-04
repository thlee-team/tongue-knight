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

/** 한국어·영문 혼용 서술의 문장 수. 종결부호 기준. */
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
              if (!Array.isArray(arr) || !arr.every((x) => typeof x === 'string')) {
                out.push({
                  code: 'RULE_ITEMS_SHAPE',
                  field: `stateChanges.items.${side}`,
                  detail: `${side}는 문자열 배열이어야 함`,
                  fix: `items.${side}는 아이템 이름 문자열 배열이어야 한다.`,
                })
              }
            }
            const add = (v as Record<string, unknown>).add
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
      if (n > limit) {
        out.push({
          code: 'TONE_TOO_LONG',
          field: 'narration',
          detail: `${n}문장 — 상한 ${limit}문장 초과`,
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

/**
 * 굴림 결과 통보(dice-result) 전용 검증기.
 *
 * 이 턴에는 판정이 없다 — 주사위는 이미 굴렸고 GM은 결과를 서술만 한다. 그래서
 * "승인했으면 굴림을 제시하라"(verdictRollConsistency)와 "성패를 확정하지 마라"
 * (doesNotResolveOutcome)를 뺀다. 두 검증기를 그대로 두면 정상 응답이 매번 반려되어
 * 재요청 → 폴백으로 떨어지고, GM 서술이 게임에 영영 도달하지 못한다(실호출로 확인).
 *
 * 남기는 것: 상태 변화 한계 · 플레이어 선택 대행 금지 · 금지 개념 · 서술 규약.
 */
export function d20ResultValidators(ruleset: D20Ruleset): Validator<AdjudicationLike>[] {
  return [
    stateChangesWithinRuleset(ruleset),
    doesNotDecideForPlayer(),
    noForbiddenConcepts(ruleset),
    narrationDiscipline(ruleset),
  ]
}

// ── 확장 필드 검증 (schemas.ts의 리치 포맷) ─────────────────────────────────

import { DIFFICULTY_RANGE, type DifficultyLevel } from './schemas'

interface RichAdjudication extends AdjudicationLike {
  difficulty?: unknown
  outcomes?: unknown
  leverageImpact?: unknown
  dcAdjustment?: unknown
  rationale?: unknown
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
 * d20 GM은 굴리기 전에 양쪽 결과를 정한다. 이게 있으면 결과 통보용 재호출이 필요 없다.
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
      for (const key of ['success', 'failure'] as const) {
        const v = (o as Record<string, unknown>)[key]
        if (typeof v !== 'string' || v.trim().length === 0) {
          out.push({
            code: 'ROLE_NO_OUTCOMES',
            field: `outcomes.${key}`,
            detail: `${key} 결과가 비어 있음`,
            fix: `outcomes.${key}에 그 경우 무엇이 벌어지는지 쓰라.`,
          })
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
