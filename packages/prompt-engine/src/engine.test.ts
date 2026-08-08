// 엔진 코어 검증 — "프롬프트가 들어오면 요구된 포맷에 맞는 답변을 낸다"가 성립하는가.
// 게임 규칙은 여기서 다루지 않는다 (그건 presets/d20 + src/gm/ruleMaster.test.ts).

import { describe, expect, it, vi } from 'vitest'
import { createPromptEngine } from './engine'
import { createMockDriver, failingScript, sequenceScript } from './provider/mock'
import type { Driver } from './provider/driver'
import { DriverError } from './provider/driver'
import { findStabilityIssues, stableFingerprint } from './prompt/layers'
import { parseJsonResponse } from './prompt/parse'
import { keywordSkill } from './prompt/skills'
import { kindRule } from './provider/route'
import type { Validator } from './validate/types'

const STABLE = [
  { id: 'rules', title: '규칙', body: '판정은 20면체로 한다.' },
  { id: 'world', title: '세계관', body: '버려진 광산이다.' },
]

const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['answer'],
  properties: { answer: { type: 'string' } },
}

function engineWith(driver: Driver, extra?: Parameters<typeof createPromptEngine>[0]) {
  return createPromptEngine({ driver, stable: STABLE, policy: { now: () => 0 }, ...extra })
}

// ── 기본 동작 ───────────────────────────────────────────────────────────────

describe('요구된 포맷으로 답변한다', () => {
  it('스키마를 주면 파싱된 객체를 돌려준다', async () => {
    const driver = createMockDriver({ script: sequenceScript([{ answer: '좋다' }]) })
    const s = engineWith(driver).session()
    const r = await s.ask<{ answer: string }>({ prompt: '어떤가?', schema: SCHEMA })
    expect(r.ok).toBe(true)
    expect(r.value.answer).toBe('좋다')
    expect(r.source).toBe('llm')
    expect(r.attempts).toBe(1)
  })

  it('스키마가 없으면 원문 문자열을 돌려준다', async () => {
    const driver = createMockDriver({ script: sequenceScript(['그냥 텍스트']) })
    const s = engineWith(driver).session()
    const r = await s.ask<string>({ prompt: '어떤가?' })
    expect(r.value).toBe('그냥 텍스트')
  })

  it('코드펜스로 감싸 와도 파싱한다', async () => {
    const driver = createMockDriver({ script: sequenceScript(['```json\n{"answer":"ok"}\n```']) })
    const s = engineWith(driver).session()
    const r = await s.ask<{ answer: string }>({ prompt: 'q', schema: SCHEMA })
    expect(r.ok).toBe(true)
    expect(r.value.answer).toBe('ok')
  })

  it('앞뒤에 설명이 붙어도 첫 JSON 객체를 잘라낸다', async () => {
    const driver = createMockDriver({ script: sequenceScript(['네, 답은 이렇습니다: {"answer":"ok"} 이상입니다.']) })
    const s = engineWith(driver).session()
    const r = await s.ask<{ answer: string }>({ prompt: 'q', schema: SCHEMA })
    expect(r.value.answer).toBe('ok')
  })

  it('스키마가 드라이버에 그대로 전달된다', async () => {
    const driver = createMockDriver({ script: sequenceScript([{ answer: 'x' }]) })
    const s = engineWith(driver).session()
    await s.ask({ prompt: 'q', schema: SCHEMA, schemaName: 'reply' })
    expect(driver.calls[0].schema).toEqual(SCHEMA)
    expect(driver.calls[0].schemaName).toBe('reply')
  })
})

describe('parseJsonResponse', () => {
  it.each([
    ['{"a":1}', { a: 1 }],
    ['```json\n{"a":1}\n```', { a: 1 }],
    ['설명 {"a":1} 끝', { a: 1 }],
    ['[{"a":1}]', [{ a: 1 }]],
    ['{"s":"중괄호 } 포함"}', { s: '중괄호 } 포함' }],
  ])('파싱: %s', (input, expected) => {
    const r = parseJsonResponse(input)
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.value).toEqual(expected)
  })

  it.each(['', '   ', '그냥 문장입니다', '{깨진 json'])('실패 처리: "%s"', (input) => {
    expect(parseJsonResponse(input).ok).toBe(false)
  })
})

// ── 검증 주입과 재요청 ──────────────────────────────────────────────────────

const rejectShort: Validator<{ answer: string }> = {
  name: 'rejectShort',
  check: (v) => (v.answer.length < 3 ? [{ code: 'TOO_SHORT', detail: '너무 짧음', fix: '더 길게 답하라' }] : []),
}

