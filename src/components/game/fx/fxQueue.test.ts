// FX 큐 게이트 테스트 — 연출 순서 보장 (ART.md 연출 절: 판정 → 결과 → 피해 순 재생)

import { describe, expect, it } from 'vitest'
import { EMPTY_FX_QUEUE, advanceFx, clearFx, enqueueFx, replaceFx } from './fxQueue'
import { fxDuration, type FxEvent } from './fxEvents'

const dice: FxEvent = { type: 'dice-roll', label: '말빨', roll: 14, modifier: 0, dc: 12, success: true, variant: 'full' }
const verdict: FxEvent = { type: 'verdict', verdict: 'approve' }
const damage: FxEvent = { type: 'damage', amount: 5 }

describe('fxQueue', () => {
  it('빈 큐에 넣으면 첫 이벤트가 즉시 재생되고 나머지는 대기한다', () => {
    const q = enqueueFx(EMPTY_FX_QUEUE, [dice, verdict, damage])
    expect(q.current).toEqual(dice)
    expect(q.pending).toEqual([verdict, damage])
  })

  it('재생 중 추가된 이벤트는 뒤에 붙는다 (끼어들지 않음)', () => {
    let q = enqueueFx(EMPTY_FX_QUEUE, [dice])
    q = enqueueFx(q, [verdict])
    expect(q.current).toEqual(dice)
    expect(q.pending).toEqual([verdict])
  })

  it('advance는 입력 순서대로 승격하고, 마지막 이후엔 유휴 상태가 된다', () => {
    let q = enqueueFx(EMPTY_FX_QUEUE, [dice, verdict, damage])
    q = advanceFx(q)
    expect(q.current).toEqual(verdict)
    q = advanceFx(q)
    expect(q.current).toEqual(damage)
    q = advanceFx(q)
    expect(q.current).toBeNull()
    expect(q.pending).toEqual([])
  })

  it('seq는 승격마다 증가한다 — 같은 유형 연속 재생도 리마운트 key가 달라진다', () => {
    let q = enqueueFx(EMPTY_FX_QUEUE, [dice, { ...dice }])
    const firstSeq = q.seq
    q = advanceFx(q)
    expect(q.current).toEqual(dice) // 내용은 같지만
    expect(q.seq).toBe(firstSeq + 1) // key는 달라진다
  })

  it('replace는 재생 중·대기 전부 버리고 새 이벤트를 즉시 재생한다 (데모 트리거)', () => {
    let q = enqueueFx(EMPTY_FX_QUEUE, [dice, verdict])
    const before = q.seq
    q = replaceFx(q, [damage])
    expect(q.current).toEqual(damage)
    expect(q.pending).toEqual([])
    expect(q.seq).toBe(before + 1) // 리마운트 보장
    expect(replaceFx(q, []).current).toBeNull() // 빈 교체 = clear
  })

  it('clear는 재생·대기 전부 버리되 seq는 보존한다 (다음 재생 key 충돌 방지)', () => {
    const q = enqueueFx(EMPTY_FX_QUEUE, [dice, verdict])
    const cleared = clearFx(q)
    expect(cleared.current).toBeNull()
    expect(cleared.pending).toEqual([])
    expect(cleared.seq).toBe(q.seq)
    expect(q.current).toEqual(dice) // 원본 불변
  })

  it('모든 이벤트 유형은 양수 재생 시간을 갖는다 (모션 감소 포함)', () => {
    const events: FxEvent[] = [
      dice,
      { type: 'encounter-start', kind: 'combat', monsterName: '고블린' },
      { type: 'encounter-start', kind: 'trap' },
      verdict,
      { type: 'verdict', verdict: 'reject' },
      damage,
      { type: 'heal', amount: 8 },
      { type: 'floor-transition', floor: 2, floorName: '중앙 갱도' },
      { type: 'boss-intro', monsterName: '두목', line: '겁도 없이 여기까지?' },
    ]
    for (const event of events) {
      expect(fxDuration(event, false), event.type).toBeGreaterThan(0)
      expect(fxDuration(event, true), event.type).toBeGreaterThan(0)
      expect(fxDuration(event, true), event.type).toBeLessThanOrEqual(fxDuration(event, false))
    }
  })
})
