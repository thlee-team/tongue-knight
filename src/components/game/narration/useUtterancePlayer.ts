// 발화 재생기 React 훅 — 순수 상태 기계(utterancePlayer)를 감싸 로그 diff 공급·연출
// 재생 타이머·패널 텍스트 파생을 소유한다 (docs/DISPLAY-SPEC 8절).
// 기존 fxQueue 게이트·useLiveFx(상태 diff 추론)·나레이션 게이트를 이 훅 하나로 대체한다.
// 전이는 전부 "렌더 중 파생 조정" 패턴 — effect+setState 동기화 금지 (CODING-GUIDE).
// 유일한 effect는 연출 재생 타이머(비동기)다.
//
// 임시 어댑터 주의: 신설 신호(cue) 6종(move/arrival/floor/encounter-start/defeat/
// encounter-end — 5절)은 khai 협의 전이라 스토어가 아직 방출하지 않는다. 그때까지
// 층 전환·인카운터 개시·처치 연출 계기는 이 훅이 상태 diff로 유도해 해당 로그 라인에
// 주석(annotation)으로 붙인다 — cue가 신설되면 이 diff 블록을 삭제하고 logFx 매핑으로
// 옮긴다 (로그 텍스트 패턴 매칭은 여기서도 금지 — 구조화 데이터만 해석).

import { useCallback, useEffect, useState } from 'react'
import { useReducedMotion } from 'framer-motion'
import { plainText, type LogEntry, type TaggedToken } from '@/core/log'
import { fxDuration, type FxEvent } from '../fx/fxEvents'
import { fxEventsFromEntry } from '../fx/logFx'
import { formatNarration } from '../narrationFormat'
import {
  advanceNext,
  armInstant,
  emptyPlayer,
  feed,
  feedSynthetic,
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
  // ── 이하 임시 어댑터 입력 (신설 cue 협의 전 상태 diff 유도용 — 상단 주석) ──
  floor: 1 | 2 | 3 | null
  floorName: string
  /** 활성 인카운터 식별자 (combat:monsterId — 보스 제외, 기존 useLiveFx와 동일 기준) */
  encounterKey: string | null
  monsterId: string | null
  monsterName: string | null
  /** 처치 판별용 몬스터 HP 조회 */
  monsterHpById: Record<string, { hp: number }> | null
  /** 엔딩 국면 — 이때 방출되는 서술(에필로그)은 전용 화면 영역이라 낭독하지 않는다
      (사이클 없이 즉시 전달 — DISPLAY-SPEC 6절, ali 확정 2026-08-07) */
  endingActive: boolean
}

/** 라인별 연출 주석 — before는 그 라인의 자체 연출 앞, after는 뒤에 재생 */
interface FxAnnotation {
  before?: FxEvent[]
  after?: FxEvent[]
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
  /** 타이핑 완료 통지 (TypewriterText onDone) */
  onTypingDone: (text: string) => void
  /** 합성 발화 공급 — 빈 노드 도착 앰비언트 (arrival cue 신설 전 임시 경로).
      token은 호출부가 증가시키는 멱등 가드 — 같은 토큰 재공급은 무시된다 */
  feedAmbient: (text: string, token: number) => void
  /** 재방문 도착 무장 — 다음 head 1회 즉시 표시 */
  armInstantOnce: (on: boolean) => void
}

const joinLines = (...parts: string[]): string => parts.filter((p) => p.length > 0).join('\n')

/** 표시용 포맷 — 조각별 적용 후 join해야 이어 타이핑의 prefix 연장이 보존된다 */
const fmt = (entry: LogEntry): string => formatNarration(plainText(entry))

const tokensOf = (entry: LogEntry): TaggedToken[] =>
  entry.tokens.filter((t): t is TaggedToken => typeof t !== 'string')

/** 주도권 굴림 라인 판별 — check 없는 dice 토큰 2개 (logFx initiative 매핑과 동일 기준) */
const isInitiativeLine = (entry: LogEntry): boolean =>
  tokensOf(entry).filter((t) => t.tag === 'dice' && !t.check).length === 2

/** 층 이동 라인 판별 — event kind + node 태그 토큰 (cue 없음) */
const isFloorLine = (entry: LogEntry): boolean =>
  entry.kind === 'event' && entry.cue === undefined && tokensOf(entry).some((t) => t.tag === 'node')

