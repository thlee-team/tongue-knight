// BGM 재생 계층 — `<audio>` 2덱 크로스페이드 (라이브러리 없음).
//
// **효과음과 재생 방식이 다르다**: 효과음은 19종 전량을 AudioContext 버퍼로 디코드해
// 두지만(짧고 즉시 재생이 생명), BGM은 2분짜리라 같은 방식이면 트랙당 수십 MB로 부풀고
// 첫 재생도 늦다. 스트리밍은 브라우저가 알아서 버퍼링한다.
//
// 덱이 둘인 이유: 트랙 교체가 무음 구간 없이 이어지려면 나가는 곡과 들어오는 곡이
// 동시에 울려야 한다. 한 덱으로 src를 갈아끼우면 그 사이가 끊긴다.
//
// 에셋은 ElevenLabs 생성(유료 요금제) — 출처·프롬프트는 ASSETS.md.

import { isAudioMuted, subscribeAudioMuted } from './audioMute'
import title from '@/assets/bgm/title.mp3'
import explore from '@/assets/bgm/explore.mp3'
import boss from '@/assets/bgm/boss.mp3'
import endingClear from '@/assets/bgm/ending_clear.mp3'
import endingGameover from '@/assets/bgm/ending_gameover.mp3'

export type BgmTrack = 'title' | 'explore' | 'boss' | 'ending-clear' | 'ending-gameover'

const SRC: Record<BgmTrack, string> = {
  title,
  explore,
  boss,
  'ending-clear': endingClear,
  'ending-gameover': endingGameover,
}

/**
 * 엔딩 2종은 루프하지 않는다 — 프롬프트부터 종결형("no loop, no fade-out, final
 * resolving chord")이라 반복하면 마무리가 망가진다 (ASSETS.md BGM 절)
 */
const LOOPING: Record<BgmTrack, boolean> = {
  title: true,
  explore: true,
  boss: true,
  'ending-clear': false,
  'ending-gameover': false,
}

/** 효과음(0.5)보다 낮게 — BGM이 앞서면 판정 피드백이 묻힌다. 실플레이 조정용 상수 */
const BGM_VOLUME = 0.35
const FADE_MS = 600
const FADE_STEP_MS = 40

let decks: [HTMLAudioElement, HTMLAudioElement] | null = null
let active = 0
let current: BgmTrack | null = null
const fadeTimers = new Map<HTMLAudioElement, number>()

function ensureDecks(): [HTMLAudioElement, HTMLAudioElement] | null {
  if (typeof Audio === 'undefined') return null // 테스트(node) 환경 — 무음 no-op
  if (decks === null) {
    decks = [new Audio(), new Audio()]
    for (const deck of decks) deck.preload = 'auto'
    subscribeAudioMuted((muted) => {
      if (!decks) return
      if (muted) for (const deck of decks) deck.pause()
      else if (current !== null) attemptPlay(decks[active])
    })
  }
  return decks
}

/**
 * 자동재생 정책 대응 — 유저 제스처 전의 play()는 거부된다. 거부되면 다음 제스처 1회에
 * 재시도한다. 타이틀 "클릭하여 계속" 게이트가 그 제스처를 확보하는 장치다 (ali 결정
 * 2026-08-08) — 정책을 우회하지 않고, 게임 문법(PRESS START)으로 받아낸다
 */
let retryArmed = false
function attemptPlay(deck: HTMLAudioElement): void {
  if (isAudioMuted()) return
  // play()가 항상 Promise를 주지는 않는다 — 구형 브라우저는 undefined를 돌려주고,
  // jsdom은 미구현이라 예외를 던진다. 둘 다 "재생 못 함"으로 같게 받는다
  try {
    const started: Promise<void> | undefined = deck.play()
    if (started) void started.catch(() => armGestureRetry())
  } catch {
    armGestureRetry()
  }
}

function armGestureRetry(): void {
  if (retryArmed || typeof window === 'undefined') return
  retryArmed = true
  const retry = () => {
    retryArmed = false
    window.removeEventListener('pointerdown', retry)
    window.removeEventListener('keydown', retry)
    if (decks && current !== null) attemptPlay(decks[active])
  }
  window.addEventListener('pointerdown', retry)
  window.addEventListener('keydown', retry)
}

/** 볼륨 페이드 — HTMLAudioElement에는 Web Audio의 gain ramp가 없어 직접 밟는다 */
function fade(deck: HTMLAudioElement, to: number, onDone?: () => void): void {
  const existing = fadeTimers.get(deck)
  if (existing !== undefined) window.clearInterval(existing)
  const from = deck.volume
  const steps = Math.max(1, Math.round(FADE_MS / FADE_STEP_MS))
  let step = 0
  const timer = window.setInterval(() => {
    step++
    const ratio = Math.min(1, step / steps)
    deck.volume = Math.min(1, Math.max(0, from + (to - from) * ratio))
    if (ratio >= 1) {
      window.clearInterval(timer)
      fadeTimers.delete(deck)
      onDone?.()
    }
  }, FADE_STEP_MS)
  fadeTimers.set(deck, timer)
}

/**
 * 트랙 전환 — 같은 트랙이면 아무것도 하지 않는다 (재렌더마다 곡이 처음부터 다시
 * 시작하는 것을 막는 유일한 가드다. 호출부는 화면 상태에서 파생만 하고 중복을 걱정하지
 * 않아도 된다). null이면 페이드아웃 후 정지 — 에필로그 작성 화면의 정적
 */
export function playBgm(track: BgmTrack | null): void {
  if (track === current) return
  const d = ensureDecks()
  if (!d) return

  const from = d[active]
  current = track
  if (track === null) {
    fade(from, 0, () => from.pause())
    return
  }

  active = 1 - active
  const to = d[active]
  to.src = SRC[track]
  to.loop = LOOPING[track]
  to.volume = 0
  attemptPlay(to)
  fade(to, BGM_VOLUME)
  fade(from, 0, () => from.pause())
}

/** DEV 진단·테스트용 — 현재 재생 중인 트랙 */
export function currentBgm(): BgmTrack | null {
  return current
}
