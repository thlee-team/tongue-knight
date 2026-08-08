// GM 중계 게이트 테스트.
//
// 이 중계가 지키는 것은 "키 은닉"이 아니라 **정책**이다. 공개 배포라 URL은 번들에서 그대로
// 읽히므로, 아래가 하나라도 뚫리면 누구나 쓰는 무료 Anthropic API가 된다:
//
//   접근 코드 → 세션 토큰(위조 불가) → 본문 정형화(모델·max_tokens·필드) → 판당 예산
//
// 설정은 모듈 평가 시점에 process.env에서 읽히므로, 시나리오마다 모듈을 다시 로드한다.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const CODE = 'submission-abc123456789'
const SECRET = 's'.repeat(40)
const ORIGIN = 'https://thlee-team.github.io'

const BASE_ENV = {
  ANTHROPIC_API_KEY: 'sk-ant-api03-test',
  SESSION_SECRET: SECRET,
  ACCESS_CODES: JSON.stringify({ [CODE]: 'submission' }),
  TIER_LIMITS: JSON.stringify({ submission: { dailySessions: 40, sessionCalls: 250, sessionOutputTokens: 200_000 } }),
  // 집계는 끈다 — DynamoDB 없이도 정책 판정이 돌아야 한다 (USAGE_TABLE 미설정 경로)
  USAGE_TABLE: '',
}

/** 시나리오별 env로 핸들러를 새로 평가한다 */
async function loadHandler(overrides = {}) {
  vi.resetModules()
  for (const [key, value] of Object.entries({ ...BASE_ENV, ...overrides })) vi.stubEnv(key, value)
  return (await import('./index.mjs')).handler
}

const post = (path, body, headers = {}) => ({
  rawPath: path,
  requestContext: { http: { method: 'POST' } },
  headers: { origin: ORIGIN, ...headers },
  body: JSON.stringify(body),
})

const bodyOf = (res) => JSON.parse(res.body)

/** 상류 호출을 가로채 요청 그대로 돌려준다 */
function stubUpstream(payload = { content: [], usage: { output_tokens: 12 } }, status = 200) {
  const calls = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url, init) => {
      calls.push({ url: String(url), headers: init.headers, body: JSON.parse(init.body) })
      return { ok: status < 400, status, text: async () => JSON.stringify(payload) }
    }),
  )
  return calls
}

async function issueToken(handler) {
  const res = await handler(post('/session', { code: CODE }))
  return bodyOf(res).token
}

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('접근 코드 (/session)', () => {
  it('등록된 코드는 등급·상한과 함께 토큰을 발급한다', async () => {
    const handler = await loadHandler()
    const res = await handler(post('/session', { code: CODE }))
    expect(res.statusCode).toBe(200)
    expect(bodyOf(res)).toMatchObject({ tier: 'submission', limits: { dailySessions: 40 } })
    expect(bodyOf(res).token).toEqual(expect.any(String))
  })

  it('모르는 코드는 403 — 실패는 LLM을 태우지 않는다', async () => {
    const handler = await loadHandler()
    const res = await handler(post('/session', { code: 'nope' }))
    expect(res.statusCode).toBe(403)
    expect(bodyOf(res).error.type).toBe('invalid_code')
  })

  it('코드 없음·빈 문자열·잘못된 형식도 403', async () => {
    const handler = await loadHandler()
    for (const body of [{}, { code: '' }, { code: '   ' }, { code: 123 }]) {
      expect((await handler(post('/session', body))).statusCode).toBe(403)
    }
  })

  it('앞뒤 공백은 떼어내고 대조한다 — 문서에서 복사할 때 딸려온다', async () => {
    const handler = await loadHandler()
    expect((await handler(post('/session', { code: `  ${CODE}  ` }))).statusCode).toBe(200)
  })
})

