// 발화 재생기 게이트 테스트 — docs/DISPLAY-SPEC 확정 사양의 절 번호를 인용한다.
// 대표 시퀀스(8절): 이동→인카운터 / 전투 한 턴 / 함정 / 자유행동 승인→굴림.

import { describe, expect, it } from 'vitest'
import { L, type LogEntry } from '@/core/log'
import {
  advanceNext,
  armInstant,
  pendingItemGainIds,
  emptyPlayer,
  feed,
  feedSynthetic,
  firingDone,
  isAttachmentLine,
  isIdle,
  preludeDone,
  resetPlayer,
  statAdjustOfEntries,
  typingDone,
  unfiredEntries,
  type UtterancePlayerState,
} from './utterancePlayer'

let nextId = 1
const entry = (overrides: Partial<LogEntry>): LogEntry => ({
  id: nextId++,
  channel: 'player',
  kind: 'narration',
  tokens: ['서술'],
  ...overrides,
})

const monster = { id: 'm1', persona: { name: '뽈뽈이' } } as Parameters<typeof L.monster>[0]

// 현행 스토어 방출 형태의 대표 라인들 (gameStore 방출부와 동형 — 구조만 재현)
const introLine = () => entry({ kind: 'narration', tokens: ['컴컴한 광도 안쪽에서 무언가 움직인다.'] })
const combatStartLine = () =>
  entry({
    kind: 'event',
    tokens: ['전투 개시! ', L.monster(monster), ' — 주도권: 플레이어 (', L.roll(14), ' vs ', L.roll(9), ')'],
  })
const devLine = () => entry({ channel: 'dev', kind: 'event', tokens: ['몬스터 성격 수치 — …'] })
const attackLine = () =>
  entry({
    kind: 'check-success',
    tokens: [
      '플레이어의 공격 (',
      L.attackRoll({ roll: 15, modifier: 3, total: 18, defense: 12, hit: true }),
      ') — ',
      L.damage(4, 'monster'),
    ],
  })
const negotiationCheckLine = (success = true) =>
  entry({
    kind: success ? 'check-success' : 'check-fail',
    tokens: ['판정 — 말빨 (', L.dice({ kind: 'negotiation', roll: 14, modifier: 2, total: 16, dc: 12, success }), ')'],
  })
const hpLossLine = () => entry({ kind: 'event', tokens: [L.damage(3, 'player'), ' — ', L.hp(9)] })
const itemUseLine = () => entry({ kind: 'event', tokens: ['회복 물약 사용 — ', L.heal(5), ' (', L.hp(14), ')'] })
const trapFoundLine = () =>
  entry({ kind: 'check-success', cue: { type: 'trap-found' }, tokens: ['발밑에서 수상한 낌새를 알아챘다. 해제를 시도할까?'] })
const trapOutcomeLine = () =>
  entry({
    kind: 'check-fail',
    tokens: ['함정! 해제 실패 (', L.dice({ kind: 'trapDisarm', roll: 4, modifier: 1, total: 5, dc: 12, success: false }), ') — ', L.damage(5, 'player')],
  })
const inputLine = () => entry({ kind: 'input', tokens: ['> 문을 살펴본다'] })
const approveLine = () =>
  entry({ kind: 'narration', cue: { type: 'verdict', verdict: 'approve' }, tokens: ['좋다, 해보아라.'] })

/** 현재 발화를 사이클 끝(전달 완료)까지 진행 — ▼ 인풋 포함 */
const runCycle = (state: UtterancePlayerState): UtterancePlayerState => {
  if (state.phase === 'prelude') state = preludeDone(state)
  if (state.phase === 'typing') state = typingDone(state)
  if (state.phase === 'awaiting-next') state = advanceNext(state)
  if (state.phase === 'firing') state = firingDone(state)
  return state
}

