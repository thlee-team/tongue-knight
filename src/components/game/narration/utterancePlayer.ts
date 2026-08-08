// 발화 재생기 — 표시 계층의 단일 상태 기계 (docs/DISPLAY-SPEC 확정 사양 8절).
// 로그 스트림을 "GM 발화" 단위로 소비한다: 발화 사이클은 타이핑 → 진행 대기(▼) →
// 발사(인풋이 수치 라인·연출을 발사) → 전달 완료(모험 기록 공개) — 1절.
// 순수 로직만 둔다 (React 의존 금지) — 타이머·연출 재생은 useUtterancePlayer가 소유.
//
// 용어: cue = 신호(cue), queue = 대기열 (STATE-ali 용어 합의 — "큐"는 queue 전용)

import type { LogEntry, TaggedToken } from '@/core/log'

/** 발화 묶음 — 서술 head + 딸린 수치 라인 (DISPLAY-SPEC 1a절). head가 null이면
    선행 서술 없이 도착한 수치 라인들(폴백) — 타이핑·대기 없이 발사만 하는 사이클 */
export interface Utterance {
  head: LogEntry | null
  attachments: LogEntry[]
  /** 타이핑 생략(즉시 전체 표시) — 재방문 도착 발화 (3절. ▼ 대기는 동일) */
  instant: boolean
}

/**
 * 사이클 단계 (8절 상태 기계) — current가 null이면 유휴(idle).
 * - prelude: 낭독 전 선행 연출 — verdict 스탬프는 판정 대기 카드가 전담하므로(확정
 *   결정) 서술 타이핑보다 먼저 재생된다 (사이클 순서 "말→대기→연출"의 명시적 예외)
 * - typing: 나레이션 패널 타이핑 (①)
 * - awaiting-next: ▼ 진행 대기 (②)
 * - firing: 인풋이 발사한 수치 라인 표기·연출 재생 (③)
 */
export type UtterancePhase = 'prelude' | 'typing' | 'awaiting-next' | 'firing'

export interface UtterancePlayerState {
  current: Utterance | null
  /** current가 null이면 null */
  phase: UtterancePhase | null
  /** 아직 발화로 승격되지 않은 로그 라인 대기열 */
  queue: LogEntry[]
  /** 전달 완료(④) 포인터 — 모험 기록은 이 id 이하만 공개한다 (기존 revealedLogId 대체) */
  deliveredUpTo: number
  /** 다음 head 1회에 적용할 즉시 표시 무장 — 재방문 이동 시 컨테이너가 켠다 */
  instantArmed: boolean
  /** 발화 승격마다 증가 — 연출 재생 훅이 "이 묶음의 재생을 시작했는가"를 식별하는 키
      (합성 발화는 id가 고정 -1이라 id만으로는 연속 묶음을 구분할 수 없다) */
  cycleSeq: number
  /** 공급받은 로그 id 상한 — feed의 멱등 가드. StrictMode 이중 렌더가 같은 배치를
      두 번 공급해도 중복 발화가 생기지 않는다 (렌더 중 조정은 멱등이어야 한다) */
  fedUpTo: number
  /** 공급받은 합성 발화 토큰 상한 — feedSynthetic의 멱등 가드 (id가 없어 토큰으로 대체) */
  syntheticFedUpTo: number
  /** 공급 시점에 사이클 없이 즉시 전달로 지정된 라인 id — 엔딩 국면의 에필로그 서술 등
      (전용 화면 영역의 텍스트는 GM 발화가 낭독하지 않는다 — DISPLAY-SPEC 6절) */
  passThroughIds: ReadonlySet<number>
}

export function emptyPlayer(deliveredUpTo: number): UtterancePlayerState {
  return {
    current: null,
    phase: null,
    queue: [],
    deliveredUpTo,
    instantArmed: false,
    cycleSeq: 0,
    fedUpTo: deliveredUpTo,
    syntheticFedUpTo: 0,
    passThroughIds: new Set(),
  }
}

/** 합성 발화(빈 노드 도착 앰비언트 등 — 로그에 없는 서술)의 id. 전달 포인터에 반영되지
    않는다 — arrival 신호(cue) 신설 협의(5절) 전까지의 UI 어댑터 임시 경로 */
export const SYNTHETIC_ID = -1

const taggedTokens = (entry: LogEntry): TaggedToken[] =>
  entry.tokens.filter((t): t is TaggedToken => typeof t !== 'string')

