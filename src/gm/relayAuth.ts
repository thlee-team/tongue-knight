// 중계 접근 자격 — 접근 코드 회수와 세션 토큰 발급.
//
// 중계(lambda/gm-relay)는 코드 없이는 아무것도 내주지 않는다. 이 모듈이 그 코드를
// 어디서 얻어 어떻게 보관하고, 판마다 세션 토큰으로 바꿔오는지를 맡는다.
//
// 코드는 **URL 쿼리로만** 들어온다 (`?k=…`). 제출 요건이 "링크 클릭만으로 브라우저에서
// 바로 플레이"라 입력 화면을 앞에 세울 수 없기 때문이다 — 제출 문서에는 코드가 박힌
// 링크가 실린다. 입력 화면은 쿼리가 잘렸을 때의 안전망으로 나중에 붙인다(setAccessCode).
//
// 세션 토큰은 **판당 예산의 단위**다 (중계의 sess# 카운터). 그래서 새 판(generateWorld)
// 마다 새로 받고, 이어하기처럼 generateWorld 없이 턴부터 시작하는 경로에서는 첫 요청이
// 지연 발급한다.

/** 링크에 실리는 쿼리 이름. 짧게 — 제출 문서의 URL이 줄바꿈으로 깨지는 사고를 줄인다 */
const CODE_QUERY_PARAM = 'k'

/**
 * localStorage를 쓴다(sessionStorage 아님). 심사자는 링크를 한 번 클릭할 뿐이고 그 뒤
 * 새로고침·새 탭·이어하기를 거친다 — 탭 수명에 묶으면 그때마다 코드를 잃는다.
 */
const CODE_STORAGE_KEY = 'tk.relay.code'

/** 만료 직전 토큰으로 요청을 시작해 도중에 만료되는 것을 막는 여유 */
const TOKEN_RENEW_MARGIN_SECONDS = 60

/**
 * 발급 실패 후 재시도까지 쉬는 시간.
 *
 * 없으면 실패가 매 호출마다 `/session`을 다시 두드린다 — 특히 일일 상한 소진(429)은
 * 그날 안에 절대 풀리지 않는데도 한 판 내내 재시도한다. LLM 비용은 0이지만 왕복과
 * 중계 로그가 그만큼 낭비된다.
 */
const GRANT_RETRY_BACKOFF_MS = 60_000

interface SessionGrant {
  token: string
  /** epoch seconds */
  expiresAt: number
}

let grant: SessionGrant | null = null
let inflight: Promise<string | null> | null = null
/** 마지막 발급 실패 시각(ms) — 백오프 창 동안 재시도하지 않는다 */
let lastFailureAt = 0

/**
 * 중계 연결 상태 — **화면이 "AI가 실제로 붙었는가"를 말하기 위한 것**.
 *
 * 코드 문자열이 있다는 것과 그 코드가 통한다는 것은 다르다. 폐기·오타·일일 상한 소진이면
 * 발급이 실패하고 모든 호출이 mock으로 폴백하는데, 화면이 그걸 모르면 심사자가 mock을
 * AI 결과로 오해한다 — 이 기능 전체에서 가장 위험한 실패 모드다 (Codex 리뷰 P1).
 *
 *   unknown  아직 발급을 시도하지 않았다
 *   ok       토큰을 받았다. 실제로 AI가 붙어 있다
 *   failed   발급이 실패했다. 코드가 있어도 체험 모드다
 */
export type RelayStatus = 'unknown' | 'ok' | 'failed'

let relayStatus: RelayStatus = 'unknown'
const statusListeners = new Set<() => void>()

export const getRelayStatus = (): RelayStatus => relayStatus

/** useSyncExternalStore용 — 상태가 바뀔 때만 알린다 */
export function subscribeRelayStatus(listener: () => void): () => void {
  statusListeners.add(listener)
  return () => statusListeners.delete(listener)
}

function setRelayStatus(next: RelayStatus): void {
  if (relayStatus === next) return
  relayStatus = next
  for (const listener of statusListeners) listener()
}

// ── 접근 코드 ───────────────────────────────────────────────────────────────

/**
 * 쿼리에서 코드만 뽑는다 (순수 함수 — 게이트 테스트 대상).
 * 값이 없거나 비어 있으면 null.
 */
export function extractAccessCode(search: string): string | null {
  const code = new URLSearchParams(search).get(CODE_QUERY_PARAM)?.trim()
  return code ? code : null
}