describe('수치 라인 부착 분류 (DISPLAY-SPEC 1a절 소속 목록)', () => {
  it('자유행동 판정식 라인은 부착이다', () => {
    expect(isAttachmentLine(negotiationCheckLine(true))).toBe(true)
    expect(isAttachmentLine(negotiationCheckLine(false))).toBe(true)
  })
  it('HP 변동·아이템 사용 수치 라인은 부착이다', () => {
    expect(isAttachmentLine(hpLossLine())).toBe(true)
    expect(isAttachmentLine(itemUseLine())).toBe(true)
  })
  it('전투 공격·함정 정산 라인은 서술+수치 융합형 — 자체 발화다', () => {
    expect(isAttachmentLine(attackLine())).toBe(false)
    expect(isAttachmentLine(trapOutcomeLine())).toBe(false)
  })
  it('전투 개시 라인(주도권 dice 토큰)은 부착이 아니다', () => {
    expect(isAttachmentLine(combatStartLine())).toBe(false)
  })
  // 신설 cue가 event 라인에 붙으면서 "cue 없음 = 수치 라인" 판정이 뒤집혔다
  // (DISPLAY-SPEC 5절 — 부착 판정은 cue 목록 기반이어야 한다)
  it('cue가 붙은 줄은 사건 통지다 — 수치 토큰이 있어도 자체 발화', () => {
    const defeatWithDamage = entry({
      kind: 'event',
      cue: { type: 'defeat', monsterId: 'm1', hpLoss: 4 },
      tokens: [L.monster(monster), ' — ', L.damage(4, 'monster')],
    })
    expect(isAttachmentLine(defeatWithDamage)).toBe(false)
    // 아이템 획득도 같다 — 획득 연출이 붙는 줄이 직전 서술에 삼켜지면 안 된다
    expect(isAttachmentLine(entry({ kind: 'event', cue: { type: 'item-gain' }, tokens: ['획득: ', L.item({ id: 'i', name: '은 조각', type: 'normal', stackable: false })] }))).toBe(false)
  })
})

describe('발화 사이클 (1절 — 타이핑→대기→발사→전달)', () => {
  it('이동→인카운터: 인트로와 전투 개시가 각각 사이클을 돌고 dev 라인은 순서대로 통과한다', () => {
    const intro = introLine()
    const start = combatStartLine()
    const dev = devLine()
    let s = feed(emptyPlayer(0), [intro, start, dev])

    expect(s.current?.head).toBe(intro)
    expect(s.phase).toBe('typing')
    s = typingDone(s)
    expect(s.phase).toBe('awaiting-next')
    expect(s.deliveredUpTo).toBe(0) // ▼ 전에는 기록 미공개 (④ 이전)
    s = advanceNext(s)
    expect(s.phase).toBe('firing')
    s = firingDone(s)
    expect(s.deliveredUpTo).toBe(intro.id) // 전달 완료 — 기록 공개

    expect(s.current?.head).toBe(start)
    s = runCycle(s)
    // dev 라인은 자기 차례에 사이클 없이 통과 — 전달 포인터가 앞선 라인을 건너뛰지 않는다
    expect(s.deliveredUpTo).toBe(dev.id)
    expect(isIdle(s)).toBe(true)
  })

  it('전투 한 턴: 공격 라인(판정 결과)은 굴림 연출이 낭독보다 먼저 온다 (dice prelude)', () => {
    const attack = attackLine()
    let s = feed(emptyPlayer(0), [attack])
    expect(s.current?.head).toBe(attack)
    expect(s.current?.attachments).toEqual([])
    // 판정 결과 라인 — 선반영 방지: 연출(prelude) → 낭독 → ▼ (ali 확정 2026-08-07)
    expect(s.phase).toBe('prelude')
    s = preludeDone(s)
    s = typingDone(s)
    expect(s.phase).toBe('awaiting-next')
    expect(isIdle(s)).toBe(false) // 대기 중 행동 불가 (1절 — 대기열이 비어야 행동)
    s = firingDone(advanceNext(s))
    expect(isIdle(s)).toBe(true)
  })

  it('함정: trap-found 라인이 자체 발화로 사이클을 돈다 (5절 신호 유지)', () => {
    const trap = trapFoundLine()
    let s = feed(emptyPlayer(0), [trap])
    expect(s.current?.head).toBe(trap)
    s = runCycle(s)
    expect(s.deliveredUpTo).toBe(trap.id)
  })

  it('자유행동 승인→굴림: 에코 즉시 통과·승인은 ▼ 없이 전달·굴림 배치는 판정식 선두 폴백', () => {
    const echo = inputLine()
    const approve = approveLine()
    let s = feed(emptyPlayer(0), [echo, approve])
    // 입력 에코 — 사이클 없이 즉시 전달 (0절 확정 예외)
    expect(s.deliveredUpTo).toBe(echo.id)
    // 승인 서술 — 낭독하지 않는다 (ali 확정 2026-08-07: 성공 시 기대 전개라 판정 대기
    // 카드가 표시 전담). 스탬프(prelude)만 재생하고 즉시 전달 — 카드에 바통을 넘긴다
    expect(s.phase).toBe('prelude')
    s = preludeDone(s)
    expect(s.deliveredUpTo).toBe(approve.id)
    expect(isIdle(s)).toBe(true)

    // 굴림 확정 배치 — 판정식 라인이 선두(서술 없음): 발사 전용 사이클 폴백 (1a절)
    const check = negotiationCheckLine(true)
    const result = entry({ kind: 'narration', tokens: ['빗장이 순순히 밀려났다.'] })
    const hp = hpLossLine()
    const resolve = entry({ kind: 'check-success', tokens: ['설득이 통했다 — 인카운터 해소.'] })
    s = feed(s, [check, result, hp, resolve])
    expect(s.current).toEqual({ head: null, attachments: [check], instant: false })
    expect(s.phase).toBe('firing')
    s = firingDone(s)
    // 결과 서술 head + HP 수치 부착 — 한 묶음, ▼ 후 발사 (1a절 확정)
    expect(s.current?.head).toBe(result)
    expect(s.current?.attachments).toEqual([hp])
    s = runCycle(s)
    expect(s.deliveredUpTo).toBe(hp.id)
    expect(s.current?.head).toBe(resolve)
  })
})

