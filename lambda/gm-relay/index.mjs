// GM 중계 Lambda — 브라우저와 Anthropic API 사이의 **정책 게이트**.
//
// 이 중계의 목적은 두 가지고, 둘째가 더 중요하다:
//   1. 키 은닉 — 자격증명은 이 프로세스에만 있고 번들·브라우저에 나가지 않는다
//   2. 남용 차단 — 공개 배포(GitHub Pages)라 URL은 번들에서 그대로 읽힌다.
//      그냥 통과시키는 프록시는 "누구나 쓰는 무료 Anthropic API"가 된다.
//      CORS Origin 제한은 브라우저만 지키므로 **방어로 계산하지 않는다** (curl에는 무의미).
//
// 그래서 body를 그대로 흘리지 않는다: 모델 화이트리스트·max_tokens 상한·필드 화이트리스트를
// 걸고, 접근 코드 → 세션 토큰 → 판당 예산 → 코드 등급별 일일 상한으로 총량을 묶는다.
// IP는 쓰지 않는다 (심사자가 사내 공유 IP로 몰려 들어오면 서로를 막게 된다).
//
// 상한에 걸리면 429 + `gm_relay_limit`을 돌려준다. 클라이언트는 이걸 폴백(mock GM) 전환
// 신호로 쓴다 — 에러 화면 대신 게임이 계속되어야 한다 (PROJECT.md 인게임 AI 구조).
//
// 배포·환경변수는 README.md.

import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto'

// ── 설정 ────────────────────────────────────────────────────────────────────
// 값은 전부 환경변수. 이 리포는 공개 리포이므로 실제 코드·키를 여기 적지 않는다.

const CREDENTIAL = (process.env.ANTHROPIC_API_KEY ?? '').trim()
// OAuth 토큰(sk-ant-oat/ort)은 API 키와 전송 방식이 다르다 — Bearer + beta 헤더
// (packages/prompt-engine/src/provider/anthropic-auth.ts, vite.config.ts의 dev 중계와 동일)
const IS_OAUTH = CREDENTIAL.startsWith('sk-ant-oat') || CREDENTIAL.startsWith('sk-ant-ort')

/**
 * 접근 코드 → 등급. `{"<코드>":"submission","<코드>":"dev","<코드>":"public"}`
 *
 * - `submission` 제출용 — 제출 문서(PDF)에 박힌다. 접수 마감 후에는 제출 내용을 바꿀 수
 *   없으므로 **이 코드만은 교체 불가**다
 * - `dev` 개발용 — 팀 내부 개발·테스트
 * - `public` 공개용 — 사내 공유·시연. 유출되면 목록에서 빼면 된다
 */
const ACCESS_CODES = parseJsonEnv('ACCESS_CODES', {})

/**
 * 등급별 상한. 등급을 나누는 이유는 **제출용 예산을 예약**하기 위해서다 —
 * 하나의 전역 상한만 두면 개발·공유분이 다 써버린 뒤 심사자가 폴백을 보게 된다.
 * 그게 요금 폭탄보다 치명적이다.
 *
 * `{"submission":{"dailySessions":40,"sessionCalls":250,"sessionOutputTokens":200000}, ...}`
 */
const TIER_LIMITS = parseJsonEnv('TIER_LIMITS', {})

const DEFAULT_LIMITS = {
  dailySessions: 20,
  sessionCalls: 300,
  sessionOutputTokens: 200_000,
  /**
   * **캐시되지 않은** 입력 토큰의 판당 상한 (Codex 리뷰 P1).
   *
   * 출력만 세면 입력 비용이 무방비다 — 코드를 가진 사람이 판당 호출 수만큼 컨텍스트
   * 한도까지 채워 보내면 출력 상한과 무관하게 큰 비용이 난다.
   *
   * 캐시 읽기는 세지 않는다(0.1배 청구). 하지만 **캐시 쓰기는 센다** — 그리고 시작
   * 생성은 그 대부분이 캐시 쓰기다. `buildWorld`가 배치를 동시에 여니 첫 응답이 캐시를
   * 세우기 전에 전부 출발해, 같은 안정 구간을 각자 새로 쓴다.
   *
   * **실측(2026-08-08, dev 첫 relay 플레이):** 시작 생성 15호출에 322,527 —
   * 호출당 21.5k가 안정 구간이다. 20만이던 초기 추정치는 시작 생성 도중에 소진됐다.
   *
   * **판당 비용을 재는 것은 이 값이 아니라 `sessionCalls`다.** 둘이 같은 것을 두 번
   * 재면 낮은 쪽이 먼저 걸리는데, 그 실패는 "정상 플레이인데 폴백"으로 나타나 원인이
   * 안 보인다(이번 사고가 정확히 그것이다). 그래서 이 값은 정상 플레이 최악보다 위에
   * 둔다 — 250호출이 전부 캐시 미스여도 250 × 21.5k ≈ 537만이다. 프리픽스 TTL이
   * 5분이라 플레이어가 뜸을 들이면 미스율은 실제로 오른다.
   *
   * 남은 역할은 **거대 프롬프트 공격**이다. 컨텍스트 한도까지 채워 250번 보내면
   * 2.5억 토큰인데, 여기서 호출당 평균 24k로 묶인다 — 정상 플레이 수준이다.
   *
   * 근본은 캐시 프리픽스 워밍(첫 1건을 먼저 보내고 나머지를 병렬로)이다. 그게 서면
   * 안정 구간 재전송이 사라져 이 값도 `sessionCalls`도 함께 조일 수 있다.
   */
  sessionInputTokens: 6_000_000,
}

