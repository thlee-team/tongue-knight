// FX 큐 게이트 테스트 — 순차 재생과 리마운트 key 보장 (DEV 데모 경로).
// 나레이션 게이트·로그 공개 동기화 테스트는 해당 기능이 발화 재생기로 대체되며 폐지됐다
// (PR #55 — 재생기 쪽 게이트는 narration/utterancePlayer.test.ts).

import { describe, expect, it } from 'vitest'
import { EMPTY_FX_QUEUE, advanceFx, clearFx, replaceFx } from './fxQueue'
import { fxDuration, type FxEvent } from './fxEvents'

// 좁은 타입으로 선언 — { ...dice, variant } 스프레드 변형이 유니온으로 흐려지지 않게
const dice: Extract<FxEvent, { type: 'dice-roll' }> = { type: 'dice-roll', label: '말빨', roll: 14, modifier: 0, dc: 12, success: true, variant: 'full', roller: 'player' }
const verdict: FxEvent = { type: 'verdict', verdict: 'approve' }
const damage: FxEvent = { type: 'damage', amount: 5 }

describe('fxQueue', () => {
  it('교체 재생은 첫 이벤트를 즉시 재생하고 나머지는 대기시킨다', () => {
    const q = replaceFx(EMPTY_FX_QUEUE, [dice, verdict, damage])
    expect(q.current).toEqual(dice)
    expect(q.pending).toEqual([verdict, damage])
  })

  it('advance는 입력 순서대로 승격하고, 마지막 이후엔 유휴 상태가 된다', () => {
    let q = replaceFx(EMPTY_FX_QUEUE, [dice, verdict, damage])
    q = advanceFx(q)
    expect(q.current).toEqual(verdict)
    q = advanceFx(q)
    expect(q.current).toEqual(damage)
    q = advanceFx(q)
    expect(q.current).toBeNull()
    expect(q.pending).toEqual([])
  })

  it('seq는 승격마다 증가한다 — 같은 유형 연속 재생도 리마운트 key가 달라진다', () => {
    let q = replaceFx(EMPTY_FX_QUEUE, [dice, { ...dice }])
    const firstSeq = q.seq
    q = advanceFx(q)
    expect(q.current).toEqual(dice) // 내용은 같지만
    expect(q.seq).toBe(firstSeq + 1) // key는 달라진다
  })

  it('replace는 재생 중·대기 전부 버리고 새 이벤트를 즉시 재생한다 (데모 트리거)', () => {
    let q = replaceFx(EMPTY_FX_QUEUE, [dice, verdict])
    const before = q.seq
    q = replaceFx(q, [damage])
    expect(q.current).toEqual(damage)
    expect(q.pending).toEqual([])
    expect(q.seq).toBe(before + 1) // 리마운트 보장
    expect(replaceFx(q, []).current).toBeNull() // 빈 교체 = clear
  })

  it('clear는 재생·대기 전부 버리되 seq는 보존한다 (다음 재생 key 충돌 방지)', () => {
    const q = replaceFx(EMPTY_FX_QUEUE, [dice, verdict])
    const cleared = clearFx(q)
    expect(cleared.current).toBeNull()
    expect(cleared.pending).toEqual([])
    expect(cleared.seq).toBe(q.seq)
    expect(q.current).toEqual(dice) // 원본 불변
  })

  it('모든 이벤트 유형은 양수 재생 시간을 갖는다 (모션 감소 포함)', () => {
    const events: FxEvent[] = [
      dice,
      { ...dice, variant: 'quick' },
      { type: 'initiative-roll', playerRoll: 14, monsterRoll: 9, first: 'player' },
      { type: 'monster-hit', amount: 7 },
      { type: 'monster-defeat', monsterName: '고블린', amount: 12 },
      { type: 'encounter-start', kind: 'combat', monsterName: '고블린' },
      { type: 'encounter-start', kind: 'trap' },
      verdict,
      { type: 'verdict', verdict: 'reject' },
      damage,
      { type: 'heal', amount: 8 },
      { type: 'floor-transition', floor: 2, floorName: '중앙 갱도' },
      { type: 'boss-intro', monsterName: '두목' },
    ]
    for (const event of events) {
      expect(fxDuration(event, false), event.type).toBeGreaterThan(0)
      expect(fxDuration(event, true), event.type).toBeGreaterThan(0)
      expect(fxDuration(event, true), event.type).toBeLessThanOrEqual(fxDuration(event, false))
    }
  })
})
