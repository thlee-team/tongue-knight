/**
 * @vitest-environment jsdom
 *
 * 접근 코드의 회수 시점 게이트.
 *
 * 핵심은 **호출 순서에 기대지 않는가**다. main.tsx가 본문 첫 줄에서 회수해도 ES import
 * 호이스팅 때문에 App→gameStore가 먼저 평가되고, 스토어는 그 시점에 createGmClient()로
 * mock/LLM을 고른다. 지연 회수가 없으면 링크로 들어온 첫 판이 체험 모드로 뜬다.
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { adoptAccessCodeFromUrl, clearAccessCode, getAccessCode, hasAccessCode, setAccessCode } from './relayAuth'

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

  it('이미 보관돼 있으면 URL을 보지 않는다 — 새로고침·이어하기에도 유지', () => {
    setAccessCode('stored-abc123')
    gotoWithSearch('?k=other-code')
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
