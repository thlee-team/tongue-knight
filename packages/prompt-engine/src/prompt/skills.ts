// 스킬 — 재사용 가능한 지시 묶음. 전부 항상 넣지 않고 **필요할 때만 본문을 주입**한다
// (progressive disclosure). 안정 구간에는 한 줄 인덱스만 남으므로 토큰과 지연이 함께 줄어든다.

import type { PromptSection } from './layers'

export interface SkillMatchInput {
  prompt: string
  aux?: Record<string, unknown>
  /** 호출자가 명시적으로 요구한 스킬 id */
  requested?: readonly string[]
}

export interface Skill {
  id: string
  /** 안정 구간의 인덱스에 항상 노출되는 한 줄 설명 */
  description: string
  /** 실제 지시 본문 — 로드될 때만 주입된다 */
  body: string
  /** 항상 로드. 룰 요약처럼 매 턴 필요한 것만 true로 둔다. */
  always?: boolean
  /** 자동 로드 판정. 없으면 requested로만 로드된다. */
  match?: (input: SkillMatchInput) => boolean
  /** 낮을수록 먼저 렌더 */
  order?: number
}

/** 프롬프트에 실제로 들어간 스킬 기록 — 관측·테스트용 */
export interface SkillSelection {
  loaded: string[]
  skipped: string[]
}

/** 키워드 매칭 스킬을 만드는 헬퍼 */
export function keywordSkill(
  id: string,
  description: string,
  body: string,
  keywords: readonly string[],
  order?: number,
): Skill {
  const lowered = keywords.map((k) => k.toLowerCase())
  return {
    id,
    description,
    body,
    order,
    match: ({ prompt }) => {
      const p = prompt.toLowerCase()
      return lowered.some((k) => p.includes(k))
    },
  }
}

/** 안정 구간에 넣을 스킬 인덱스 — 어떤 스킬이 있는지 모델이 알게 한다 */
export function skillIndexSection(skills: readonly Skill[]): PromptSection | null {
  const listed = skills.filter((s) => !s.always)
  if (listed.length === 0) return null
  return {
    id: 'skill-index',
    title: '사용 가능한 지침',
    body: [
      '아래 지침은 필요할 때 본문이 함께 제공된다. 본문이 제공되지 않은 지침의 내용을 추측하지 말 것.',
      ...listed.map((s) => `- ${s.id}: ${s.description}`),
    ].join('\n'),
  }
}

/** always 스킬 — 안정 구간에 본문째 들어간다 */
export function alwaysSkillSections(skills: readonly Skill[]): PromptSection[] {
  return skills
    .filter((s) => s.always)
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
    .map((s) => ({ id: `skill:${s.id}`, title: s.description, body: s.body }))
}

/** 이번 턴에 로드할 스킬을 고른다 */
export function selectSkills(
  skills: readonly Skill[],
  input: SkillMatchInput,
): { sections: PromptSection[]; selection: SkillSelection } {
  const requested = new Set(input.requested ?? [])
  const loaded: Skill[] = []
  const skipped: string[] = []

  for (const s of skills) {
    if (s.always) continue // 안정 구간에서 이미 들어갔다
    const hit = requested.has(s.id) || (s.match?.(input) ?? false)
    if (hit) loaded.push(s)
    else skipped.push(s.id)
  }

  loaded.sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
  return {
    sections: loaded.map((s) => ({ id: `skill:${s.id}`, title: s.description, body: s.body })),
    selection: { loaded: loaded.map((s) => s.id), skipped },
  }
}
