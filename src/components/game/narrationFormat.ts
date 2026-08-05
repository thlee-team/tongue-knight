// GM 서술 가독 분절 (UI 순수 함수) — LLM이 한 문단으로 뽑는 긴 서술을 문장 단위로
// 줄바꿈한다 (ali 결정 2026-08-05: 게임 내레이션 관례 — 한 문장 = 한 줄).
// 렌더 지점(씬 묘사·로그·에필로그)은 white-space: pre-line이라 \n이 곧 줄바꿈이다.
// 원천 해결(프롬프트가 의미 단위 문단을 나누는 것)은 khai 협의 대상 — decisions/0014.
//
// 한계(수용): 인용부호 "안"의 문장 경계 뒤 공백도 분절된다 — 균형 추적은 과설계,
// 캡처·mock 문구에서 오탐 사례가 나오면 그때 규칙을 좁힌다.

/** 문장 종결(.!?…, 닫는 인용부호 동반 가능) + 공백 → 줄바꿈. 기존 줄바꿈은 건드리지 않는다 */
const SENTENCE_BREAK = /([.!?…]['"’”」』)]*)[ \t]+(?=\S)/g

/**
 * 문장 경계만 줄바꿈으로 치환 — trim 없음. 로그 토큰처럼 **한 줄의 조각**에 안전하다
 * (조각 앞뒤 공백을 지우면 인라인 강조 span과의 이음새가 붙어버린다)
 */
export function breakSentences(text: string): string {
  return text.replace(SENTENCE_BREAK, '$1\n')
}

/** 독립 블록(씬 묘사·에필로그)용 — 분절 + 줄 단위 trim + 과잉 빈 줄·꼬리 개행 정리 */
export function formatNarration(text: string): string {
  return breakSentences(text)
    .split('\n')
    .map((line) => line.trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}