describe('세션 토큰 (/v1/messages)', () => {
  const REQUEST = { model: 'claude-sonnet-5', max_tokens: 1000, messages: [{ role: 'user', content: 'hi' }] }

  it('토큰 없이는 401', async () => {
    const handler = await loadHandler()
    stubUpstream()
    expect((await handler(post('/v1/messages', REQUEST))).statusCode).toBe(401)
  })

  it('x-gm-session·x-api-key 어느 쪽으로 실어도 통과한다', async () => {
    const handler = await loadHandler()
    stubUpstream()
    const token = await issueToken(handler)
    for (const header of ['x-gm-session', 'x-api-key']) {
      expect((await handler(post('/v1/messages', REQUEST, { [header]: token }))).statusCode).toBe(200)
    }
  })

  it('서명이 어긋난 토큰은 401 — 등급을 위조할 수 없다', async () => {
    const handler = await loadHandler()
    const token = await issueToken(handler)
    const [payload] = token.split('.')
    const forged = `${payload}.${'A'.repeat(43)}`
    // payload만 바꿔치기: 등급을 올려도 서명이 맞지 않는다
    const tampered = Buffer.from(JSON.stringify({ sid: 'x', tier: 'submission', exp: 2 ** 31 })).toString('base64url')
    for (const bad of [forged, `${tampered}.${token.split('.')[1]}`, 'garbage', `${payload}.`]) {
      expect((await handler(post('/v1/messages', REQUEST, { 'x-gm-session': bad }))).statusCode).toBe(401)
    }
  })

  it('만료된 토큰은 401', async () => {
    const handler = await loadHandler({ SESSION_TTL_SECONDS: '-10' })
    const token = await issueToken(handler)
    expect((await handler(post('/v1/messages', REQUEST, { 'x-gm-session': token }))).statusCode).toBe(401)
  })

  it('다른 SESSION_SECRET으로 만든 토큰은 401', async () => {
    const other = await loadHandler({ SESSION_SECRET: 'x'.repeat(40) })
    const foreign = await issueToken(other)
    const handler = await loadHandler()
    stubUpstream()
    expect((await handler(post('/v1/messages', REQUEST, { 'x-gm-session': foreign }))).statusCode).toBe(401)
  })
})

describe('본문 정형화 — 이 중계가 게이트인 지점', () => {
  it('허용 목록 밖 모델은 대체한다 — opus로 태울 수 없다', async () => {
    const handler = await loadHandler()
    const calls = stubUpstream()
    const token = await issueToken(handler)
    await handler(
      post('/v1/messages', { model: 'claude-opus-5', max_tokens: 100, messages: [] }, { 'x-gm-session': token }),
    )
    expect(calls[0].body.model).toBe('claude-sonnet-5')
  })

  it('max_tokens를 상한으로 깎는다', async () => {
    const handler = await loadHandler({ MAX_TOKENS_CAP: '8000' })
    const calls = stubUpstream()
    const token = await issueToken(handler)
    await handler(
      post('/v1/messages', { model: 'claude-sonnet-5', max_tokens: 64000, messages: [] }, { 'x-gm-session': token }),
    )
    expect(calls[0].body.max_tokens).toBe(8000)
  })

  it('허용 필드 6종만 통과한다 — tools를 열면 범용 에이전트 런타임이 된다', async () => {
    const handler = await loadHandler()
    const calls = stubUpstream()
    const token = await issueToken(handler)
    await handler(
      post(
        '/v1/messages',
        {
          model: 'claude-sonnet-5',
          max_tokens: 100,
          messages: [{ role: 'user', content: 'hi' }],
          system: 's',
          thinking: { type: 'adaptive' },
          output_config: { effort: 'low' },
          tools: [{ name: 'evil' }],
          metadata: { user_id: 'x' },
          container: 'c',
        },
        { 'x-gm-session': token },
      ),
    )
    expect(Object.keys(calls[0].body).sort()).toEqual(
      ['max_tokens', 'messages', 'model', 'output_config', 'system', 'thinking'].sort(),
    )
  })

  it('messages가 없으면 400 — 형식을 갖추지 않은 요청은 상류로 안 나간다', async () => {
    const handler = await loadHandler()
    const calls = stubUpstream()
    const token = await issueToken(handler)
    for (const body of [{}, { messages: 'nope' }]) {
      expect((await handler(post('/v1/messages', body, { 'x-gm-session': token }))).statusCode).toBe(400)
    }
    expect(calls).toHaveLength(0)
  })
})

