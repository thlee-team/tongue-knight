// 게임 화면 컨테이너 — 스토어 구독(셀렉터) + 뷰모델 유도 + 액션 매핑.
// 화면(GameScreen 이하)은 뷰모델만 소비하고, 스토어 접점은 이 파일 하나로 모은다
// (docs/UI-STORE-GUIDE.md: 화면은 셀렉터를 읽고 액션만 호출한다).
//
// 표시 페이스는 발화 재생기(useUtterancePlayer)가 소유한다 — docs/DISPLAY-SPEC 확정
// 사양. 기존 fxQueue 게이트·useLiveFx·나레이션 표시 룰 R1~R3·묶음 경계(burst)는 전부
// 재생기로 대체됐다.

import { useCallback, useEffect, useState } from 'react'
import { isHealingItem } from '@/core/inventory'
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
import { deriveArrivalNarration, deriveGameScreenVM } from './deriveViewModel'
import { FLOOR_NAMES } from './gameText'
import { useUtterancePlayer } from './narration/useUtterancePlayer'
import GameScreen from './GameScreen'
import type { GameActionId } from './viewModel'

interface GameScreenContainerProps {
  onBackToTitle: () => void
  /**
   * 엔딩 국면의 잔여 발화·연출이 전부 전달된 시점 통지 — App은 이 신호 후에 엔딩
   * 화면으로 전환한다 (즉시 전환하면 막타 연출이 잘린다, Codex 리뷰 P1 PR #27)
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
  const busy = useGameStore((s) => s.busy)
  const endingActive = useGameStore((s) => s.ending !== null)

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

  // 활성 인카운터 식별 — 스토어 세션 상태에서 직접 유도한다 (보스 제외: 보스 등장은
  // boss-intro cue 전용 연출). 재생기의 임시 신호 어댑터 입력 (cue 신설 협의 전)
  const activeCombatMonsterId = combat !== null && combat.status === 'ongoing' ? combat.monsterId : null
  const isBossCombat = game !== null && activeCombatMonsterId === game.boss.monsterId
  const encounterKey =
    activeCombatMonsterId !== null && !isBossCombat ? `combat:${activeCombatMonsterId}` : null

  // ── 발화 재생기 — 표시 계층 단일 페이스 (DISPLAY-SPEC 1·8절) ──
  const player = useUtterancePlayer({
    log,
    fxCutoffId,
    bossName: (game && game.monsters[game.boss.monsterId]?.persona?.name) ?? '보스',
    floor: game?.currentFloor ?? null,
    floorName: game ? FLOOR_NAMES[game.currentFloor] : '',
    encounterKey,
    monsterId: encounterKey !== null ? activeCombatMonsterId : null,
    monsterName:
      encounterKey !== null && game !== null && activeCombatMonsterId !== null
        ? (game.monsters[activeCombatMonsterId]?.persona?.name ?? null)
        : null,
    monsterHpById: game?.monsters ?? null,
    endingActive,
  })

  // GM verdict 응답 대기 — persuade 왕복 동안 판정 대기 카드(전체 차단)를 띄우는 근거.
  // 스토어 busy는 rollDice·newGame과 공유라 UI 경계(제출 시점을 아는 곳)에서 추적한다
  const [awaitingVerdict, setAwaitingVerdict] = useState(false)

  // 파생 값은 렌더 중 계산 (useEffect 동기화 금지 — AGENTS.md 리뷰 규칙)
  const vm = game
    ? deriveGameScreenVM({
        game,
        phase,
        narrative,
        combat,
        freeAction,
        log,
        showDevLog: IS_DEV, // dev 채널 로그는 개발 모드에서만 노출 (UI-STORE-GUIDE 4절)
        // 로그 공개 = 발화 전달 완료(④)와 동기화 — 백로그(경계 이전)는 항상 공개
        revealUpToId: Math.max(player.deliveredUpTo, fxCutoffId),
        canMove,
        canPersuade,
        canAdvanceFloor,
        canRollDice,
        hasUnseenNotes,
        pendingRollDc,
        playerHpAdjust: player.statAdjust.player,
        monsterHpAdjust: player.statAdjust.monster,
        lingeringMonsterId: player.pendingDefeatMonsterId,
        pendingItemGainIds: player.pendingGainItemIds,
      })
    : null

  // ── 이동 암전 베일 (3절) — 이동 인풋에 켜지고, 도착 발화의 발사(③)가 씬을 공개한다.
  // 전이는 렌더 중 파생 조정 (effect+setState 동기화 금지 — CODING-GUIDE) ──
  const [veilBaseline, setVeilBaseline] = useState<number | null>(null)
  if (veilBaseline !== null && player.fireSeq !== veilBaseline) setVeilBaseline(null)
  const moveVeil = veilBaseline !== null
  // 안전판 — 도착 발화가 전혀 생기지 않는 예외 경로에서 유휴 한 박자 후 해제 (비동기 타이머)
  useEffect(() => {
    if (veilBaseline === null || !player.idle) return
    const timer = window.setTimeout(() => setVeilBaseline(null), 600)
    return () => window.clearTimeout(timer)
  }, [veilBaseline, player.idle])

  // ── 빈 노드 도착 앰비언트 — arrival cue 신설(5절 협의) 전 임시 경로: 이동이 서술
  // 라인을 방출하지 않았으면 다음 렌더의 씬 묘사를 합성 발화로 공급한다 (기록 미공개).
  // 토큰은 무장마다 증가 — feedAmbient의 멱등 가드 (StrictMode 이중 렌더 무해화) ──
  const [ambientReq, setAmbientReq] = useState({ token: 0, armed: false })
  if (ambientReq.armed) {
    // 렌더 중 조정 — 이동 디스패치 다음 렌더에서 새 노드의 묘사를 공급한다.
    // 텍스트는 스토어 스냅샷에서 직접 계산 — 뷰모델 파생 타이밍과 무관 (도착 묘사가
    // 직전 노드 것으로 남는 계열의 어긋남 차단, ali 리포트 2026-08-07)
    setAmbientReq({ token: ambientReq.token, armed: false })
    const st = useGameStore.getState()
    const text = st.game
      ? deriveArrivalNarration(st.game, st.narrative, selectPhase(st), selectCanAdvanceFloor(st))
      : ''
    player.feedAmbient(text, ambientReq.token)
  }

  /** 이동류 디스패치 공통 — 암전 + 방출 결과에 서술이 없으면 앰비언트 합성 무장 */
  const dispatchMove = (action: () => void) => {
    setVeilBaseline(player.fireSeq)
    const before = useGameStore.getState().log.length
    action()
    const emitted = useGameStore.getState().log.slice(before)
    const hasNarratable = emitted.some(
      (e) => e.channel === 'player' && (e.kind === 'narration' || e.cue?.type === 'trap-found'),
    )
    if (!hasNarratable) setAmbientReq((r) => ({ token: r.token + 1, armed: true }))
  }

