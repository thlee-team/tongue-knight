// 정산 공백 게이트 (decisions/0021).
//
// 실플레이에서 나온 응답 하나가 검증을 그대로 통과했다 (khai 2026-08-06):
// "골드를 줄 테니 길을 비켜줄래?"가 승인(DC 14)됐는데 성공 갈래는 "두치가 슬쩍 골드를
// 챙긴다"면서 effects가 없고, 실패 갈래 서술은 "placeholder"였다. 굴림 결과 통보 턴이
// 없으므로(decisions/0013) 이 판정은 성공해도 골드가 줄지 않고 세계도 그대로다 —
// 판정 한 번이 통째로 증발한다.
//
// 그 응답을 원본 그대로 넣고, 이제는 반려되는지 잠근다.

import { describe, expect, it } from 'vitest'
import { normalizeAdjudication } from './schemas'
import { outcomesDeclared, stakesSettled } from './validators'

// 검증기가 받는 값의 최소 형태 — RichAdjudication은 패키지 내부 타입이라 여기서 재현한다
type RichAdjudication = Parameters<ReturnType<typeof outcomesDeclared>['check']>[0]

const ctx = (aux?: Record<string, unknown>) => ({ sessionId: 's', turnId: 't20', aux })

// 검증기는 항상 normalize를 거친 값을 본다 (llmGmClient·live 스크립트 모두 transform에서
// 호출한다) — effects JSON 문자열이 객체로 파싱된 뒤가 실제 입력이다
const norm = (v: unknown): RichAdjudication => normalizeAdjudication(v) as RichAdjudication

// 실플레이 원본 (turnId t20, combat-persuasion — "어이어이 골드를 줄테니 길을 좀 비켜줄래?")
const REAL: RichAdjudication = {
  verdict: 'approve',
  narration: '골드 몇 닢을 짤랑거려 보인다.\n두치의 눈이 살짝 흔들린다.\n수정 조각을 씹는 소리가 멎는다.',
  diceRoll: { required: true, stat: 'tongue', dc: 14 },
  outcomes: {
    success: { narration: '두치가 슬쩍 골드를 챙긴다.' },
    failure: { narration: 'placeholder' },
  },
} as RichAdjudication

const INVENTORY = [
  { name: '골드', count: 13 },
  { name: '이벤트 보상(mock)', count: 1 },
  { name: '회복 물약', count: 1 },
]

describe('outcomesDeclared — 자리표시 갈래 서술', () => {
  it('실플레이 응답의 failure "placeholder"를 반려한다', () => {
    const v = outcomesDeclared().check(REAL, ctx())
    const codes = v.map((x) => x.code)
    expect(codes).toContain('ROLE_OUTCOME_PLACEHOLDER')
    expect(v.find((x) => x.code === 'ROLE_OUTCOME_PLACEHOLDER')?.field).toBe('outcomes.failure')
  })

  it('자리표시 상용구 여러 형태를 잡는다', () => {
    for (const dummy of ['placeholder', 'TODO', 'tbd', '...', '미정', 'N/A', '.']) {
      const value = {
        verdict: 'approve',
        narration: '상대가 눈을 가늘게 뜬다.',
        outcomes: { success: { narration: '길이 열린다.' }, failure: { narration: dummy } },
      } as RichAdjudication
      const codes = outcomesDeclared().check(value, ctx()).map((x) => x.code)
      expect(codes, `"${dummy}"는 자리표시로 잡혀야 한다`).toContain('ROLE_OUTCOME_PLACEHOLDER')
    }
  })

  it('갈래 서술이 판정 서술과 같으면 반려한다 — 결과를 쓰지 않고 복사한 것', () => {
    const same = '상대가 눈을 가늘게 뜬다.'
    const value = {
      verdict: 'approve',
      narration: same,
      outcomes: { success: { narration: same }, failure: { narration: '상대가 등을 돌린다.' } },
    } as RichAdjudication
    const v = outcomesDeclared().check(value, ctx())
    expect(v.map((x) => x.code)).toContain('ROLE_OUTCOME_PLACEHOLDER')
    expect(v[0].field).toBe('outcomes.success')
  })

  it('제대로 쓴 갈래는 통과한다', () => {
    const value = {
      verdict: 'approve',
      narration: '상대가 눈을 가늘게 뜬다.',
      outcomes: { success: { narration: '길이 열린다.' }, failure: { narration: '상대가 등을 돌린다.' } },
    } as RichAdjudication
    expect(outcomesDeclared().check(value, ctx())).toEqual([])
  })
})