/**
 * 부분 지정한 등급 상한을 콜드 스타트에 한 번 경고한다.
 *
 * `limitsFor`가 누락 키를 기본값으로 조용히 메우므로, 콘솔에서 세 항목만 적어 두고
 * "상한을 다 정했다"고 믿기 쉽다. 실제로 그렇게 `sessionInputTokens`가 전 등급에서
 * 빠진 채 배포됐고, 시작 생성이 기본값을 넘기며 판을 통째로 폴백으로 떨어뜨렸다
 * (2026-08-08). 설정 실수는 상한에 걸리기 전까지 아무 신호도 내지 않는다.
 */
for (const [tier, limits] of Object.entries(TIER_LIMITS)) {
  const missing = Object.keys(DEFAULT_LIMITS).filter((k) => !(k in limits))
  if (missing.length) console.warn(`[gm-relay] 등급 상한 누락 tier=${tier} keys=${missing.join(',')} — 기본값 적용`)
}

/**
 * 코드에는 있는데 상한 표에 없는 등급을 경고한다.
 *
 * 등급 이름은 두 환경변수에 따로 적히므로 오타 하나면 조용히 어긋난다 — `submission`
 * 코드가 `submision` 상한을 못 찾아 기본값(하루 20세션)으로 떨어지면, 심사용으로
 * 예약해 둔 40세션이 무효가 된다. 등급을 나눈 이유 자체가 사라지는데 아무 신호도 없다.
 */
for (const tier of new Set(Object.values(ACCESS_CODES))) {
  if (!(tier in TIER_LIMITS)) console.warn(`[gm-relay] 상한 표에 없는 등급 tier=${tier} — 전부 기본값 적용`)
}

/** 통과시킬 모델. opus를 빼면 주워간 사람이 쓸 값어치가 크게 떨어진다 */
const ALLOWED_MODELS = (process.env.ALLOWED_MODELS ?? 'claude-sonnet-5,claude-haiku-4-5')
  .split(',')
  .map((m) => m.trim())
  .filter(Boolean)

/** 엔진이 실제로 쓰는 최대치는 craft 8000 (src/gm/llmGmSetup.ts kindRule) */
const MAX_TOKENS_CAP = Number(process.env.MAX_TOKENS_CAP ?? 8000)

/** 세션 토큰 서명 키. 32자 이상 랜덤 */
const SESSION_SECRET = process.env.SESSION_SECRET ?? ''
const SESSION_TTL_SECONDS = Number(process.env.SESSION_TTL_SECONDS ?? 3 * 60 * 60)

const USAGE_TABLE = process.env.USAGE_TABLE ?? ''

// CORS는 **API Gateway가** 붙인다 (여기 없다).
//
// 핸들러가 붙이면 핸들러에 닿지 못한 응답 — 동시성 스로틀, 통합 실패 — 에는 헤더가 없고,
// 브라우저는 그걸 전부 "No 'Access-Control-Allow-Origin'"으로 보고한다. 실제로 스로틀
// 503을 CORS 문제로 오진하는 데 시간을 썼다. 게이트웨이가 붙이면 그런 응답에도 헤더가
// 붙어 진짜 상태 코드가 보인다.
//
// 보안은 달라지지 않는다. CORS는 브라우저만 지키는 규약이라 애초에 접근 통제가 아니었다 —
// 통제는 접근 코드·세션 토큰이 한다 (curl은 이 헤더를 그냥 무시한다).

