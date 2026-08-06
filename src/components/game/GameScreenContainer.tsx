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
import { plainText } from '@/core/log'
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

  // 나레이션 게이트 (ali 기획: 서술이 빌드업 — 경고·팝인·획득은 씬 서술 타이핑이 끝나야
  // 터진다). 완료 텍스트는 state(게이트 개폐 신호), 현재 표시 텍스트는 latest ref —
  // 게이트 판정 시점(타이머·enqueue)에 최신 서술과 비교한다. ref는 vm 계산 뒤 렌더에서 갱신
  const [narrationDone, setNarrationDone] = useState<string | null>(null)
  const narrationRef = useRef<string | null>(null)
  const fxGate = useCallback(
    (event: FxEvent) => {
      if (!isNarrationGatedFx(event)) return true
      const text = narrationRef.current
      return text === null || text === narrationDone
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

  // ── 나레이션 패널 = 최근 GM 서술 (ali 확정 2026-08-06 — 교체안) ──────────
  // 마지막 행동이 방출한 narration 로그 묶음을 씬 묘사 **대신** 표시한다 — 행동 결과
  // 서술(살펴보기 '별다른 것은 없었다'·자유행동 판정 서술)이 기록에만 남는 문제의 해소.
  // 경계는 행동 디스패치 시점의 마지막 로그 id (아래 markNarrationBurst). vm.log.entries는
  // 이미 공개 게이트(revealUpToId)를 지난 라인만이라 스포일러 차단이 유지된다
  const [burstStartId, setBurstStartId] = useState(Number.MAX_SAFE_INTEGER)
  // 표시 그룹 = 같은 공개(reveal) 배치로 드러난 묶음-내 라인들. kind는 전부 담되(input
  // 에코 제외 — ali 전수 지시: 함정 해제 판정·정산·전투 개시도 패널에), 새 배치가 오면
  // 이전 그룹을 **교체**한다 (ali 리포트: 인트로에 개시 라인이 누적 합쳐짐 — 기대는
  // "기록의 마지막 서술 단위"). 함께 공개된 라인(판정+결과)은 한 그룹으로 함께 표시된다.
  // 인카운터 인트로 배치는 씬 묘사와 동일 텍스트라 교체 전까지 표시가 이어진다
  const [revealGroup, setRevealGroup] = useState({ upTo: -1, text: '' })
  const revealUpTo = Math.max(fx.revealedLogId, fxCutoffId)
  if (revealUpTo > revealGroup.upTo) {
    // 렌더 중 파생 조정 — 이번에 새로 공개된 묶음-내 라인들로 그룹 교체 (없으면 유지)
    const fresh = log.filter(
      (e) =>
        e.channel === 'player' && e.kind !== 'input' && e.id > burstStartId && e.id > revealGroup.upTo && e.id <= revealUpTo,
    )
    setRevealGroup({ upTo: revealUpTo, text: fresh.length > 0 ? fresh.map(plainText).join('\n') : revealGroup.text })
  }
  const resultNarration = revealGroup.text

  // ── 나레이션 표시 동기화 (ali 피드백 ④) ─────────────────────────────────
  // 씬 서술을 상태 즉시 반영하면 연출(굴림 등)이 끝나기 전에 결과 이후의 서술로 바뀌어
  // 스포일러가 된다. 로그 공개(revealUpTo)와 같은 원칙: FX 큐가 소진될 때까지 이전
  // 서술을 유지한다. 예외 — 큐 선두가 나레이션 게이트 대상이면 즉시 갱신한다 (그 연출이
  // 반대로 새 서술의 타이핑 완료를 기다리는 중이다 — 상호 대기 방지).
  // 표시 우선순위: 결과 묶음 > 씬 묘사 **변경분** > 직전 표시 유지 — 묶음이 비었다고
  // 그대로인 씬 묘사(전투 중 인트로 등)로 되돌리면 긴 인트로가 행동마다 재타이핑된다
  // (ali 버그 리포트 2026-08-06)
  const sceneText = vm ? formatNarration(vm.scene.description) : null
  const [prevSceneText, setPrevSceneText] = useState(sceneText)
  const [shownNarration, setShownNarration] = useState<string | null>(null)
  // 노드 이동은 텍스트가 같아도 씬 리셋이다 — 빈 노드끼리는 층 분위기 문구가 동일해
  // 텍스트 비교로는 변경이 안 잡히고 직전 결과 서술이 눌러앉는다 (ali 리포트 2026-08-06).
  // 이동·층 이동 핸들러가 무장하고, 도착 표시가 적용되면 해제한다
  const [sceneResetArmed, setSceneResetArmed] = useState(false)
  const vmText =
    resultNarration !== ''
      ? formatNarration(resultNarration)
      : sceneResetArmed || sceneText !== prevSceneText || shownNarration === null
        ? sceneText
        : shownNarration
  // 씬 묘사 변경의 소비는 **적용 시점**(아래 블록)에 — 표시 홀드 중 소비하면 홀드 해제 후
  // 새 묘사가 영영 반영되지 않는다. 이미 표시 중인 텍스트와 같아진 변경만 즉시 소비
  if (prevSceneText !== sceneText && sceneText === shownNarration) setPrevSceneText(sceneText)
  const queueBusy = fx.current !== null || fx.pendingEvents.length > 0
  const headGatedWaiting =
    fx.current === null && fx.pendingEvents.length > 0 && isNarrationGatedFx(fx.pendingEvents[0])
  const holdNarration = queueBusy && !headGatedWaiting
  // 재방문 도착 나레이션은 타이핑 생략 (ali 요청 2026-08-06) — 이동 시점에 목적지 방문
  // 여부로 무장(armed)하고, 다음 나레이션 텍스트 변경 1회에만 적용 후 해제한다.
  // 이동 외 서술 변경(살펴보기 등)은 액션 핸들러가 무장을 풀어 일반 타이핑을 유지한다
  const [instantArmed, setInstantArmed] = useState(false)
  const [narrationInstant, setNarrationInstant] = useState(false)
  if (!holdNarration && vmText !== shownNarration) {
    // 렌더 중 파생 조정 (effect+setState 동기화 금지 규칙 — 기존 shownNarration 패턴)
    setShownNarration(vmText)
    if (prevSceneText !== sceneText) setPrevSceneText(sceneText) // 씬 묘사 변경 소비
    if (narrationInstant !== instantArmed) setNarrationInstant(instantArmed)
    if (instantArmed) setInstantArmed(false)
  }
  // 씬 리셋 무장 해제 — 표시 홀드가 걷혀 도착 표시가 반영됐거나(위 블록) 이미 같은
  // 텍스트가 표시 중일 때. 홀드(이동 베일·연출) 동안은 유지해야 도착 시점에 적용된다
  if (sceneResetArmed && !holdNarration) setSceneResetArmed(false)
  // 게이트가 읽는 최신 표시 텍스트 — paint 전 갱신 (아래 useLiveFx의 enqueue보다 먼저
  // 선언되어 같은 커밋에서 항상 앞서 실행된다)
  useLayoutEffect(() => {
    narrationRef.current = shownNarration
  }, [shownNarration])

  // ── 이동 암전 베일 (ali 피드백 ①) ────────────────────────────────────────
  // 페이드아웃 → 암전 상태에서 새 장소 나레이션 타이핑 → 완료(또는 스킵) 시 페이드인.
  // move-transition 이벤트로 켜지고 새 서술 타이핑이 끝날 때까지 유지 — 전이는 전부
  // 파생 조건이라 렌더 중 조정한다 (effect+setState 동기화 금지 규칙)
  const moveActive = fx.current?.type === 'move-transition'
  const narrationPending = shownNarration !== null && shownNarration !== narrationDone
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

  // 결과 서술 경계 — 이 시점 이후 방출·공개된 라인만 "마지막 행동의 결과"로 패널에 오른다.
  // 모든 플레이어 행동 디스패치 직전에 찍고, 직전 결과 표시는 물러난다 (씬 묘사·직전 표시
  // 유지는 아래 vmText 우선순위가 처리). 몬스터 턴 자동 진행은 위 effect가 자기 경계를 찍는다
  const markNarrationBurst = () => {
    setBurstStartId(log.length > 0 ? log[log.length - 1].id : -1)
    setRevealGroup((g) => ({ ...g, text: '' }))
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
