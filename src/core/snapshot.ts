// 세이브/로드 (RULES.md 9절)
// - 각 노드 진입 시 스냅샷 저장 (부활이 아니라 세이브/로드 개념)
// - 사망 엔딩 출력 후 로드 지점 선택: 해당 인카운터 진입 직전 / 해당 층 처음 / 처음부터
// 저장은 exploration(노드 진입)·initializeGame(시작)에서 수행하고, 복원은 여기서 한다.

import type { GameState, SavedState } from './types'

export type LoadPoint = 'encounter-entry' | 'floor-start' | 'game-start'

/** 현재 상태를 저장용으로 캡처 (saves 제외 깊은 복사) */
export function captureState(state: GameState): SavedState {
  const rest: SavedState & { saves?: undefined } = { ...state, saves: undefined }
  delete rest.saves
  return structuredClone(rest)
}

/** 로드 지점에서 상태 복원 — 세이브 슬롯은 유지되어 재로드가 가능하다 */
export function loadSave(state: GameState, point: LoadPoint): GameState {
  const saved =
    point === 'game-start'
      ? state.saves.gameStart
      : point === 'floor-start'
        ? state.saves.floorStart[state.currentFloor]
        : state.saves.lastNodeEntry
  if (!saved) throw new Error(`로드 지점에 저장이 없음: ${point} (${state.currentFloor}층)`)
  return { ...structuredClone(saved), saves: structuredClone(state.saves) }
}