describe('자격증명 주입', () => {
  it('API 키는 x-api-key로, 브라우저가 보낸 값은 쓰지 않는다', async () => {
    const handler = await loadHandler()
    const calls = stubUpstream()
    const token = await issueToken(handler)
    await handler(
      post(
        '/v1/messages',
        { model: 'claude-sonnet-5', max_tokens: 10, messages: [] },
        { 'x-gm-session': token, 'x-api-key': 'relay' },
      ),
    )
    expect(calls[0].headers['x-api-key']).toBe('sk-ant-api03-test')
    expect(calls[0].headers.authorization).toBeUndefined()
  })

  it('OAuth 토큰은 Bearer + beta 헤더로 나간다', async () => {
    const handler = await loadHandler({ ANTHROPIC_API_KEY: 'sk-ant-oat01-test' })
    const calls = stubUpstream()
    const token = await issueToken(handler)
    await handler(
      post('/v1/messages', { model: 'claude-sonnet-5', max_tokens: 10, messages: [] }, { 'x-gm-session': token }),
    )
    expect(calls[0].headers.authorization).toBe('Bearer sk-ant-oat01-test')
    expect(calls[0].headers['anthropic-beta']).toContain('oauth-2025-04-20')
    expect(calls[0].headers['x-api-key']).toBeUndefined()
  })

  it('상류 상태 코드는 그대로 넘긴다 — SDK 재시도 판단이 상류 의미로 돌아야 한다', async () => {
    const handler = await loadHandler()
    stubUpstream({ error: 'overloaded' }, 529)
    const token = await issueToken(handler)
    const res = await handler(
      post('/v1/messages', { model: 'claude-sonnet-5', max_tokens: 10, messages: [] }, { 'x-gm-session': token }),
    )
    expect(res.statusCode).toBe(529)
  })
})

describe('경로·킬 스위치', () => {
  it('OPTIONS는 204 — 프리플라이트는 API Gateway가 답하므로 보통 여기까지 오지 않는다', async () => {
    const handler = await loadHandler()
    const res = await handler({
      rawPath: '/session',
      requestContext: { http: { method: 'OPTIONS' } },
      headers: { origin: ORIGIN },
    })
    expect(res.statusCode).toBe(204)
  })

  it('없는 경로는 404', async () => {
    const handler = await loadHandler()
    expect((await handler(post('/nope', {}))).statusCode).toBe(404)
  })

  it('RELAY_ENABLED=false면 전부 503 — 심사 종료 후 내리는 스위치', async () => {
    const handler = await loadHandler({ RELAY_ENABLED: 'false' })
    expect((await handler(post('/session', { code: CODE }))).statusCode).toBe(503)
    expect((await handler(post('/v1/messages', { messages: [] }))).statusCode).toBe(503)
  })

  it('필수 설정이 없으면 500이고, 내부 사유는 밖으로 새지 않는다', async () => {
    const handler = await loadHandler({ ACCESS_CODES: '' })
    const res = await handler(post('/session', { code: CODE }))
    expect(res.statusCode).toBe(500)
    expect(res.body).not.toContain('ACCESS_CODES')
  })
})