describe('검증 위반 시 사유를 붙여 재요청한다', () => {
  it('재요청 1회로 통과하면 source가 llm-retried', async () => {
    const driver = createMockDriver({ script: sequenceScript([{ answer: 'a' }, { answer: '충분히 긴 답' }]) })
    const s = engineWith(driver).session()
    const r = await s.ask({ prompt: 'q', schema: SCHEMA, validators: [rejectShort] })
    expect(r.ok).toBe(true)
    expect(r.source).toBe('llm-retried')
    expect(r.attempts).toBe(2)
  })

  // 통과하면 violations는 비지만 "왜 한 번 더 돌았는지"는 남아야 한다 — 어떤 규정이
  // 실전에서 새는지 관측하는 채널이다 (decisions/0021 ④)
  it('재요청으로 해결된 위반이 retried에 남는다', async () => {
    const driver = createMockDriver({ script: sequenceScript([{ answer: 'a' }, { answer: '충분히 긴 답' }]) })
    const s = engineWith(driver).session()
    const r = await s.ask({ prompt: 'q', schema: SCHEMA, validators: [rejectShort] })
    expect(r.violations).toEqual([])
    expect(r.retried?.map((v) => v.code)).toEqual(['TOO_SHORT'])
  })

  it('재요청이 없었으면 retried도 없다', async () => {
    const driver = createMockDriver({ script: sequenceScript([{ answer: '충분히 긴 답' }]) })
    const s = engineWith(driver).session()
    const r = await s.ask({ prompt: 'q', schema: SCHEMA, validators: [rejectShort] })
    expect(r.retried).toBeUndefined()
  })

  // 여러 번 재요청하면 마지막 사유만 남던 자리 (Codex 리뷰 P2 PR #47) —
  // 파싱 실패 → 검증 위반 → 통과 순서로 서로 다른 사유 둘이 쌓여야 한다
  it('재요청이 여러 번이면 사유를 모두 누적한다', async () => {
    let call = 0
    const driver = createMockDriver({
      script: {
        respond() {
          call++
          if (call === 1) return '설명을 곁들인 답: {"answer": 깨진 JSON'
          if (call === 2) return { answer: 'a' }
          return { answer: '충분히 긴 답' }
        },
      },
    })
    const s = engineWith(driver, { driver, policy: { maxRetries: 2, now: () => 0 } }).session()
    const r = await s.ask({ prompt: 'q', schema: SCHEMA, validators: [rejectShort] })
    expect(r.ok).toBe(true)
    expect(r.attempts).toBe(3)
    expect(r.retried?.map((v) => v.code)).toEqual(['PARSE_FAILED', 'TOO_SHORT'])
  })

  it('재요청 메시지에 교정 지시(fix)가 실린다', async () => {
    const driver = createMockDriver({ script: sequenceScript([{ answer: 'a' }, { answer: '충분히 긴 답' }]) })
    const s = engineWith(driver).session()
    await s.ask({ prompt: 'q', schema: SCHEMA, validators: [rejectShort] })
    const retryMessages = driver.calls[1].messages
    expect(retryMessages.at(-1)?.content).toContain('더 길게 답하라')
    expect(retryMessages.at(-1)?.content).toContain('TOO_SHORT')
  })

  it('재요청 상한을 넘기면 폴백을 돌려준다', async () => {
    const driver = createMockDriver({ script: sequenceScript([{ answer: 'a' }]) })
    const s = engineWith(driver).session()
    const r = await s.ask({
      prompt: 'q',
      schema: SCHEMA,
      validators: [rejectShort],
      fallback: { answer: '폴백 응답' },
    })
    expect(r.ok).toBe(false)
    expect(r.source).toBe('fallback')
    expect(r.value).toEqual({ answer: '폴백 응답' })
    expect(r.violations.map((v) => v.code)).toContain('TOO_SHORT')
  })

  it('폴백이 없으면 source가 error', async () => {
    const driver = createMockDriver({ script: sequenceScript([{ answer: 'a' }]) })
    const s = engineWith(driver).session()
    const r = await s.ask({ prompt: 'q', schema: SCHEMA, validators: [rejectShort] })
    expect(r.ok).toBe(false)
    expect(r.source).toBe('error')
  })

  it('maxRetries=0이면 재요청하지 않는다', async () => {
    const driver = createMockDriver({ script: sequenceScript([{ answer: 'a' }]) })
    const s = engineWith(driver).session()
    const r = await s.ask({ prompt: 'q', schema: SCHEMA, validators: [rejectShort], maxRetries: 0 })
    expect(r.attempts).toBe(1)
  })

  it('검증기가 예외를 던져도 엔진이 죽지 않는다', async () => {
    const boom: Validator = {
      name: 'boom',
      check: () => {
        throw new Error('터짐')
      },
    }
    const driver = createMockDriver({ script: sequenceScript([{ answer: 'ok' }]) })
    const s = engineWith(driver).session()
    const r = await s.ask({ prompt: 'q', schema: SCHEMA, validators: [boom], maxRetries: 0 })
    expect(r.ok).toBe(false)
    expect(r.violations.map((v) => v.code)).toContain('VALIDATOR_THREW')
  })

  it('파싱 실패도 재요청 대상이다', async () => {
    const driver = createMockDriver({ script: sequenceScript(['깨진 응답', { answer: '정상' }]) })
    const s = engineWith(driver).session()
    const r = await s.ask({ prompt: 'q', schema: SCHEMA })
    expect(r.ok).toBe(true)
    expect(r.attempts).toBe(2)
  })
})

describe('드라이버 장애', () => {
  it('장애 시 재요청하지 않고 바로 폴백으로 간다', async () => {
    const driver = createMockDriver({ script: failingScript('server') })
    const s = engineWith(driver).session()
    const r = await s.ask({ prompt: 'q', schema: SCHEMA, fallback: { answer: 'fb' } })
    expect(r.source).toBe('fallback')
    expect(r.attempts).toBe(1)
    expect(r.error).toBeInstanceOf(DriverError)
  })

  it('프로바이더 거부(refusal)도 폴백으로 간다', async () => {
    const driver: Driver = {
      id: 'refuser',
      caps: { structuredOutput: 'json-schema', promptCache: 'none', minCachePrefixTokens: null },
      async send() {
        return { text: '', stopReason: 'refusal' }
      },
    }
    const s = engineWith(driver).session()
    const r = await s.ask({ prompt: 'q', schema: SCHEMA, fallback: { answer: 'fb' } })
    expect(r.source).toBe('fallback')
  })
})

// ── 세션 컨텍스트 유지 ──────────────────────────────────────────────────────