/**
 * 수치 라인 판정 — 직전 서술 발화에 부착되어 자기 사이클을 갖지 않는다 (1a절 확정).
 * 구조화 데이터로만 판정한다 (텍스트 패턴 매칭 금지 — UI-STORE-GUIDE 4절):
 * - 자유행동 판정식 라인: check-* kind + negotiation 굴림 토큰
 * - HP 변동·아이템 사용 수치 라인: event kind + 수량 있는 damage/heal 토큰 (신호 없음)
 * 전투 공격 라인(attack 굴림)·함정 정산 라인(trapDisarm/trapEvade)은 서술+수치 융합형
 * — kind가 check-*지만 negotiation이 아니므로 여기 걸리지 않는다 (자체 발화).
 * 전투 개시 라인은 event지만 amount 토큰이 없어(주도권은 dice 토큰) 걸리지 않는다.
 *
 * **cue가 있으면 자체 발화다** — 사건 신호가 붙은 줄은 그 자체가 사건의 통지이고
 * (획득·처치·층 이동 …), 부착되면 자기 연출을 낼 자리를 잃는다. "cue 없음"을 조건으로
 * 두면 신설 cue가 붙는 순간 판정이 뒤집히므로 cue 유무를 명시적 근거로 남긴다
 * (DISPLAY-SPEC 5절 — 부착 판정은 cue 목록 기반)
 */
export function isAttachmentLine(entry: LogEntry): boolean {
  if (entry.cue !== undefined) return false
  const tagged = taggedTokens(entry)
  if (
    (entry.kind === 'check-success' || entry.kind === 'check-fail') &&
    tagged.some((t) => t.check?.kind === 'negotiation')
  ) {
    return true
  }
  return (
    entry.kind === 'event' &&
    tagged.some((t) => (t.tag === 'damage' || t.tag === 'heal') && t.amount !== undefined)
  )
}

/** 사이클 없이 즉시 전달되는 라인 — 입력 에코(0절 확정 예외)와 dev 채널, 공급 시점
    지정분(passThroughIds). watermark(전달 포인터)가 앞선 미전달 라인을 건너뛰지 않도록
    대기열 순서로 통과시킨다 */
const isPassThrough = (state: UtterancePlayerState, entry: LogEntry): boolean =>
  entry.channel !== 'player' || entry.kind === 'input' || state.passThroughIds.has(entry.id)

/** 낭독 전 선행 연출(prelude)의 종류 */
export type PreludeKind = 'verdict' | 'dice'

/**
 * 낭독 전 선행 연출 판정 — "말→대기→연출" 사이클의 명시적 예외 2종:
 * - verdict: 스탬프는 판정 대기 카드 소유 (기확정 결정)
 * - dice: **판정 결과 라인은 굴림 연출이 결과 낭독보다 먼저 온다** (ali 확정
 *   2026-08-07 — 주사위 결과 선반영 금지). dice 토큰(판정식·주도권 굴림)을 실은
 *   라인은 그 라인의 연출 전체(경고·팝인 주석 포함)를 낭독 전에 재생한다
 */
export function preludeKindOf(head: LogEntry): PreludeKind | null {
  if (head.cue?.type === 'verdict') return 'verdict'
  if (head.tokens.some((t) => typeof t !== 'string' && t.tag === 'dice')) return 'dice'
  return null
}

export const hasPrelude = (head: LogEntry): boolean => preludeKindOf(head) !== null

/**
 * 승인(approve) 서술 판별 — **낭독하지 않는다** (ali 확정 2026-08-07): 이 텍스트는
 * "굴림이 성공했을 때의 기대 전개"라 판정 대기 카드가 표시를 전담하고(카드가 패널을
 * 가리기도 한다), 재생기는 승인 스탬프(prelude)만 재생한 뒤 즉시 전달한다
 */
export const isApproveLine = (entry: LogEntry): boolean =>
  entry.cue?.type === 'verdict' && entry.cue.verdict === 'approve'

const deliver = (deliveredUpTo: number, entry: LogEntry): number =>
  entry.id > 0 ? Math.max(deliveredUpTo, entry.id) : deliveredUpTo