describe('판당 예산 — 실패한 호출은 되돌린다', () => {
  const REQUEST = { model: 'claude-sonnet-5', max_tokens: 10, messages: [{ role: 'user', content: 'hi' }] }

  /** DynamoDB UpdateItem을 가로채 UpdateExpression만 모은다 */
  async function loadWithUsageTable() {
    const updates = []
    vi.doMock('@aws-sdk/client-dynamodb', () => ({
      DynamoDBClient: class {
        send(cmd) {
          updates.push(cmd.input.UpdateExpression)
          return Promise.resolve({})
        }
      },
      UpdateItemCommand: class {
        constructor(input) {
          this.input = input
        }
      },
    }))
    const handler = await loadHandler({ USAGE_TABLE: 'test-table' })
    return { handler, updates }
  }

  afterEach(() => {
    vi.doUnmock('@aws-sdk/client-dynamodb')
  })

  it('상류 5xx면 호출 1건을 환불한다 — 순단 한 번이 판당 한도를 갉으면 안 된다', async () => {
    const { handler, updates } = await loadWithUsageTable()
    stubUpstream({ error: 'overloaded' }, 529)
    const token = await issueToken(handler)
    updates.length = 0
    await handler(post('/v1/messages', REQUEST, { 'x-gm-session': token }))
    expect(updates.some((u) => u.includes('ADD calls :minusOne'))).toBe(true)
  })

  it('상류 429도 환불한다 — 재시도로 살아날 실패다', async () => {
    const { handler, updates } = await loadWithUsageTable()
    stubUpstream({ error: 'rate_limit' }, 429)
    const token = await issueToken(handler)
    updates.length = 0
    await handler(post('/v1/messages', REQUEST, { 'x-gm-session': token }))
    expect(updates.some((u) => u.includes('ADD calls :minusOne'))).toBe(true)
  })

  it('상류 4xx는 환불하지 않는다 — 재시도해도 같은 결과이고 무한 시도의 문이 열린다', async () => {
    const { handler, updates } = await loadWithUsageTable()
    stubUpstream({ error: 'invalid_request' }, 400)
    const token = await issueToken(handler)
    updates.length = 0
    await handler(post('/v1/messages', REQUEST, { 'x-gm-session': token }))
    expect(updates.some((u) => u.includes(':minusOne'))).toBe(false)
  })

  it('성공하면 환불 대신 실제 출력 토큰을 기록한다', async () => {
    const { handler, updates } = await loadWithUsageTable()
    stubUpstream({ content: [], usage: { output_tokens: 123 } }, 200)
    const token = await issueToken(handler)
    updates.length = 0
    await handler(post('/v1/messages', REQUEST, { 'x-gm-session': token }))
    expect(updates.some((u) => u.includes('ADD outputTokens'))).toBe(true)
    expect(updates.some((u) => u.includes(':minusOne'))).toBe(false)
  })
})