describe('세션 컨텍스트', () => {
  it('같은 세션의 이후 턴에 앞선 대화가 실린다', async () => {
    const driver = createMockDriver({ script: sequenceScript([{ answer: '첫' }, { answer: '둘' }]) })
    const s = engineWith(driver).session({ sessionId: 'game-1' })
    await s.ask({ prompt: '첫 질문', schema: SCHEMA })
    await s.ask({ prompt: '둘째 질문', schema: SCHEMA })

    const second = driver.calls[1].messages
    expect(second.length).toBe(3) // user, assistant, user
    expect(second[0].content).toContain('첫 질문')
    expect(second[1].role).toBe('assistant')
    expect(second[2].content).toContain('둘째 질문')
  })

  it('turnId가 응답에 에코된다 — 늦게 온 응답 폐기용', async () => {
    const driver = createMockDriver({ script: sequenceScript([{ answer: 'x' }]) })
    const s = engineWith(driver).session({ sessionId: 'g' })
    const r = await s.ask({ prompt: 'q', schema: SCHEMA, turnId: 'turn-42' })
    expect(r.turnId).toBe('turn-42')
  })

  it('turnId를 안 주면 세션이 순번으로 만든다', async () => {
    const driver = createMockDriver({ script: sequenceScript([{ answer: 'x' }, { answer: 'y' }]) })
    const s = engineWith(driver).session({ sessionId: 'g' })
    const a = await s.ask({ prompt: 'q1', schema: SCHEMA })
    const b = await s.ask({ prompt: 'q2', schema: SCHEMA })
    expect(a.turnId).toBe('g-t1')
    expect(b.turnId).toBe('g-t2')
  })

  it('remember:false면 맥락을 오염시키지 않는다', async () => {
    const driver = createMockDriver({ script: sequenceScript([{ answer: 'a' }, { answer: 'b' }]) })
    const s = engineWith(driver).session()
    await s.ask({ prompt: '일회성', schema: SCHEMA, remember: false })
    await s.ask({ prompt: '본 질문', schema: SCHEMA })
    expect(driver.calls[1].messages.length).toBe(1)
  })

  it('실패한 응답은 이력에 남지 않는다', async () => {
    const driver = createMockDriver({ script: sequenceScript([{ answer: 'a' }, { answer: '충분히 긴 답' }]) })
    const s = engineWith(driver).session()
    await s.ask({ prompt: 'q', schema: SCHEMA, validators: [rejectShort] })
    const history = s.history()
    expect(history.length).toBe(2)
    expect(history[1].content).toContain('충분히 긴 답')
    expect(JSON.stringify(history)).not.toContain('TOO_SHORT')
  })

  it('이력 상한을 넘으면 오래된 턴부터 버린다', async () => {
    const driver = createMockDriver({ script: sequenceScript([{ answer: 'x' }]) })
    const engine = createPromptEngine({ driver, stable: STABLE, policy: { historyTurns: 2, now: () => 0 } })
    const s = engine.session()
    for (let i = 0; i < 5; i++) await s.ask({ prompt: `q${i}`, schema: SCHEMA })
    expect(s.history().length).toBe(4) // 2턴 × (user+assistant)
    expect(s.history()[0].content).toContain('q3')
  })

  it('스냅샷·복원으로 대화 맥락을 되돌린다 (세이브/로드 연동)', async () => {
    const driver = createMockDriver({ script: sequenceScript([{ answer: 'x' }]) })
    const s = engineWith(driver).session({ sessionId: 'g' })
    await s.ask({ prompt: '1턴', schema: SCHEMA })
    const snap = s.snapshot()
    await s.ask({ prompt: '2턴', schema: SCHEMA })
    expect(s.history().length).toBe(4)

    s.restore(snap)
    expect(s.history().length).toBe(2)
    expect(s.history()[0].content).toContain('1턴')
  })

  it('복원 시 안정 구간이 바뀌었으면 경고를 반환한다', async () => {
    const driver = createMockDriver({ script: sequenceScript([{ answer: 'x' }]) })
    const a = engineWith(driver).session({ sessionId: 'g' })
    const snap = a.snapshot()

    const other = createPromptEngine({
      driver,
      stable: [{ id: 'rules', body: '완전히 다른 규칙' }],
      policy: { now: () => 0 },
    }).session({ sessionId: 'g' })
    expect(other.restore(snap)).toContain('안정 구간이 스냅샷과 다름')
  })

  it('세션마다 맥락이 분리된다', async () => {
    const driver = createMockDriver({ script: sequenceScript([{ answer: 'x' }]) })
    const engine = engineWith(driver)
    const a = engine.session({ sessionId: 'A' })
    const b = engine.session({ sessionId: 'B' })
    await a.ask({ prompt: 'A의 질문', schema: SCHEMA })
    await b.ask({ prompt: 'B의 질문', schema: SCHEMA })
    expect(JSON.stringify(b.history())).not.toContain('A의 질문')
  })
})

// ── 맥락 주입 ───────────────────────────────────────────────────────────────