/** 대기열 선두에서 다음 발화 승격 — 통과 라인 전달, 부착 라인 수집 (유휴일 때만) */
function promote(state: UtterancePlayerState): UtterancePlayerState {
  if (state.current !== null) return state
  let { deliveredUpTo, instantArmed } = state
  const queue = [...state.queue]
  while (queue.length > 0 && isPassThrough(state, queue[0])) {
    deliveredUpTo = deliver(deliveredUpTo, queue.shift()!)
  }
  if (queue.length === 0) {
    return { ...state, queue, deliveredUpTo, current: null, phase: null }
  }
  // 선행 서술 없는 수치 라인 — 발사 전용 사이클 (1a절 폴백: 자체 재생하되 타이핑·대기 없음)
  if (isAttachmentLine(queue[0])) {
    const attachments: LogEntry[] = []
    while (queue.length > 0 && isAttachmentLine(queue[0])) attachments.push(queue.shift()!)
    return {
      ...state,
      queue,
      deliveredUpTo,
      current: { head: null, attachments, instant: false },
      phase: 'firing',
      cycleSeq: state.cycleSeq + 1,
    }
  }
  const head = queue.shift()!
  const attachments: LogEntry[] = []
  while (queue.length > 0 && isAttachmentLine(queue[0])) attachments.push(queue.shift()!)
  const instant = instantArmed
  instantArmed = false
  return {
    ...state,
    queue,
    deliveredUpTo,
    instantArmed,
    current: { head, attachments, instant },
    phase: hasPrelude(head) ? 'prelude' : phaseAfterPrelude(instant),
    cycleSeq: state.cycleSeq + 1,
  }
}

/**
 * 낭독 단계 결정 — **즉시 표시(instant) 발화는 typing을 거치지 않는다** (재방문 도착,
 * 3절: 타이핑만 생략하고 ▼ 대기는 동일). 타이핑이 없는데 typing에 머무르면 완료 통지가
 * 유일한 탈출구가 되고, 그 통지가 유실되면 사이클이 영구 정지한다
 * (실플레이 2026-08-08 — 재방문 도착에서 진행 불가. 통지 유실 자체의 복구는 훅의
 * 레벨 반영이 담당하고, 여기서는 통지에 기대는 상태를 애초에 만들지 않는다)
 */
const phaseAfterPrelude = (instant: boolean): UtterancePhase =>
  instant ? 'awaiting-next' : 'typing'

/** 새 로그 라인 공급 — player 채널·dev 채널 전부 (통과 여부는 승격 시 판정).
    이미 공급된 id(fedUpTo 이하)는 걸러진다 — 이중 호출 멱등.
    markPassThrough가 참을 돌려주는 라인은 사이클 없이 즉시 전달로 지정된다 */
export function feed(
  state: UtterancePlayerState,
  entries: LogEntry[],
  markPassThrough?: (entry: LogEntry) => boolean,
): UtterancePlayerState {
  const fresh = entries.filter((e) => e.id > state.fedUpTo)
  if (fresh.length === 0) return state
  const fedUpTo = fresh.reduce((max, e) => Math.max(max, e.id), state.fedUpTo)
  let passThroughIds = state.passThroughIds
  if (markPassThrough) {
    const marked = fresh.filter(markPassThrough)
    if (marked.length > 0) {
      const next = new Set(passThroughIds)
      for (const e of marked) next.add(e.id)
      passThroughIds = next
    }
  }
  return promote({ ...state, queue: [...state.queue, ...fresh], fedUpTo, passThroughIds })
}

/** 합성 발화 공급 — 빈 노드 도착 앰비언트 등 (로그 밖 텍스트, 기록 미공개).
    token은 호출부(컨테이너)가 증가시키는 멱등 가드 — 같은 토큰의 재공급은 무시된다 */
export function feedSynthetic(
  state: UtterancePlayerState,
  text: string,
  token: number,
): UtterancePlayerState {
  if (token <= state.syntheticFedUpTo) return state
  const entry: LogEntry = { id: SYNTHETIC_ID, channel: 'player', kind: 'narration', tokens: [text] }
  return promote({
    ...state,
    queue: [...state.queue, entry],
    syntheticFedUpTo: token,
  })
}

/** 선행 연출 종료 → 타이핑. forCycle이 있으면 그 묶음일 때만 적용 (이중 호출 멱등).
    승인 서술은 낭독 없이 즉시 전달 — 스탬프만 재생하고 카드(기대 전개 표시)에 넘긴다 */
export function preludeDone(state: UtterancePlayerState, forCycle?: number): UtterancePlayerState {
  if (state.phase !== 'prelude') return state
  if (forCycle !== undefined && forCycle !== state.cycleSeq) return state
  const head = state.current?.head ?? null
  if (head !== null && isApproveLine(head)) {
    return firingDone({ ...state, phase: 'firing' })
  }
  return { ...state, phase: phaseAfterPrelude(state.current?.instant ?? false) }
}

/** 타이핑 완료(①→②) */
export function typingDone(state: UtterancePlayerState): UtterancePlayerState {
  if (state.phase !== 'typing' || state.current === null) return state
  return { ...state, phase: 'awaiting-next' }
}