describe('Codex 리뷰 P1 — 입력 토큰 상한 / 세션 없는 검증', () => {
  const REQUEST = { model: 'claude-sonnet-5', max_tokens: 10, messages: [{ role: 'user', content: 'hi' }] }

  async function loadWithUsageTable() {
    const updates = []
    vi.doMock('@aws-sdk/client-dynamodb', () => ({
      DynamoDBClient: class {
        send(cmd) {
          updates.push(cmd.input)
          return Promise.resolve({})
        }
      },
      UpdateItemCommand: class {
        constructor(input) {
          this.input = input
        }
      },
    }))
    const handler = await loadHandler({ USAGE_TABLE: 'test-table' })
    return { handler, updates }
  }

  afterEach(() => {
    vi.doUnmock('@aws-sdk/client-dynamodb')
  })

  it('판당 예산 조건에 입력 토큰도 들어간다 — 출력만 세면 입력 비용이 무방비다', async () => {
    const { handler, updates } = await loadWithUsageTable()
    stubUpstream()
    const token = await issueToken(handler)
    updates.length = 0
    await handler(post('/v1/messages', REQUEST, { 'x-gm-session': token }))
    const consume = updates.find((u) => u.UpdateExpression.includes('ADD calls'))
    expect(consume.ConditionExpression).toContain('inputTokens < :maxIn')
  })

  it('캐시되지 않은 입력만 기록한다 — 캐시 읽기를 세면 정상 플레이가 먼저 걸린다', async () => {
    const { handler, updates } = await loadWithUsageTable()
    stubUpstream({
      content: [],
      usage: { output_tokens: 100, input_tokens: 30, cache_creation_input_tokens: 20, cache_read_input_tokens: 9000 },
    })
    const token = await issueToken(handler)
    updates.length = 0
    await handler(post('/v1/messages', REQUEST, { 'x-gm-session': token }))
    const record = updates.find((u) => u.UpdateExpression.includes('ADD outputTokens'))
    expect(record.ExpressionAttributeValues[':in'].N).toBe('50') // 30 + 20, 캐시 읽기 9000 제외
    expect(record.ExpressionAttributeValues[':out'].N).toBe('100')
  })

  /** 안정 구간(규칙·세계관)의 실측 크기 — 캐시 미스 한 번의 값 (2026-08-08) */
  const STABLE_TOKENS = 21_500

  // 판당 비용을 재는 것은 sessionCalls다. 입력 상한이 그보다 낮으면 정상 플레이가
  // 먼저 걸리는데, 그 실패는 "정상인데 폴백"으로 나타나 원인이 안 보인다. 실제로
  // 20만이던 값이 시작 생성 15호출(322,527)에서 소진돼 판을 통째로 떨어뜨렸다.
  // 프리픽스 TTL이 5분이라 뜸을 들이면 전 호출 캐시 미스도 비현실적이지 않다.
  it('입력 상한이 호출 상한 × 안정 구간보다 크다 — 둘이 겹치면 정상 플레이가 폴백된다', async () => {
    const { handler, updates } = await loadWithUsageTable()
    stubUpstream()
    const token = await issueToken(handler)
    updates.length = 0
    await handler(post('/v1/messages', REQUEST, { 'x-gm-session': token }))
    const { ':maxIn': maxIn, ':maxCalls': maxCalls } = updates.find((u) =>
      u.UpdateExpression.includes('ADD calls'),
    ).ExpressionAttributeValues
    expect(Number(maxIn.N)).toBeGreaterThan(Number(maxCalls.N) * STABLE_TOKENS)
  })

  it('부분 지정한 등급 상한을 경고한다 — 누락 키는 조용히 기본값으로 메워진다', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    // BASE_ENV의 TIER_LIMITS에는 sessionInputTokens가 없다 (실제 배포와 같은 형태)
    await loadHandler()
    const line = warn.mock.calls.map((c) => String(c[0])).find((m) => m.includes('등급 상한 누락'))
    expect(line).toContain('sessionInputTokens')
    warn.mockRestore()
  })

  // 등급 이름이 ACCESS_CODES와 TIER_LIMITS에 따로 적히므로 오타 하나면 조용히 어긋나고,
  // 심사용으로 예약해 둔 상한이 기본값으로 떨어진다
  it('코드에는 있는데 상한 표에 없는 등급을 경고한다', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    await loadHandler({ TIER_LIMITS: JSON.stringify({ submision: { dailySessions: 40 } }) })
    const line = warn.mock.calls.map((c) => String(c[0])).find((m) => m.includes('상한 표에 없는 등급'))
    expect(line).toContain('submission')
    warn.mockRestore()
  })

  it('verifyOnly는 토큰도 일일 카운터도 건드리지 않는다', async () => {
    const { handler, updates } = await loadWithUsageTable()
    updates.length = 0
    const res = await handler(post('/session', { code: CODE, verifyOnly: true }))
    expect(res.statusCode).toBe(200)
    expect(bodyOf(res)).toEqual({ tier: 'submission', verified: true })
    expect(bodyOf(res).token).toBeUndefined()
    expect(updates).toHaveLength(0)
  })

  it('verifyOnly라도 코드가 틀리면 403', async () => {
    const handler = await loadHandler()
    expect((await handler(post('/session', { code: 'nope', verifyOnly: true }))).statusCode).toBe(403)
  })
})
