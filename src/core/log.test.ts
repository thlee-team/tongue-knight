import { describe, expect, it } from 'vitest'
import { josa, L, plainText, recentPlayerText, type LogEntry } from './log'
import type { Monster } from './types'

function entry(overrides: Partial<LogEntry>): LogEntry {
  return { id: 0, channel: 'player', kind: 'event', tokens: [], ...overrides }
}

describe('로그 포맷팅 모델 (태그드 세그먼트)', () => {
  it('L.monster: 페르소나 이름을 쓰고, 없으면 폴백 — ref는 몬스터 id', () => {
    const named: Monster = {
      id: 'm-1',
      stats: { vitality: 10, attack: 8, defense: 1, tongue: 8, luck: 8 },
      hp: 10,
      persona: { name: '골골이', role: '광산 잡몹', personality: '겁쟁이', want: '조용한 굴', weakness: '큰 소리', habit: '골골거림', flaw: '허풍', traits: { aggression: 3, caution: 6, whimsy: 4 } },
      drops: [],
    }
    expect(L.monster(named)).toEqual({ text: '골골이', tag: 'monster', ref: 'm-1' })
    expect(L.monster({ ...named, persona: null })).toEqual({ text: '몬스터', tag: 'monster', ref: 'm-1' })
  })

  it('L.dice: 굴림·보너스·DC를 공격 굴림과 같은 문법으로 나열한다 (khai 2026-08-07)', () => {
    // 판정 종류를 알면 **어느 능력치의 보너스인지**를 박는다 — 판정마다 스탯이 다른데
    // (RULES.md 2절: 교섭·해제는 말빨, 회피는 운) 로그엔 그게 안 적혀 있었다
    expect(L.dice({ kind: 'negotiation', roll: 12, modifier: 2, total: 14, dc: 10 }).text).toBe(
      '주사위 12, 말빨 보너스 +2, DC 10',
    )
    expect(L.dice({ kind: 'trapDisarm', roll: 12, modifier: -1, total: 11, dc: 10 }).text).toBe(
      '주사위 12, 말빨 보너스 -1, DC 10',
    )
    expect(L.dice({ kind: 'trapEvade', roll: 3, modifier: 0, total: 3, dc: 15 }).text).toBe(
      '주사위 3, 운 보너스 +0, DC 15',
    )
    // kind를 모르는 입력은 스탯 없이 — 없는 능력치를 지어내지 않는다
    expect(L.dice({ roll: 12, modifier: 2, total: 14, dc: 10 }).text).toBe('주사위 12, 보너스 +2, DC 10')
    // 공격 굴림과 같은 문법이어야 한다 — 항 이름만 다르고(방어력↔DC) 뼈대는 하나
    const check = L.dice({ kind: 'negotiation', roll: 9, modifier: 0, total: 9, dc: 12 }).text
    const attack = L.attackRoll({ roll: 9, modifier: 0, total: 9, defense: 12, hit: false }).text
    expect(check.replace('말빨 보너스', '공격력 보너스').replace('DC 12', '방어력 12')).toBe(attack)
  })

  it('연출용 구조화 데이터 동봉 — dice.check, damage/heal.amount (ali-0804c ①)', () => {
    const dice = L.dice({ kind: 'negotiation', roll: 12, modifier: 2, total: 14, dc: 10, success: true })
    expect(dice.check).toEqual({ kind: 'negotiation', roll: 12, modifier: 2, total: 14, dc: 10, success: true })
    // success 미제공 시 total vs dc로 유도 (주도권 굴림 등 CheckResult가 아닌 입력 방어)
    expect(L.dice({ roll: 3, modifier: 0, total: 3, dc: 10 }).check!.success).toBe(false)
    // 피해는 대상 필수 — 대상 없는 amount는 소비자(비네트=플레이어 피해)가 오해석한다
    expect(L.damage(7, 'player')).toMatchObject({ amount: 7, target: 'player' })
    expect(L.damage(7, 'monster').target).toBe('monster')
    // 전투 공격 굴림 — dc는 명중 최소치(방어력+1), success는 명중 (d20 굴림은 check 필수)
    expect(L.attackRoll({ roll: 12, modifier: 3, total: 15, defense: 2, hit: true })).toMatchObject({
      text: '주사위 12, 공격력 보너스 +3, 방어력 2',
      tag: 'dice',
      check: { kind: 'attack', roll: 12, modifier: 3, total: 15, dc: 3, success: true },
    })
    // 표기는 피해를 만든 세 항을 그대로 나열한다 (khai 2026-08-07) — 이전 형태 `12+3=15`는
    // 보너스가 늘 0이라 항등식이었고, 정작 피해를 가른 피격자 방어력이 안 보였다.
    // 보너스 0·음수도 부호를 달아 자리를 지킨다 (능력치 상승 아이템이 붙으면 값이 변한다)
    expect(L.attackRoll({ roll: 7, modifier: 0, total: 7, defense: 6, hit: true }).text).toBe(
      '주사위 7, 공격력 보너스 +0, 방어력 6',
    )
    expect(L.attackRoll({ roll: 7, modifier: -2, total: 5, defense: 6, hit: false }).text).toBe(
      '주사위 7, 공격력 보너스 -2, 방어력 6',
    )
    // 경계값: 공격치 == 방어력은 회피 — success === (total >= dc) 관례가 유지되어야 한다
    const boundary = L.attackRoll({ roll: 2, modifier: 0, total: 2, defense: 2, hit: false }).check!
    expect(boundary.success).toBe(false)
    expect(boundary.total >= boundary.dc).toBe(false) // dc = 방어력+1 = 3 > total 2
    // heal은 실제 회복량만 amount로 — 현재 HP 표시(L.hp)는 연출 데이터가 아니다 (절대 HP 오방출 방지)
    expect(L.heal(3).amount).toBe(3)
    expect(L.hp(24).amount).toBeUndefined()
  })

  it('plainText: 평문·태그 토큰을 순서대로 합친다', () => {
    const e = entry({
      tokens: [{ text: '골골이', tag: 'monster', ref: 'm-1' }, '에게 ', { text: '피해 7', tag: 'damage', target: 'monster' }, '을 입혔다.'],
    })
    expect(plainText(e)).toBe('골골이에게 피해 7을 입혔다.')
  })

  it('recentPlayerText: dev 채널을 제외하고 최근 player 항목만 평문으로 — GM 컨텍스트 격리', () => {
    const log: LogEntry[] = [
      entry({ id: 0, channel: 'dev', tokens: ['[init] 보스 생성'] }),
      entry({ id: 1, tokens: ['첫 줄'] }),
      entry({ id: 2, channel: 'dev', tokens: ['[init] 단서 배치'] }),
      entry({ id: 3, tokens: ['둘째 줄'] }),
      entry({ id: 4, tokens: ['셋째 줄'] }),
    ]
    expect(recentPlayerText(log, 2)).toEqual(['둘째 줄', '셋째 줄'])
    expect(recentPlayerText(log, 10)).toEqual(['첫 줄', '둘째 줄', '셋째 줄'])
    expect(recentPlayerText(log, 10).some((line) => line.includes('[init]'))).toBe(false)
  })

  it('josa: 받침 유무로 조사 선택 — 한글 음절이 아니면 병기 폴백 (몬스터 이름 뒤 조사)', () => {
    expect(josa('반장', '이', '가')).toBe('이') // 받침 있음
    expect(josa('뽈뽈이', '이', '가')).toBe('가') // 받침 없음 — "뽈뽈이이(가)" 방지 (ali 발견)
    expect(josa('골골이', '을', '를')).toBe('를')
    expect(josa('몬스터', '이', '가')).toBe('가') // 페르소나 없는 폴백 이름
    expect(josa('슬라임', '은', '는')).toBe('은')
    expect(josa('Goblin', '이', '가')).toBe('이(가)') // 라틴 문자 — 판정 불가 병기
    expect(josa('', '이', '가')).toBe('이(가)') // 빈 문자열 방어
  })
})
