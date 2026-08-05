// FX 큐 게이트 테스트 — 연출 순서 보장 (ART.md 연출 절: 판정 → 결과 → 피해 순 재생)
// + 로그 공개 동기화 (revealUpTo — 라인의 연출이 끝나야 로그가 공개된다)

import { describe, expect, it } from 'vitest'
import { EMPTY_FX_QUEUE, advanceFx, clearFx, enqueueFx, replaceFx, type FxItem } from './fxQueue'
import { fxDuration, pendingHpAdjust, type FxEvent } from './fxEvents'

// 좁은 타입으로 선언 — { ...dice, variant } 스프레드 변형이 유니온으로 흐려지지 않게
const dice: Extract<FxEvent, { type: 'dice-roll' }> = { type: 'dice-roll', label: '말빨', roll: 14, modifier: 0, dc: 12, success: true, variant: 'full', roller: 'player' }
const verdict: FxEvent = { type: 'verdict', verdict: 'approve' }
const damage: FxEvent = { type: 'damage', amount: 5 }

const item = (event: FxEvent, revealUpTo?: number): FxItem => ({ event, revealUpTo })

describe('fxQueue', () => {
  it('빈 큐에 넣으면 첫 이벤트가 즉시 재생되고 나머지는 대기한다', () => {
    const q = enqueueFx(EMPTY_FX_QUEUE, [item(dice), item(verdict), item(damage)])
    expect(q.current).toEqual(item(dice))
    expect(q.pending).toEqual([item(verdict), item(damage)])
  })

  it('재생 중 추가된 이벤트는 뒤에 붙는다 (끼어들지 않음)', () => {
    let q = enqueueFx(EMPTY_FX_QUEUE, [item(dice)])
    const playing = q.current
    q = enqueueFx(q, [item(verdict)])
    expect(q.current).toEqual(item(dice))
    expect(q.pending).toEqual([item(verdict)])
    // 재생 중인 current의 참조 보존 — useFxQueue 타이머가 이 참조에 의존해
    // 대기열 추가로 진행 중 연출이 리셋되지 않는다 (Codex 리뷰 P2 PR #27)
    expect(q.current).toBe(playing)
  })

  it('advance는 입력 순서대로 승격하고, 마지막 이후엔 유휴 상태가 된다', () => {
    let q = enqueueFx(EMPTY_FX_QUEUE, [item(dice), item(verdict), item(damage)])
    q = advanceFx(q)
    expect(q.current).toEqual(item(verdict))
    q = advanceFx(q)
    expect(q.current).toEqual(item(damage))
    q = advanceFx(q)
    expect(q.current).toBeNull()
    expect(q.pending).toEqual([])
  })

  it('seq는 승격마다 증가한다 — 같은 유형 연속 재생도 리마운트 key가 달라진다', () => {
    let q = enqueueFx(EMPTY_FX_QUEUE, [item(dice), item({ ...dice })])
    const firstSeq = q.seq
    q = advanceFx(q)
    expect(q.current).toEqual(item(dice)) // 내용은 같지만
    expect(q.seq).toBe(firstSeq + 1) // key는 달라진다
  })

  it('replace는 재생 중·대기 전부 버리고 새 이벤트를 즉시 재생한다 (데모 트리거)', () => {
    let q = enqueueFx(EMPTY_FX_QUEUE, [item(dice), item(verdict)])
    const before = q.seq
    q = replaceFx(q, [item(damage)])
    expect(q.current).toEqual(item(damage))
    expect(q.pending).toEqual([])
    expect(q.seq).toBe(before + 1) // 리마운트 보장
    expect(replaceFx(q, []).current).toBeNull() // 빈 교체 = clear
  })

  it('clear는 재생·대기 전부 버리되 seq는 보존한다 (다음 재생 key 충돌 방지)', () => {
    const q = enqueueFx(EMPTY_FX_QUEUE, [item(dice), item(verdict)])
    const cleared = clearFx(q)
    expect(cleared.current).toBeNull()
    expect(cleared.pending).toEqual([])
    expect(cleared.seq).toBe(q.seq)
    expect(q.current).toEqual(item(dice)) // 원본 불변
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
      { type: 'boss-intro', monsterName: '두목', line: '겁도 없이 여기까지?' },
    ]
    for (const event of events) {
      expect(fxDuration(event, false), event.type).toBeGreaterThan(0)
      expect(fxDuration(event, true), event.type).toBeGreaterThan(0)
      expect(fxDuration(event, true), event.type).toBeLessThanOrEqual(fxDuration(event, false))
    }
  })
})