/** 쿼리에서 코드를 지운 검색 문자열 (순수 함수) */
export function stripAccessCode(search: string): string {
  const params = new URLSearchParams(search)
  params.delete(CODE_QUERY_PARAM)
  const rest = params.toString()
  return rest ? `?${rest}` : ''
}

/**
 * 앱 기동 시 1회 — URL의 코드를 보관하고 **주소창에서 즉시 지운다**.
 *
 * 지우는 이유는 편의가 아니라 요건이다: 제출물 2번이 실제 플레이 영상이고, 심사자가
 * 녹화·화면 공유를 하면 주소창의 코드가 그대로 노출된다. 코드는 마감 후 교체할 수 없다.
 */
export function adoptAccessCodeFromUrl(): boolean {
  if (typeof window === 'undefined') return false
  const code = extractAccessCode(window.location.search)
  if (!code) return false

  storeAccessCode(code)
  const url = `${window.location.pathname}${stripAccessCode(window.location.search)}${window.location.hash}`
  window.history.replaceState(window.history.state, '', url)
  return true
}

/**
 * 유효한 접근 코드. 우선순위는 **URL > 보관값 > .env**다.
 *
 *   URL(?k=)    새로 받은 링크가 항상 이긴다 — 다른 코드로 갈아타는 유일한 수단
 *   보관값       URL로 들어왔거나 화면에서 입력한 값 (localStorage)
 *   .env         `VITE_GM_ACCESS_CODE`. 개발 중 매번 링크를 타지 않으려는 편의 장치라
 *                가장 낮다. 사람이 명시적으로 준 값(URL·화면)이 있으면 무시된다
 *
 * URL 회수는 여기서 **지연 수행**한다. `main.tsx`가 본문 첫 줄에서 회수해도 ES import
 * 호이스팅으로 `App → gameStore`가 먼저 평가되고, 스토어는 그 시점에 mock/LLM을 고른다 —
 * 순서에 기대면 링크로 들어온 첫 판이 체험 모드로 떠 버린다.
 */
export function getAccessCode(): string | null {
  if (typeof window === 'undefined') return envAccessCode()
  // URL에 코드가 있으면 보관값을 덮어쓴다 (이미 회수했으면 주소창이 비어 있어 무해)
  adoptAccessCodeFromUrl()
  return readStoredCode() ?? envAccessCode()
}

/** `.env`의 개발 편의 코드 — 빌드 시점에 번들로 들어가므로 개발용 코드만 넣는다 */
function envAccessCode(): string | null {
  const code = (import.meta.env.VITE_GM_ACCESS_CODE as string | undefined)?.trim()
  return code ? code : null
}

function readStoredCode(): string | null {
  try {
    return window.localStorage.getItem(CODE_STORAGE_KEY)
  } catch {
    // 사파리 프라이빗 모드 등 저장소 접근 거부 — 코드가 없는 것으로 취급해 mock으로 간다
    return null
  }
}

/** 코드 입력 화면(안전망)이 붙을 때 쓴다 */
export function setAccessCode(code: string): void {
  storeAccessCode(code.trim())
  resetSessionGrant()
}

/** 보관값만 지운다 — `.env`에 코드가 있으면 그쪽으로 되돌아간다 */
export function clearAccessCode(): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.removeItem(CODE_STORAGE_KEY)
  } catch {
    /* 저장소 접근 거부 — 무시 */
  }
  resetSessionGrant()
}

export const hasAccessCode = (): boolean => Boolean(getAccessCode())

function storeAccessCode(code: string): void {
  if (typeof window === 'undefined' || !code) return
  try {
    window.localStorage.setItem(CODE_STORAGE_KEY, code)
  } catch {
    /* 저장소 접근 거부 — 이번 세션 동안만 메모리에 남는다 */
  }
}

// ── 세션 토큰 ───────────────────────────────────────────────────────────────

/** 새 판 시작 — 다음 요청이 새 토큰(= 새 판당 예산)을 받게 한다 */
export function resetSessionGrant(): void {
  grant = null
  inflight = null
  // 새 판은 사람이 다시 시도한 것이므로 백오프도 푼다
  lastFailureAt = 0
  setRelayStatus('unknown')
}

