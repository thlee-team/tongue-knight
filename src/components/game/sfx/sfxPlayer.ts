// SFX 재생 계층 — Web Audio 단일 컨텍스트 + 슬롯별 버퍼 캐시 (라이브러리 없음).
// 소리 계기는 두 갈래다: ① FX 이벤트(연출 시작 시점 — playFxSfx 매핑 테이블),
// ② UI 인풋·타이핑(직접 playSfx). 음소거는 localStorage로 보존한다.
//
// 에셋은 Juhani Junkala 512팩(CC0)에서 선별 — 출처·원본 파일명은 ASSETS.md 외부 에셋 절.

import type { FxEvent } from '../fx/fxEvents'
import { fxDuration } from '../fx/fxEvents'
// 음소거는 BGM과 공유한다 — 사용자에게 "소리"는 하나다 (audioMute)
import { isAudioMuted, subscribeAudioMuted } from './audioMute'
import diceRoll from '@/assets/sfx/dice_roll.wav'
import checkSuccess from '@/assets/sfx/check_success.wav'
import checkFail from '@/assets/sfx/check_fail.wav'
import monsterHit from '@/assets/sfx/monster_hit.wav'
import damage from '@/assets/sfx/damage.wav'
import heal from '@/assets/sfx/heal.wav'
import monsterDefeat from '@/assets/sfx/monster_defeat.wav'
import bossDefeat from '@/assets/sfx/boss_defeat.wav'
import typingBlip from '@/assets/sfx/typing_blip.wav'
import advance from '@/assets/sfx/advance.wav'
import itemGain from '@/assets/sfx/item_gain.wav'
import moveSteps from '@/assets/sfx/move_steps.wav'
import floorStairs from '@/assets/sfx/floor_stairs.wav'
import alert from '@/assets/sfx/alert.wav'
import encounterPopin from '@/assets/sfx/encounter_popin.wav'
import trapSpring from '@/assets/sfx/trap_spring.wav'
import verdictApprove from '@/assets/sfx/verdict_approve.wav'
import verdictReject from '@/assets/sfx/verdict_reject.wav'
import noteGain from '@/assets/sfx/note_gain.wav'

const SFX_URLS = {
  'dice-roll': diceRoll,
  'check-success': checkSuccess,
  'check-fail': checkFail,
  'monster-hit': monsterHit,
  damage,
  heal,
  'monster-defeat': monsterDefeat,
  'boss-defeat': bossDefeat,
  'typing-blip': typingBlip,
  advance,
  'item-gain': itemGain,
  'move-steps': moveSteps,
  'floor-stairs': floorStairs,
  // 조우 경고·함정 발견은 같은 소리를 공유한다 (ali 선택 — 둘 다 sfx_alarm_loop5)
  alert,
  'encounter-popin': encounterPopin,
  'trap-spring': trapSpring,
  'verdict-approve': verdictApprove,
  'verdict-reject': verdictReject,
  'note-gain': noteGain,
  // 능력치 상승은 판정 성공과 같은 원본 재사용 (ali 선택 — 둘 다 sfx_sounds_powerup2)
  'stat-gain': checkSuccess,
} as const

export type SfxName = keyof typeof SFX_URLS

const MASTER_VOLUME = 0.5

let ctx: AudioContext | null = null
let master: GainNode | null = null
const buffers = new Map<SfxName, AudioBuffer>()

/** 컨텍스트 준비 + 전 버퍼 프리로드 — 브라우저 자동재생 정책상 유저 제스처 안에서 불려야 한다 */
async function ensureContext(): Promise<AudioContext | null> {
  if (typeof AudioContext === 'undefined') return null // 테스트(jsdom·node) 환경 — 무음 no-op
  if (ctx === null) {
    ctx = new AudioContext()
    master = ctx.createGain()
    // 음소거는 **마스터 게인**으로 건다 — 재생 시작 시점만 보고 거르면 이미 시작된
    // 루프(경고·계단 durationMs)나 예약된 반복(발걸음 5연타)이 끝까지 울려서 토글
    // 표시와 실제 소리가 어긋난다 (Codex 리뷰 P2 PR #65). playSfx의 조기 반환은
    // 새 노드를 만들지 않기 위한 것으로 그대로 둔다 — 둘은 다른 층위다
    master.gain.value = isAudioMuted() ? 0 : MASTER_VOLUME
    master.connect(ctx.destination)
    subscribeAudioMuted((muted) => {
      if (master) master.gain.value = muted ? 0 : MASTER_VOLUME
    })
    // 전량 선로드 — 합계 ~570KB. 첫 재생의 디코드 지연(소리 밀림)을 없앤다
    void Promise.all(
      (Object.keys(SFX_URLS) as SfxName[]).map(async (name) => {
        const res = await fetch(SFX_URLS[name])
        const buf = await ctx!.decodeAudioData(await res.arrayBuffer())
        buffers.set(name, buf)
      }),
    ).catch(() => {}) // 개별 로드 실패는 그 슬롯만 무음 — 게임 진행에 영향 없음
  }
  if (ctx.state === 'suspended') await ctx.resume().catch(() => {})
  return ctx
}

