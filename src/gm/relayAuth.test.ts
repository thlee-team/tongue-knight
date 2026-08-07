// 접근 코드 회수·정리 게이트.
//
// 코드는 URL 쿼리로만 들어오고, 회수 즉시 주소창에서 지워져야 한다 — 제출물 2번이 실제
// 플레이 영상이라 주소창에 코드가 남으면 마감 후 교체할 수 없는 값이 노출된다.

import { describe, expect, it } from 'vitest'
import { extractAccessCode, stripAccessCode } from './relayAuth'

describe('extractAccessCode', () => {
  it('?k=에서 코드를 꺼낸다', () => {
    expect(extractAccessCode('?k=submission-abc123')).toBe('submission-abc123')
  })

  it('다른 파라미터와 섞여 있어도 꺼낸다 — 순서·개수 무관', () => {
    expect(extractAccessCode('?skip-anim&k=abc123&seed=7')).toBe('abc123')
  })

  it('없거나 비어 있으면 null — 코드 없는 방문은 정상 상태(체험 모드)다', () => {
    expect(extractAccessCode('')).toBeNull()
    expect(extractAccessCode('?seed=7')).toBeNull()
    expect(extractAccessCode('?k=')).toBeNull()
    expect(extractAccessCode('?k=%20%20')).toBeNull()
  })

  it('앞뒤 공백은 떼어낸다 — 문서에서 복사할 때 딸려오는 사고', () => {
    expect(extractAccessCode('?k=%20abc123%20')).toBe('abc123')
  })
})

describe('stripAccessCode', () => {
  it('코드만 지우고 나머지 쿼리는 보존한다', () => {
    expect(stripAccessCode('?k=abc123&seed=7')).toBe('?seed=7')
    expect(stripAccessCode('?seed=7&k=abc123')).toBe('?seed=7')
  })

  it('코드뿐이면 빈 문자열 — 주소창에 물음표만 남기지 않는다', () => {
    expect(stripAccessCode('?k=abc123')).toBe('')
  })

  it('코드가 없으면 그대로 둔다', () => {
    expect(stripAccessCode('?seed=7')).toBe('?seed=7')
    expect(stripAccessCode('')).toBe('')
  })

  it('값 없는 플래그 파라미터를 망가뜨리지 않는다 (dev의 ?skip-anim)', () => {
    expect(stripAccessCode('?skip-anim&k=abc123')).toBe('?skip-anim=')
  })
})
