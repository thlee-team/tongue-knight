// 소리 음소거 — 효과음·BGM이 **함께** 쓰는 단일 상태 (토글 하나가 전부를 끈다).
//
// 두 재생 계층은 구현이 다르지만(효과음=AudioContext 버퍼, BGM=<audio> 스트리밍)
// 사용자에게는 "소리"가 하나다. 각자 muted를 들고 있으면 한쪽만 꺼지는 상태가 생긴다.
// localStorage 키는 효과음 시절 것을 그대로 쓴다 — 키를 바꾸면 기존 사용자의 설정이
// 조용히 초기화된다.

const MUTE_KEY = 'tongue-knight:sfx-muted'

function read(): boolean {
  try {
    return localStorage.getItem(MUTE_KEY) === '1'
  } catch {
    return false
  }
}

let muted = read()
const listeners = new Set<(muted: boolean) => void>()

export function isAudioMuted(): boolean {
  return muted
}

export function setAudioMuted(next: boolean): void {
  if (muted === next) return
  muted = next
  try {
    localStorage.setItem(MUTE_KEY, next ? '1' : '0')
  } catch {
    // 저장 실패는 무시 — 세션 내 음소거는 동작한다
  }
  for (const listener of listeners) listener(next)
}

/** 음소거 변화 구독 — BGM은 즉시 멈추고/재개해야 하므로 통지가 필요하다 (효과음은 조회로 충분) */
export function subscribeAudioMuted(listener: (muted: boolean) => void): () => void {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}
