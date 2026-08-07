// GM 모드 선택 게이트 — VITE_GM_MODE 하나가 mock/local/relay를 정한다.
// 브라우저 번들에 키가 들어갈 경로가 없어야 한다는 규칙(AGENTS.md 비밀 값)의 선택 축이자,
// "왜 체험 모드인가"를 화면이 말할 수 있게 하는 사유(reason)의 출처다.

import { describe, expect, it } from 'vitest'
import { resolveGmSetup } from './gmClientFactory'

const RELAY = 'https://example.execute-api.ap-northeast-2.amazonaws.com'

describe('resolveGmSetup — 기본값', () => {
  it('모드를 선언하지 않으면 mock — LLM은 명시해야만 켜진다', () => {
    expect(resolveGmSetup({ localRelay: true, test: false })).toEqual({ mode: 'mock', reason: 'by-config' })
  })

  it('mock 선언은 중계가 다 갖춰져 있어도 mock', () => {
    expect(
      resolveGmSetup({ mode: 'mock', relayUrl: RELAY, localRelay: true, accessCode: true, test: false }),
    ).toEqual({ mode: 'mock', reason: 'by-config' })
  })

  it('모르는 값은 mock — 오타로 실 LLM이 켜지는 사고는 만들지 않는다', () => {
    expect(
      resolveGmSetup({ mode: 'lambda', relayUrl: RELAY, localRelay: true, accessCode: true, test: false }),
    ).toEqual({ mode: 'mock', reason: 'by-config' })
  })

  it('테스트 환경은 .env와 무관하게 mock 고정 (오프라인 전체 플로우 보장)', () => {
    expect(resolveGmSetup({ mode: 'relay', relayUrl: RELAY, localRelay: true, accessCode: true, test: true })).toEqual({
      mode: 'mock',
      reason: 'by-config',
    })
  })
})

describe('resolveGmSetup — local (dev 서버 /gm-relay)', () => {
  it('dev 서버가 중계를 세웠으면 LLM. 접근 코드는 묻지 않는다 (loopback 전용이 곧 통제)', () => {
    expect(resolveGmSetup({ mode: 'local', localRelay: true, accessCode: false, test: false })).toEqual({
      mode: 'llm',
      reason: 'none',
    })
  })

  it('자격증명이 없어 중계가 안 섰으면 mock — 켜두면 매 턴 404→폴백으로 조용히 강등된다', () => {
    expect(resolveGmSetup({ mode: 'local', localRelay: false, test: false })).toEqual({
      mode: 'mock',
      reason: 'missing-local-relay',
    })
  })
})

describe('resolveGmSetup — relay (원격 중계)', () => {
  it('URL과 접근 코드가 모두 있으면 LLM', () => {
    expect(resolveGmSetup({ mode: 'relay', relayUrl: RELAY, localRelay: false, accessCode: true, test: false })).toEqual(
      { mode: 'llm', reason: 'none' },
    )
  })

  it('접근 코드가 없으면 mock — 링크 없이 들어온 방문은 정상 상태다', () => {
    expect(
      resolveGmSetup({ mode: 'relay', relayUrl: RELAY, localRelay: false, accessCode: false, test: false }),
    ).toEqual({ mode: 'mock', reason: 'missing-access-code' })
  })

  it('로컬 중계가 함께 서 있어도 relay 선언이면 코드 없이는 켜지 않는다', () => {
    expect(resolveGmSetup({ mode: 'relay', relayUrl: RELAY, localRelay: true, test: false })).toEqual({
      mode: 'mock',
      reason: 'missing-access-code',
    })
  })

  it('URL이 비면 mock — 빌드 설정 실수를 코드 부재와 구분해 보고한다', () => {
    expect(resolveGmSetup({ mode: 'relay', localRelay: true, accessCode: true, test: false })).toEqual({
      mode: 'mock',
      reason: 'missing-relay-url',
    })
  })
})