/** ▼ 진행 인풋(②→③) — awaiting-next에서만 유효 */
export function advanceNext(state: UtterancePlayerState): UtterancePlayerState {
  if (state.phase !== 'awaiting-next') return state
  return { ...state, phase: 'firing' }
}

/** 발사 종료(③→④) — 묶음 전체 전달 완료 후 다음 발화 승격.
    forCycle이 있으면 그 묶음일 때만 적용 (이중 호출이 다음 묶음을 삼키지 않게) */
export function firingDone(state: UtterancePlayerState, forCycle?: number): UtterancePlayerState {
  if (state.phase !== 'firing' || state.current === null) return state
  if (forCycle !== undefined && forCycle !== state.cycleSeq) return state
  let { deliveredUpTo } = state
  if (state.current.head !== null) deliveredUpTo = deliver(deliveredUpTo, state.current.head)
  for (const entry of state.current.attachments) deliveredUpTo = deliver(deliveredUpTo, entry)
  return promote({ ...state, current: null, phase: null, deliveredUpTo })
}

/** 재방문 도착 무장 — 다음 head 1회 즉시 표시 (이동 핸들러가 켠다) */
export function armInstant(state: UtterancePlayerState, on: boolean): UtterancePlayerState {
  if (state.instantArmed === on) return state
  return { ...state, instantArmed: on }
}

/** 새 게임·로드 경계 — 백로그 리플레이 방지 (fxCutoffId 규약은 기존과 동일).
    합성 토큰 상한은 유지한다 (컨테이너 토큰 카운터는 경계와 무관하게 이어진다) */
export function resetPlayer(state: UtterancePlayerState, deliveredUpTo: number): UtterancePlayerState {
  return {
    ...emptyPlayer(Math.max(deliveredUpTo, state.deliveredUpTo)),
    fedUpTo: Math.max(deliveredUpTo, state.fedUpTo),
    syntheticFedUpTo: state.syntheticFedUpTo,
    passThroughIds: new Set(),
  }
}

/** 유휴 판정 — 발화 대기열이 비어 있을 때만 플레이어 행동이 가능하다 (1절) */
export const isIdle = (state: UtterancePlayerState): boolean =>
  state.current === null && state.queue.length === 0

/** 아직 발사되지 않은 라인들 — 미터 역보정·잔류 표시의 근거 (4절: 미터 반영은 연출
    시점과 동기화). firing 중인 묶음·prelude가 재생 중이거나 이미 재생한 dice head는
    연출 재생 측(훅)이 이어받으므로 제외한다 (이중 계산 방지) */
export function unfiredEntries(state: UtterancePlayerState): LogEntry[] {
  const entries: LogEntry[] = []
  if (state.current !== null && state.phase !== 'firing') {
    const head = state.current.head
    // prelude 재생 중이거나(연출 대기열 소유) dice prelude를 이미 재생한 head는 제외
    const headHandledByFx =
      state.phase === 'prelude' || (head !== null && preludeKindOf(head) === 'dice')
    if (head !== null && !headHandledByFx) entries.push(head)
    entries.push(...state.current.attachments)
  }
  entries.push(...state.queue)
  return entries
}

/**
 * 미발사 획득 라인의 아이템 id — 인벤토리 표시를 획득 연출 시점과 동기화한다
 * (아이템 선반영 방지 — ali 리포트 2026-08-07. HP 미터 역보정과 같은 원칙)
 */
export function pendingItemGainIds(entries: LogEntry[]): string[] {
  const ids: string[] = []
  for (const entry of entries) {
    if (entry.cue?.type !== 'item-gain') continue
    for (const token of taggedTokens(entry)) {
      if (token.tag === 'item' && token.ref) ids.push(token.ref)
    }
  }
  return ids
}

/**
 * 미발사 라인의 HP 변화량 역적용 값 — 표시 HP = 실제 HP + 대기 피해 − 대기 회복
 * (클램프는 표시 측 책임 — 기존 pendingHpAdjust 원칙 그대로, 소스만 로그 라인으로)
 */
export function statAdjustOfEntries(entries: LogEntry[]): { player: number; monster: number } {
  let player = 0
  let monster = 0
  for (const entry of entries) {
    if (entry.channel !== 'player') continue
    for (const token of taggedTokens(entry)) {
      if (token.amount === undefined) continue
      if (token.tag === 'damage') {
        if (token.target === 'monster') monster += token.amount
        else player += token.amount
      }
      // stat 동봉 heal 토큰은 능력치 상승 — HP가 아니므로 미터 역보정 대상이 아니다
      if (token.tag === 'heal' && token.stat === undefined) player -= token.amount
    }
  }
  return { player, monster }
}
