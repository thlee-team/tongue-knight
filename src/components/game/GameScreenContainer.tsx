// 게임 화면 컨테이너 — 스토어 구독(셀렉터) + 뷰모델 유도 + 액션 매핑.
// 화면(GameScreen 이하)은 뷰모델만 소비하고, 스토어 접점은 이 파일 하나로 모은다
// (docs/UI-STORE-GUIDE.md: 화면은 셀렉터를 읽고 액션만 호출한다).

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { IS_DEV } from '@/lib/dev'
import { useGameStore } from '@/store/gameStore'
import {
  selectCanAdvanceFloor,
  selectCanMove,
  selectCanPersuade,
  selectCanRollDice,
  selectHasUnseenNotes,
  selectPhase,
} from '@/store/selectors'
import { plainText, type LogEntry } from '@/core/log'
import { deriveGameScreenVM } from './deriveViewModel'
import { isNarrationGatedFx, pendingHpAdjust, type FxEvent } from './fx/fxEvents'
import { useFxQueue } from './fx/useFxQueue'
import { useLiveFx } from './fx/useLiveFx'
import GameScreen from './GameScreen'
import { formatNarration } from './narrationFormat'
import type { GameActionId } from './viewModel'

interface GameScreenContainerProps {
  onBackToTitle: () => void
  /**
   * 엔딩 국면의 잔여 연출(치명타 굴림·피해·로그 공개)이 전부 끝난 시점 통지 —
   * App은 이 신호 후에 엔딩 화면으로 전환한다 (즉시 전환하면 막타 연출이 잘린다,
   * Codex 리뷰 P1 PR #27)
   */
  onEndingFxDone: () => void
}

/**
 * 나레이션 패널 대상 라인 (표시 룰 R1~R3의 묶음 재료 — decisions/0022).
 * player 채널 전 kind 전수, 예외 둘: 입력 에코 · 승인 서술(그 박자는 판정 카드 소유)
 */
const isPanelLine = (e: LogEntry) =>
  e.channel === 'player' && e.kind !== 'input' && !(e.cue?.type === 'verdict' && e.cue.verdict === 'approve')