describe('추가 맥락·보조 맥락 주입', () => {
  it('context 문자열이 프롬프트에 들어간다', async () => {
    const driver = createMockDriver({ script: sequenceScript([{ answer: 'x' }]) })
    const s = engineWith(driver).session()
    await s.ask({ prompt: '질문', schema: SCHEMA, context: '지금은 2층이다.' })
    expect(driver.calls[0].messages[0].content).toContain('지금은 2층이다.')
  })

  it('context 배열도 전부 들어간다', async () => {
    const driver = createMockDriver({ script: sequenceScript([{ answer: 'x' }]) })
    const s = engineWith(driver).session()
    await s.ask({ prompt: '질문', schema: SCHEMA, context: ['첫 맥락', '둘째 맥락'] })
    const content = driver.calls[0].messages[0].content
    expect(content).toContain('첫 맥락')
    expect(content).toContain('둘째 맥락')
  })

  it('aux는 JSON으로 직렬화되어 주입된다', async () => {
    const driver = createMockDriver({ script: sequenceScript([{ answer: 'x' }]) })
    const s = engineWith(driver).session()
    await s.ask({ prompt: '질문', schema: SCHEMA, aux: { hp: 21, floor: 2 } })
    const content = driver.calls[0].messages[0].content
    expect(content).toContain('"hp": 21')
    expect(content).toContain('보조 맥락')
  })

  it('aux는 검증기에도 전달된다', async () => {
    const seen: unknown[] = []
    const spy: Validator = { name: 'spy', check: (_v, c) => { seen.push(c.aux); return [] } }
    const driver = createMockDriver({ script: sequenceScript([{ answer: 'x' }]) })
    const s = engineWith(driver).session()
    await s.ask({ prompt: 'q', schema: SCHEMA, validators: [spy], aux: { phase: 'narrate' } })
    expect(seen[0]).toEqual({ phase: 'narrate' })
  })

  it('프롬프트는 맥락보다 뒤에 온다 — 지시가 마지막에 오도록', async () => {
    const driver = createMockDriver({ script: sequenceScript([{ answer: 'x' }]) })
    const s = engineWith(driver).session()
    await s.ask({ prompt: '이것이 지시다', schema: SCHEMA, context: '이것이 맥락이다', aux: { a: 1 } })
    const c = driver.calls[0].messages[0].content
    expect(c.indexOf('이것이 맥락이다')).toBeLessThan(c.indexOf('이것이 지시다'))
    expect(c.indexOf('보조 맥락')).toBeLessThan(c.indexOf('이것이 지시다'))
  })
})

// ── 안정 구간과 캐시 ────────────────────────────────────────────────────────

describe('안정 구간 (프롬프트 캐시 프리픽스)', () => {
  it('같은 레이어는 같은 지문을 낸다', () => {
    expect(stableFingerprint(STABLE)).toBe(stableFingerprint([...STABLE]))
  })

  it('레이어가 바뀌면 지문이 바뀐다', () => {
    expect(stableFingerprint(STABLE)).not.toBe(stableFingerprint([{ id: 'rules', body: '다른 규칙' }]))
  })

  it('시스템 프롬프트는 매 턴 바이트가 같다', async () => {
    const driver = createMockDriver({ script: sequenceScript([{ answer: 'x' }]) })
    const s = engineWith(driver).session()
    await s.ask({ prompt: 'q1', schema: SCHEMA })
    await s.ask({ prompt: 'q2', schema: SCHEMA, context: '달라지는 맥락' })
    expect(driver.calls[0].system).toBe(driver.calls[1].system)
  })

  it.each([
    ['ISO 타임스탬프', '생성 시각 2026-08-03T12:00:00Z'],
    ['밀리초 epoch', '요청 1754200000000'],
    ['UUID', 'id 550e8400-e29b-41d4-a716-446655440000'],
  ])('안정 구간의 변동 값(%s)을 검출한다', (_label, body) => {
    const issues = findStabilityIssues([{ id: 'bad', body }])
    expect(issues.length).toBe(1)
  })

  it('안정 구간이 오염되면 경고한다', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    createPromptEngine({
      driver: createMockDriver({ script: sequenceScript(['x']) }),
      stable: [{ id: 'bad', body: '지금은 2026-08-03T12:00:00Z 이다' }],
    })
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('프롬프트 캐시'))
    warn.mockRestore()
  })

  it('onUnstable:throw면 생성 시점에 막는다', () => {
    expect(() =>
      createPromptEngine({
        driver: createMockDriver({ script: sequenceScript(['x']) }),
        stable: [{ id: 'bad', body: '2026-08-03T12:00:00Z' }],
        onUnstable: 'throw',
      }),
    ).toThrow(/프롬프트 캐시/)
  })

  it('캐시 플래그가 드라이버로 전달된다', async () => {
    const driver = createMockDriver({ script: sequenceScript([{ answer: 'x' }]) })
    const s = engineWith(driver).session()
    await s.ask({ prompt: 'q', schema: SCHEMA })
    expect(driver.calls[0].cache).toBe(true)
  })
})

// ── 스킬 (지연 로드) ────────────────────────────────────────────────────────

const combatSkill = keywordSkill('combat', '전투 처리 지침', '전투는 한 번의 굴림으로 해소한다.', ['공격', '전투'])
const trapSkill = keywordSkill('trap', '함정 처리 지침', '함정은 해제 또는 회피 순이다.', ['함정'])