/** 킬 스위치 — `false`면 전부 폴백으로 내린다. 심사 종료(08-22) 후 여기를 끈다 */
const RELAY_ENABLED = (process.env.RELAY_ENABLED ?? 'true') !== 'false'

const ANTHROPIC_BASE = 'https://api.anthropic.com'
const ANTHROPIC_VERSION = '2023-06-01'

/**
 * 드라이버가 보내는 본문 필드 전부 (packages/prompt-engine/src/provider/anthropic.ts).
 * 나머지는 버린다 — `tools` 같은 걸 열어두면 이 중계가 범용 에이전트 런타임이 된다.
 */
const ALLOWED_BODY_FIELDS = ['model', 'max_tokens', 'system', 'messages', 'thinking', 'output_config']

/**
 * DynamoDB 클라이언트 — **지연 임포트**.
 *
 * `@aws-sdk/client-dynamodb`는 Lambda 런타임에만 있고 이 리포에는 없다(새 의존성을 넣지
 * 않으려는 의도). 최상위 import로 두면 `USAGE_TABLE` 없이 로컬에서 돌려보는 것조차 막힌다.
 */
let ddbPromise = null
function useDdb() {
  if (!USAGE_TABLE) return null
  if (!ddbPromise) {
    ddbPromise = import('@aws-sdk/client-dynamodb').then(({ DynamoDBClient, UpdateItemCommand }) => ({
      client: new DynamoDBClient({}),
      UpdateItemCommand,
    }))
  }
  return ddbPromise
}

/** 조건부 원자 증가 한 번. 조건에 걸리면 `false` */
async function updateItem(params) {
  const { client, UpdateItemCommand } = await useDdb()
  try {
    await client.send(new UpdateItemCommand({ TableName: USAGE_TABLE, ...params }))
    return true
  } catch (err) {
    if (err?.name === 'ConditionalCheckFailedException') return false
    throw err
  }
}

// ── 진입점 ──────────────────────────────────────────────────────────────────

export const handler = async (event) => {
  const method = event?.requestContext?.http?.method ?? 'GET'
  const path = event?.rawPath ?? '/'

  // 프리플라이트는 API Gateway가 직접 답하므로 여기까지 오지 않는다.
  // CORS 설정이 빠진 구성에서도 405가 아닌 204가 나가도록 남겨 둔다
  if (method === 'OPTIONS') return { statusCode: 204 }

  try {
    if (method === 'POST' && path === '/session') return await handleSession(event)
    if (method === 'POST' && path.endsWith('/v1/messages')) return await handleMessages(event)
    return fail(404, 'not_found', '없는 경로입니다')
  } catch (err) {
    // 내부 오류 상세는 밖으로 내보내지 않는다 (구성·키 힌트가 샌다)
    console.error('[gm-relay] 처리 실패', err)
    return fail(500, 'relay_error', '중계 내부 오류')
  }
}

// ── /session — 접근 코드 → 세션 토큰 ────────────────────────────────────────

async function handleSession(event) {
  if (!RELAY_ENABLED) return fail(503, 'gm_relay_disabled', '중계가 꺼져 있습니다')
  assertConfigured()

  const body = parseBody(event)
  const code = typeof body?.code === 'string' ? body.code.trim() : ''
  const tier = resolveTier(code)

  if (!tier) {
    // 무차별 대입에 잠금(lockout)을 걸지 않는다 — 잠금 자체가 심사자를 막는 공격 수단이
    // 되기 때문이다. 코드 길이(12자 이상 랜덤)로 막고, 실패는 알람용으로 남긴다.
    // 실패한 요청은 LLM을 태우지 않으므로 비용은 0이다.
    console.warn('[gm-relay] 접근 코드 불일치')
    return fail(403, 'invalid_code', '접근 코드가 올바르지 않습니다')
  }

  const limits = limitsFor(tier)

  // 코드 입력 화면의 사전 확인 — 토큰을 발급하지 않고 일일 카운터도 건드리지 않는다.
  // 발급까지 해버리면 직접 입력 경로가 일일 할당을 **두 배로** 먹고, 마지막 1건만 남은
  // 상태에서는 "확인은 성공했는데 실제 게임은 전부 폴백"이 된다 (Codex 리뷰 P1)
  if (body?.verifyOnly === true) return ok({ tier, verified: true })

  const withinDaily = await consumeDailySession(tier, limits.dailySessions)
  if (!withinDaily) {
    console.warn(`[gm-relay] 일일 상한 소진 — tier=${tier}`)
    return fail(429, 'gm_relay_limit', '오늘의 AI 사용량을 모두 썼습니다')
  }

  const sid = randomUUID()
  const exp = nowSeconds() + SESSION_TTL_SECONDS
  console.log(`[gm-relay] 세션 발급 tier=${tier} sid=${sid}`)

  return ok({ token: signToken({ sid, tier, exp }), expiresAt: exp, tier, limits })
}

