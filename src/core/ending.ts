// 엔딩 판정 (RULES.md 9절) — 엔딩 2종: 클리어 / 사망
// - 보스 처치(HP 0) 또는 설득 성공 즉시 클리어. 추가 설득 페이즈 없음.
// - 플레이어 HP 0 → 즉시 사망 엔딩 (로드 지점 선택은 snapshot.loadSave).
// - 클리어 조건은 "몬스터 문제 해결"(처치 또는 설득) — 처치·설득 동시 성립 시 클리어 우선.
// 에필로그 생성(LLM·폴백)은 GM 경계 몫 — core는 판정만 한다.

import type { GameState } from './types'

export type Ending = 'clear' | 'death'

/** 보스 해소 상태 — 처치/설득/미해결 */
export function bossResolution(state: GameState): 'defeated' | 'persuaded' | null {
  if (state.monsters[state.boss.monsterId].hp === 0) return 'defeated'
  if (state.playHistory.persuadedMonsterIds.includes(state.boss.monsterId)) return 'persuaded'
  return null
}

/** 현재 상태의 엔딩 판정. 엔딩 아님 → null */
export function checkEnding(state: GameState): Ending | null {
  if (bossResolution(state) !== null) return 'clear'
  if (state.player.hp === 0) return 'death'
  return null
}
