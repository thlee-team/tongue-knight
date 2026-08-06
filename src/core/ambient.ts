// 특징 없는 노드의 씬 묘사 배분 (decisions/0022).
//
// GM이 판마다 만드는 3줄(GenerateWorldResponse.ambientTexts)을 맵 전체가 나눠 쓴다.
// **어느 노드가 어느 줄을 쓰는지는 저장하지 않는다** — nodeId에서 결정론적으로 계산하므로
// 재방문·되감기·이어하기에서 저절로 같은 줄이 나온다. 배정은 상태가 아니라 계산이다.
//
// (저장했다면 MapNode와 세이브 스키마가 함께 바뀌고 마이그레이션이 붙는다. 같은 결과를
// 위해 치를 값이 아니다.)

/**
 * 만들고 배분할 후보 줄 수 (khai 결정 2026-08-06 — 전 맵 공용 3줄).
 * 생성 요구·누락 판정·화면 배분이 같은 수를 봐야 한다.
 */
export const AMBIENT_COUNT = 3

/**
 * 문자열 → 32비트 지문 (FNV-1a). 의존성 없이 결정론적이기만 하면 되는 자리다.
 * 암호학적 성질은 필요 없다 — 요구는 "같은 입력이면 같은 값, 분포가 한쪽으로 쏠리지 않음".
 */
function fingerprint(text: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h
}

/** 이 노드가 쓸 후보의 인덱스. count가 0 이하면 -1 (고를 것이 없다). */
export function ambientIndexOf(nodeId: string, count: number): number {
  if (!Number.isInteger(count) || count <= 0) return -1
  return fingerprint(nodeId) % count
}

/**
 * 이 노드의 씬 묘사. 후보가 없으면 null — 호출자가 층별 고정 문구로 되돌아간다.
 * 빈 문자열·공백뿐인 후보는 없는 것으로 본다 (GM 생성물이 부분적으로 비는 경우가 있다).
 */
export function ambientTextFor(nodeId: string, texts: readonly string[] | undefined): string | null {
  if (!texts) return null
  const usable = texts.filter((t) => typeof t === 'string' && t.trim().length > 0)
  const i = ambientIndexOf(nodeId, usable.length)
  return i < 0 ? null : usable[i]
}
