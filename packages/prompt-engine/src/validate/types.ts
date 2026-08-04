// 검증 계층 — 엔진 코어는 "검증 규칙"을 알지 못하고 주입받는다.
// 게임 규칙에 해당하는 검증기는 presets/d20 또는 호출자가 제공한다.

/** 위반 1건. code는 테스트·리뷰에서 안정적으로 참조하기 위한 식별자다. */
export interface Violation {
  code: string
  field?: string
  detail: string
  /** 재판단 요청 프롬프트에 넣을 교정 지시. 없으면 detail을 쓴다. */
  fix?: string
}

/**
 * 검증기 1개. 파싱된 응답을 받아 위반 목록을 반환한다(빈 배열 = 통과).
 * 순수 함수여야 하며 예외를 던지지 않는다 — 던지면 엔진이 INTERNAL 위반으로 감싼다.
 */
export interface Validator<T = unknown> {
  name: string
  check(value: T, ctx: ValidatorContext): Violation[]
}

/** 검증기가 참고할 수 있는 부가 정보 (턴 맥락 등) */
export interface ValidatorContext {
  sessionId: string
  turnId: string
  /** ask()에 넘긴 보조 맥락 — 검증기가 필요로 하면 여기서 읽는다 */
  aux?: Record<string, unknown>
}

export type ValidationOutcome<T> =
  | { ok: true; value: T; violations: [] }
  | { ok: false; value: T | undefined; violations: Violation[] }

export function runValidators<T>(
  value: T,
  validators: readonly Validator<T>[],
  ctx: ValidatorContext,
): Violation[] {
  const out: Violation[] = []
  for (const v of validators) {
    try {
      out.push(...v.check(value, ctx))
    } catch (err) {
      out.push({
        code: 'VALIDATOR_THREW',
        detail: `검증기 ${v.name}가 예외를 던짐: ${err instanceof Error ? err.message : String(err)}`,
      })
    }
  }
  return out
}

/** 위반 목록 → 재판단 요청에 붙일 사유 문장 */
export function toRejudgeReason(violations: readonly Violation[]): string {
  if (violations.length === 0) return ''
  const lines = violations.map((v) => {
    const where = v.field ? ` (${v.field})` : ''
    return `- [${v.code}]${where} ${v.fix ?? v.detail}`
  })
  return ['직전 응답이 아래 이유로 승인되지 않았다. 해당 부분만 고쳐 같은 형식으로 다시 답하라.', ...lines].join('\n')
}
