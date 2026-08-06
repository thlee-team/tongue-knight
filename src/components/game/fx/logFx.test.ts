// 로그 → FX 매핑 게이트 테스트 — 소비 규약(docs/UI-STORE-GUIDE.md 4절)과
// 연출 확정 스펙(ART.md 연출 절, RULES.md 3·4절)을 대조한다.
// 구조화 데이터(cue·check·amount·target·토큰 태그)만 해석해야 한다 — 텍스트 패턴 매칭 금지

import { describe, expect, it } from 'vitest'
import { L, type LogEntry } from '@/core/log'
import type { Monster } from '@/core/types'
import { collectNewLogFx, fxEventsFromEntry } from './logFx'

const CTX = { bossName: '갱도 밑의 왕' }

const MONSTER: Monster = {
  id: 'm-1',
  stats: { vitality: 20, attack: 12, defense: 3, tongue: 8, luck: 10 },
  hp: 20,
  persona: { name: '골골이', role: '', personality: '', want: '', weakness: '', habit: '', flaw: '', traits: { aggression: 5, caution: 5, whimsy: 5 } },
  drops: [],
}

function entry(overrides: Partial<LogEntry>): LogEntry {
  return { id: 1, channel: 'player', kind: 'event', tokens: [], ...overrides }
}

describe('fxEventsFromEntry — 판정 굴림 (모든 d20에 굴림 연출 — ali 기획)', () => {
  it('설득 판정(negotiation)은 풀 롤 — 유저 결정 굴림 (RULES.md 3절)', () => {
    const dice = L.dice({ kind: 'negotiation', roll: 12, modifier: 2, total: 14, dc: 10, success: true })
    const events = fxEventsFromEntry(entry({ kind: 'check-success', tokens: ['판정 — 말빨 (', dice, ')'] }), CTX)
    expect(events).toEqual([
      { type: 'dice-roll', label: '말빨', roll: 12, modifier: 2, dc: 10, success: true, variant: 'full', roller: 'player' },
    ])
  })

  it('함정 해제 판정(trapDisarm)도 유저 결정 굴림 — 풀 롤. 실패는 발동 연출이 뒤따른다 (UI 폴리싱 ④)', () => {
    const fail = L.dice({ kind: 'trapDisarm', roll: 8, modifier: 1, total: 9, dc: 12, success: false })
    expect(fxEventsFromEntry(entry({ tokens: ['해제 실패 (', fail, ')'] }), CTX)).toEqual([
      { type: 'dice-roll', label: '해제', roll: 8, modifier: 1, dc: 12, success: false, variant: 'full', roller: 'player' },
      { type: 'encounter-start', kind: 'trap' }, // 즉시 피해 발동 (RULES.md 5절) — 떨림+플래시
    ])
    const success = L.dice({ kind: 'trapDisarm', roll: 15, modifier: 1, total: 16, dc: 12, success: true })
    expect(fxEventsFromEntry(entry({ tokens: ['해제 성공 (', success, ')'] }), CTX)).toEqual([
      { type: 'dice-roll', label: '해제', roll: 15, modifier: 1, dc: 12, success: true, variant: 'full', roller: 'player' },
    ])
  })

  it('자동 굴림(공격·회피)은 압축 롤(quick) — 자동 전투 페이스 보호', () => {
    const attack = L.attackRoll({ roll: 13, modifier: -1, total: 12, defense: 3, hit: true })
    const evade = L.dice({ kind: 'trapEvade', roll: 5, modifier: 0, total: 5, dc: 10, success: false })
    expect(fxEventsFromEntry(entry({ tokens: ['플레이어의 공격 (', attack, ')'] }), CTX)).toEqual([
      { type: 'dice-roll', label: '공격', roll: 13, modifier: -1, dc: 4, success: true, variant: 'quick', roller: 'player' },
    ])
    expect(fxEventsFromEntry(entry({ tokens: ['회피 (', evade, ')'] }), CTX)).toEqual([
      { type: 'dice-roll', label: '회피', roll: 5, modifier: 0, dc: 10, success: false, variant: 'quick', roller: 'player' },
    ])
  })

  it('몬스터 토큰이 있는 공격 라인은 상대의 공격 표기 (가이드 4절 — 같은 줄 문맥으로 주체 구분)', () => {
    const attack = L.attackRoll({ roll: 15, modifier: 1, total: 16, defense: 2, hit: true })
    const events = fxEventsFromEntry(
      entry({ tokens: [L.monster(MONSTER), '의 공격 (', attack, ') — ', L.damage(14, 'player')] }),
      CTX,
    )
    expect(events).toEqual([
      { type: 'dice-roll', label: '상대의 공격', roll: 15, modifier: 1, dc: 3, success: true, variant: 'quick', roller: 'monster' },
      { type: 'damage', amount: 14 },
    ])
  })

  it('지각 판정은 함정 신호 — 성공=발견 예고, 실패=발동 떨림. 주사위 생략 (수동 판정 — ali 결정, UI 폴리싱 ④)', () => {
    const found = L.dice({ kind: 'perception', roll: 15, modifier: 0, total: 15, dc: 10, success: true })
    expect(fxEventsFromEntry(entry({ tokens: ['수상한 낌새 (', found, ')'] }), CTX)).toEqual([
      { type: 'trap-alert' }, // 발견 — 발밑 경고, 떨림 없음 (아직 밟지 않았다)
    ])
    const missed = L.dice({ kind: 'perception', roll: 4, modifier: 0, total: 4, dc: 10, success: false })
    expect(fxEventsFromEntry(entry({ tokens: ['수상한 낌새 (', missed, ')'] }), CTX)).toEqual([
      { type: 'encounter-start', kind: 'trap' }, // 못 본 채 발동 — 떨림+플래시
    ])
  })

  it('check 없는 dice 토큰 2개 = 주도권 대결 굴림 — 순서는 플레이어→몬스터, 승자는 값 비교 (RULES.md 4절)', () => {
    const events = fxEventsFromEntry(
      entry({
        tokens: ['전투 개시! ', L.monster(MONSTER), ' — 주도권: 몬스터 (', L.roll(9), ' vs ', L.roll(14), ')'],
      }),
      CTX,
    )
    expect(events).toEqual([
      { type: 'initiative-roll', playerRoll: 9, monsterRoll: 14, first: 'monster', monsterName: '골골이' },
    ])
  })
})

