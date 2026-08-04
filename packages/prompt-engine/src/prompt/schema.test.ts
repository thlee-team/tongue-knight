// 구조 검증 게이트 — 네이티브 구조화 출력이 없는 드라이버에서도 형태를 강제한다.
//
// AGENTS.md: "LLM 연동 전까지 mock GM으로 전체 플로우가 돌아야 함". mock 경로에서 형태가
// 깨진 응답이 ok:true로 통과하면 그 요건이 거짓이 된다 (Codex 리뷰 PR #18).

import { describe, expect, it } from 'vitest'
import { checkSchema } from './schema'
import { createPromptEngine } from '../engine'
import { createMockDriver, sequenceScript } from '../provider/mock'

const BRIEF_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['title', 'floors', 'boss'],
  properties: {
    title: { type: 'string' },
    floors: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['floor', 'theme'],
        properties: { floor: { type: 'integer' }, theme: { type: 'string' } },
      },
    },
    boss: {
      type: 'object',
      additionalProperties: false,
      required: ['name', 'verdict'],
      properties: { name: { type: 'string' }, verdict: { type: 'string', enum: ['approve', 'reject'] } },
    },
  },
}

const VALID = {
  title: '광산',
  floors: [{ floor: 1, theme: '입구' }],
  boss: { name: '광산장', verdict: 'approve' },
}

describe('checkSchema', () => {
  it('스키마를 지킨 값은 위반이 없다', () => {
    expect(checkSchema(VALID, BRIEF_SCHEMA)).toEqual([])
  })

  it('필수 항목 누락을 잡는다', () => {
    const noBoss = { title: VALID.title, floors: VALID.floors }
    const v = checkSchema(noBoss, BRIEF_SCHEMA)
    expect(v.map((x) => x.code)).toContain('SCHEMA_REQUIRED')
    expect(v[0].fix).toContain('boss')
  })

  it('중첩된 배열 항목의 누락도 경로와 함께 잡는다', () => {
    const v = checkSchema({ ...VALID, floors: [{ floor: 1 }] }, BRIEF_SCHEMA)
    expect(v[0].code).toBe('SCHEMA_REQUIRED')
    expect(v[0].field).toBe('floors[0].theme')
  })

  it('타입 불일치를 잡는다', () => {
    const v = checkSchema({ ...VALID, floors: [{ floor: '1층', theme: '입구' }] }, BRIEF_SCHEMA)
    expect(v[0].code).toBe('SCHEMA_TYPE')
    expect(v[0].field).toBe('floors[0].floor')
  })

  it('정수 자리에 소수를 넣으면 잡는다', () => {
    const v = checkSchema({ ...VALID, floors: [{ floor: 1.5, theme: '입구' }] }, BRIEF_SCHEMA)
    expect(v[0].code).toBe('SCHEMA_TYPE')
  })

  it('enum 밖의 값을 잡는다', () => {
    const v = checkSchema({ ...VALID, boss: { name: '광산장', verdict: 'maybe' } }, BRIEF_SCHEMA)
    expect(v[0].code).toBe('SCHEMA_ENUM')
    expect(v[0].field).toBe('boss.verdict')
  })

  it('additionalProperties:false면 모르는 항목을 잡는다', () => {
    const v = checkSchema({ ...VALID, extra: 1 }, BRIEF_SCHEMA)
    expect(v[0].code).toBe('SCHEMA_UNKNOWN_FIELD')
    expect(v[0].field).toBe('extra')
  })

  it('배열이어야 할 자리에 객체가 오면 잡는다', () => {
    const v = checkSchema({ ...VALID, floors: { floor: 1 } }, BRIEF_SCHEMA)
    expect(v[0].code).toBe('SCHEMA_TYPE')
    expect(v[0].detail).toContain('array')
  })

  it('위반이 쏟아져도 상한까지만 모은다 — 재요청 사유가 프롬프트를 잡아먹지 않게', () => {
    const many = {
      title: 1,
      floors: Array.from({ length: 50 }, () => ({})),
      boss: {},
    }
    expect(checkSchema(many, BRIEF_SCHEMA, 5).length).toBeLessThanOrEqual(5)
  })
})

describe('엔진 경로 — mock 드라이버에서도 형태가 강제된다', () => {
  const S = {
    type: 'object',
    additionalProperties: false,
    required: ['verdict', 'narration'],
    properties: {
      verdict: { type: 'string', enum: ['approve', 'reject'] },
      narration: { type: 'string' },
    },
  }

  it('필수 항목이 빠진 응답은 재요청되고, 고쳐 오면 채택된다', async () => {
    const driver = createMockDriver({
      script: sequenceScript([{ verdict: 'approve' }, { verdict: 'approve', narration: '문이 열린다.' }]),
    })
    const s = createPromptEngine({ driver, stable: [], policy: { maxRetries: 1, now: () => 0 } }).session()
    const r = await s.ask<{ narration: string }>({ prompt: '문을 민다', schema: S })

    expect(r.ok).toBe(true)
    expect(r.source).toBe('llm-retried')
    expect(r.value.narration).toBe('문이 열린다.')
    expect(driver.calls.length).toBe(2)
    // 재요청 사유가 어디를 고쳐야 하는지 가리켜야 한다
    expect(JSON.stringify(driver.calls[1].messages)).toContain('narration')
  })

  it('끝까지 형태가 깨지면 폴백으로 내려간다 — ok:true로 채택되지 않는다', async () => {
    const driver = createMockDriver({ script: sequenceScript([{ verdict: '몰라' }]) })
    const s = createPromptEngine({ driver, stable: [], policy: { maxRetries: 1, now: () => 0 } }).session()
    const r = await s.ask({ prompt: 'q', schema: S, fallback: { verdict: 'reject', narration: '폴백' } })

    expect(r.ok).toBe(false)
    expect(r.source).toBe('fallback')
    expect(r.violations.map((v) => v.code)).toContain('SCHEMA_ENUM')
  })
})