// ── /v1/messages — 정형화 후 전달 ───────────────────────────────────────────

async function handleMessages(event) {
  if (!RELAY_ENABLED) return fail(503, 'gm_relay_disabled', '중계가 꺼져 있습니다')
  assertConfigured()

  const claims = verifyToken(readSessionToken(event))
  if (!claims) return fail(401, 'invalid_session', '세션이 만료되었거나 올바르지 않습니다')

  const raw = parseBody(event)
  const sanitized = sanitizeBody(raw)
  if (!sanitized) return fail(400, 'bad_request', '요청 형식이 올바르지 않습니다')

  const limits = limitsFor(claims.tier)
  const budget = await consumeCall(claims.sid, limits)
  if (!budget.ok) {
    console.warn(`[gm-relay] 판당 예산 소진 sid=${claims.sid} reason=${budget.reason}`)
    return fail(429, 'gm_relay_limit', '이번 모험의 AI 사용량을 모두 썼습니다')
  }

  let upstream
  try {
    upstream = await fetch(`${ANTHROPIC_BASE}/v1/messages`, {
      method: 'POST',
      headers: upstreamHeaders(),
      body: JSON.stringify(sanitized),
    })
  } catch (error) {
    // 상류에 닿지도 못했다 — 예산은 소비되지 않은 것으로 되돌린다
    await refundCall(claims.sid)
    throw error
  }

  const text = await upstream.text()

  // 실제로 쓴 출력 토큰을 세션 예산에서 뺀다. 호출 수만 세면 긴 응답이 상한을 빠져나간다.
  if (upstream.ok) {
    const usage = safeJson(text)?.usage
    logUsage(claims.sid, usage)
    await recordUsage(claims.sid, usage)
  } else if (isRetryableUpstream(upstream.status)) {
    // 재시도로 살아날 실패는 예산을 돌려준다 — 안 돌려주면 엔진의 재판단 1회(maxRetries)가
    // 예산을 두 배로 먹고, 상류 순단 한 번이 그대로 판당 한도를 갉는다.
    // 4xx는 돌려주지 않는다 — 재시도해도 같은 결과이고, 되돌리면 무한 시도의 문이 열린다
    await refundCall(claims.sid)
  }

  // 상태 코드는 그대로 넘긴다 — SDK의 재시도 판단이 상류 의미 그대로 돌아야 한다
  return {
    statusCode: upstream.status,
    headers: { 'content-type': 'application/json' },
    body: text,
  }
}

/** 자격증명 주입 — 브라우저가 보낸 자리표시 값(`apiKey: 'relay'`)은 애초에 읽지 않는다 */
function upstreamHeaders() {
  const headers = {
    'content-type': 'application/json',
    'anthropic-version': ANTHROPIC_VERSION,
  }
  if (IS_OAUTH) {
    headers.authorization = `Bearer ${CREDENTIAL}`
    headers['anthropic-beta'] = 'oauth-2025-04-20'
  } else {
    headers['x-api-key'] = CREDENTIAL
  }
  return headers
}

/**
 * 본문 정형화 — 이 중계가 게이트인 지점.
 * 필드·모델·max_tokens를 좁혀서 "게임 한 판"보다 큰 용도로는 못 쓰게 만든다.
 */
function sanitizeBody(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.messages)) return null

  const model = ALLOWED_MODELS.includes(raw.model) ? raw.model : ALLOWED_MODELS[0]
  if (raw.model && model !== raw.model) console.warn(`[gm-relay] 모델 대체: ${raw.model} → ${model}`)

  const requested = Number(raw.max_tokens)
  const maxTokens = Number.isFinite(requested) ? Math.min(Math.max(1, requested), MAX_TOKENS_CAP) : MAX_TOKENS_CAP

  const body = { model, max_tokens: maxTokens }
  for (const field of ALLOWED_BODY_FIELDS) {
    if (field === 'model' || field === 'max_tokens') continue
    if (raw[field] !== undefined) body[field] = raw[field]
  }

  // 버린 필드를 로그로 남긴다 — 엔진이 새 필드를 쓰기 시작하면 조용히 사라져
  // "왜 동작이 다르지"를 추적할 단서가 없어진다
  const dropped = Object.keys(raw).filter((k) => !ALLOWED_BODY_FIELDS.includes(k))
  if (dropped.length > 0) console.warn(`[gm-relay] 미허용 필드 폐기: ${dropped.join(', ')}`)

  return body
}

