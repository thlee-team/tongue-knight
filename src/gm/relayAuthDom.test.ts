/**
 * @vitest-environment jsdom
 *
 * 접근 코드의 회수 시점 게이트.
 *
 * 핵심은 **호출 순서에 기대지 않는가**다. main.tsx가 본문 첫 줄에서 회수해도 ES import
 * 호이스팅 때문에 App→gameStore가 먼저 평가되고, 스토어는 그 시점에 createGmClient()로
 * mock/LLM을 고른다. 지연 회수가 없으면 링크로 들어온 첫 판이 체험 모드로 뜬다.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  adoptAccessCodeFromUrl,
  authorizeRelay,
  clearAccessCode,
  getRelayStatus,
  subscribeRelayStatus,
  verifyAccessCode,
  getAccessCode,
  hasAccessCode,
  resetSessionGrant,
  setAccessCode,
} from './relayAuth'

const gotoWithSearch = (search: string) => window.history.replaceState(null, '', `/${search}`)

beforeEach(() => {
  window.localStorage.clear()
  gotoWithSearch('')
})

describe('adoptAccessCodeFromUrl', () => {
  it('코드를 보관하고 주소창에서 지운다 — 플레이 영상에 남으면 안 된다', () => {
    gotoWithSearch('?k=submission-abc123')
    expect(adoptAccessCodeFromUrl()).toBe(true)
    expect(getAccessCode()).toBe('submission-abc123')
    expect(window.location.search).toBe('')
  })

  it('다른 쿼리는 보존한다', () => {
    gotoWithSearch('?k=abc123&seed=7')
    adoptAccessCodeFromUrl()
    expect(window.location.search).toBe('?seed=7')
  })

  it('코드가 없으면 아무것도 하지 않는다', () => {
    gotoWithSearch('?seed=7')
    expect(adoptAccessCodeFromUrl()).toBe(false)
    expect(getAccessCode()).toBeNull()
    expect(window.location.search).toBe('?seed=7')
  })
})

describe('getAccessCode — 지연 회수', () => {
  it('adopt를 부르지 않아도 URL에서 회수한다 (모듈 평가 순서 무관)', () => {
    gotoWithSearch('?k=late-abc123')
    // 스토어가 먼저 평가되는 상황 — adopt 호출 없이 코드 유무만 묻는다
    expect(hasAccessCode()).toBe(true)
    expect(getAccessCode()).toBe('late-abc123')
    // 회수했으면 주소창도 정리되어야 한다
    expect(window.location.search).toBe('')
  })

  it('보관값이 있어도 URL이 이긴다 — 다른 코드로 갈아타는 유일한 수단', () => {
    setAccessCode('stored-abc123')
    gotoWithSearch('?k=fresh-link-code')
    expect(getAccessCode()).toBe('fresh-link-code')
    // 회수했으니 다음부터는 보관값으로 유지된다
    gotoWithSearch('')
    expect(getAccessCode()).toBe('fresh-link-code')
  })

  it('URL이 없으면 보관값을 유지한다 — 새로고침·이어하기', () => {
    setAccessCode('stored-abc123')
    gotoWithSearch('?seed=7')
    expect(getAccessCode()).toBe('stored-abc123')
  })

  it('코드가 없으면 null — 링크 없이 들어온 방문은 정상 상태(체험 모드)다', () => {
    expect(getAccessCode()).toBeNull()
    expect(hasAccessCode()).toBe(false)
  })
})

describe('setAccessCode / clearAccessCode', () => {
  it('입력 화면(안전망)이 쓸 수 있게 직접 설정·해제된다', () => {
    setAccessCode('  manual-abc123  ')
    expect(getAccessCode()).toBe('manual-abc123')
    clearAccessCode()
    expect(getAccessCode()).toBeNull()
  })
})

describe('.env 폴백 (VITE_GM_ACCESS_CODE)', () => {
  beforeEach(() => {
    vi.stubEnv('VITE_GM_ACCESS_CODE', 'env-abc123')
  })
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('URL도 보관값도 없으면 .env 코드를 쓴다 — 개발 중 매번 링크를 타지 않으려는 편의', () => {
    expect(getAccessCode()).toBe('env-abc123')
    expect(hasAccessCode()).toBe(true)
  })

  it('URL 값이 있으면 .env는 무시된다', () => {
    gotoWithSearch('?k=url-abc123')
    expect(getAccessCode()).toBe('url-abc123')
  })

  it('화면 입력값이 있으면 .env는 무시된다', () => {
    setAccessCode('manual-abc123')
    expect(getAccessCode()).toBe('manual-abc123')
  })

  it('입력값을 지우면 .env로 되돌아간다', () => {
    setAccessCode('manual-abc123')
    clearAccessCode()
    expect(getAccessCode()).toBe('env-abc123')
  })
})

describe('authorizeRelay — 발급 실패 백오프', () => {
  const RELAY = 'https://example.execute-api.ap-northeast-2.amazonaws.com'

  beforeEach(() => {
    resetSessionGrant()
    setAccessCode('code-abc123')
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    resetSessionGrant()
  })

  it('상한 소진(429) 뒤에는 다시 두드리지 않는다 — 그날 안에 풀리지 않는 실패다', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: { type: 'gm_relay_limit' } }), { status: 429 }),
    )
    vi.stubGlobal('fetch', fetchMock)

    expect(await authorizeRelay(RELAY)).toBeNull()
    expect(await authorizeRelay(RELAY)).toBeNull()
    expect(await authorizeRelay(RELAY)).toBeNull()
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('새 판을 시작하면 백오프가 풀린다 — 사람이 다시 시도한 것이다', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('{}', { status: 429 }))
    vi.stubGlobal('fetch', fetchMock)

    await authorizeRelay(RELAY)
    resetSessionGrant()
    await authorizeRelay(RELAY)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('성공한 토큰은 재발급 없이 재사용한다 — 한 판이 세션을 여러 개 먹지 않는다', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ token: 'tok', expiresAt: Math.floor(Date.now() / 1000) + 3600 }), { status: 200 }),
    )
    vi.stubGlobal('fetch', fetchMock)

    const [a, b] = await Promise.all([authorizeRelay(RELAY), authorizeRelay(RELAY)])
    expect(a).toBe('tok')
    expect(b).toBe('tok')
    expect(await authorizeRelay(RELAY)).toBe('tok')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})

describe('중계 연결 상태 — 코드 존재 ≠ 연결됨 (Codex 리뷰 P1)', () => {
  const RELAY = 'https://example.execute-api.ap-northeast-2.amazonaws.com'

  beforeEach(() => {
    resetSessionGrant()
    setAccessCode('code-abc123')
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    resetSessionGrant()
  })

  it('발급 성공이라야 ok — 그 전에는 unknown이다', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ token: 'tok', expiresAt: Math.floor(Date.now() / 1000) + 3600 }), { status: 200 }),
      ),
    )
    expect(getRelayStatus()).toBe('unknown')
    await authorizeRelay(RELAY)
    expect(getRelayStatus()).toBe('ok')
  })

  it('폐기·오타 코드(403)는 failed — 코드가 있어도 체험 모드다', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}', { status: 403 })))
    await authorizeRelay(RELAY)
    expect(getRelayStatus()).toBe('failed')
  })

  it('일일 상한 소진(429)도 failed', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}', { status: 429 })))
    await authorizeRelay(RELAY)
    expect(getRelayStatus()).toBe('failed')
  })

  it('코드가 아예 없으면 발급 시도 없이 failed', async () => {
    clearAccessCode()
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    await authorizeRelay(RELAY)
    expect(getRelayStatus()).toBe('failed')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('상태 변화만 구독자에게 알린다', async () => {
    const listener = vi.fn()
    const unsubscribe = subscribeRelayStatus(listener)
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}', { status: 403 })))
    await authorizeRelay(RELAY)
    await authorizeRelay(RELAY) // 백오프로 재요청 없음 — 상태도 그대로
    expect(listener).toHaveBeenCalledTimes(1)
    unsubscribe()
  })

  it('검증은 세션을 소비하지 않는다 — verifyOnly로 묻는다', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('{"verified":true}', { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    expect(await verifyAccessCode('code-abc123', RELAY)).toBe('ok')
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ code: 'code-abc123', verifyOnly: true })
  })
})
