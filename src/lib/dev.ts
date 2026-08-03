// 치트·디버그·데모 기능의 중앙 dev 플래그 (AGENTS.md 리뷰 규칙 —
// DEV 게이트 없는 디버그 기능이 프로덕션 경로에 들어가면 안 된다)

export const IS_DEV = import.meta.env.DEV