describe('pendingHpAdjust — 미터 표시 보정 (연출 동기화)', () => {
  it('대기 피해는 +, 대기 회복은 − 로 역적용된다 (플레이어)', () => {
    const adjust = pendingHpAdjust([
      { type: 'damage', amount: 7 },
      { type: 'heal', amount: 3 },
      dice, // HP와 무관한 이벤트는 무시
    ])
    expect(adjust).toEqual({ player: 4, monster: 0 })
  })

  it('몬스터는 피격·처치를 역적용한다 — 처치는 실제 감소량(hpLoss) 우선 (오버킬 역상승 방지)', () => {
    const adjust = pendingHpAdjust([
      { type: 'monster-hit', amount: 5 },
      { type: 'monster-defeat', monsterName: '고블린', amount: 12, hpLoss: 2 }, // 오버킬 막타
      { type: 'monster-defeat', monsterName: '고블린' }, // amount 없는 처치는 0
    ])
    expect(adjust).toEqual({ player: 0, monster: 7 })
  })

  it('빈 큐면 보정 0 — 표시는 실제값과 재수렴한다 (드리프트 없음)', () => {
    expect(pendingHpAdjust([])).toEqual({ player: 0, monster: 0 })
  })
})

describe('fxQueue — 로그 공개 동기화 (스포일러 방지)', () => {
  it('이벤트의 revealUpTo는 재생이 끝나는 시점(advance)에 적용된다', () => {
    let q = enqueueFx(EMPTY_FX_QUEUE, [item(dice, 7)])
    expect(q.revealedLogId).toBe(-1) // 재생 중에는 아직 비공개
    q = advanceFx(q)
    expect(q.revealedLogId).toBe(7) // 연출 종료 후 공개
  })

  it('공개 마커(event: null)는 재생 없이 즉시 소화된다 — 연출 없는 라인', () => {
    const q = enqueueFx(EMPTY_FX_QUEUE, [{ event: null, revealUpTo: 3 }, { event: null, revealUpTo: 4 }])
    expect(q.current).toBeNull()
    expect(q.revealedLogId).toBe(4)
  })

  it('마커는 앞선 연출이 끝난 뒤에 소화된다 — 연출 없는 라인도 순서를 기다린다', () => {
    let q = enqueueFx(EMPTY_FX_QUEUE, [item(dice, 5), { event: null, revealUpTo: 6 }])
    expect(q.revealedLogId).toBe(-1)
    q = advanceFx(q) // dice 종료 → 5 공개 → 마커 6 즉시 소화
    expect(q.current).toBeNull()
    expect(q.revealedLogId).toBe(6)
  })

  it('revealedLogId는 단조증가한다 (역행 없음)', () => {
    let q = enqueueFx(EMPTY_FX_QUEUE, [{ event: null, revealUpTo: 9 }])
    q = enqueueFx(q, [item(dice, 4)])
    q = advanceFx(q)
    expect(q.revealedLogId).toBe(9)
  })

  it('clear·replace는 버려지는 아이템의 공개 마커를 전부 적용한다 (로그 영구 숨김 방지)', () => {
    const q = enqueueFx(EMPTY_FX_QUEUE, [item(dice, 5), item(verdict, 6), { event: null, revealUpTo: 7 }])
    expect(clearFx(q).revealedLogId).toBe(7)
    expect(replaceFx(q, [item(damage)]).revealedLogId).toBe(7)
  })
})
