// 몬스터 외형 결정 (ART.md 종별 스프라이트 절) — 조합 축은 종 × 좌우 반전.
// "랜덤 선택"의 구현은 몬스터 id의 결정적 해시다 — 렌더마다 값이 흔들리지 않고(리렌더
// 안정), 같은 몬스터는 세션 내내 같은 외형을 유지한다.
// 보스는 이 배정을 타지 않는다 — 전용 일러스트(gameAssets.BOSS_SPRITE) 고정 (ART.md)

/** 종별 컬러 스프라이트 6종 (ART.md 확정 목록 — gameAssets.MONSTER_SPRITES 키와 동일) */
export const MONSTER_SPECIES = ['goblin', 'kobold', 'slime', 'bat', 'mushroom', 'golem'] as const
export type MonsterSpecies = (typeof MONSTER_SPECIES)[number]

export interface MonsterVisual {
  /** 종 배정 — hash % 종 수 (ART.md: 몬스터 → 종 배정은 UI 순수 함수) */
  species: MonsterSpecies
  /** 좌우 반전 — 조합 축 하나 (종 × 반전, ART.md) */
  flip: boolean
}

/** FNV-1a 32비트 — 짧은 id 문자열에도 고르게 퍼지는 가벼운 해시 */
function fnv1a(text: string): number {
  let hash = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return hash >>> 0
}

export function monsterVisualOf(monsterId: string): MonsterVisual {
  const hash = fnv1a(monsterId)
  return {
    species: MONSTER_SPECIES[hash % MONSTER_SPECIES.length],
    flip: ((hash >>> 8) & 1) === 1,
  }
}