/** 묶음의 발사 이벤트 목록 — 임시 주석(before/after) + 라인 자체 연출 (토큰·cue 매핑).
    gates[i] = attachments[i]의 마지막 이벤트 인덱스 — 그 이벤트가 끝나야 수치 라인이
    패널에 찍힌다 (주사위 결과 선반영 방지 — ali 리포트 2026-08-07) */
function eventsForPhase(
  u: Utterance,
  phase: 'prelude' | 'firing',
  annotations: ReadonlyMap<number, FxAnnotation>,
  bossName: string,
): { events: FxEvent[]; gates: number[] } {
  const ctx = { bossName }
  const events: FxEvent[] = []
  const gates: number[] = []
  const pushEntry = (entry: LogEntry, dropVerdict: boolean) => {
    if (entry.id <= 0) return // 합성 발화 — 연출 없음
    const ann = annotations.get(entry.id)
    if (ann?.before) events.push(...ann.before)
    const own = fxEventsFromEntry(entry, ctx)
    events.push(...(dropVerdict ? own.filter((e) => e.type !== 'verdict') : own))
    if (ann?.after) events.push(...ann.after)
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
  const { log, fxCutoffId, bossName, floor, floorName, encounterKey, monsterId, monsterName, monsterHpById, endingActive } = input
  const reducedMotion = useReducedMotion() ?? false

  const [player, setPlayer] = useState<UtterancePlayerState>(() => emptyPlayer(fxCutoffId))
  const [run, setRun] = useState<FxRun | null>(null)
  const [seqCounter, setSeqCounter] = useState(0)
  const [boundary, setBoundary] = useState(fxCutoffId)
  const [annotations, setAnnotations] = useState<ReadonlyMap<number, FxAnnotation>>(() => new Map())
  // 임시 어댑터 상태 diff 추적 (기존 useLiveFx와 동일 소스 — cue 신설 전)
  const [floorTrack, setFloorTrack] = useState(floor)
  const [encounterTrack, setEncounterTrack] = useState<{
    key: string
    monsterId: string
    monsterName: string | null
    /** 마지막으로 관측한 상대 HP — 처치 시 실제 감소량(hpLoss)의 근거 (스토어 HP는
        이미 0이라 여기서만 알 수 있다. Codex 리뷰 P1 PR #55 — 오버킬 역보정) */
    hp: number
  } | null>(null)
  // 패널 표시 기억 — text: 현재 묶음의 확정 전문, prevText: 직전 묶음 전문 (prelude 동안 유지)
  const [panelMemo, setPanelMemo] = useState({ cycleSeq: 0, text: '', prevText: '' })
  // 발사 시작 관측 카운터 — 이동 암전 베일 해제 기준 (컨테이너 소유 베일이 비교한다)
  const [fireMemo, setFireMemo] = useState({ cycleSeq: 0, count: 0 })

  // ── 렌더 중 파생 조정 ① — 새 게임·로드 경계 리셋 ──
  if (boundary !== fxCutoffId) {
    setBoundary(fxCutoffId)
    setAnnotations(new Map())
    setFloorTrack(floor)
    setEncounterTrack(null)
    setPanelMemo({ cycleSeq: 0, text: '', prevText: '' })
    setRun(null)
    setPlayer((p) => resetPlayer(p, fxCutoffId))
  }

  // ── 렌더 중 파생 조정 ② — 로그 diff 공급 + 임시 신호 주석 ──
  // 공급 경계는 순수 상태의 fedUpTo가 단일 소스다 — 별도 포인터 상태를 두면 어떤
  // 경위로든 로그보다 앞서 나가는 순간 공급이 영구 차단된다 (실플레이 리포트
  // 2026-08-07: 기록 정지·조우 미공급 — 탈동기화 계열의 구조적 차단).
  // feed가 멱등(fedUpTo 필터)이라 같은 배치를 재시도해도 무해하며, 공급이 적용되면
  // 배치가 비어 조정이 수렴한다
  const batch = log.filter((e) => e.id > player.fedUpTo)
  // 주석 대상 선정 — 통과 라인(dev 채널·입력 에코)은 사이클 없이 전달되어 붙인 주석이
  // 재생되지 않는다. 뒤에서부터 낭독 대상 라인을 고른다 (합성 발화 id<=0 제외)
  const lastNarratable = (entries: readonly LogEntry[]): LogEntry | undefined => {
    for (let i = entries.length - 1; i >= 0; i--) {
      const e = entries[i]
      if (e.channel === 'player' && e.kind !== 'input' && e.id > 0) return e
    }
    return undefined
  }
  if (boundary === fxCutoffId) {
    const nextAnn = new Map(annotations)
    let annChanged = false
    if (batch.length > 0) {
      const teleportInBatch = batch.some((e) => e.cue?.type === 'teleport')
      // 층 전환 — 층 이동 라인 앞에 전환 연출 (teleport는 cue의 왜곡 전환이 맡는다 — 기존 규약)
      const floorChanged = floor !== null && floorTrack !== null && floor !== floorTrack
      if (floorChanged && !teleportInBatch) {
        const target = batch.find(isFloorLine) ?? batch[0]
        // 멱등 — 수렴 재실행 시 중복 부착 방지 (같은 배치가 두 번 처리될 수 있다)
        if (!nextAnn.get(target.id)?.before?.some((e) => e.type === 'floor-transition')) {
          nextAnn.set(target.id, {
            ...nextAnn.get(target.id),
            before: [{ type: 'floor-transition', floor: floor!, floorName }],
          })
          annChanged = true
        }
      }
      if (floorTrack !== floor) setFloorTrack(floor)
      // 인카운터 개시 — 경고 → 팝인을 전투 개시(주도권) 라인 앞에 (encounter-start cue 신설 전)
      if (encounterKey !== null && encounterKey !== encounterTrack?.key && monsterId !== null) {
        const target = batch.find(isInitiativeLine) ?? lastNarratable(batch) ?? batch[batch.length - 1]
        if (!nextAnn.get(target.id)?.before?.some((e) => e.type === 'encounter-start')) {
          nextAnn.set(target.id, {
            ...nextAnn.get(target.id),
            before: [
              ...(nextAnn.get(target.id)?.before ?? []),
              { type: 'encounter-alert' },
              { type: 'encounter-start', kind: 'combat', monsterId, monsterName: monsterName ?? undefined },
            ],
          })
          annChanged = true
        }
      }
    }
    // 처치 — 활성 전투가 사라졌고 상대 HP 0이면 붕괴 연출 (defeat cue 신설 전).
    // 배치 유무와 무관하게 검사한다: 전투 종료 상태 갱신이 로그 배치와 다른 렌더에
    // 도착하는 경로에서는 배치 게이트 안의 검사가 영영 실행되지 않아 붕괴 연출이
    // 사라지고 잔류 표시도 끊겼다 (처치 시 유령 대역 노출 — ali 리포트 2026-08-07
    // 실플레이 2R). 배치가 비면 아직 재생되지 않은 마지막 라인(현재 묶음 → 대기열 순)에 붙인다
    if (
      encounterTrack !== null &&
      encounterKey === null &&
      (monsterHpById?.[encounterTrack.monsterId]?.hp ?? 1) <= 0
    ) {
      const pendingLines = [
        ...(player.current !== null
          ? [...(player.current.head !== null ? [player.current.head] : []), ...player.current.attachments]
          : []),
        ...player.queue,
      ]
      const target = lastNarratable(batch) ?? lastNarratable(pendingLines)
      if (target !== undefined && !nextAnn.get(target.id)?.after?.some((e) => e.type === 'monster-defeat')) {
        nextAnn.set(target.id, {
          ...nextAnn.get(target.id),
          after: [
            ...(nextAnn.get(target.id)?.after ?? []),
            {
              type: 'monster-defeat',
              monsterId: encounterTrack.monsterId,
              monsterName: encounterTrack.monsterName ?? undefined,
              // 실제 감소량 — 마지막 관측 HP(처치 직전)가 곧 이번 처치의 총 감소.
              // 오버킬 막타의 원시 피해로 역보정하면 굴림 중 체력바가 피격 전 수치
              // 너머로 차오른다 (Codex 리뷰 P1 PR #55)
              hpLoss: encounterTrack.hp,
            },
          ],
        })
        annChanged = true
      }
    }
    if (annChanged) setAnnotations(nextAnn)
    if (batch.length > 0) {
      // 엔딩 국면의 서술(에필로그)은 전용 화면 영역 — 낭독 없이 즉시 전달 (6절)
      setPlayer((p) => feed(p, batch, endingActive ? (e) => e.kind === 'narration' : undefined))
    }
  }
  // 인카운터 추적 갱신 — 배치 유무와 무관 (로그 없는 해소·도망 대비, 기존 ref 갱신과 동형).
  // 진행 중에는 HP 관측도 갱신한다 — 처치 렌더(활성 키가 사라진 순간)의 encounterTrack.hp가
  // 곧 처치 직전 HP다 (위 defeat 주석의 hpLoss 근거)
  const encounterNow =
    encounterKey !== null && monsterId !== null
      ? { key: encounterKey, monsterId, monsterName, hp: monsterHpById?.[monsterId]?.hp ?? 0 }
      : null
  if (
    (encounterTrack?.key ?? null) !== (encounterNow?.key ?? null) ||
    (encounterTrack !== null && encounterNow !== null && encounterTrack.hp !== encounterNow.hp)
  ) {
    setEncounterTrack(encounterNow)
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

  // ── 렌더 중 파생 조정 ④ — 발사 시작 관측 (베일 해제 신호) ──
  // 도착 서술 발화(서술 라인·합성 앰비언트·함정 발견)의 발사만 센다 — 층 이동 같은
  // event 라인의 발사에서 베일이 걷히면 도착 묘사가 이미 밝아진 뒤에 낭독된다
  // (Codex 리뷰 P1 PR #55. 이동류는 dispatchMove가 서술 라인 부재 시 앰비언트를
  // 합성하므로 도착 서술 발화는 항상 정확히 하나 생긴다 — 같은 판별식)
  const firedHead = current?.head ?? null
  const arrivalFired =
    firedHead !== null && (firedHead.kind === 'narration' || firedHead.cue?.type === 'trap-found')
  if (phase === 'firing' && arrivalFired && fireMemo.cycleSeq !== player.cycleSeq) {
    setFireMemo({ cycleSeq: player.cycleSeq, count: fireMemo.count + 1 })
  }

  // ── 렌더 중 파생 조정 ⑤ — 연출 재생 시작·빈 재생 즉시 종료 ──
  if (current !== null && (phase === 'prelude' || phase === 'firing')) {
    const key = `${player.cycleSeq}:${phase}`
    if (run?.key !== key) {
      const { events, gates } = eventsForPhase(current, phase, annotations, bossName)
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
      run: run ? { key: run.key, index: run.index, types: run.events.map((e) => e.type) } : null,
    }
  }, [player, run, boundary])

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
    for (const entry of unfired) {
      const defeat = annotations.get(entry.id)?.after?.find((e) => e.type === 'monster-defeat')
      if (defeat !== undefined && defeat.type === 'monster-defeat') pendingDefeat = defeat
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
    unfired.some((entry) =>
      annotations.get(entry.id)?.before?.some((e) => e.type === 'encounter-start' && e.kind !== 'trap'),
    )
  const monsterHiddenForPopIn = currentFx?.type === 'encounter-alert' || popInAhead

  // 함정 팻말 숨김 — trap-found 라인이 미발사이거나 경고 재생이 남아 있는 동안
  const trapSignHidden =
    currentFx?.type === 'trap-alert' ||
    futureEvents.some((e) => e.type === 'trap-alert') ||
    unfired.some((entry) => entry.cue?.type === 'trap-found')

  const next = useCallback(() => setPlayer(advanceNext), [])
  const onTypingDone = useCallback((text: string) => {
    const dbg = import.meta.env.DEV
      ? ((window as unknown as Record<string, unknown>).__uttDbg ??= { called: 0, wrongPhase: 0, mismatch: 0, applied: 0, last: '' })
      : null
    if (dbg) (dbg as { called: number }).called++
    setPlayer((p) => {
      if (p.phase !== 'typing' || p.current === null) {
        if (dbg) Object.assign(dbg, { wrongPhase: (dbg as { wrongPhase: number }).wrongPhase + 1, last: `phase=${p.phase}` })
        return p
      }
      const expected = p.current.head ? fmt(p.current.head) : ''
      if (text !== expected) {
        if (dbg) Object.assign(dbg, { mismatch: (dbg as { mismatch: number }).mismatch + 1, last: `got:${text.slice(0, 14)}|exp:${expected.slice(0, 14)}` })
        return p // 묵은 완료 통지 (직전 텍스트) — 무시
      }
      if (dbg) Object.assign(dbg, { applied: (dbg as { applied: number }).applied + 1 })
      return typingDone(p)
    })
  }, [])
  const feedAmbient = useCallback((text: string, token: number) => {
    if (text.length > 0) setPlayer((p) => feedSynthetic(p, text, token))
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
    feedAmbient,
    armInstantOnce,
  }
}