/**
 * 첫 유저 제스처에서 오디오를 깨우는 리스너 설치 (1회) — App 마운트에서 호출.
 * pointerdown·keydown 어느 쪽이든 최초 1회에 컨텍스트 생성·프리로드까지 끝낸다
 */
let unlockInstalled = false
export function installSfxUnlock(): void {
  if (unlockInstalled || typeof window === 'undefined') return
  unlockInstalled = true
  const unlock = () => {
    void ensureContext()
    window.removeEventListener('pointerdown', unlock)
    window.removeEventListener('keydown', unlock)
  }
  window.addEventListener('pointerdown', unlock)
  window.addEventListener('keydown', unlock)
}

export interface PlayOptions {
  /** 반복 횟수 (기본 1) — intervalMs 간격으로 같은 소리를 다시 시작한다 (발소리 리듬) */
  repeats?: number
  intervalMs?: number
  /** 지정 시 소스를 루프로 걸고 이 시점에 정지한다 (층 전환 계단 루프) */
  durationMs?: number
  /** 슬롯별 상대 볼륨 (기본 1) — 마스터에 곱해진다 */
  volume?: number
}

/** 재생 — 컨텍스트가 아직 없거나(제스처 전) 음소거·버퍼 미로드면 조용히 건너뛴다 */
export function playSfx(name: SfxName, opts: PlayOptions = {}): void {
  if (isAudioMuted() || ctx === null || master === null) return
  const buffer = buffers.get(name)
  if (buffer === undefined || ctx.state !== 'running') return
  const { repeats = 1, intervalMs = 120, durationMs, volume = 1 } = opts
  const out = volume === 1 ? master : ctx.createGain()
  if (out !== master) {
    ;(out as GainNode).gain.value = volume
    out.connect(master)
  }
  for (let i = 0; i < repeats; i++) {
    const src = ctx.createBufferSource()
    src.buffer = buffer
    if (durationMs !== undefined) src.loop = true
    src.connect(out)
    const at = ctx.currentTime + (i * intervalMs) / 1000
    src.start(at)
    if (durationMs !== undefined) src.stop(at + durationMs / 1000)
  }
}

/**
 * FX 이벤트 → SFX 매핑 — 연출 시작 시점에 호출된다 (GameScreen fxSeq 관찰).
 * 무음 이벤트는 boss-intro뿐 (배너 전용 — 등장음은 이어지는 팝인이 낸다).
 * 판정 성공/실패 스팅은 여기가 아니라 결과 서술 타이핑 시작에 붙는다 (dice prelude가
 * 결과보다 먼저 끝나는 구조라, 이벤트 시점 재생은 스탬프보다 앞서 결과를 누설한다)
 */
export function playFxSfx(event: FxEvent, reducedMotion: boolean): void {
  switch (event.type) {
    case 'dice-roll':
    case 'initiative-roll':
      playSfx('dice-roll')
      return
    case 'monster-hit':
      playSfx('monster-hit')
      return
    case 'damage':
      playSfx('damage')
      return
    case 'heal':
      playSfx('heal')
      return
    case 'monster-defeat':
      playSfx(event.isBoss ? 'boss-defeat' : 'monster-defeat')
      return
    case 'item-gain':
      playSfx('item-gain')
      return
    case 'encounter-alert':
    case 'trap-alert':
      // 경고 배너 동안 알람 루프 — 파일(0.53s)이 루프 설계본이라 연출 길이에 맞춰 건다
      playSfx('alert', { durationMs: fxDuration(event, reducedMotion) })
      return
    case 'encounter-start':
      // 함정은 발동(작동음), 전투·보스는 등장 낙하음 — 같은 팝인 이벤트의 kind 분기
      playSfx(event.kind === 'trap' ? 'trap-spring' : 'encounter-popin')
      return
    case 'verdict':
      playSfx(event.verdict === 'approve' ? 'verdict-approve' : 'verdict-reject')
      return
    case 'note-gain':
      playSfx('note-gain')
      return
    case 'stat-gain':
      playSfx('stat-gain')
      return
    case 'move-transition':
      // 한 걸음 소리(0.05s)를 발걸음 리듬으로 — 연출 길이(700/250ms)에 맞춘 횟수 (ali: 루프 필요)
      playSfx('move-steps', { repeats: reducedMotion ? 2 : 5, intervalMs: 130 })
      return
    case 'floor-transition':
      // 계단 루프 소스를 연출 길이만큼 — 파일 자체가 루프 설계본이다 (ali: 루프 필요)
      playSfx('floor-stairs', { durationMs: fxDuration(event, reducedMotion) })
      return
    default:
      return // 미채택 슬롯 — 소리 없음
  }
}