describe('스킬 — 필요할 때만 본문을 싣는다', () => {
  it('인덱스는 안정 구간에 항상 있고 본문은 없다', async () => {
    const driver = createMockDriver({ script: sequenceScript([{ answer: 'x' }]) })
    const s = engineWith(driver, {
      driver,
      stable: STABLE,
      skills: [combatSkill, trapSkill],
      policy: { now: () => 0 },
    }).session()
    await s.ask({ prompt: '아무 말이나', schema: SCHEMA })
    expect(driver.calls[0].system).toContain('combat: 전투 처리 지침')
    expect(driver.calls[0].system).not.toContain('한 번의 굴림으로 해소한다')
  })

  it('키워드가 맞으면 해당 스킬 본문만 주입된다', async () => {
    const driver = createMockDriver({ script: sequenceScript([{ answer: 'x' }]) })
    const s = engineWith(driver, {
      driver,
      stable: STABLE,
      skills: [combatSkill, trapSkill],
      policy: { now: () => 0 },
    }).session()
    const r = await s.ask({ prompt: '코볼트를 공격한다', schema: SCHEMA })
    expect(r.skillsLoaded).toEqual(['combat'])
    const content = driver.calls[0].messages[0].content
    expect(content).toContain('한 번의 굴림으로 해소한다')
    expect(content).not.toContain('해제 또는 회피')
  })

  it('명시 요청으로도 로드된다', async () => {
    const driver = createMockDriver({ script: sequenceScript([{ answer: 'x' }]) })
    const s = engineWith(driver, {
      driver,
      stable: STABLE,
      skills: [combatSkill, trapSkill],
      policy: { now: () => 0 },
    }).session()
    const r = await s.ask({ prompt: '아무 말', schema: SCHEMA, skills: ['trap'] })
    expect(r.skillsLoaded).toEqual(['trap'])
  })

  it('always 스킬은 안정 구간에 본문째 들어간다', async () => {
    const driver = createMockDriver({ script: sequenceScript([{ answer: 'x' }]) })
    const s = engineWith(driver, {
      driver,
      stable: STABLE,
      skills: [{ id: 'core', description: '핵심', body: '항상 지켜라', always: true }],
      policy: { now: () => 0 },
    }).session()
    await s.ask({ prompt: 'q', schema: SCHEMA })
    expect(driver.calls[0].system).toContain('항상 지켜라')
  })
})

// ── 라우팅·배치 ─────────────────────────────────────────────────────────────

describe('라우팅', () => {
  it('kind에 따라 모델·effort가 달라진다', async () => {
    const driver = createMockDriver({ script: sequenceScript([{ answer: 'x' }, { answer: 'y' }]) })
    const engine = createPromptEngine({
      driver,
      stable: STABLE,
      policy: { now: () => 0 },
      routes: [
        kindRule('fast-turn', ['turn'], { model: 'fast-model', effort: 'low', maxTokens: 512 }),
        kindRule('heavy-world', ['world'], { model: 'strong-model', effort: 'high' }),
      ],
    })
    const s = engine.session()
    const a = await s.ask({ prompt: 'q', schema: SCHEMA, kind: 'turn' })
    const b = await s.ask({ prompt: 'q', schema: SCHEMA, kind: 'world' })

    expect(a.route).toBe('fast-turn')
    expect(driver.calls[0].model).toBe('fast-model')
    expect(driver.calls[0].maxTokens).toBe(512)
    expect(b.route).toBe('heavy-world')
    expect(driver.calls[1].model).toBe('strong-model')
  })

  it('명시 옵션이 라우팅보다 우선한다', async () => {
    const driver = createMockDriver({ script: sequenceScript([{ answer: 'x' }]) })
    const engine = createPromptEngine({
      driver,
      stable: STABLE,
      policy: { now: () => 0 },
      routes: [kindRule('r', ['turn'], { model: 'routed' })],
    })
    await engine.session().ask({ prompt: 'q', schema: SCHEMA, kind: 'turn', model: '명시' })
    expect(driver.calls[0].model).toBe('명시')
  })
})

describe('배치 — 동시성 상한 안에서 병렬 실행', () => {
  it('여러 질의를 한 번에 처리한다', async () => {
    const driver = createMockDriver({ script: { respond: (_r, i) => ({ answer: `a${i}` }) } })
    const s = createPromptEngine({
      driver,
      stable: STABLE,
      policy: { concurrency: 2, now: () => 0 },
    }).session()
    const rs = await s.batch(
      Array.from({ length: 6 }, (_, i) => ({ prompt: `q${i}`, schema: SCHEMA, remember: false as const })),
    )
    expect(rs.length).toBe(6)
    expect(rs.every((r) => r.ok)).toBe(true)
  })

  it('동시 실행 수가 상한을 넘지 않는다', async () => {
    let running = 0
    let peak = 0
    const driver: Driver = {
      id: 'counting',
      caps: { structuredOutput: 'json-schema', promptCache: 'none', minCachePrefixTokens: null },
      async send() {
        running++
        peak = Math.max(peak, running)
        await new Promise((r) => setTimeout(r, 5))
        running--
        return { text: '{"answer":"x"}' }
      },
    }
    const s = createPromptEngine({
      driver,
      stable: STABLE,
      policy: { concurrency: 3, now: () => 0 },
    }).session()
    await s.batch(
      Array.from({ length: 9 }, (_, i) => ({ prompt: `q${i}`, schema: SCHEMA, remember: false as const })),
    )
    expect(peak).toBeLessThanOrEqual(3)
  })
})