export default function GameScreenContainer({ onBackToTitle, onEndingFxDone }: GameScreenContainerProps) {
  const phase = useGameStore(selectPhase)
  const game = useGameStore((s) => s.game)
  const narrative = useGameStore((s) => s.narrative)
  const combat = useGameStore((s) => s.combat)
  const freeAction = useGameStore((s) => s.freeAction)
  const log = useGameStore((s) => s.log)
  const fxCutoffId = useGameStore((s) => s.fxCutoffId)
  const canMove = useGameStore(selectCanMove)
  const canPersuade = useGameStore(selectCanPersuade)
  const canAdvanceFloor = useGameStore(selectCanAdvanceFloor)
  const canRollDice = useGameStore(selectCanRollDice)
  const hasUnseenNotes = useGameStore(selectHasUnseenNotes)
  const pendingRollDc = useGameStore((s) => s.pendingRoll?.dc ?? null) // 판정 대기 카드 DC 표기

  // ── 나레이션 게이트 (ali 원칙 2026-08-06: 이동 → 암전 → 나레이션 전부 출력 → 씬 렌더
  // → 후속 행동) ──────────────────────────────────────────────────────────────
  // 게이트는 "**검사 시점까지 공개된** 서술의 기대 텍스트"가 타이핑 완료됐는지를 본다.
  // 화면 표시 텍스트와 비교하면 안 된다 — 큐가 공개 마커를 소화하고 같은 틱에 다음
  // 이벤트를 검사하므로, React가 새 서술을 패널에 적용하기 전이라 이전 서술(이미 완료)
  // 기준으로 게이트가 열려 도착 서술 타이핑 중에 함정·판정 연출이 선행했다 (ali 리포트).
  // 기대 텍스트 계산은 표시 룰 R1과 같은 식 — 공개 라인이 없으면 씬 빌드업(이동 도착
  // 인트로 등, 아래 sceneBuildupRef) 또는 현재 표시 목표(panelTargetRef)를 기다린다
  const [narrationDone, setNarrationDone] = useState<string | null>(null)
  const logRef = useRef(log)
  const burstIdRef = useRef(Number.MAX_SAFE_INTEGER)
  const panelTargetRef = useRef<string | null>(null)
  const sceneBuildupRef = useRef<string | null>(null)
  const fxGate = useCallback(
    (event: FxEvent, revealedLogId: number) => {
      if (!isNarrationGatedFx(event)) return true
      const lines = logRef.current.filter(
        (e) => isPanelLine(e) && e.id > burstIdRef.current && e.id <= revealedLogId,
      )
      const expected =
        lines.length > 0
          ? formatNarration(lines.map(plainText).join('\n'))
          : (sceneBuildupRef.current ?? panelTargetRef.current)
      return expected === null || expected === narrationDone
    },
    [narrationDone], // 완료 시점마다 식별자 갱신 → 큐가 보류 이벤트 승격을 재시도한다
  )
  const onNarrationDone = useCallback((text: string) => setNarrationDone(text), [])

  // FX 큐를 뷰모델보다 먼저 만든다 — 로그 공개 상한(revealedLogId)·미터 보정이 vm 유도 입력이다
  const fx = useFxQueue(fxGate)

  // GM verdict 응답 대기 — persuade 왕복 동안 판정 대기 카드(전체 차단)를 띄우는 근거.
  // 스토어 busy는 rollDice·newGame과 공유라 UI 경계(제출 시점을 아는 곳)에서 추적한다.
  // 입력은 busy로 이미 잠기므로 중복 제출로 플래그가 어긋날 경로는 없다
  const [awaitingVerdict, setAwaitingVerdict] = useState(false)

  // 미터 표시 보정 — 아직 재생 안 된 연출의 HP 변화량을 역적용 (바가 연출 시점에 움직인다)
  const hpAdjust = useMemo(() => pendingHpAdjust(fx.pendingEvents), [fx.pendingEvents])
  // 처치 연출 대기 중엔 그 몬스터를 잔류 표시 — 막타 굴림 동안 스프라이트·체력바가 즉시
  // 사라지지 않는다. 대상 id는 대기 중인 처치 이벤트가 직접 나른다 (큐 = 단일 소스)
  const pendingDefeat = fx.pendingEvents.find((event) => event.type === 'monster-defeat')
  const lingeringMonsterId = (pendingDefeat?.type === 'monster-defeat' ? pendingDefeat.monsterId : null) ?? null

  const busy = useGameStore((s) => s.busy)

  const move = useGameStore((s) => s.move)
  const goNextFloor = useGameStore((s) => s.goNextFloor)
  const attack = useGameStore((s) => s.attack)
  const monsterAct = useGameStore((s) => s.monsterAct)
  const defend = useGameStore((s) => s.defend)
  const waitTurn = useGameStore((s) => s.waitTurn)
  const flee = useGameStore((s) => s.flee)
  const resolveTrapHere = useGameStore((s) => s.resolveTrapHere)
  const persuade = useGameStore((s) => s.persuade)
  const rollDice = useGameStore((s) => s.rollDice)
  const declinePendingRoll = useGameStore((s) => s.declinePendingRoll)
  const advanceDescription = useGameStore((s) => s.advanceDescription)
  const collectClue = useGameStore((s) => s.collectClue)
  const pickup = useGameStore((s) => s.pickup)
  const markNotesSeen = useGameStore((s) => s.markNotesSeen)
  // 이름이 use*라 react-hooks 린트가 훅으로 오인 — 지역 별칭으로 회피 (core consumeItem 개명과 동일 사유)
  const applyInventoryItem = useGameStore((s) => s.useInventoryItem)

  // 파생 값은 렌더 중 계산 (useEffect 동기화 금지 — AGENTS.md 리뷰 규칙).
  // 입력이 전부 안정 참조라 game 스냅샷이 바뀔 때만 재계산된다
  const vm = useMemo(
    () =>
      game
        ? deriveGameScreenVM({
            game,
            phase,
            narrative,
            combat,
            freeAction,
            log,
            showDevLog: IS_DEV, // dev 채널 로그는 개발 모드에서만 노출 (UI-STORE-GUIDE 4절)
            // 로그 공개는 연출 종료와 동기화 — 백로그(경계 이전)는 항상 공개 (fxQueue 참조)
            revealUpToId: Math.max(fx.revealedLogId, fxCutoffId),
            canMove,
            canPersuade,
            canAdvanceFloor,
            canRollDice,
            hasUnseenNotes,
            pendingRollDc,
            playerHpAdjust: hpAdjust.player,
            monsterHpAdjust: hpAdjust.monster,
            lingeringMonsterId,
          })
        : null,
    [game, phase, narrative, combat, freeAction, log, fx.revealedLogId, fxCutoffId, canMove, canPersuade, canAdvanceFloor, canRollDice, hasUnseenNotes, pendingRollDc, hpAdjust, lingeringMonsterId],
  )

  // ── 나레이션 패널 표시 룰 (ali 지시 2026-08-06 — 명시 룰로 재정리, decisions/0022) ──
  // 패널 = "마지막 행동의 서술". 상태 캐시(revealGroup) 대신 매 렌더 로그에서 파생한다 —
  // 캐시·지연 소비가 얽혀 "묵은 씬 묘사가 새 묘사로 오인되는" 창이 열리던 것이
  // 이동 폴백 깜빡임·굴림 시 인트로 재타이핑의 공통 원인이었다.
  //
  //   R1. 묶음-내 공개 라인이 있으면 그것을 표시한다 — 공개가 진행될수록 이어 붙는다
  //       (이어 타이핑). 공개 게이트(revealUpTo)가 곧 연출 동기화라 별도 홀드 없음
  //   R2. 묶음-내 라인이 전부 공개 대기면 직전 표시를 유지한다 — 씬 묘사로 후퇴 금지
  //       (도착·판정 서술이 오는 중에 폴백이 끼어드는 깜빡임의 구조적 차단).
  //       예외: 큐 선두가 나레이션 게이트 대상이면 R3로 — 그 연출은 씬 묘사(인트로)
  //       타이핑이 빌드업이다 (상호 대기 방지, 공개 라인이 같은 텍스트로 이어받는다)
  //   R3. 묶음이 비면 씬 묘사를 표시한다 — 단 씬 리셋 무장(이동·층 이동) 또는 같은
  //       렌더의 묘사 변경 때만 적용하고, 그 외에는 직전 표시를 유지한다 (무변화 행동이
  //       직전 서술을 지우거나 인트로를 재타이핑하지 않게)
  //
  // 묶음(batch) = 행동 디스패치 시점 경계(burstStartId) 이후의 패널 대상 라인.
  // 패널 대상 = player 채널 전 kind 전수 — 예외 둘: 입력 에코(kind input), 승인 서술
  // (verdict approve cue — 주사위 대기 동안 패널은 판정 카드 뒤라 승격이 무의미하고,
  // 반응 묘사가 굴림 전에 결과처럼 읽힌다. 그 박자는 판정 카드 소유 — 굴림 후 결과
  // 서술이 이어받는다. 거절 서술은 카드가 닫힌 뒤 읽는 결과라 표시)
  const [burstStartId, setBurstStartId] = useState(Number.MAX_SAFE_INTEGER)
  const revealUpTo = Math.max(fx.revealedLogId, fxCutoffId)
  const batch = log.filter((e) => isPanelLine(e) && e.id > burstStartId)
  const revealedBatch = batch.filter((e) => e.id <= revealUpTo)
  const batchPending = batch.length > revealedBatch.length

  const sceneText = vm ? formatNarration(vm.scene.description) : null
  const [prevSceneText, setPrevSceneText] = useState(sceneText)
  const [shownNarration, setShownNarration] = useState<string | null>(null)
  // 씬 리셋 무장 — 노드 이동은 텍스트가 같아도 도착 표시다 (빈 노드끼리 층 분위기 문구가
  // 동일해 텍스트 비교로는 안 잡힌다). 이동·층 이동 핸들러가 무장, 도착 표시 적용 시 해제
  const [sceneResetArmed, setSceneResetArmed] = useState(false)
  // 재방문 도착 나레이션 타이핑 생략 — 이동 시점에 방문 여부로 무장, 다음 표시 변경
  // 1회에만 적용 후 해제. 이동 외 행동은 핸들러가 무장을 풀어 일반 타이핑 유지
  const [instantArmed, setInstantArmed] = useState(false)
  const [narrationInstant, setNarrationInstant] = useState(false)

  const headGatedWaiting =
    fx.current === null && fx.pendingEvents.length > 0 && isNarrationGatedFx(fx.pendingEvents[0])
  let nextNarration = shownNarration
  if (revealedBatch.length > 0) {
    // R1 — 공개 라인 표시 (추가 공개는 prefix 연장이라 TypewriterText가 이어 타이핑한다)
    nextNarration = formatNarration(revealedBatch.map(plainText).join('\n'))
  } else if (!batchPending || headGatedWaiting) {
    // R3 (R2의 게이트 예외 포함) — 씬 묘사는 무장·같은 렌더의 변경 때만 적용
    if (sceneResetArmed || shownNarration === null || sceneText !== prevSceneText) nextNarration = sceneText
  } // else R2 — 묶음 공개 대기: 직전 표시 유지
  if (nextNarration !== shownNarration) {
    // 렌더 중 파생 조정 (effect+setState 동기화 금지 규칙)
    setShownNarration(nextNarration)
    if (narrationInstant !== instantArmed) setNarrationInstant(instantArmed)
    if (instantArmed) setInstantArmed(false)
  }
  // 씬 묘사 변경은 항상 같은 렌더에서 소비한다 — R1 표시 중의 변경은 배경 변화일 뿐,
  // 나중에 "새 묘사"로 오인되면 안 된다 (묵은 변경의 뒤늦은 적용 = 인트로 재타이핑 원천)
  if (prevSceneText !== sceneText) setPrevSceneText(sceneText)
  // 씬 빌드업 = 아직 적용되지 않은 씬 묘사 (게이트가 공개 라인 없이 기다릴 대상 —
  // 이동 도착 인트로 등). 적용 후에는 panelTarget이 이어받는다
  const sceneBuildup =
    sceneResetArmed || shownNarration === null || sceneText !== prevSceneText ? sceneText : null
  if (sceneResetArmed && nextNarration === sceneText) setSceneResetArmed(false)
  // 게이트가 읽는 최신 값 — paint 전 갱신 (아래 useLiveFx의 enqueue보다 먼저 선언되어
  // 같은 커밋에서 항상 앞서 실행된다). 게이트 호출은 커밋 밖(타이머)에서도 일어나므로
  // 로그·경계·표시 목표를 latest ref로 노출한다
  useLayoutEffect(() => {
    logRef.current = log
    burstIdRef.current = burstStartId
    panelTargetRef.current = nextNarration
    sceneBuildupRef.current = sceneBuildup
  })

  // ── 이동 암전 베일 (ali 피드백 ①) ────────────────────────────────────────
  // 페이드아웃 → 암전 상태에서 새 장소 나레이션 타이핑 → 완료(또는 스킵) 시 페이드인.
  // move-transition 이벤트로 켜지고 새 서술 타이핑이 끝날 때까지 유지 — 전이는 전부
  // 파생 조건이라 렌더 중 조정한다 (effect+setState 동기화 금지 규칙).
  // 대기 판정은 표시 목표(nextNarration) 기준 — 공개 직후의 같은 커밋에서도 베일이
  // 유지되어야 "나레이션 전부 출력 후 씬 렌더" 원칙이 지켜진다 (ali 원칙 2026-08-06)
  const moveActive = fx.current?.type === 'move-transition'
  const narrationPending = nextNarration !== null && nextNarration !== narrationDone
  const [veilLatch, setVeilLatch] = useState(false)
  if (moveActive && !veilLatch) setVeilLatch(true)
  else if (veilLatch && !moveActive && !narrationPending) setVeilLatch(false)
  const moveVeil = moveActive || (veilLatch && narrationPending)

  // 실플레이 연출 구동 — 로그 diff + 상태 diff (매핑·소비 규약은 fx/logFx·fx/useLiveFx).
  // 인카운터 식별은 vm이 이미 확정한 활성 몬스터를 재사용한다 (국면 재판정 금지)

  // 몬스터 턴 자동 진행 — monsterAct() 한 번 = 몬스터 턴 전체(행동은 성격 수치 추첨,
  // decisions/0017). UI가 이어서 호출한다 (docs/UI-STORE-GUIDE.md 액션 규약: "연출 후
  // 이어서" — 페이스는 UI 소유). FX 큐가 빌 때까지 기다렸다가 한 박자 두고 진행.
  // 나레이션 게이트로 보류된 대기 이벤트도 유휴가 아니다 — current만 보면 서술 타이핑 중에
  // 팝인도 전에 몬스터 턴이 진행돼 버린다
  const fxIdle = fx.current === null && fx.pendingEvents.length === 0
  useEffect(() => {
    if (!combat || combat.status !== 'ongoing' || combat.turn !== 'monster' || busy || !fxIdle) return
    const timer = window.setTimeout(() => {
      // 몬스터 턴 서술은 자기 묶음 — 진입 인트로·직전 결과에 이어붙지 않는다 (ali 버그
      // 리포트: 인카운터 인트로 + 우물쭈물 문구가 한 덩이로 재타이핑). 경계는 최신 로그
      // 기준 — effect 클로저의 log는 오래됐을 수 있어 스토어에서 직접 읽는다.
      // 직전 표시는 비우지 않는다 — 몬스터 라인이 공개될 때 교체된다 (그때까지 유지)
      const logNow = useGameStore.getState().log
      setBurstStartId(logNow.length > 0 ? logNow[logNow.length - 1].id : -1)
      monsterAct()
    }, 450)
    return () => window.clearTimeout(timer)
  }, [combat, busy, fxIdle, monsterAct])

  // 엔딩 전환 게이팅 — 큐가 비었고 마지막 로그까지 공개가 따라잡았을 때만 통지한다.
  // 공개 상한 조건이 있어야 "사망 로그가 방출됐지만 아직 큐잉 전"인 순간(레이아웃 effect
  // 이전의 지연 실행 잔여)에 성급히 전환되지 않는다
  const lastLogId = log.length > 0 ? log[log.length - 1].id : -1
  const endingFxDone = fxIdle && Math.max(fx.revealedLogId, fxCutoffId) >= lastLogId
  useEffect(() => {
    if (phase === 'ending' && endingFxDone) onEndingFxDone()
  }, [phase, endingFxDone, onEndingFxDone])
  const monsterVM = vm?.scene.monster ?? null
  const isBossEncounter = monsterVM !== null && game !== null && monsterVM.monsterId === game.boss.monsterId
  // 잔류 표시 중(활성 인카운터 없음)에는 phase가 explore라 kind가 null — 돌입 재발동 없음
  const encounterKind = monsterVM === null || isBossEncounter ? null : phase === 'combat' ? ('combat' as const) : null
  useLiveFx(fx.play, fx.clear, {
    log,
    fxCutoffId,
    floor: game?.currentFloor ?? null,
    floorName: vm?.map.floorName ?? '',
    nodeId: game?.currentNodeId ?? null,
    encounterKey: encounterKind !== null ? `${encounterKind}:${monsterVM!.monsterId}` : null,
    encounterKind,
    monsterId: encounterKind !== null ? monsterVM!.monsterId : null,
    monsterName: monsterVM?.name ?? null,
    bossName: (game && game.monsters[game.boss.monsterId]?.persona?.name) ?? '보스',
    monsterHpById: game?.monsters ?? null, // 처치 판별 (전투 종료 시점 HP 0)
  })

  if (!vm) return null

  // 결과 서술 경계 — 이 시점 이후의 패널 대상 라인만 "마지막 행동의 묶음"이다 (표시 룰
  // R1~R3의 batch 경계). 모든 플레이어 행동 디스패치 직전에 찍는다. 직전 표시는 새 묶음이
  // 공개될 때까지 유지된다 (R2). 몬스터 턴 자동 진행은 위 effect가 자기 경계를 찍는다
  const markNarrationBurst = () => {
    setBurstStartId(log.length > 0 ? log[log.length - 1].id : -1)
  }

  // 뷰모델 행동 식별자 → 스토어 액션 (가능 여부 판정은 스토어/셀렉터가 이미 끝냈다)
  const onAction = (id: GameActionId) => {
    setInstantArmed(false) // 이동 외 행동의 서술 변경은 일반 타이핑 (무장 해제)
    markNarrationBurst()
    switch (id) {
      case 'attack':
        return attack()
      case 'defend':
        return defend()
      case 'combat-wait':
        return waitTurn()
      case 'flee':
        return flee()
      case 'trap-disarm':
        return resolveTrapHere(true)
      case 'trap-pass':
        return resolveTrapHere(false)
      case 'advance-description':
        return advanceDescription()
      case 'pickup':
        return pickup()
      case 'collect-clue':
        return collectClue()
      case 'next-floor': {
        setSceneResetArmed(true) // 이동과 같은 씬 리셋 — 도착 표시는 새 층 씬 묘사로
        goNextFloor()
        // 층 이동 로그는 묶음 제외 — 새 층 도착 묘사는 씬 묘사 경로(FLOOR_AMBIENT)가 맡는다
        const logNow = useGameStore.getState().log
        setBurstStartId(logNow.length > 0 ? logNow[logNow.length - 1].id : -1)
        return
      }
      case 'use-heal-item': {
        // 버튼 노출 조건(회복 아이템 존재)은 derive가 판정 — 여기선 첫 슬롯 해석만
        const slot = game!.player.inventory.findIndex((item) => item?.type === 'potion')
        return slot >= 0 ? applyInventoryItem(slot) : undefined
      }
      default:
        return id satisfies never
    }
  }

  return (
    <GameScreen
      vm={vm}
      fx={fx}
      awaitingVerdict={awaitingVerdict}
      narrationText={shownNarration ?? ''}
      moveVeil={moveVeil}
      onNarrationDone={onNarrationDone}
      narrationInstant={narrationInstant}
      actions={{
        onAction,
        // 재방문 이동은 도착 나레이션 타이핑 생략 — 목적지 방문 여부는 이동 버튼과 같은
        // 근거(moveTargets.visited)로 판정한다
        onMove: (nodeId) => {
          setInstantArmed(vm.scene.moveTargets.some((t) => t.nodeId === nodeId && t.visited))
          setSceneResetArmed(true) // 같은 문구의 빈 노드로 가도 도착 표시는 씬 묘사로
          // 경계는 이동 **전** — 이동이 방출하는 도착 결과(함정 자동 지각·인트로·전투 개시)도
          // 이번 묶음이다 (ali 전수 지시). 인트로는 씬 묘사와 동일 텍스트라 이어쓰기
          // prefix로 자연 합류하고, 빈 노드 이동은 로그가 없어 씬 묘사 경로 그대로다
          markNarrationBurst()
          move(nodeId)
        },
        onFreeAction: (text) => {
          setInstantArmed(false) // 자유행동 결과 서술도 일반 타이핑
          markNarrationBurst()
          setAwaitingVerdict(true)
          void persuade(text).finally(() => setAwaitingVerdict(false))
        },
        onRollDice: () => {
          markNarrationBurst() // 굴림 확정이 결과 서술·정산을 방출한다 (decisions/0013)
          void rollDice()
        },
        onDeclineRoll: () => {
          markNarrationBurst()
          declinePendingRoll()
        },
        onUseItem: applyInventoryItem,
        onNotesSeen: markNotesSeen,
      }}
      onBack={onBackToTitle}
    />
  )
}