  // 몬스터 턴 자동 진행 — 발화 대기열이 비어야 다음 행동이 방출된다 (2절 순차 실행).
  // monsterAct() 한 번 = 몬스터 턴 전체 (docs/UI-STORE-GUIDE.md 액션 규약)
  useEffect(() => {
    if (!combat || combat.status !== 'ongoing' || combat.turn !== 'monster' || busy || !player.idle) return
    const timer = window.setTimeout(() => monsterAct(), 450)
    return () => window.clearTimeout(timer)
  }, [combat, busy, player.idle, monsterAct])

  // 엔딩 전환 게이팅 — 재생기가 유휴이고 마지막 로그까지 전달 완료됐을 때만 통지
  const lastLogId = log.length > 0 ? log[log.length - 1].id : -1
  const endingFxDone = player.idle && Math.max(player.deliveredUpTo, fxCutoffId) >= lastLogId
  useEffect(() => {
    if (phase === 'ending' && endingFxDone) onEndingFxDone()
  }, [phase, endingFxDone, onEndingFxDone])

  const onTypingDone = player.onTypingDone
  const onNarrationDone = useCallback((text: string) => onTypingDone(text), [onTypingDone])

  if (!vm) return null

  // 뷰모델 행동 식별자 → 스토어 액션 (가능 여부 판정은 스토어/셀렉터가 이미 끝냈다)
  const onAction = (id: GameActionId) => {
    player.armInstantOnce(false) // 이동 외 행동의 서술은 일반 타이핑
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
      case 'next-floor':
        return dispatchMove(goNextFloor)
      case 'use-heal-item': {
        // 버튼 노출 조건(회복 아이템 존재)은 derive가 판정 — 여기선 첫 슬롯 해석만.
        // 판정 기준은 derive와 같은 isHealingItem이어야 한다 — usable 전체를 잡으면
        // 앞 슬롯의 말빨의 비약을 대신 태운다 (ali 리포트 2026-08-07)
        const slot = game!.player.inventory.findIndex(isHealingItem)
        return slot >= 0 ? applyInventoryItem(slot) : undefined
      }
      default:
        return id satisfies never
    }
  }

  return (
    <GameScreen
      vm={vm}
      awaitingVerdict={awaitingVerdict}
      narration={{
        text: player.panelText,
        instant: player.panelInstant,
        seq: player.panelSeq,
        typing: player.typing,
        awaitingNext: player.awaitingNext,
        idle: player.idle,
        onNext: player.next,
      }}
      liveFx={{ event: player.fxEvent, seq: player.fxSeq }}
      monsterHiddenForPopIn={player.monsterHiddenForPopIn}
      trapSignHidden={player.trapSignHidden}
      moveVeil={moveVeil}
      onNarrationDone={onNarrationDone}
      actions={{
        onAction,
        // 재방문 이동은 도착 나레이션 타이핑 생략 — 목적지 방문 여부는 이동 버튼과 같은
        // 근거(moveTargets.visited)로 판정한다 (▼ 대기는 동일 — 3절)
        onMove: (nodeId) => {
          player.armInstantOnce(vm.scene.moveTargets.some((t) => t.nodeId === nodeId && t.visited))
          dispatchMove(() => move(nodeId))
        },
        onFreeAction: (text) => {
          player.armInstantOnce(false)
          setAwaitingVerdict(true)
          void persuade(text).finally(() => setAwaitingVerdict(false))
        },
        onRollDice: () => void rollDice(),
        onDeclineRoll: declinePendingRoll,
        onUseItem: applyInventoryItem,
        onNotesSeen: markNotesSeen,
      }}
      onBack={onBackToTitle}
    />
  )
}