// ── 세션 토큰 (HMAC) ────────────────────────────────────────────────────────

function signToken(claims) {
  const payload = b64url(JSON.stringify(claims))
  return `${payload}.${hmac(payload)}`
}

function verifyToken(token) {
  if (!token) return null
  const [payload, signature] = token.split('.')
  if (!payload || !signature || !equalsConstantTime(signature, hmac(payload))) return null

  const claims = safeJson(Buffer.from(payload, 'base64url').toString('utf8'))
  if (!claims?.sid || !claims?.tier) return null
  if (typeof claims.exp !== 'number' || claims.exp < nowSeconds()) return null
  return claims
}

/**
 * 세션 토큰 위치. SDK가 보내는 `x-api-key`를 그대로 쓴다 — 자리표시 값 자리라
 * 클라이언트가 커스텀 fetch 없이 토큰만 갈아끼우면 된다 (src/gm/llmGmSetup.ts).
 */
function readSessionToken(event) {
  const headers = event?.headers ?? {}
  return headers['x-gm-session'] ?? headers['x-api-key'] ?? ''
}

const hmac = (data) => createHmac('sha256', SESSION_SECRET).update(data).digest('base64url')

function equalsConstantTime(a, b) {
  const bufA = Buffer.from(String(a))
  const bufB = Buffer.from(String(b))
  return bufA.length === bufB.length && timingSafeEqual(bufA, bufB)
}

/** 코드 비교도 상수 시간으로 — 등록된 코드 전부를 훑어 조기 반환을 만들지 않는다 */
function resolveTier(code) {
  if (!code) return null
  let matched = null
  for (const [known, tier] of Object.entries(ACCESS_CODES)) {
    if (equalsConstantTime(code, known)) matched = tier
  }
  return matched
}

// ── 총량 카운터 (DynamoDB) ──────────────────────────────────────────────────
//
// 조건부 원자 증가로 센다. Lambda 컨테이너 메모리로는 셀 수 없다 — 컨테이너가 여러 개다.

/** 등급별 일일 세션 수. 등급마다 항목이 달라 **심사용 예산이 공유분과 섞이지 않는다** */
async function consumeDailySession(tier, cap) {
  if (!USAGE_TABLE) return true
  return updateItem({
    Key: { pk: { S: `day#${tier}#${seoulDate()}` } },
    UpdateExpression: 'ADD sessions :one SET expiresAt = if_not_exists(expiresAt, :ttl)',
    ConditionExpression: 'attribute_not_exists(sessions) OR sessions < :cap',
    ExpressionAttributeValues: {
      ':one': { N: '1' },
      ':cap': { N: String(cap) },
      ':ttl': { N: String(nowSeconds() + 2 * 24 * 60 * 60) },
    },
  })
}

/** 판당 호출 수 — 입력·출력 토큰이 이미 예산을 넘었으면 여기서 함께 막는다 */
async function consumeCall(sid, limits) {
  if (!USAGE_TABLE) return { ok: true }
  const allowed = await updateItem({
    Key: { pk: { S: `sess#${sid}` } },
    UpdateExpression: 'ADD calls :one SET expiresAt = if_not_exists(expiresAt, :ttl)',
    ConditionExpression:
      '(attribute_not_exists(calls) OR calls < :maxCalls)' +
      ' AND (attribute_not_exists(outputTokens) OR outputTokens < :maxOut)' +
      ' AND (attribute_not_exists(inputTokens) OR inputTokens < :maxIn)',
    ExpressionAttributeValues: {
      ':one': { N: '1' },
      ':maxCalls': { N: String(limits.sessionCalls) },
      ':maxOut': { N: String(limits.sessionOutputTokens) },
      ':maxIn': { N: String(limits.sessionInputTokens) },
      ':ttl': { N: String(nowSeconds() + SESSION_TTL_SECONDS + 3600) },
    },
  })
  return allowed ? { ok: true } : { ok: false, reason: 'session_budget' }
}