// 프롬프트 캐시는 첫 요청이 **완료돼야** 선다. 전부 동시에 열면 아무도 캐시를 못 보고
// 출발해 같은 프리픽스를 각자 새로 쓴다 — 실측(2026-08-08 dev)에서 배치 7·7·8건이
// 프리픽스를 각각 7·7·8번 썼고, 시작 생성 write 593,756 중 405,751이 그 중복이었다.
describe('배치 첫 항목은 혼자 돈다 — 캐시 프리픽스를 세운다', () => {
  /** 호출의 시작·종료를 순서대로 남기는 드라이버 */
  function tracing() {
    const events: string[] = []
    const driver: Driver = {
      id: 'tracing',
      caps: { structuredOutput: 'json-schema', promptCache: 'explicit', minCachePrefixTokens: null },
      async send(req) {
        const id = (req.messages.at(-1)?.content ?? '').match(/q\d+/)?.[0] ?? '?'
        events.push(`start ${id}`)
        await new Promise((r) => setTimeout(r, 5))
        events.push(`end ${id}`)
        return { text: '{"answer":"x"}' }
      },
    }
    return { driver, events }
  }

  const inputs = (n: number) =>
    Array.from({ length: n }, (_, i) => ({ prompt: `q${i}`, schema: SCHEMA, remember: false as const }))

  it('첫 항목이 끝난 뒤에 나머지가 출발한다', async () => {
    const { driver, events } = tracing()
    const s = createPromptEngine({ driver, stable: STABLE, policy: { concurrency: 4, now: () => 0 } }).session()

    await s.batch(inputs(5))

    // 첫 항목의 **종료**가 다른 어떤 항목의 시작보다 앞선다 — 그래야 캐시가 서고 나서 간다
    const firstEnd = events.indexOf('end q0')
    const otherStarts = events.map((e, i) => ({ e, i })).filter(({ e }) => e.startsWith('start q') && e !== 'start q0')
    expect(otherStarts.every(({ i }) => i > firstEnd)).toBe(true)
  })

  it('나머지는 그대로 병렬이다 — 직렬화는 첫 항목뿐이다', async () => {
    const { driver, events } = tracing()
    const s = createPromptEngine({ driver, stable: STABLE, policy: { concurrency: 4, now: () => 0 } }).session()

    await s.batch(inputs(5))

    // q1이 끝나기 전에 q2~q4가 출발해 있어야 한다
    const q1End = events.indexOf('end q1')
    const started = events.slice(0, q1End).filter((e) => e.startsWith('start q'))
    expect(started.length).toBeGreaterThan(2)
  })
})

// 배치의 벽시계는 평균이 아니라 가장 느린 하나가 정한다. 실호출에서 평균 13초짜리
// 인카운터 배치에 34.8초 한 건이 섞여 시작 생성 전체를 16초 늘렸다.
describe('헤지 — 느린 호출을 복제해 꼬리를 자른다', () => {
  /**
   * `q{slowIndex}`의 **첫 호출만** 느린 드라이버. 복제본(같은 프롬프트의 두 번째 호출)은
   * 빠르게 답한다 — 헤지가 실제로 이겼는지 확인하기 위함이다.
   */
  function slowAt(slowIndex: number, slowMs: number, fastMs: number) {
    let seen = 0
    const seenPrompt = new Map<string, number>()
    const driver: Driver = {
      id: 'slow',
      caps: { structuredOutput: 'json-schema', promptCache: 'none', minCachePrefixTokens: null },
      async send(req) {
        seen++
        const prompt = req.messages.at(-1)?.content ?? ''
        const nth = (seenPrompt.get(prompt) ?? 0) + 1
        seenPrompt.set(prompt, nth)
        const isSlowOne = prompt.includes(`q${slowIndex}`) && nth === 1
        await new Promise((r) => setTimeout(r, isSlowOne ? slowMs : fastMs))
        return { text: `{"answer":"${isSlowOne ? 'slow' : 'fast'}"}` }
      },
    }
    return { driver, calls: () => seen }
  }

  const inputs = (n: number) =>
    Array.from({ length: n }, (_, i) => ({ prompt: `q${i}`, schema: SCHEMA, remember: false as const }))

  it('기준을 넘긴 호출을 복제하고 먼저 온 쪽을 쓴다', async () => {
    const { driver, calls } = slowAt(3, 400, 5)
    const s = createPromptEngine({
      driver,
      stable: STABLE,
      // 앞선 호출들이 5ms니 중앙값×2는 10ms — 느린 건이 여기 걸린다
      policy: { concurrency: 1, hedge: { factor: 2, minMs: 10, max: 2 }, now: () => 0 },
    }).session()

    const rs = await s.batch(inputs(6))
    expect(rs.every((r) => r.ok)).toBe(true)
    // 6건 + 복제 1건
    expect(calls()).toBe(7)
    // 느린 원본이 아니라 **복제본의 답**이 쓰였다 — 그래야 꼬리가 잘린 것이다
    expect((rs[3].value as { answer: string }).answer).toBe('fast')
  })

  // 첫 파도는 전부 동시에 출발해서 비교할 중앙값이 없다. 여기서 헤지를 포기하면
  // 정작 가장 흔한 꼬리를 놓친다 — 실측에서 페르소나 7병렬 중 하나가 37.5초로 튀어
  // 시작 생성 전체를 그 길이로 만들었다.
  it('동시에 출발한 첫 파도에서도 낙오자를 복제한다', async () => {
    const { driver, calls } = slowAt(3, 300, 5)
    const s = createPromptEngine({
      driver,
      stable: STABLE,
      // 6건이 한꺼번에 출발한다 — 끝난 호출이 하나도 없는 상태에서 기준이 필요하다
      policy: { concurrency: 6, hedge: { factor: 2, minMs: 20, max: 2 }, now: () => 0 },
    }).session()

    const rs = await s.batch(inputs(6))
    expect(calls()).toBe(7)
    expect((rs[3].value as { answer: string }).answer).toBe('fast')
  })

  it('복제 상한을 넘지 않는다 — 비용이 그만큼 는다', async () => {
    // 전부 느리면 전부 복제 대상이지만 max에서 멈춰야 한다
    let seen = 0
    const driver: Driver = {
      id: 'all-slow',
      caps: { structuredOutput: 'json-schema', promptCache: 'none', minCachePrefixTokens: null },
      async send() {
        seen++
        await new Promise((r) => setTimeout(r, 40))
        return { text: '{"answer":"x"}' }
      },
    }
    const s = createPromptEngine({
      driver,
      stable: STABLE,
      policy: { concurrency: 1, hedge: { factor: 1, minMs: 1, max: 2 }, now: () => 0 },
    }).session()

    await s.batch(inputs(6))
    expect(seen).toBeLessThanOrEqual(6 + 2)
  })

  // 그냥 race를 걸면 빠른 실패가 느린 성공을 이긴다. 실측에서 원본이 60초 제한 시간에
  // 걸려 실패하자 20초에 띄워둔 복제본을 버리고 그 실패를 채택했다 — 꼬리를 자르려고
  // 만든 장치가 정작 꼬리에서 무력해졌다.
  it('원본이 실패하면 아직 도는 복제본의 성공을 쓴다', async () => {
    let seen = 0
    const driver: Driver = {
      id: 'fails-slowly',
      caps: { structuredOutput: 'json-schema', promptCache: 'none', minCachePrefixTokens: null },
      async send(req) {
        const nth = ++seen
        const isTarget = (req.messages.at(-1)?.content ?? '').includes('q3')
        if (!isTarget) {
          await new Promise((r) => setTimeout(r, 5))
          return { text: '{"answer":"x"}' }
        }
        // 원본(첫 q3 호출)은 오래 끌다 실패, 복제본은 정상 응답
        if (nth <= 4) {
          await new Promise((r) => setTimeout(r, 120))
          throw new DriverError('제한 시간 초과', 'network')
        }
        await new Promise((r) => setTimeout(r, 5))
        return { text: '{"answer":"copy"}' }
      },
    }
    const s2 = createPromptEngine({
      driver,
      stable: STABLE,
      policy: { concurrency: 1, hedge: { factor: 2, minMs: 20, max: 2 }, now: () => 0 },
    }).session()

    const rs = await s2.batch(inputs(6))
    expect(rs[3].ok, '복제본이 성공했으므로 이 항목은 성공이어야 한다').toBe(true)
    expect((rs[3].value as { answer: string }).answer).toBe('copy')
  })

  it('기본은 꺼져 있다 — 켜지 않으면 호출 수가 그대로다', async () => {
    const { driver, calls } = slowAt(3, 60, 1)
    const s = createPromptEngine({
      driver,
      stable: STABLE,
      policy: { concurrency: 1, now: () => 0 },
    }).session()

    await s.batch(inputs(6))
    expect(calls()).toBe(6)
  })
})

