// 서술 규약 섹션 게이트 — 문장 상한 + 줄 규정 (LORE.md 7절: 상한 4문장, 한 문장=한 줄,
// 줄당 30자·최대 4줄). 값은 룰셋에서 파생되므로 여기서도 주입해 확인한다.

import { describe, expect, it } from 'vitest'
import { d20StableSections, gmIdentitySection, narrationSection } from './prompt'
import type { D20Ruleset } from './ruleset'

function rulesetWith(narration: D20Ruleset['narration']): D20Ruleset {
  return {
    id: 'test-d20',
    abilities: [{ key: 'tongue', label: '말빨' }],
    checks: [{ id: 'persuade', ability: 'tongue', label: '설득' }],
    modifier: { base: 10, divisor: 2 },
    dc: { min: 5, max: 30, bands: [{ dc: 15, label: '보통' }] },
    stateChange: { clamp: 5, numericKeys: ['hp'], objectKeys: ['items', 'flags'] },
    inventory: { slots: 6 },
    narration,
    freeAction: { uses: 3, retriesPerUse: 1 },
    features: { advantage: false, criticals: false, proficiency: false, conditions: false },
    resolution: ['해소는 인카운터를 끝내는 것이다.'],
    forbiddenConcepts: [],
    metaTerms: [],
  }
}

// GM 정체성 — 역할 프레임이 안정 구간의 우산이어야 개별 규약이 "왜"를 갖는다
// (khai 2026-08-06: 역할 인지 → 규칙에 없는 상황에서도 역할에 맞는 보간)
describe('gmIdentitySection — 역할 선언', () => {
  it('네 기능이 긍정형으로 선언된다', () => {
    const body = gmIdentitySection().body
    for (const duty of ['판정한다', '서술한다', '세계를 움직인다', '기억한다']) {
      expect(body).toContain(duty)
    }
    expect(body, '역할 경계 — 플레이어 주권').toContain('대신 정하지 않는다')
    expect(body, '기억 회로 명시 — flags·대화 이력').toContain('flags')
  })

  it('안정 구간 맨 앞에 선다 — 우산이 규약보다 먼저', () => {
    const sections = d20StableSections(
      rulesetWith({ maxSentences: 4, maxSentencesEvent: 4, maxLines: 4, maxLineChars: 30 }),
    )
    expect(sections[0].id).toBe('gm-identity')
  })
})

describe('narrationSection — 줄 규정 (LORE 7절)', () => {
  it('한 줄 한 문장·줄 수·줄 길이 규정이 실린다', () => {
    const body = narrationSection(
      rulesetWith({ maxSentences: 4, maxSentencesEvent: 4, maxLines: 4, maxLineChars: 30 }),
    ).body
    expect(body).toContain('한 줄에 한 문장')
    expect(body).toContain('최대 4줄')
    expect(body).toContain('30자 이내')
  })

  it('사건 상한이 평시와 같으면 별도 수치 없이 "예외가 아니다"로 쓴다', () => {
    const body = narrationSection(
      rulesetWith({ maxSentences: 4, maxSentencesEvent: 4, maxLines: 4, maxLineChars: 30 }),
    ).body
    expect(body).toContain('예외가 아니다')
    expect(body).not.toContain('문장이 상한이다')
  })

  it('사건 상한이 다르면 그 수치를 명시한다', () => {
    const body = narrationSection(
      rulesetWith({ maxSentences: 3, maxSentencesEvent: 5, maxLines: 5, maxLineChars: 30 }),
    ).body
    expect(body).toContain('5문장이 상한이다')
  })
})