/** 재시도로 살아날 수 있는 상류 실패인가 — 429(한도)와 5xx(일시 장애) */
const isRetryableUpstream = (status) => status === 429 || status >= 500

/**
 * 소비한 호출 1건을 되돌린다. 상류가 응답을 못 준 경우에만 부른다.
 *
 * 조건 없이 감산한다 — 이 호출이 방금 더한 1을 빼는 것이라 실제보다 낮아질 수 없다.
 */
async function refundCall(sid) {
  if (!USAGE_TABLE) return
  await updateItem({
    Key: { pk: { S: `sess#${sid}` } },
    UpdateExpression: 'ADD calls :minusOne',
    ExpressionAttributeValues: { ':minusOne': { N: '-1' } },
  })
}

/**
 * 호출 1건의 캐시 내역을 남긴다 — **총량만으로는 원인을 못 가른다.**
 *
 * 판당 입력이 크다는 것만으로는 "호출이 많아서"인지 "캐시가 안 걸려서"인지 알 수 없고,
 * 둘은 고칠 자리가 완전히 다르다. write가 read보다 크면 프리픽스가 매번 새로 쓰인다는
 * 뜻이고, 그건 워밍이나 프리픽스 안정성의 문제다.
 *
 * 같은 write 값이 여러 번 찍히면 그 배치가 프리픽스를 중복해서 쓰고 있다는 뜻이다 —
 * 실제로 이 한 줄이 배치 7·7·8건의 중복 write를 드러냈다.
 *
 *   aws logs tail /aws/lambda/tongue-knight-gm-relay-dev --since 10m | grep 'cache='
 */
function logUsage(sid, usage) {
  if (!usage) return
  const inTok = Number(usage.input_tokens) || 0
  const write = Number(usage.cache_creation_input_tokens) || 0
  const read = Number(usage.cache_read_input_tokens) || 0
  const out = Number(usage.output_tokens) || 0
  console.log(
    `[gm-relay] cache= sid=${sid.slice(0, 8)} in=${inTok} write=${write} read=${read} out=${out}`,
  )
}

/**
 * 실제 사용량 기록 — 다음 호출의 조건 검사가 이 값들을 본다.
 * 입력은 **캐시되지 않은 분**만 센다 (input_tokens + cache_creation, 캐시 읽기 제외)
 */
async function recordUsage(sid, usage) {
  if (!USAGE_TABLE) return
  const out = Number(usage?.output_tokens) || 0
  const fresh = (Number(usage?.input_tokens) || 0) + (Number(usage?.cache_creation_input_tokens) || 0)
  if (out === 0 && fresh === 0) return
  await updateItem({
    Key: { pk: { S: `sess#${sid}` } },
    UpdateExpression: 'ADD outputTokens :out, inputTokens :in',
    ExpressionAttributeValues: { ':out': { N: String(out) }, ':in': { N: String(fresh) } },
  })
}

/** 하루의 경계는 심사자·팀이 있는 KST 기준으로 긋는다 */
const seoulDate = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Seoul' })

const nowSeconds = () => Math.floor(Date.now() / 1000)

// ── 잡동사니 ────────────────────────────────────────────────────────────────

function limitsFor(tier) {
  return { ...DEFAULT_LIMITS, ...(TIER_LIMITS[tier] ?? {}) }
}

function assertConfigured() {
  if (!CREDENTIAL) throw new Error('ANTHROPIC_API_KEY 미설정')
  if (!SESSION_SECRET) throw new Error('SESSION_SECRET 미설정')
  if (Object.keys(ACCESS_CODES).length === 0) throw new Error('ACCESS_CODES 미설정')
}

function parseJsonEnv(name, fallback) {
  const raw = process.env[name]
  if (!raw) return fallback
  const parsed = safeJson(raw)
  if (!parsed) {
    // 조용히 기본값으로 흘러가면 상한이 없는 채로 뜬다 — 기동 시점에 알린다
    console.error(`[gm-relay] ${name} 파싱 실패 — 기본값을 씁니다`)
    return fallback
  }
  return parsed
}

function parseBody(event) {
  const raw = event?.isBase64Encoded ? Buffer.from(event.body ?? '', 'base64').toString('utf8') : (event?.body ?? '')
  return safeJson(raw)
}

function safeJson(text) {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

const b64url = (text) => Buffer.from(text, 'utf8').toString('base64url')

const ok = (body) => ({
  statusCode: 200,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
})

const fail = (statusCode, type, message) => ({
  statusCode,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ error: { type, message } }),
})
