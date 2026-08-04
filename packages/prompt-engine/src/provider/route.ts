// 라우팅 — 요청 성격에 따라 드라이버·모델·effort를 고른다.
// 속도가 핵심이므로 "턴 판정처럼 짧고 잦은 호출"과 "월드 생성처럼 크고 드문 호출"을
// 같은 설정으로 보내지 않는 것이 첫 번째 최적화다.

export interface RouteInput {
  /** 호출자가 붙인 분류 태그. 예: 'turn' | 'world' | 'epilogue' */
  kind?: string
  prompt: string
  aux?: Record<string, unknown>
}

export interface RouteDecision {
  /** 등록된 드라이버 id. 없으면 기본 드라이버 */
  driver?: string
  model?: string
  effort?: string
  /** 확장 사고 — 짧고 잦은 판정은 끄는 쪽이 빠르다 */
  thinking?: boolean
  maxTokens?: number
  cache?: boolean
}

export interface RouteRule extends RouteDecision {
  name: string
  when: (input: RouteInput) => boolean
}

/** 첫 번째로 매칭되는 규칙을 적용한다. 매칭이 없으면 빈 결정(= 엔진 기본값). */
export function resolveRoute(
  rules: readonly RouteRule[],
  input: RouteInput,
): RouteDecision & { rule?: string } {
  for (const r of rules) {
    let hit: boolean
    try {
      hit = r.when(input)
    } catch {
      hit = false
    }
    if (hit) {
      const { name, when: _when, ...decision } = r
      void _when
      return { ...decision, rule: name }
    }
  }
  return {}
}

/** kind가 목록에 있으면 매칭되는 규칙 */
export function kindRule(name: string, kinds: readonly string[], decision: RouteDecision): RouteRule {
  const set = new Set(kinds)
  return { name, when: (i) => (i.kind ? set.has(i.kind) : false), ...decision }
}