describe('fxEventsFromEntry — 피해·회복·피격', () => {
  it('플레이어 피격 = 비네트, 몬스터 피격 = 스프라이트 피격 연출 (타격감 — ali 기획)', () => {
    expect(fxEventsFromEntry(entry({ tokens: [L.damage(7, 'player')] }), CTX)).toEqual([
      { type: 'damage', amount: 7 },
    ])
    expect(fxEventsFromEntry(entry({ tokens: [L.damage(7, 'monster')] }), CTX)).toEqual([
      { type: 'monster-hit', amount: 7 },
    ])
  })

  it('회복은 실제 회복량(amount)만 — 현재 HP 표시 토큰(amount 없음)은 연출 아님', () => {
    expect(fxEventsFromEntry(entry({ tokens: [L.heal(5)] }), CTX)).toEqual([{ type: 'heal', amount: 5 }])
    expect(fxEventsFromEntry(entry({ tokens: [L.hp(24)] }), CTX)).toEqual([])
  })

  it('한 라인의 굴림→발동→피해 순서는 토큰 순서를 따른다 (재생 순서 보장)', () => {
    const dice = L.dice({ kind: 'trapDisarm', roll: 3, modifier: 0, total: 3, dc: 12, success: false })
    const events = fxEventsFromEntry(entry({ tokens: ['해제 실패 (', dice, ') — ', L.damage(4, 'player')] }), CTX)
    expect(events.map((e) => e.type)).toEqual(['dice-roll', 'encounter-start', 'damage'])
  })
})

