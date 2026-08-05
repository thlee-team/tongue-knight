// 게임 화면 컨테이너 — 스토어 구독(셀렉터) + 뷰모델 유도 + 액션 매핑.
// 화면(GameScreen 이하)은 뷰모델만 소비하고, 스토어 접점은 이 파일 하나로 모은다
// (docs/UI-STORE-GUIDE.md: 화면은 셀렉터를 읽고 액션만 호출한다).

import { useEffect, useMemo, useState } from 'react'
import { IS_DEV } from '@/lib/dev'
import { useGameStore } from '@/store/gameStore'
import {
  selectCanAdvanceFloor,
  selectCanMove,
  selectCanPersuade,
  selectCanRollDice,
  selectPhase,
} from '@/store/selectors'
import { deriveGameScreenVM } from './deriveViewModel'
import { pendingHpAdjust } from './fx/fxEvents'
import { useFxQueue } from './fx/useFxQueue'
import { useLiveFx } from './fx/useLiveFx'
import GameScreen from './GameScreen'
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
  const pendingRollDc = useGameStore((s) => s.pendingRoll?.dc ?? null) // 판정 대기 카드 DC 표기

  // FX 큐를 뷰모델보다 먼저 만든다 — 로그 공개 상한(revealedLogId)·미터 보정이 vm 유도 입력이다
  const fx = useFxQueue()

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
            pendingRollDc,
            playerHpAdjust: hpAdjust.player,
            monsterHpAdjust: hpAdjust.monster,
            lingeringMonsterId,
          })
        : null,
    [game, phase, narrative, combat, freeAction, log, fx.revealedLogId, fxCutoffId, canMove, canPersuade, canAdvanceFloor, canRollDice, pendingRollDc, hpAdjust, lingeringMonsterId],
  )

  // 실플레이 연출 구동 — 로그 diff + 상태 diff (매핑·소비 규약은 fx/logFx·fx/useLiveFx).
  // 인카운터 식별은 vm이 이미 확정한 활성 몬스터를 재사용한다 (국면 재판정 금지)

  // 몬스터 턴 자동 진행 — attack() 한 번 = 현재 턴 주체의 공격 1회이므로, 몬스터 턴이면
  // UI가 이어서 호출한다 (docs/UI-STORE-GUIDE.md 액션 규약: "연출 후 이어서" — 페이스는
  // UI 소유). FX 큐가 빌 때까지 기다렸다가 한 박자 두고 진행 — 굴림·피격 연출과 겹치지 않는다
  const fxIdle = fx.current === null
  useEffect(() => {
    if (!combat || combat.status !== 'ongoing' || combat.turn !== 'monster' || busy || !fxIdle) return
    const timer = window.setTimeout(attack, 450)
    return () => window.clearTimeout(timer)
  }, [combat, busy, fxIdle, attack])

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

  // 뷰모델 행동 식별자 → 스토어 액션 (가능 여부 판정은 스토어/셀렉터가 이미 끝냈다)
  const onAction = (id: GameActionId) => {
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
        return goNextFloor()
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
      actions={{
        onAction,
        onMove: move,
        onFreeAction: (text) => {
          setAwaitingVerdict(true)
          void persuade(text).finally(() => setAwaitingVerdict(false))
        },
        onRollDice: () => void rollDice(),
        onDeclineRoll: declinePendingRoll,
        onUseItem: applyInventoryItem,
      }}
      onBack={onBackToTitle}
    />
  )
}