// 매달린 호출은 헤지로도 못 막는다 — 헤지는 배치에만 걸리고 ask()는 그대로 기다린다.
// 실측에서 시작 생성 한 판이 16분(968초) 걸렸다.
describe('요청 제한 시간', () => {
  /** 영원히 답하지 않는 드라이버. signal이 오면 그때 거절한다 */
  const hanging: Driver = {
    id: 'hanging',
    caps: { structuredOutput: 'json-schema', promptCache: 'none', minCachePrefixTokens: null },
    send(req) {
      return new Promise((_resolve, reject) => {
        req.signal?.addEventListener('abort', () => reject(new Error('aborted')), { once: true })
      })
    },
  }

  it('제한 시간을 넘긴 호출은 중단되고 정상적인 실패가 된다', async () => {
    const s = createPromptEngine({
      driver: hanging,
      stable: STABLE,
      policy: { requestTimeoutMs: 20, now: () => 0 },
    }).session()

    const r = await s.ask({ prompt: 'q', schema: SCHEMA, remember: false })
    expect(r.ok).toBe(false)
    // 왜 실패했는지가 남아야 한다 — 폴백만 나가고 원인을 모르면 고칠 수 없다
    expect(r.error?.message).toContain('제한 시간')
  })

  it('제한 시간을 안 주면 기다린다 — 기본은 끔', async () => {
    const s = createPromptEngine({ driver: hanging, stable: STABLE, policy: { now: () => 0 } }).session()
    const race = await Promise.race([
      s.ask({ prompt: 'q', schema: SCHEMA, remember: false }).then(() => 'answered'),
      new Promise((r) => setTimeout(() => r('still-waiting'), 40)),
    ])
    expect(race).toBe('still-waiting')
  })

  it('호출자가 준 취소도 그대로 통한다', async () => {
    const ctl = new AbortController()
    const s = createPromptEngine({
      driver: hanging,
      stable: STABLE,
      policy: { requestTimeoutMs: 5000, now: () => 0 },
    }).session()
    const p = s.ask({ prompt: 'q', schema: SCHEMA, remember: false, signal: ctl.signal })
    ctl.abort()
    const r = await p
    expect(r.ok).toBe(false)
  })
})

