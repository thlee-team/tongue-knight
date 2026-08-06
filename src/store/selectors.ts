// 게임 화면용 뷰모델 셀렉터 — "지금 어떤 국면인가"를 UI가 아니라 여기서 확정한다.
// 사용 규칙은 docs/UI-STORE-GUIDE.md. 셀렉터는 프리미티브 또는 안정 참조만 반환한다
// (매 호출 새 객체/배열 반환 금지 — AGENTS.md 리뷰 규칙 P1, 무한 리렌더 방지).

import type { GameStore } from './gameStore'
import { canAfford } from '@/core/combat'
import { canAdvanceFloor, currentFloorMap } from '@/core/exploration'
import { canAttempt } from '@/core/freeAction'
import { followUpChainLength } from '@/core/followUp'
import type { MapNode, PlayerState } from '@/core/types'

/** 화면 국면 — 화면 전환은 이 값 하나로 결정한다 */
export type GamePhase =
  | 'title' // 게임 없음 — 타이틀/시작 화면
  | 'loading' // 새 게임 생성 중 (GM 시작 생성 대기)
  | 'explore' // 탐사 — 이동 가능
  | 'description' // 묘사 진행 중 — 리액션(advanceDescription) 가능
  | 'combat' // 전투 — attack/defend/waitTurn/flee/persuade(전투 설득). 보스 포함
  | 'trap-choice' // 함정 — 해제 시도 여부 선택 (resolveTrapHere)
  | 'ending' // 클리어/사망 — 에필로그 + (사망 시) loadFrom

const EMPTY_IDS: readonly string[] = []

export function selectPhase(s: GameStore): GamePhase {
  if (!s.game) return s.busy ? 'loading' : 'title'
  if (s.ending) return 'ending'
  if (s.combat && s.combat.status === 'ongoing') return 'combat'
  if (s.trapSession) return 'trap-choice' // 함정 발견 — 해제 선택 대기

  const game = s.game
  const pending = game.pendingFollowUpEncounter
  // pending 전투(세션 미시작 순간 포함)는 전투 국면 — 세션은 트리거/재발동 규약이 시작한다
  if (pending) return pending.kind === 'trap' ? 'trap-choice' : 'combat'

  const node = nodeOf(s)!
  if ((node.content.type === 'encounter' || node.content.type === 'boss') && !game.resolvedNodeIds.includes(node.id)) {
    if (node.content.type === 'encounter' && node.content.kind === 'trap') return 'trap-choice'
    return 'combat' // 전투·보스 — 세션은 트리거/로드 시 스토어가 시작해 둔다
  }
  if (
    node.content.type === 'description' &&
    (game.followUpProgress[node.id] ?? 0) < followUpChainLength(node.content.followUp)
  ) {
    return 'description'
  }
  return 'explore'
}

/** 현재 노드 (안정 참조 — 같은 game 스냅샷이면 같은 객체) */
export function selectCurrentNode(s: GameStore): MapNode | null {
  return nodeOf(s)
}

/** 현재 노드에서 이동 가능한 인접 노드 id (안정 참조) */
export function selectAdjacentNodeIds(s: GameStore): readonly string[] {
  return nodeOf(s)?.adjacent ?? EMPTY_IDS
}

export function selectPlayer(s: GameStore): PlayerState | null {
  return s.game?.player ?? null
}

/** 자유행동 입력창 활성화 조건 — 선택 가능한 모든 "내 턴"에 열린다 (탐사 포함, RULES.md 3절 가능 시점) */
export function selectCanPersuade(s: GameStore): boolean {
  if (!s.game || s.busy || s.ending !== null || !s.freeAction) return false
  // 전투 중 설득은 3 AP — 플레이어 턴 + AP 전부 필요 (RULES.md 4절, decisions/0017).
  // persuade 액션의 가드와 대칭 — 어긋나면 입력창은 열렸는데 제출이 무시된다
  if (s.combat && s.combat.status === 'ongoing' && (s.combat.turn !== 'player' || !canAfford(s.combat, 'free-action'))) {
    return false
  }
  return canAttempt(s.freeAction) || s.freeAction.phase === 'rejected'
}

/** 주사위 굴림 버튼 활성화 — 승인된 설득의 굴림 확정은 유저의 결정 (RULES.md 3절) */
export function selectCanRollDice(s: GameStore): boolean {
  if (!s.game || s.busy || s.ending !== null || !s.freeAction || !s.pendingRoll) return false
  return s.freeAction.phase === 'awaiting-dice'
}

/** 이동 가능 여부 — 미해결 인카운터·전투·엔딩 중에는 false */
export function selectCanMove(s: GameStore): boolean {
  const phase = selectPhase(s)
  return (phase === 'explore' || phase === 'description') && !s.busy
}

/** 확인하지 않은 노트 기록 존재 여부 — 노트 버튼 레드닷 (markNotesSeen이 소등) */
export function selectHasUnseenNotes(s: GameStore): boolean {
  return (s.game?.notes.length ?? 0) > s.notesSeenCount
}

/** 다음 층 이동 가능 여부 — goNextFloor 액션의 허용 조건과 대칭 (판정은 core 소유) */
export function selectCanAdvanceFloor(s: GameStore): boolean {
  if (!s.game || s.busy || s.ending !== null) return false
  return canAdvanceFloor(s.game)
}

function nodeOf(s: GameStore): MapNode | null {
  if (!s.game) return null
  return currentFloorMap(s.game).nodes.find((n) => n.id === s.game!.currentNodeId) ?? null
}