describe('보조 규칙', () => {
  it('재방문 무장은 다음 head 1회에만 즉시 표시를 적용한다 (3절)', () => {
    let s = armInstant(emptyPlayer(0), true)
    s = feed(s, [introLine(), combatStartLine()])
    expect(s.current?.instant).toBe(true)
    s = runCycle(s)
    expect(s.current?.instant).toBe(false)
  })

  it('합성 발화(빈 노드 앰비언트)는 전달 포인터를 움직이지 않는다', () => {
    let s = feedSynthetic(emptyPlayer(7), '축축한 냉기가 벽을 타고 흐른다.', 1)
    expect(s.phase).toBe('typing')
    s = runCycle(s)
    expect(s.deliveredUpTo).toBe(7)
    expect(isIdle(s)).toBe(true)
  })

  it('공급은 멱등이다 — 같은 배치·같은 합성 토큰의 이중 공급은 중복 발화를 만들지 않는다', () => {
    const intro = introLine()
    let s = feed(emptyPlayer(0), [intro])
    s = feed(s, [intro]) // StrictMode 이중 렌더 재적용
    s = runCycle(s)
    expect(isIdle(s)).toBe(true) // 두 번째 공급이 있었으면 같은 발화가 한 번 더 남는다

    let p = feedSynthetic(emptyPlayer(0), '앰비언트', 1)
    p = feedSynthetic(p, '앰비언트', 1) // 같은 토큰 재공급 — 무시
    p = runCycle(p)
    expect(isIdle(p)).toBe(true)
  })

  it('공급 시점 통과 지정 — 엔딩 국면의 에필로그 서술은 낭독 없이 즉시 전달된다 (6절)', () => {
    const blow = attackLine()
    const marker = entry({ kind: 'event', tokens: ['— 클리어! —'] })
    const epilogue = entry({ kind: 'narration', tokens: ['모든 것이 끝났다. 광산은 고요하다.'] })
    let s = feed(emptyPlayer(0), [blow, marker, epilogue], (e) => e.kind === 'narration')
    // 막타·마커 라인은 정상 사이클, 에필로그(서술)만 통과 지정
    expect(s.current?.head).toBe(blow)
    s = runCycle(s)
    expect(s.current?.head).toBe(marker)
    s = runCycle(s)
    // 마커 전달 후 에필로그는 사이클 없이 즉시 전달 — 유휴 도달 (엔딩 화면 전환 가능)
    expect(isIdle(s)).toBe(true)
    expect(s.deliveredUpTo).toBe(epilogue.id)
  })

  it('firingDone/preludeDone의 묶음 가드 — 다른 묶음에 대한 이중 호출은 무시된다', () => {
    const a = attackLine()
    const b = trapFoundLine()
    let s = feed(emptyPlayer(0), [a, b])
    const cycleA = s.cycleSeq
    s = advanceNext(typingDone(preludeDone(s, cycleA)))
    s = firingDone(s, cycleA) // 정상 종료 → b 승격 (typing)
    expect(s.current?.head).toBe(b)
    const afterA = s
    // 이중 호출 재적용 — b는 firing이 아니므로 무해, firing이어도 cycle 가드가 막는다
    expect(firingDone(afterA, cycleA)).toBe(afterA)
    expect(preludeDone(afterA, cycleA)).toBe(afterA) // b는 prelude 없음 (일반 서술)
    s = advanceNext(typingDone(s))
    expect(firingDone(s, cycleA)).toBe(s) // 묵은 cycle로는 b의 발사를 끝낼 수 없다
    s = firingDone(s, s.cycleSeq)
    expect(isIdle(s)).toBe(true)
  })

  it('획득 연출 미발사 아이템 id — 인벤토리 선반영 방지 근거 (item-gain 라인의 item ref)', () => {
    const gain = entry({
      kind: 'event',
      cue: { type: 'item-gain' },
      tokens: ['획득: ', { text: '회복 물약', tag: 'item' as const, ref: 'i-potion' }],
    })
    let s = feed(emptyPlayer(0), [gain])
    expect(pendingItemGainIds(unfiredEntries(s))).toEqual(['i-potion'])
    // 발사(획득 연출) 시작부터는 표시 측이 이어받는다 — 목록에서 빠진다
    s = advanceNext(typingDone(s))
    expect(pendingItemGainIds(unfiredEntries(s))).toEqual([])
  })

  it('리셋은 전달 포인터를 경계 이하로 되돌리지 않는다 (fxCutoffId 규약)', () => {
    let s = feed(emptyPlayer(0), [introLine()])
    s = runCycle(s)
    const delivered = s.deliveredUpTo
    expect(resetPlayer(s, delivered - 1).deliveredUpTo).toBe(delivered)
    expect(resetPlayer(s, delivered + 10).deliveredUpTo).toBe(delivered + 10)
  })

  it('미발사 라인의 HP 역보정 — firing 중 묶음은 제외한다 (4절 미터 동기화)', () => {
    const result = entry({ kind: 'narration', tokens: ['화염이 발끝을 스쳤다.'] })
    const hp = hpLossLine() // 플레이어 피해 3 — result에 부착
    const attack = attackLine() // 몬스터 피해 4 — 다음 발화로 대기
    let s = feed(emptyPlayer(0), [result, hp, attack])
    expect(s.current?.attachments).toEqual([hp])
    // typing 중 — 현재 묶음(서술+HP)과 대기열(공격) 모두 미발사
    expect(statAdjustOfEntries(unfiredEntries(s))).toEqual({ player: 3, monster: 4 })
    s = advanceNext(typingDone(s))
    // firing 중 — 현재 묶음은 연출 재생 측이 이어받는다 (이중 계산 방지)
    expect(statAdjustOfEntries(unfiredEntries(s))).toEqual({ player: 0, monster: 4 })
  })

  it('능력치 상승(statGain) 라인은 HP 역보정 대상이 아니다 — heal 태그지만 HP가 아니다 (ali 리포트 2026-08-07 실플레이 2R)', () => {
    const statLine = entry({ kind: 'event', tokens: ['말빨의 비약 사용 — ', L.statGain('tongue', 2), ' (영구)'] })
    expect(statAdjustOfEntries([statLine])).toEqual({ player: 0, monster: 0 })
    // 진짜 회복은 그대로 역보정된다 (게이트 대조)
    expect(statAdjustOfEntries([entry({ kind: 'event', tokens: [L.heal(2)] })])).toEqual({ player: -2, monster: 0 })
  })
})
