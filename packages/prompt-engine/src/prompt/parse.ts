// 모델 본문 → JSON. 구조화 출력을 지원하지 않는 프로바이더나
// 모델이 코드펜스를 덧붙인 경우까지 흡수한다.

export type ParseOutcome = { ok: true; value: unknown } | { ok: false; reason: string }

const FENCE = /^\s*```(?:json|JSON)?\s*\n([\s\S]*?)\n?\s*```\s*$/

/** 균형 잡힌 첫 JSON 객체/배열을 문자열에서 잘라낸다. 문자열 리터럴 안의 괄호는 무시. */
function sliceFirstJson(text: string): string | null {
  const start = text.search(/[{[]/)
  if (start === -1) return null
  const open = text[start]
  const close = open === '{' ? '}' : ']'
  let depth = 0
  let inString = false
  let escaped = false
  for (let i = start; i < text.length; i++) {
    const ch = text[i]
    if (inString) {
      if (escaped) escaped = false
      else if (ch === '\\') escaped = true
      else if (ch === '"') inString = false
      continue
    }
    if (ch === '"') inString = true
    else if (ch === open) depth++
    else if (ch === close) {
      depth--
      if (depth === 0) return text.slice(start, i + 1)
    }
  }
  return null
}

export function parseJsonResponse(text: string): ParseOutcome {
  const trimmed = text.trim()
  if (trimmed.length === 0) return { ok: false, reason: '응답이 비어 있음' }

  const candidates: string[] = [trimmed]
  const fenced = FENCE.exec(trimmed)
  if (fenced) candidates.push(fenced[1])
  const sliced = sliceFirstJson(trimmed)
  if (sliced) candidates.push(sliced)

  for (const c of candidates) {
    try {
      return { ok: true, value: JSON.parse(c) }
    } catch {
      // 다음 후보로
    }
  }
  const head = trimmed.slice(0, 120).replace(/\n/g, ' ')
  return { ok: false, reason: `JSON 파싱 실패: ${head}${trimmed.length > 120 ? '…' : ''}` }
}