describe('fxEventsFromEntry — cue·채널', () => {
  it('verdict cue → 승인/거절 리액션 (ART.md verdict 리액션 2종)', () => {
    expect(fxEventsFromEntry(entry({ cue: { type: 'verdict', verdict: 'approve' }, tokens: ['서술'] }), CTX)).toEqual([
      { type: 'verdict', verdict: 'approve' },
    ])
    expect(fxEventsFromEntry(entry({ cue: { type: 'verdict', verdict: 'reject' }, tokens: ['서술'] }), CTX)).toEqual([
      { type: 'verdict', verdict: 'reject' },
    ])
  })

  it('boss-intro cue → 보스 등장 — 대사는 라인 평문, 이름은 컨텍스트 공급 (라인에 몬스터 토큰 없음)', () => {
    const events = fxEventsFromEntry(
      entry({ kind: 'narration', cue: { type: 'boss-intro' }, tokens: ['어둠 속에서 왕이 몸을 일으킨다.'] }),
      CTX,
    )
    expect(events).toEqual([
      { type: 'boss-intro', monsterName: '갱도 밑의 왕', line: '어둠 속에서 왕이 몸을 일으킨다.' },
    ])
  })

  it('item-gain cue → 같은 줄 item 토큰 표기가 연출 데이터 (스택 ×N 포함 — UI 폴리싱 ⑦)', () => {
    const gold = { id: 'i-gold', name: '골드', type: 'gold' as const, stackable: true, count: 10 }
    const events = fxEventsFromEntry(
      entry({ cue: { type: 'item-gain' }, tokens: ['주웠다: ', L.item(gold), ', ', L.item({ id: 'i-1', name: '은 조각', type: 'normal', stackable: false })] }),
      CTX,
    )
    expect(events).toEqual([{ type: 'item-gain', names: ['골드 ×10', '은 조각'] }])
    // cue 없는 item 토큰(사용·제거 라인)은 획득 연출이 아니다
    expect(
      fxEventsFromEntry(entry({ tokens: [L.item({ id: 'i-1', name: '회복 물약', type: 'potion', stackable: true, effect: 5 }), ' 사용'] }), CTX),
    ).toEqual([])
  })

  it('note-gain cue → 같은 줄 clue 토큰 표기(단서 서술)가 연출 데이터 (아이템 획득과 동형)', () => {
    const events = fxEventsFromEntry(
      entry({ cue: { type: 'note-gain' }, tokens: ['단서 획득 — ', L.clue('벽에 낙서가 새겨져 있다.', 'clue-crack-1')] }),
      CTX,
    )
    expect(events).toEqual([{ type: 'note-gain', texts: ['벽에 낙서가 새겨져 있다.'] }])
    // cue 없는 clue 토큰(노트 열람 등 표시 라인)은 획득 연출이 아니다
    expect(fxEventsFromEntry(entry({ tokens: [L.clue('이미 얻은 단서')] }), CTX)).toEqual([])
  })

  it('teleport cue → 위치 전환 — 원인 판정 로그 순서에서 재생 (Codex 리뷰 PR #45 선공개 방지)', () => {
    const events = fxEventsFromEntry(
      entry({ cue: { type: 'teleport' }, tokens: ['시야가 뒤틀리더니, 발밑이 낯선 땅이다.'] }),
      CTX,
    )
    expect(events).toEqual([{ type: 'move-transition' }])
  })

  it('dev 채널은 연출 계기가 아니다 (채널 게이트)', () => {
    const events = fxEventsFromEntry(
      entry({ channel: 'dev', cue: { type: 'verdict', verdict: 'approve' }, tokens: [L.damage(9, 'player')] }),
      CTX,
    )
    expect(events).toEqual([])
  })
})

describe('collectNewLogFx — 소비 포인터', () => {
  it('id ≤ afterId 백로그는 재생하지 않는다 (가이드 4절 — fxCutoffId 기준)', () => {
    const log: LogEntry[] = [
      entry({ id: 3, tokens: [L.damage(2, 'player')] }),
      entry({ id: 4, tokens: [L.heal(3)] }),
      entry({ id: 5, tokens: [L.damage(6, 'player')] }),
    ]
    expect(collectNewLogFx(log, 4, CTX)).toEqual([{ type: 'damage', amount: 6 }])
    expect(collectNewLogFx(log, 5, CTX)).toEqual([])
    expect(collectNewLogFx(log, -1, CTX)).toHaveLength(3)
  })
})
