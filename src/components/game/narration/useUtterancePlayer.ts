// 발화 재생기 React 훅 — 순수 상태 기계(utterancePlayer)를 감싸 로그 diff 공급·연출
// 재생 타이머·패널 텍스트 파생을 소유한다 (docs/DISPLAY-SPEC 8절).
// 기존 fxQueue 게이트·useLiveFx(상태 diff 추론)·나레이션 게이트를 이 훅 하나로 대체한다.
// 전이는 전부 "렌더 중 파생 조정" 패턴 — effect+setState 동기화 금지 (CODING-GUIDE).
// 유일한 effect는 연출 재생 타이머(비동기)다.
//
// 연출 계기는 전부 로그 cue에서 온다 (DISPLAY-SPEC 5절 확정 2026-08-08) — 층 전환·전투
// 개시·처치·도착을 상태 diff로 유도하던 임시 어댑터는 삭제됐다. 이 훅은 로그를 발화
// 단위로 소비하고 재생 페이스만 소유한다 (매핑은 logFx, 사실은 스토어).

import { useCallback, useEffect, useState } from 'react'
import { useReducedMotion } from 'framer-motion'
import { plainText, type LogEntry } from '@/core/log'
import { fxDuration, type FxEvent } from '../fx/fxEvents'
import { fxEventsFromEntry, type LogFxContext } from '../fx/logFx'
import { formatNarration } from '../narrationFormat'
import {
  advanceNext,
  armInstant,
  emptyPlayer,
  feed,
  firingDone,
  isIdle,
  pendingItemGainIds,
  preludeDone,
  preludeKindOf,
  resetPlayer,
  statAdjustOfEntries,
  typingDone,
  unfiredEntries,
  type Utterance,
  type UtterancePlayerState,
} from './utterancePlayer'

export interface UtterancePlayerInput {
  log: LogEntry[]
  /** 새 게임·로드 경계 — 변경 감지 시 재생기 리셋 (백로그 리플레이 방지, 기존 규약) */
  fxCutoffId: number
  bossName: string
  /** 몬스터 표시 이름 조회 — cue는 id만 나른다 (logFx 매핑에 전달) */
  monsterName: (monsterId: string) => string | undefined
  /** 보스 여부 조회 — 처치 대역 스프라이트의 외형 근거 (이름과 같은 층위) */
  isBoss: (monsterId: string) => boolean
  /** 엔딩 국면 — 이때 방출되는 서술(에필로그)은 전용 화면 영역이라 낭독하지 않는다
      (사이클 없이 즉시 전달 — DISPLAY-SPEC 6절, ali 확정 2026-08-07) */
  endingActive: boolean
}

interface FxRun {
  /** 묶음·단계 식별 (cycleSeq:phase) — 같은 재생의 중복 시작 방지 */
  key: string
  /** 재생 대상 묶음 (cycleSeq) — 종료 디스패치의 멱등 가드 */
  cycle: number
  events: FxEvent[]
  /** 부착 수치 라인별 공개 게이트 — gates[i] 인덱스의 이벤트가 끝나야 attachments[i]가
      패널에 찍힌다 (주사위 애니메이션 전에 결과 수치가 선반영되지 않게 — ali 리포트) */
  gates: number[]
  index: number
  /** 이벤트 승격마다 증가 — 재생 컴포넌트 React key (연속 동일 유형 리마운트 보장) */
  seq: number
}

