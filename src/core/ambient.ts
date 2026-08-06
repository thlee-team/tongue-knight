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

/**
 * 생성물을 채택 가능한 후보로 정제한다 (RULES.md 8절 — Codex 리뷰 P1 PR #48).
 *
 * 스키마 description은 런타임 제약이 아니다. "비어 있지 않은 문자열 3개"만 지키면
 * 같은 문장 3개도, 개행이 섞인 긴 문단도 그대로 채택됐다 — 전자는 원래의 반복 문제가
 * 그대로 재현되는 것이고 후자는 나레이션 패널 규약(LORE 7절)이 깨지는 것이다.
 *
 * **재요청하지 않고 버린다.** 서술 규약 위반은 반려가 아니라 정제한다는 기존 판단과
 * 같다 (llmGmClient의 trimSentences — 판정 턴 재요청은 8초를 더 쓴다). 여기서 줄이
 * 모자라면 호출자의 누락 보정이 준비된 문구로 메운다.
 *
 * @param maxLineChars 한 줄 상한. 룰셋 값(D20Ruleset.narration.maxLineChars)을 받는다
 */
export function sanitizeAmbient(texts: readonly unknown[] | undefined, maxLineChars: number): string[] {
  if (!Array.isArray(texts)) return []
  const out: string[] = []
  for (const raw of texts) {
    if (typeof raw !== 'string') continue
    // 개행은 합쳐서 살려 본다 — 두 줄로 쓴 것을 통째로 버리기보다 한 줄로 재는 편이 낫다
    const line = raw.replace(/\s*\n\s*/g, ' ').trim()
    if (line.length === 0 || line.length > maxLineChars) continue
    if (out.includes(line)) continue // 중복은 나눠 쓰는 의미가 없다
    out.push(line)
  }
  return out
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
