// 게임 화면 고정 문구 — GM 계약에 아직 없는 텍스트의 폴백 단일 저장소.
// 세계관 설정의 출처는 LORE.md (여기는 코드가 소비하는 최소 사본만 둔다).
// 프롤로그·목표는 GM 시작 생성물로 대체 예정 (GM 인터페이스 확장 협의 중 — STATE ali-0803d)

import type { PrologueContent } from './screens/PrologueScreen'

/** 층별 명칭 (LORE.md 3절 — 1층 입구 갱도 / 2층 중앙 갱도 / 3층 심층 갱도) */
export const FLOOR_NAMES: Record<1 | 2 | 3, string> = {
  1: '입구 갱도',
  2: '중앙 갱도',
  3: '심층 갱도',
}

/** 의뢰 목표 — 타이틀·프롤로그·로그 패널 공통 표기 */
export const OBJECTIVE = '광산의 몬스터 문제를 해결하라'

/** 새 게임 프롤로그 폴백 — GenerateWorldResponse에 프롤로그 필드가 생기면 대체 (ali-0803d) */
export const FALLBACK_PROLOGUE: PrologueContent = {
  title: '녹슨 곡괭이 광산',
  paragraphs: [
    '한때 은이 쏟아지던 광산이 문을 닫은 지 세 해. 갱도에 눌러앉은 몬스터들 때문에 마을 사람들은 근처에도 가지 못한다.',
    '용사를 부르기엔 돈이 없던 촌장은, 검 대신 혀가 잘 돌아간다는 소문의 기사를 불렀다. 보수는 착수금 없음, 성공 사례금 약간.',
    '당신은 계약서를 대충 읽고 서명했다. 어차피 몬스터도 말이 통하는 상대다 — 아마도.',
  ],
  objective: OBJECTIVE,
}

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
