// 응답이 요구한 스키마를 지켰는가 — 구조 검증.
//
// 왜 필요한가: 네이티브 구조화 출력을 쓰는 드라이버(Anthropic)는 프로바이더가 형태를
// 보장하지만, **mock 드라이버와 스텁은 그렇지 않다.** "mock만으로 전체 플로우가 돌아야
// 한다"(AGENTS.md)는 요건을 지키려면 필수 필드 누락·타입 불일치가 mock 경로에서도
// 재요청으로 이어져야 한다. 그러지 않으면 형태가 깨진 응답이 ok:true로 채택된다.
// (Codex 리뷰 PR #18 — 실제로 이 패키지의 테스트 픽스처가 스키마 위반인 채 통과했다)
//
// 범위: 이 엔진이 실제로 내보내는 스키마 부분집합만 본다 —
// type / required / properties / additionalProperties:false / items / enum.
// 완전한 JSON Schema 구현이 아니다. 프로바이더가 강제하는 것을 흉내 내는 안전망이다.

import type { JsonSchema } from '../provider/driver'
import type { Violation } from '../validate/types'

interface SchemaNode {
  type?: string
  required?: string[]
  properties?: Record<string, SchemaNode>
  additionalProperties?: boolean
  items?: SchemaNode
  enum?: unknown[]
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

function typeMatches(value: unknown, type: string): boolean {
  switch (type) {
    case 'object':
      return isRecord(value)
    case 'array':
      return Array.isArray(value)
    case 'string':
      return typeof value === 'string'
    case 'integer':
      return typeof value === 'number' && Number.isInteger(value)
    case 'number':
      return typeof value === 'number' && Number.isFinite(value)
    case 'boolean':
      return typeof value === 'boolean'
    case 'null':
      return value === null
    default:
      return true // 모르는 타입은 통과시킨다 — 안전망이지 문법 검사기가 아니다
  }
}

/** `a.b[0].c` 형태의 경로 표기 */
function join(path: string, key: string | number): string {
  return typeof key === 'number' ? `${path}[${key}]` : path ? `${path}.${key}` : key
}

/**
 * 값이 스키마를 지키는지 검사한다. 위반은 재요청 사유(`fix`)를 달아 돌려준다.
 * 한 번에 최대 `limit`건까지만 모은다 — 형태가 통째로 어긋났을 때 사유가 수백 줄이 되면
 * 재요청 프롬프트가 오히려 망가진다.
 */
export function checkSchema(value: unknown, schema: JsonSchema, limit = 12): Violation[] {
  const out: Violation[] = []
  walk(value, schema as SchemaNode, '', out, limit)
  return out
}

function walk(value: unknown, schema: SchemaNode, path: string, out: Violation[], limit: number): void {
  if (out.length >= limit || !schema || typeof schema !== 'object') return
  const where = path || '(응답 최상위)'

  if (schema.type && !typeMatches(value, schema.type)) {
    out.push({
      code: 'SCHEMA_TYPE',
      field: path || undefined,
      detail: `${where}: ${schema.type}이어야 하는데 ${describe(value)}`,
      fix: `${where}를 ${schema.type} 타입으로 채워라.`,
    })
    return // 타입이 틀렸으면 하위 검사는 의미가 없다
  }

  if (Array.isArray(schema.enum) && schema.enum.length > 0 && !schema.enum.includes(value as never)) {
    out.push({
      code: 'SCHEMA_ENUM',
      field: path || undefined,
      detail: `${where}: 허용되지 않는 값 ${JSON.stringify(value)}`,
      fix: `${where}는 ${schema.enum.map((e) => JSON.stringify(e)).join(', ')} 중 하나여야 한다.`,
    })
    return
  }

  if (isRecord(value)) {
    for (const key of schema.required ?? []) {
      if (out.length >= limit) return
      if (value[key] === undefined) {
        out.push({
          code: 'SCHEMA_REQUIRED',
          field: join(path, key),
          detail: `${where}: 필수 항목 '${key}'가 없다`,
          fix: `${join(path, key)}를 반드시 채워라.`,
        })
      }
    }
    if (schema.additionalProperties === false && schema.properties) {
      const known = new Set(Object.keys(schema.properties))
      for (const key of Object.keys(value)) {
        if (out.length >= limit) return
        if (!known.has(key)) {
          out.push({
            code: 'SCHEMA_UNKNOWN_FIELD',
            field: join(path, key),
            detail: `${where}: 스키마에 없는 항목 '${key}'`,
            fix: `${join(path, key)}를 빼라. 스키마에 정의된 항목만 쓴다.`,
          })
        }
      }
    }
    for (const [key, sub] of Object.entries(schema.properties ?? {})) {
      if (out.length >= limit) return
      if (value[key] !== undefined) walk(value[key], sub, join(path, key), out, limit)
    }
    return
  }

  if (Array.isArray(value) && schema.items) {
    for (let i = 0; i < value.length; i++) {
      if (out.length >= limit) return
      walk(value[i], schema.items, join(path, i), out, limit)
    }
  }
}

function describe(value: unknown): string {
  if (value === null) return 'null'
  if (Array.isArray(value)) return 'array'
  return typeof value
}