/**
 * 유효한 세션 토큰을 돌려준다. 없거나 만료가 임박했으면 중계에 발급을 요청한다.
 *
 * 실패(코드 없음·오답·일일 상한 소진·네트워크)는 **던지지 않고 null**이다 — 호출자는
 * 토큰 없이 요청을 보내고 중계가 401을 주며, 그 실패는 session.ts의 폴백 계층이 받아
 * mock 응답으로 게임을 계속시킨다 (RULES.md 10절). 여기서 던지면 그 경로가 끊긴다.
 *
 * 동시 요청은 하나로 합친다 — 시작 생성은 호출이 병렬로 나가므로(chunkSize 1) 합치지
 * 않으면 한 판이 세션을 여러 개 발급받아 일일 상한을 그만큼 더 먹는다.
 */
export async function authorizeRelay(baseURL: string): Promise<string | null> {
  if (grant && grant.expiresAt - TOKEN_RENEW_MARGIN_SECONDS > Date.now() / 1000) return grant.token

  const code = getAccessCode()
  if (!code) {
    setRelayStatus('failed')
    return null
  }
  // 직전 실패로부터 백오프 창 안이면 두드리지 않는다 (일일 상한 소진은 그날 안 풀린다)
  if (Date.now() - lastFailureAt < GRANT_RETRY_BACKOFF_MS) return null

  inflight ??= requestGrant(baseURL, code).finally(() => {
    inflight = null
  })
  return inflight
}

async function requestGrant(baseURL: string, code: string): Promise<string | null> {
  try {
    const response = await fetch(new URL('session', ensureTrailingSlash(baseURL)), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ code }),
    })
    const payload = (await response.json().catch(() => null)) as
      | { token?: string; expiresAt?: number; error?: { type?: string } }
      | null

    if (!response.ok || !payload?.token) {
      // 상한 소진과 코드 오류는 대응이 다르다 — 전자는 시간이 지나면 풀리고 후자는 아니다
      console.warn(`[relay] 세션 발급 실패 (${response.status} ${payload?.error?.type ?? '알 수 없음'})`)
      lastFailureAt = Date.now()
      setRelayStatus('failed')
      return null
    }

    grant = { token: payload.token, expiresAt: payload.expiresAt ?? Math.floor(Date.now() / 1000) + 3600 }
    lastFailureAt = 0
    setRelayStatus('ok')
    return grant.token
  } catch (error) {
    console.warn('[relay] 세션 발급 요청 실패', error)
    lastFailureAt = Date.now()
    setRelayStatus('failed')
    return null
  }
}

/** `new URL('session', base)`는 base가 슬래시로 끝나야 경로를 이어 붙인다 */
const ensureTrailingSlash = (url: string): string => (url.endsWith('/') ? url : `${url}/`)

// ── 코드 입력 화면용 검증 ───────────────────────────────────────────────────

export type AccessCodeCheck = 'ok' | 'invalid' | 'limit' | 'unreachable'

/**
 * 입력받은 코드를 **저장하기 전에** 중계에 확인한다.
 *
 * 저장부터 하면 화면은 통과한 것처럼 보이는데 실제로는 매 호출이 폴백으로 내려간다 —
 * 그 상태가 mock과 구별되지 않아서, 심사자가 체험 모드를 AI 결과로 오해하는 최악의
 * 실패 모드로 곧장 이어진다. 여기서 한 번 왕복해 확실히 갈라놓는다.
 *
 * `verifyOnly`로 물어보므로 **일일 세션을 소비하지 않는다** (중계가 카운터를 건드리지 않고
 * 코드 대조 결과만 돌려준다).
 */
export async function verifyAccessCode(code: string, baseURL: string): Promise<AccessCodeCheck> {
  const trimmed = code.trim()
  if (!trimmed) return 'invalid'
  try {
    const response = await fetch(new URL('session', ensureTrailingSlash(baseURL)), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      // 세션을 발급받지 않는다 — 발급까지 하면 직접 입력 경로가 일일 할당을 두 배로
      // 먹고, 마지막 1건만 남았을 때 "확인은 성공했는데 게임은 전부 폴백"이 된다
      body: JSON.stringify({ code: trimmed, verifyOnly: true }),
    })
    if (response.ok) return 'ok'
    // 429는 코드가 맞는데 오늘 몫이 없는 것 — "틀렸다"고 말하면 사용자가 엉뚱한 걸 고친다
    return response.status === 429 ? 'limit' : 'invalid'
  } catch {
    return 'unreachable'
  }
}
