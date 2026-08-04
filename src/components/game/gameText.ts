// 게임 화면 고정 문구 — GM 계약에 없는 텍스트의 폴백 단일 저장소.
// 세계관 설정의 출처는 LORE.md (여기는 코드가 소비하는 최소 사본만 둔다).
// 프롤로그·로딩 멘트는 gm/fallbackContent.ts로 승격됨 (khai-0804c) — 여기 두지 않는다

/** 층별 명칭 (LORE.md 3절 — 1층 입구 갱도 / 2층 중앙 갱도 / 3층 심층 갱도) */
export const FLOOR_NAMES: Record<1 | 2 | 3, string> = {
  1: '입구 갱도',
  2: '중앙 갱도',
  3: '심층 갱도',
}

/** 의뢰 목표 폴백 — 정본은 GM 생성물(prologue.objective), 이건 방어적 기본값 */
export const OBJECTIVE = '광산의 몬스터 문제를 해결하라'

/** 특이사항 없는 노드의 층별 분위기 서술 — GM 계약에 평상시 씬 묘사가 없어 폴백으로 사용 */
export const FLOOR_AMBIENT: Record<1 | 2 | 3, string> = {
  1: '버려진 갱도가 어둠 속으로 이어진다. 벽의 곡괭이 자국이 아직 선명하다.',
  2: '광차 선로가 어지럽게 갈라진다. 무너진 구간 사이로 찬 바람이 새어 나온다.',
  3: '천장이 보이지 않는 거대한 공동. 발소리가 오래 울린다.',
}

/** 씬 배경 플레이스홀더 표기 (에셋 도입 전 — ART.md 층별 배경) */
export function backgroundHintOf(floor: 1 | 2 | 3): string {
  return `${floor}층 ${FLOOR_NAMES[floor]} 배경 640×360`
}
