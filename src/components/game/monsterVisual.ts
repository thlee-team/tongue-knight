// 몬스터 외형 결정 (ART.md 종별 스프라이트 절) — 조합 축은 종 × 좌우 반전.
// "랜덤 선택"의 구현은 몬스터 id의 결정적 해시다 — 렌더마다 값이 흔들리지 않고(리렌더
// 안정), 같은 몬스터는 세션 내내 같은 외형을 유지한다.
// [진행 중] 종별 컬러 스프라이트 6종이 들어오면 종 배정(hash % 종 수)이 여기 추가된다 —
// 틴트 시스템은 폐기됨 (ART.md, 회색조 파일럿 삭제)

export interface MonsterVisual {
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
  return { flip: ((hash >>> 8) & 1) === 1 }
}