describe('응답 캐시', () => {
  it('같은 일회성 질의는 드라이버를 다시 부르지 않는다', async () => {
    const store = new Map<string, string>()
    const driver = createMockDriver({ script: sequenceScript([{ answer: 'x' }]) })
    const engine = createPromptEngine({
      driver,
      stable: STABLE,
      policy: { now: () => 0 },
      cache: { get: (k) => store.get(k), set: (k, v) => void store.set(k, v) },
    })
    const s = engine.session()
    const a = await s.ask({ prompt: '같은 질문', schema: SCHEMA, remember: false })
    const b = await s.ask({ prompt: '같은 질문', schema: SCHEMA, remember: false })
    expect(a.cached).toBe(false)
    expect(b.cached).toBe(true)
    expect(driver.calls.length).toBe(1)
  })

  // Codex 리뷰 PR #18 — 키에 프롬프트·aux만 넣으면 맥락이 다른 답이 재사용된다
  it('맥락이 다르면 캐시가 적중하지 않는다', async () => {
    const store = new Map<string, string>()
    const driver = createMockDriver({ script: sequenceScript([{ answer: '광산' }, { answer: '탑' }]) })
    const s = createPromptEngine({
      driver,
      stable: STABLE,
      policy: { now: () => 0 },
      cache: { get: (k) => store.get(k), set: (k, v) => void store.set(k, v) },
    }).session()

    const base = { prompt: '여기가 어디냐', schema: SCHEMA, remember: false as const }
    const a = await s.ask<{ answer: string }>({ ...base, context: '지금 있는 곳은 광산이다.' })
    const b = await s.ask<{ answer: string }>({ ...base, context: '지금 있는 곳은 탑이다.' })

    expect(a.cached).toBe(false)
    expect(b.cached).toBe(false)
    expect(b.value.answer).toBe('탑')
    expect(driver.calls.length).toBe(2)
  })

  it('스키마·모델이 다르면 캐시가 적중하지 않는다', async () => {
    const store = new Map<string, string>()
    const driver = createMockDriver({
      script: sequenceScript([{ answer: 'x' }, { answer: 'y' }, { answer: 'z' }]),
    })
    const s = createPromptEngine({
      driver,
      stable: STABLE,
      policy: { now: () => 0 },
      cache: { get: (k) => store.get(k), set: (k, v) => void store.set(k, v) },
    }).session()

    await s.ask({ prompt: 'q', schema: SCHEMA, remember: false })
    // 같은 응답을 만족시키되 바이트가 다른 스키마 — 캐시 키만 달라져야 한다
    const other = { ...SCHEMA, required: [] }
    const b = await s.ask({ prompt: 'q', schema: other, remember: false })
    const c = await s.ask({ prompt: 'q', schema: SCHEMA, model: '다른모델', remember: false })

    expect(b.cached).toBe(false)
    expect(c.cached).toBe(false)
    expect(driver.calls.length).toBe(3)
  })

  it('캐시 적중이라도 이번 호출의 검증기를 통과해야 쓴다', async () => {
    const store = new Map<string, string>()
    const driver = createMockDriver({ script: sequenceScript([{ answer: '짧다' }, { answer: '충분히 긴 답변' }]) })
    const s = createPromptEngine({
      driver,
      stable: STABLE,
      policy: { now: () => 0 },
      cache: { get: (k) => store.get(k), set: (k, v) => void store.set(k, v) },
    }).session()

    const base = { prompt: 'q', schema: SCHEMA, remember: false as const }
    await s.ask(base) // 검증기 없이 저장 — '짧다'가 캐시에 남는다

    const minLength: Validator<{ answer: string }> = {
      name: 'minLength',
      check: (v) =>
        v.answer.length < 5 ? [{ code: 'TOO_SHORT', detail: '너무 짧다', fix: '더 길게' }] : [],
    }
    const r = await s.ask<{ answer: string }>({ ...base, validators: [minLength] })

    expect(r.cached).toBe(false) // 캐시된 '짧다'는 버려진다
    expect(r.value.answer).toBe('충분히 긴 답변')
    expect(driver.calls.length).toBe(2)
  })
})

describe('라우팅된 드라이버', () => {
  // Codex 리뷰 PR #18 — 라우팅 턴의 이력이 세션에 돌아오지 않으면 다음 턴이 앞을 모른다
  it('다른 드라이버가 답한 턴도 세션 이력에 남는다', async () => {
    const main = createMockDriver({ script: sequenceScript([{ answer: '기본' }]) })
    const alt = createMockDriver({ script: sequenceScript([{ answer: '보조' }]) })
    const s = createPromptEngine({
      driver: main,
      drivers: { alt },
      stable: STABLE,
      policy: { now: () => 0 },
      routes: [kindRule('to-alt', ['turn'], { driver: 'alt' })],
    }).session()

    await s.ask({ prompt: '첫 턴', kind: 'turn', schema: SCHEMA })
    expect(s.history().map((m) => m.role)).toEqual(['user', 'assistant'])
    expect(s.history()[1].content).toContain('보조')

    await s.ask({ prompt: '둘째 턴', schema: SCHEMA })
    // 기본 드라이버가 보낸 메시지에 앞 턴이 들어 있어야 한다
    expect(main.calls[0].messages.length).toBe(3)
    expect(JSON.stringify(main.calls[0].messages)).toContain('보조')
  })

  it('remember:false 턴은 라우팅되어도 이력을 남기지 않는다', async () => {
    const main = createMockDriver({ script: sequenceScript([{ answer: '기본' }]) })
    const alt = createMockDriver({ script: sequenceScript([{ answer: '보조' }]) })
    const s = createPromptEngine({
      driver: main,
      drivers: { alt },
      stable: STABLE,
      policy: { now: () => 0 },
      routes: [kindRule('to-alt', ['turn'], { driver: 'alt' })],
    }).session()

    await s.ask({ prompt: '일회성', kind: 'turn', schema: SCHEMA, remember: false })
    expect(s.history()).toEqual([])
  })
})

describe('취소', () => {
  it('중단 신호가 오면 폴백으로 내려간다', async () => {
    const ac = new AbortController()
    ac.abort()
    const driver = createMockDriver({ script: sequenceScript([{ answer: 'x' }]) })
    const s = engineWith(driver).session()
    const r = await s.ask({ prompt: 'q', schema: SCHEMA, signal: ac.signal, fallback: { answer: 'fb' } })
    expect(r.source).toBe('fallback')
    expect(driver.calls.length).toBe(0)
  })
})
