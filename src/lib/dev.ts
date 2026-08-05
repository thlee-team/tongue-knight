// 치트·디버그·데모 기능의 중앙 dev 플래그 (AGENTS.md 리뷰 규칙 —
// DEV 게이트 없는 디버그 기능이 프로덕션 경로에 들어가면 안 된다)

export const IS_DEV = import.meta.env.DEV

/**
 * DEV 전용 — mock GM의 인위 응답 지연(ms). mock은 즉답이라 비동기 대기 UI(로딩 화면·
 * 판정 대기 카드·에필로그 생성 대기)가 화면에 잡히지 않는다 — LLM 개입 지점에 실제
 * 대기 시간을 재현해 동작을 검증한다 (ali 요청 2026-08-06, gmClientFactory에서 적용)
 */
export const DEV_MOCK_GM_DELAY_MS = 2500

/**
 * 에필로그만 별도 상향 — 요청이 엔딩 확정 순간 선발주되고 잔여 연출 활주로(굴림 FX
 * 3.2초 + 로그 공개 + 전환 페이드 ≈ 4초)가 그 시간을 흡수해, 2.5초로는 "쓰는 중"
 * 대기 상태가 화면에 잡히기 전에 도착해 버린다 (실측 — ali 2026-08-06)
 */
export const DEV_MOCK_GM_EPILOGUE_DELAY_MS = 6000
