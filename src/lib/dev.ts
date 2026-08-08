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

/**
 * 시작 생성(세계 빌드)만 별도 상향 — 이 대기는 이제 **프롤로그 화면이 겸한다**
 * (WorldbuildProgress: 경과 카운터·진행 바·순환 멘트). 2.5초로는 도입부 첫 문단을
 * 읽기도 전에 끝나서 대기 UI가 화면에 잡히지 않는다 (ali 요청 2026-08-08).
 * 실 LLM은 1분 안팎이라 재현으로도 이쪽이 가깝다
 */
export const DEV_MOCK_GM_WORLDBUILD_DELAY_MS = 10_000

/**
 * mock GM 지시 문법(!승인/!거절/정산/엔딩 직행 — mockDirective.ts) 허용 여부.
 * 지시는 테스터 치트라 DEV·테스트에서만 해석한다 — 프로덕션 mock 경로에서는 자유행동
 * 입력 문자열만으로 엔딩 강제·아이템 지급이 가능해진다 (Codex 리뷰 PR #42 P1)
 */
export const ALLOW_MOCK_GM_DIRECTIVES = import.meta.env.DEV || import.meta.env.MODE === 'test'