export interface UtterancePlayerController {
  /** 나레이션 패널 텍스트 (포맷 완료본) */
  panelText: string
  /** 이번 텍스트 즉시 표시 — 재방문 도착·수치 라인 부착 표기 */
  panelInstant: boolean
  /** 발화 식별자 (cycleSeq) — 같은 문구의 새 발화 재낭독 신호 (TypewriterText runSeq) */
  panelSeq: number
  /** ▼ 진행 대기 중 (②) */
  awaitingNext: boolean
  /** 타이핑 진행 중 (①) — 진행 인풋의 스킵/다음 분기 근거 */
  typing: boolean
  /** 발화 대기열·연출이 전부 비었다 — 플레이어 행동 가능 조건 (1절) */
  idle: boolean
  /** 모험 기록 공개 상한 (기존 revealedLogId 대체) */
  deliveredUpTo: number
  /** 현재 재생 중 연출 이벤트 + React key 시퀀스 (Scene/ScreenFxLayer 계약 유지) */
  fxEvent: FxEvent | null
  fxSeq: number
  /** 도착 서술 발화(서술 라인·합성 앰비언트·함정 발견)의 발사 횟수 — 이동 암전 베일
      해제 기준 (③에서 씬 공개 — 3절. event 라인 발사는 세지 않는다 — Codex 리뷰 P1 PR #55) */
  fireSeq: number
  /** 미발사 수치의 미터 역보정 (표시 HP = 실제 + 대기 피해 − 대기 회복) */
  statAdjust: { player: number; monster: number }
  /** 처치 연출 대기·재생 중인 몬스터 — 잔류 표시 근거 */
  pendingDefeatMonsterId: string | null
  /** 획득 연출 미발사 아이템 id — 인벤토리 슬롯 표시를 연출 시점과 동기화 (선반영 방지) */
  pendingGainItemIds: string[]
  /** 팝인 전 몬스터 숨김 (인지 먼저, 등장은 팝인 — 기존 문법 유지) */
  monsterHiddenForPopIn: boolean
  /** 함정 팻말 숨김 — 경고(trap-alert) 재생 전·중 */
  trapSignHidden: boolean
  /** ▼ 진행 인풋 (②→③) */
  next: () => void
  /** 타이핑 완료 통지 (TypewriterText onDone) — 텍스트 + 발화 식별자 */
  onTypingDone: (text: string, runSeq: number) => void
  /** 재방문 도착 무장 — 다음 head 1회 즉시 표시 */
  armInstantOnce: (on: boolean) => void
}

const joinLines = (...parts: string[]): string => parts.filter((p) => p.length > 0).join('\n')

/** 표시용 포맷 — 조각별 적용 후 join해야 이어 타이핑의 prefix 연장이 보존된다 */
const fmt = (entry: LogEntry): string => formatNarration(plainText(entry))

/** 씬 렌더 경계 — 도착 서술 발화의 cue 목록 (이동 암전 해제 기준, DISPLAY-SPEC 3절).
    보스 등장·함정 발견은 그 자체가 도착 서술을 겸한다 (cue는 라인당 하나뿐이다) */
const ARRIVAL_CUES: ReadonlySet<string> = new Set(['arrival', 'boss-intro', 'trap-found'])

/** 묶음의 발사 이벤트 목록 — 라인의 cue·토큰 매핑 (logFx 소유).
    gates[i] = attachments[i]의 마지막 이벤트 인덱스 — 그 이벤트가 끝나야 수치 라인이
    패널에 찍힌다 (주사위 결과 선반영 방지 — ali 리포트 2026-08-07) */
function eventsForPhase(
  u: Utterance,
  phase: 'prelude' | 'firing',
  ctx: LogFxContext,
): { events: FxEvent[]; gates: number[] } {
  const events: FxEvent[] = []
  const gates: number[] = []
  const pushEntry = (entry: LogEntry, dropVerdict: boolean) => {
    const own = fxEventsFromEntry(entry, ctx)
    events.push(...(dropVerdict ? own.filter((e) => e.type !== 'verdict') : own))
  }
  const headPrelude = u.head ? preludeKindOf(u.head) : null
  if (phase === 'prelude') {
    if (u.head && headPrelude === 'verdict') {
      // verdict 스탬프는 판정 대기 카드 전담 — 낭독 전에 재생 (명시적 예외 1)
      events.push(...fxEventsFromEntry(u.head, ctx).filter((e) => e.type === 'verdict'))
    } else if (u.head && headPrelude === 'dice') {
      // 판정 결과 라인 — 굴림·타격 연출 전체(경고·팝인 주석 포함)를 낭독 전에 재생
      // (명시적 예외 2 — 주사위 결과 선반영 금지, ali 확정 2026-08-07)
      pushEntry(u.head, false)
    }
    return { events, gates }
  }
  // firing — dice prelude head는 자기 연출을 이미 재생했다 (수치 라인 부착만 남는다)
  if (u.head && headPrelude !== 'dice') pushEntry(u.head, headPrelude === 'verdict')
  for (const att of u.attachments) {
    pushEntry(att, false)
    gates.push(events.length - 1) // 자기 연출이 없으면 직전 게이트와 같다 — 함께 공개
  }
  return { events, gates }
}