describe('stakesSettled — 내건 대가의 행방', () => {
  it('실플레이 응답의 골드 미정산을 반려한다', () => {
    const v = stakesSettled().check(norm(REAL), ctx({ inventory: INVENTORY }))
    expect(v).toHaveLength(1)
    expect(v[0].code).toBe('ROLE_STAKES_UNSETTLED')
    expect(v[0].field).toBe('outcomes.success.effects')
    expect(v[0].detail).toContain('골드')
  })

  it('같은 갈래에 items 정산이 있으면 통과한다 (remove — 내주는 쪽)', () => {
    const value = {
      ...REAL,
      outcomes: {
        success: {
          narration: '두치가 슬쩍 골드를 챙긴다.',
          effects: [JSON.stringify({ type: 'items', remove: [{ name: '골드', count: 5 }] })],
        },
        failure: { narration: '두치가 코웃음을 친다.' },
      },
    } as RichAdjudication
    expect(stakesSettled().check(norm(value), ctx({ inventory: INVENTORY }))).toEqual([])
  })

  it('받는 쪽(add)도 정산으로 인정한다', () => {
    const value = {
      verdict: 'approve',
      narration: '두치가 주머니를 뒤적인다.',
      outcomes: {
        success: {
          narration: '두치가 골드를 쥐여 준다.',
          effects: [JSON.stringify({ type: 'items', add: [{ name: '골드', count: 3 }] })],
        },
        failure: { narration: '두치가 주머니를 닫는다.' },
      },
    } as RichAdjudication
    expect(stakesSettled().check(norm(value), ctx({ inventory: INVENTORY }))).toEqual([])
  })

  // items가 아닌 채널로는 정산이 되지 않는다 (Codex 리뷰 P1 PR #47) — flags·note에
  // 이름만 스쳐도 통과하면, 소지금은 그대로인데 검증만 지나가는 무상 거래가 남는다
  it('flags에 이름이 들어갔을 뿐이면 통과시키지 않는다', () => {
    const value = {
      ...REAL,
      outcomes: {
        success: {
          narration: '두치가 슬쩍 골드를 챙긴다.',
          effects: [JSON.stringify({ type: 'flags', set: { '골드-거래성립': true } })],
        },
        failure: { narration: '두치가 코웃음을 친다.' },
      },
    } as RichAdjudication
    const v = stakesSettled().check(norm(value), ctx({ inventory: INVENTORY }))
    expect(v.map((x) => x.code)).toContain('ROLE_STAKES_UNSETTLED')
  })

  it('note에 이름이 들어갔을 뿐이면 통과시키지 않는다', () => {
    const value = {
      ...REAL,
      outcomes: {
        success: {
          narration: '두치가 슬쩍 골드를 챙긴다.',
          effects: [JSON.stringify({ type: 'note', text: '두치에게 골드를 건넸다.' })],
        },
        failure: { narration: '두치가 코웃음을 친다.' },
      },
    } as RichAdjudication
    const v = stakesSettled().check(norm(value), ctx({ inventory: INVENTORY }))
    expect(v.map((x) => x.code)).toContain('ROLE_STAKES_UNSETTLED')
  })

  it('소지하지 않은 물건 이름은 대조하지 않는다 — 조달·창작을 막지 않는다', () => {
    const value = {
      verdict: 'approve',
      narration: '벽의 틈을 살핀다.',
      outcomes: {
        success: { narration: '녹슨 곡괭이를 주워 든다.' },
        failure: { narration: '먼지만 손에 묻는다.' },
      },
    } as RichAdjudication
    expect(stakesSettled().check(norm(value), ctx({ inventory: INVENTORY }))).toEqual([])
  })

  it('거절 판정은 검사하지 않는다 — outcomes 자체가 없다', () => {
    const value = { verdict: 'reject', narration: '골드로는 될 일이 아니다.' } as RichAdjudication
    expect(stakesSettled().check(norm(value), ctx({ inventory: INVENTORY }))).toEqual([])
  })

  it('정산 없는 판정 일반을 반려하지는 않는다 — 정보만 얻는 시도가 정상 경로다', () => {
    const value = {
      verdict: 'approve',
      narration: '갱도 벽의 흔적을 살핀다.',
      outcomes: {
        success: { narration: '긁힌 자국의 방향을 읽는다.' },
        failure: { narration: '먼지에 가려 읽히지 않는다.' },
      },
    } as RichAdjudication
    expect(stakesSettled().check(norm(value), ctx({ inventory: INVENTORY }))).toEqual([])
  })
})
