// 몬스터 틴트 시스템 (ART.md — 회색조 베이스 다변화): 사전 정의 무드 팔레트에서
// 몬스터 id 해시로 틴트·좌우 반전을 고른다. "랜덤 선택"의 구현은 결정적 해시다 —
// 렌더마다 값이 흔들리지 않고(리렌더 안정), 같은 몬스터는 세션 내내 같은 외형을 유지한다.
// 페르소나 성향과는 연동하지 않는다 (성격 전달은 개체 살펴보기 몫 — ART.md 틴트 절)

/** 무드 팔레트 — multiply 틴트라 밝은 중간톤으로 유지한다 (어두우면 회색조 음영이 뭉개짐) */
export const TINT_PALETTE = [
  { name: 'moss', color: 'oklch(0.75 0.1 135)' },
  { name: 'rust', color: 'oklch(0.75 0.12 60)' },
  { name: 'violet', color: 'oklch(0.75 0.1 300)' },
  { name: 'slate', color: 'oklch(0.75 0.09 250)' },
  { name: 'bone', color: 'oklch(0.82 0.1 95)' },
  { name: 'teal', color: 'oklch(0.76 0.1 190)' },
  { name: 'rose', color: 'oklch(0.76 0.11 15)' },
] as const

export interface MonsterVisual {
  /** CSS 색상 문자열 — 회색조 스프라이트 위 multiply 오버레이 */
  tint: string
  tintName: (typeof TINT_PALETTE)[number]['name']
  /** 좌우 반전 — 조합 축 하나 (베이스 × 틴트 × 반전, ART.md) */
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
  const entry = TINT_PALETTE[hash % TINT_PALETTE.length]
  return { tint: entry.color, tintName: entry.name, flip: ((hash >>> 8) & 1) === 1 }
}
