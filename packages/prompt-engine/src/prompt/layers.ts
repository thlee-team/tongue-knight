// 프롬프트 레이어 모델 — 프롬프트 캐싱은 바이트 단위 프리픽스 일치로 동작하므로
// "안정 구간"과 "변동 구간"을 타입으로 분리해 순서를 강제한다 (docs/GM-ENGINE.md 3절).
//
// 안정 구간에 타임스탬프·랜덤 ID가 섞이면 캐시 적중률이 0이 된다.
// assertStable()이 이를 기계로 잡는다.

/** 프롬프트 한 조각. id는 순서 고정과 디버깅에 쓰인다. */
export interface PromptSection {
  id: string
  /** 사람이 읽을 제목. 렌더 시 머리말로 붙는다. 생략하면 본문만 출력. */
  title?: string
  body: string
}

/**
 * 세션 수명 동안 바뀌지 않는 레이어. 이 순서대로 렌더되고 여기까지가 캐시 대상이다.
 * 배열 순서 = 렌더 순서.
 */
export type StableLayers = readonly PromptSection[]

/** 매 턴 달라지는 레이어. 캐시 브레이크포인트 뒤에 붙는다. */
export type VolatileLayers = readonly PromptSection[]

const UNSTABLE_PATTERNS: { pattern: RegExp; label: string }[] = [
  { pattern: /\b\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/, label: 'ISO 타임스탬프' },
  { pattern: /\b1[6-9]\d{11}\b/, label: '밀리초 epoch' },
  {
    pattern: /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/i,
    label: 'UUID',
  },
]

export interface StabilityIssue {
  sectionId: string
  label: string
  sample: string
}

/**
 * 안정 구간에 변동 값이 섞였는지 검사한다.
 * 캐시 미스는 조용히 일어나 비용으로만 드러나므로, 조립 시점에 잡는다.
 */
export function findStabilityIssues(layers: StableLayers): StabilityIssue[] {
  const issues: StabilityIssue[] = []
  for (const s of layers) {
    for (const { pattern, label } of UNSTABLE_PATTERNS) {
      const m = pattern.exec(s.body)
      if (m) issues.push({ sectionId: s.id, label, sample: m[0] })
    }
  }
  return issues
}

export function renderSections(sections: readonly PromptSection[]): string {
  return sections
    .filter((s) => s.body.trim().length > 0)
    .map((s) => (s.title ? `## ${s.title}\n\n${s.body.trim()}` : s.body.trim()))
    .join('\n\n')
}

/** 안정 구간 전체의 지문 — 같은 값이면 캐시 프리픽스가 같다. 테스트·진단용. */
export function stableFingerprint(layers: StableLayers): string {
  const text = renderSections(layers)
  // FNV-1a 32bit — 의존성 없이 결정론적 지문만 필요하다
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h.toString(16).padStart(8, '0')
}
