// 노트·단서 획득 + 플레이 이력 축적 (RULES.md 9·10절)
// - 획득한 단서는 '노트'에 기록된다. 기계적 DC 보정은 없고, 유저가 자유행동 프롬프트에
//   활용하는 재료다 (GM이 설득 판정 시 참고).
// - 플레이 이력은 엔딩 에필로그 LLM 생성의 입력 (decisions/0003).

import type { Clue, GameState } from './types'

/** 노트에 기록 한 줄 추가 */
export function addNote(state: GameState, text: string): GameState {
  const next = structuredClone(state)
  next.notes.push(text)
  return next
}

/**
 * 현재 노드에 배치된 단서를 획득 — 노트 기록 + 수집 표시.
 * 단서가 없거나 이미 획득했으면 원본 그대로 반환한다.
 */
export function collectClueAtCurrentNode(state: GameState): { state: GameState; collected?: Clue } {
  const node = state.map[state.currentFloor - 1].nodes.find((n) => n.id === state.currentNodeId)!
  if (!node.clueId) return { state }
  const clue = state.clues.find((c) => c.id === node.clueId)!
  if (clue.collected) return { state }

  const next = structuredClone(state)
  const nextClue = next.clues.find((c) => c.id === clue.id)!
  nextClue.collected = true
  // 단서 서술 디테일은 GM 몫 — core는 식별자 기반 mock 문구로 기록
  next.notes.push(`단서 획득: ${clue.id} (보스의 균열 ${clue.crackId} 관련)`)
  return { state: next, collected: nextClue }
}

/** 설득(교섭·자유행동) 결과 집계 — 성공/실패 횟수 */
export function recordPersuasion(state: GameState, success: boolean): GameState {
  const next = structuredClone(state)
  if (success) next.playHistory.persuasionSuccess++
  else next.playHistory.persuasionFail++
  return next
}

/** 승인된 자유행동 요약 기록 */
export function recordApprovedAction(state: GameState, summary: string): GameState {
  const next = structuredClone(state)
  next.playHistory.approvedActions.push(summary)
  return next
}

/** 설득으로 해소한 몬스터 기록 (처치는 combat이 기록) */
export function recordPersuadedMonster(state: GameState, monsterId: string): GameState {
  if (state.playHistory.persuadedMonsterIds.includes(monsterId)) return state
  const next = structuredClone(state)
  next.playHistory.persuadedMonsterIds.push(monsterId)
  return next
}
