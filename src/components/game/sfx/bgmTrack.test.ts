// 화면 → BGM 트랙 게이트 (순수 함수). 트랙 결정은 화면 상태에서만 파생한다 —
// 별도 상태를 두면 전환이 누락되고, 그 실패는 표시 계층에서 이미 겪었다.

import { describe, expect, it } from 'vitest'
import { bgmTrackForScreen, IN_GAME } from './bgmTrack'

describe('bgmTrackForScreen', () => {
  it('타이틀·프롤로그·로딩은 같은 곡을 이어 간다 — 도입부 읽는 중 끊기지 않게', () => {
    expect(bgmTrackForScreen('title', null)).toBe('title')
    expect(bgmTrackForScreen('prologue', null)).toBe('title')
    expect(bgmTrackForScreen('loading', null)).toBe('title')
  })

  it('에필로그 작성 화면은 정적 — 엔딩 곡은 결과가 나온 뒤에 나온다', () => {
    expect(bgmTrackForScreen('epilogue-writing', 'clear')).toBeNull()
  })

  it('엔딩은 종류별로 갈린다', () => {
    expect(bgmTrackForScreen('ending', 'clear')).toBe('ending-clear')
    expect(bgmTrackForScreen('ending', 'gameover')).toBe('ending-gameover')
  })

  it('게임 화면은 여기서 정하지 않는다 — 보스 전환 시점은 표시 계층만 안다', () => {
    expect(bgmTrackForScreen('game', null)).toBe(IN_GAME)
  })
})