export function useUtterancePlayer(input: UtterancePlayerInput): UtterancePlayerController {
  const { log, fxCutoffId, bossName, monsterName, isBoss, endingActive } = input
  const reducedMotion = useReducedMotion() ?? false

  const [player, setPlayer] = useState<UtterancePlayerState>(() => emptyPlayer(fxCutoffId))
  const [run, setRun] = useState<FxRun | null>(null)
  const [seqCounter, setSeqCounter] = useState(0)
  const [boundary, setBoundary] = useState(fxCutoffId)
  // 패널 표시 기억 — text: 현재 묶음의 확정 전문, prevText: 직전 묶음 전문 (prelude 동안 유지)
  const [panelMemo, setPanelMemo] = useState({ cycleSeq: 0, text: '', prevText: '' })
  // 발사 시작 관측 카운터 — 이동 암전 베일 해제 기준 (컨테이너 소유 베일이 비교한다)
  const [fireMemo, setFireMemo] = useState({ cycleSeq: 0, count: 0 })
  // 타이핑 완료 통지 보관 — **레벨로 다룬다** (실플레이 2026-08-08 교착의 수정):
  // 통지는 TypewriterText의 effect가 한 번 쏘는 edge라, 도착 시점의 phase가 typing이
  // 아니면 버려지고 재통지 계기가 없다(deps 불변). 어느 발화의 완료인지(seq)와 함께
  // 보관해 두면 phase가 typing이 되는 렌더에서 뒤늦게 적용할 수 있다
  const [doneMemo, setDoneMemo] = useState({ text: '', seq: -1 })

  // cue → 연출 매핑에 필요한 표시 데이터 (cue는 id만 나른다 — DISPLAY-SPEC 5절)
  const fxCtx: LogFxContext = { bossName, monsterName, isBoss }

  // ── 렌더 중 파생 조정 ① — 새 게임·로드 경계 리셋 ──
  if (boundary !== fxCutoffId) {
    setBoundary(fxCutoffId)
    setPanelMemo({ cycleSeq: 0, text: '', prevText: '' })
    setRun(null)
    setPlayer((p) => resetPlayer(p, fxCutoffId))
    // cycleSeq 기준 메모도 함께 무효화 — 리셋으로 cycleSeq가 0부터 다시 세므로, 묵은
    // 메모의 seq·텍스트가 새 발화와 재일치하면 오적용된다 (같은 저장 지점 연속 로드:
    // 완료 메모가 첫 타이핑을 건너뛰게 하고, 발사 메모가 도착 관측을 삼킨다 — PR #61 P2)
    setDoneMemo({ text: '', seq: -1 })
    setFireMemo((m) => ({ cycleSeq: 0, count: m.count }))
  }

  // ── 렌더 중 파생 조정 ② — 로그 diff 공급 ──
  // 공급 경계는 순수 상태의 fedUpTo가 단일 소스다 — 별도 포인터 상태를 두면 어떤
  // 경위로든 로그보다 앞서 나가는 순간 공급이 영구 차단된다 (실플레이 리포트
  // 2026-08-07: 기록 정지·조우 미공급 — 탈동기화 계열의 구조적 차단).
  // feed가 멱등(fedUpTo 필터)이라 같은 배치를 재시도해도 무해하며, 공급이 적용되면
  // 배치가 비어 조정이 수렴한다
  const batch = log.filter((e) => e.id > player.fedUpTo)
  if (boundary === fxCutoffId && batch.length > 0) {
    // 엔딩 국면의 서술(에필로그)은 전용 화면 영역 — 낭독 없이 즉시 전달 (6절)
    setPlayer((p) => feed(p, batch, endingActive ? (e) => e.kind === 'narration' : undefined))
  }

  const { current, phase } = player

  // ── 렌더 중 파생 조정 ③ — 패널 전문 기억 (묶음 승격 시 1회 확정) ──
  const fullGroupText =
    current !== null
      ? joinLines(current.head ? fmt(current.head) : panelMemo.text, ...current.attachments.map(fmt))
      : panelMemo.text
  if (current !== null && panelMemo.cycleSeq !== player.cycleSeq) {
    setPanelMemo({ cycleSeq: player.cycleSeq, text: fullGroupText, prevText: panelMemo.text })
  }

  // ── 렌더 중 파생 조정 ③a — 보관된 타이핑 완료 반영 (①→②) ──
  // 같은 발화(seq)의 완료이고 표시 대상 텍스트와 일치할 때만 적용한다. 조건이 상태가
  // 아니라 값 비교라 통지 순서가 어긋나도 유실되지 않고(레벨), typingDone이 phase를
  // 옮기면 조건이 스스로 꺼져 멱등하다
  if (phase === 'typing' && current !== null && doneMemo.seq === player.cycleSeq) {
    const expected = current.head ? fmt(current.head) : ''
    if (doneMemo.text === expected) setPlayer(typingDone)
  }

  // ── 렌더 중 파생 조정 ④ — 발사 시작 관측 (베일 해제 신호) ──
  // 도착 서술 발화의 발사만 센다 — 층 이동 같은 event 라인의 발사에서 베일이 걷히면
  // 도착 묘사가 이미 밝아진 뒤에 낭독된다 (Codex 리뷰 P1 PR #55). 판정 근거는 cue
  // 목록이다: 이동류는 스토어가 arrival을 반드시 하나 방출하고(빈 노드 앰비언트 포함),
  // 인카운터 노드는 boss-intro·trap-found가 그 자리를 겸한다
  const firedHead = current?.head ?? null
  const arrivalFired = firedHead !== null && ARRIVAL_CUES.has(firedHead.cue?.type ?? '')
  if (phase === 'firing' && arrivalFired && fireMemo.cycleSeq !== player.cycleSeq) {
    setFireMemo({ cycleSeq: player.cycleSeq, count: fireMemo.count + 1 })
  }

  // ── 렌더 중 파생 조정 ⑤ — 연출 재생 시작·빈 재생 즉시 종료 ──
  if (current !== null && (phase === 'prelude' || phase === 'firing')) {
    const key = `${player.cycleSeq}:${phase}`
    if (run?.key !== key) {
      const { events, gates } = eventsForPhase(current, phase, fxCtx)
      const cycle = player.cycleSeq
      if (events.length === 0) {
        // 연출 없는 단계 — 즉시 다음으로 (조정이 수렴할 때까지 React가 재렌더한다).
        // cycle 가드 — StrictMode 이중 렌더의 재적용이 다음 묶음을 삼키지 않게 (멱등)
        setPlayer((p) => (phase === 'prelude' ? preludeDone(p, cycle) : firingDone(p, cycle)))
        if (run !== null) setRun(null)
      } else {
        setRun({ key, cycle, events, gates, index: 0, seq: seqCounter + 1 })
        setSeqCounter(seqCounter + 1)
      }
    }
  } else if (run !== null) {
    setRun(null) // 재생 단계가 아니다 — 잔여 재생 정리 (경계 리셋 등)
  }

  // 이벤트별 재생 시간 경과 → 다음 이벤트 또는 단계 종료 (유일한 effect — 비동기 타이머)
  useEffect(() => {
    if (run === null) return
    const event = run.events[run.index]
    const timer = window.setTimeout(() => {
      if (run.index + 1 < run.events.length) {
        setRun({ ...run, index: run.index + 1, seq: run.seq + 1 })
        setSeqCounter((s) => Math.max(s, run.seq + 1))
      } else {
        setRun(null)
        setPlayer((p) => (p.phase === 'prelude' ? preludeDone(p, run.cycle) : firingDone(p, run.cycle)))
      }
    }, fxDuration(event, reducedMotion))
    return () => window.clearTimeout(timer)
  }, [run, reducedMotion])

  // DEV 자동 검증용 상태 노출 — 콘솔에서 재생기 상태 진단 (프로덕션 미포함)
  useEffect(() => {
    if (!import.meta.env.DEV) return
    ;(window as unknown as Record<string, unknown>).__uttState = {
      phase: player.phase,
      cycleSeq: player.cycleSeq,
      queueLen: player.queue.length,
      cur: player.current ? (player.current.head ? `head:${player.current.head.id}` : 'orphan') : null,
      delivered: player.deliveredUpTo,
      fedUpTo: player.fedUpTo,
      syntheticFedUpTo: player.syntheticFedUpTo,
      boundary,
      done: doneMemo,
      run: run ? { key: run.key, index: run.index, types: run.events.map((e) => e.type) } : null,
    }
  }, [player, run, boundary, doneMemo])

  // ── 파생 값 (렌더 중 계산 — 상태 캐시 없음) ──
  const playerIdle = isIdle(player) && run === null

  let panelText = panelMemo.text
  if (current !== null) {
    if (phase === 'prelude') panelText = panelMemo.prevText
    else if (phase === 'typing' || phase === 'awaiting-next') {
      panelText = current.head ? fmt(current.head) : panelMemo.text
    } else {
      // firing — 수치 라인은 자기 연출이 끝난 뒤에 찍힌다 (게이트 — 주사위 결과 선반영 방지)
      const revealed = current.attachments.filter(
        (_, i) => run !== null && (run.gates[i] ?? -1) < run.index,
      )
      panelText = joinLines(
        current.head ? fmt(current.head) : panelMemo.prevText,
        ...revealed.map(fmt),
      )
    }
  }

  const unfired = unfiredEntries(player)
  const currentFx = run !== null ? run.events[run.index] : null
  const futureEvents: FxEvent[] = run !== null ? run.events.slice(run.index + 1) : []

  // 처치 잔류 — **대기 중**의 defeat 대상 몬스터만. 재생이 시작되면 대역 스프라이트
  // (SceneFxLayer)가 이어받으므로 실물은 즉시 내린다 (이중 표시 방지 — ali 리포트)
  let pendingDefeat: Extract<FxEvent, { type: 'monster-defeat' }> | null = null
  for (const e of futureEvents) {
    if (e.type === 'monster-defeat') pendingDefeat = e
  }
  if (pendingDefeat === null) {
    // 아직 발사되지 않은 라인의 defeat cue — 재생 전까지 실물 스프라이트를 세워 둔다
    for (const entry of unfired) {
      if (entry.cue?.type !== 'defeat') continue
      pendingDefeat = { type: 'monster-defeat', monsterId: entry.cue.monsterId, hpLoss: entry.cue.hpLoss }
    }
  }
  const pendingDefeatMonsterId = pendingDefeat?.monsterId ?? null

  // 미터 역보정 — 미발사 라인 + 아직 시작 안 된 재생 이벤트 (이벤트 시작 시점에 반영)
  const entryAdjust = statAdjustOfEntries(unfired)
  let fxPlayer = 0
  let fxMonster = 0
  for (const e of futureEvents) {
    if (e.type === 'damage') fxPlayer += e.amount
    if (e.type === 'heal') fxPlayer -= e.amount
    if (e.type === 'monster-hit') fxMonster += e.amount
    if (e.type === 'monster-defeat') fxMonster += e.hpLoss ?? e.amount ?? 0
  }
  let monsterAdjust = entryAdjust.monster + fxMonster
  // 처치 대기 중에는 실제 감소량(hpLoss)이 상한 — 오버킬 막타의 원시 피해를 그대로
  // 더하면 굴림 중 체력바가 피격 전 수치 너머로 차오른다 (Codex 리뷰 P1 PR #55).
  // 행동은 대기열이 비어야 가능하므로(1절) 처치 배치 위에 다른 전투 배치가 쌓이지 않는다
  if (pendingDefeat?.hpLoss !== undefined) monsterAdjust = Math.min(monsterAdjust, pendingDefeat.hpLoss)
  const statAdjust = { player: entryAdjust.player + fxPlayer, monster: monsterAdjust }

  // 획득 연출 미발사 아이템 — 인벤토리 선반영 방지 (HP 역보정과 같은 원칙)
  const pendingGainItemIds = pendingItemGainIds(unfired)

  // 팝인 전 몬스터 숨김 — 경고 재생 중이거나 팝인이 아직 안 나온 동안 (기존 문법)
  const popInAhead =
    futureEvents.some((e) => e.type === 'encounter-start' && e.kind !== 'trap') ||
    unfired.some((entry) => entry.cue?.type === 'encounter-start')
  const monsterHiddenForPopIn = currentFx?.type === 'encounter-alert' || popInAhead

  // 함정 팻말 숨김 — trap-found 라인이 미발사이거나 경고 재생이 남아 있는 동안
  const trapSignHidden =
    currentFx?.type === 'trap-alert' ||
    futureEvents.some((e) => e.type === 'trap-alert') ||
    unfired.some((entry) => entry.cue?.type === 'trap-found')

  const next = useCallback(() => setPlayer(advanceNext), [])
  // 완료 통지는 **보관만** 한다 — 적용은 렌더 중 조정 ③a가 판정한다 (레벨).
  // 여기서 phase를 보고 버리면 시점이 어긋난 통지가 사라지고, TypewriterText의 통지
  // effect는 deps가 그대로면 다시 쏘지 않아 사이클이 영구 정지한다
  const onTypingDone = useCallback((text: string, runSeq: number) => {
    setDoneMemo((prev) => (prev.text === text && prev.seq === runSeq ? prev : { text, seq: runSeq }))
  }, [])
  const armInstantOnce = useCallback((on: boolean) => setPlayer((p) => armInstant(p, on)), [])

  return {
    panelText,
    panelInstant: (current?.instant ?? false) || phase === 'firing',
    panelSeq: player.cycleSeq,
    awaitingNext: phase === 'awaiting-next',
    typing: phase === 'typing',
    idle: playerIdle,
    deliveredUpTo: player.deliveredUpTo,
    fxEvent: currentFx,
    fxSeq: run?.seq ?? 0,
    fireSeq: fireMemo.count,
    statAdjust,
    pendingDefeatMonsterId,
    pendingGainItemIds,
    monsterHiddenForPopIn,
    trapSignHidden,
    next,
    onTypingDone,
    armInstantOnce,
  }
}
