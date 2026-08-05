// GM 모드 선택 게이트 — 기본은 mock, LLM은 명시 선언 + 중계 존재가 모두 필요하다.
// 브라우저 번들에 키가 들어갈 경로가 없어야 한다는 규칙(AGENTS.md 비밀 값)의 선택 축.

import { describe, expect, it } from 'vitest'
import { resolveGmMode } from './gmClientFactory'

describe('resolveGmMode', () => {
  it('기본은 mock — 플래그가 없으면 LLM으로 켜지지 않는다', () => {
    expect(resolveGmMode({ localRelay: true, test: false })).toBe('mock')
    expect(resolveGmMode({ useMock: 'true', localRelay: true, test: false })).toBe('mock')
    expect(resolveGmMode({ useMock: '', localRelay: true, test: false })).toBe('mock')
  })

  it('useMock=false + 로컬 중계(dev 서버 /gm-relay)가 서 있으면 LLM', () => {
    expect(resolveGmMode({ useMock: 'false', localRelay: true, test: false })).toBe('llm')
  })

  it('useMock=false라도 중계가 없으면 mock — dev에 자격증명이 없으면 조용한 강등 대신 mock', () => {
    expect(resolveGmMode({ useMock: 'false', localRelay: false, test: false })).toBe('mock')
  })

  it('중계 URL(Lambda)이 있으면 로컬 중계 없이도 LLM', () => {
    expect(
      resolveGmMode({ useMock: 'false', relayUrl: 'https://example.lambda-url.aws/', localRelay: false, test: false }),
    ).toBe('llm')
  })

  it('테스트 환경은 .env 값과 무관하게 mock 고정 (오프라인 전체 플로우 보장)', () => {
    expect(
      resolveGmMode({ useMock: 'false', relayUrl: 'https://example.lambda-url.aws/', localRelay: true, test: true }),
    ).toBe('mock')
  })
})
