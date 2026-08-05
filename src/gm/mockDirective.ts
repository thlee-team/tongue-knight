// mock GM 지시 입력 파서 — 테스터가 자유행동 입력으로 GM 응답을 직접 지정한다 (khai 결정 2026-08-04).
// 문법: <롤플레이 텍스트> !<판정> [/ 성공: <정산>] [/ 실패: <정산>] [/ 멘트: <문구>]
//   판정: 승인 [DC] | 거절 | 역제안   (역제안 = 기계적으로 reject — 재시도 입력으로 응답을 이어간다)
//   정산: hp+3, +은 조각, +회복 물약(5), -낡은 단검   (콤마 나열, items.add의 "(N)"은 회복량)
// 승인 응답 시점에 성공/실패 두 갈래 정산이 outcomes 번들로 확정되고, 주사위는 갈래를
// 고를 뿐이다 (decisions/0013 — 실제 GM 계약과 동형).
// 임시 테스트 도구 — 실제 GM(LLM) 연동 시 제거 예정. 상세: docs/MOCK-GM-GUIDE.md

import { DC_MAX, DC_MIN } from '@/core/dice'
import type { StateChanges } from '@/core/stateChanges'

export interface MockDirective {
  verdict: 'approve' | 'reject' | 'counter'
  /** approve 전용 — DC_MIN~DC_MAX로 클램프됨 (생략 시 mock 기본 DC) */
  dc?: number
  /** 주사위 성공 갈래의 정산 (승인 응답의 outcomes.success.effects로 실린다) */
  onSuccess?: StateChanges
  /** 주사위 실패 갈래의 정산 */
  onFailure?: StateChanges
  /** verdict 응답 narration 대체 */
  narration?: string
  /** 해석하지 못한 토큰 — 테스터가 오타를 즉시 알 수 있게 응답 문구에 붙인다 */
  warnings: string[]
}

const DIRECTIVE_START = /!(승인|거절|역제안)/

/** 지시가 없으면 null — 호출자는 기존 mock 판정으로 폴백한다 */
export function parseMockDirective(input: string): MockDirective | null {
  const start = input.match(DIRECTIVE_START)
  if (!start || start.index === undefined) return null

  const verdict = start[1] === '승인' ? 'approve' : start[1] === '역제안' ? 'counter' : 'reject'
  const directive: MockDirective = { verdict, warnings: [] }

  // 지시부를 '/'로 구획 분리 — 첫 구획은 판정부(승인 뒤 DC), 나머지는 이름 붙은 구획
  const body = input.slice(start.index + start[0].length)
  const [head = '', ...sections] = body.split('/')

  if (verdict === 'approve') {
    const dcText = head.trim()
    if (dcText.length > 0) {
      const dc = Number(dcText)
      if (Number.isInteger(dc)) directive.dc = Math.min(DC_MAX, Math.max(DC_MIN, dc))
      else directive.warnings.push(`DC 해석 불가: '${dcText}'`)
    }
  } else if (head.trim().length > 0) {
    directive.warnings.push(`판정 뒤 잉여 텍스트: '${head.trim()}'`)
  }

  for (const raw of sections) {
    const section = raw.trim()
    const labelMatch = section.match(/^(성공|실패|멘트)\s*:\s*(.*)$/s)
    if (!labelMatch) {
      if (section.length > 0) directive.warnings.push(`구획 해석 불가: '${section}'`)
      continue
    }
    const [, label, value] = labelMatch
    if (label === '멘트') {
      directive.narration = value.trim()
      continue
    }
    const changes = parseOutcome(value, directive.warnings)
    if (label === '성공') directive.onSuccess = changes
    else directive.onFailure = changes
  }
  return directive
}

/** 정산 표기(hp±N, +아이템, -아이템) → StateChanges. 해석 불가 토큰은 warnings에 쌓는다 */
function parseOutcome(text: string, warnings: string[]): StateChanges {
  const changes: StateChanges = {}
  for (const raw of text.split(',')) {
    const token = raw.trim()
    if (token.length === 0) continue
    const hp = token.match(/^hp\s*([+-]\d+)$/i)
    if (hp) {
      changes.hp = (changes.hp ?? 0) + Number(hp[1])
      continue
    }
    if (token.startsWith('+') && token.length > 1) {
      changes.items = { ...changes.items, add: [...(changes.items?.add ?? []), token.slice(1).trim()] }
      continue
    }
    if (token.startsWith('-') && token.length > 1) {
      changes.items = { ...changes.items, remove: [...(changes.items?.remove ?? []), token.slice(1).trim()] }
      continue
    }
    warnings.push(`정산 해석 불가: '${token}'`)
  }
  return changes
}
