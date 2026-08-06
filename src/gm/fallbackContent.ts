// 하드코딩 서사 콘텐츠 + GM 실패 폴백 (RULES.md 10절 폴백 계층의 최종 안전망 텍스트)
// 톤·설정은 LORE.md를 따른다 (광산 던전·말빨 기사·"약간"의 사례금).
// 원문은 ali의 화면 데모 픽스처(components/game/fx/mockFxFixtures.ts)에서 승격했다.

import type { EndingInfo } from '@/core/ending'
import type { PlayHistory } from '@/core/types'
import type { WorldPrologue } from './types'

/**
 * 로딩 화면 진행 멘트 — 지금은 하드코딩 순환.
 * [추후] 월드 생성 프롬프트의 단계 구성이 확정되면 생성 단계별 멘트로 대체한다
 */
export const LOADING_LINES: string[] = [
  '갱도 22칸을 뚫는 중…',
  '몬스터 다섯 마리가 이력서를 내는 중…',
  '고블린이 말버릇을 고르는 중…',
  '두목의 약점 소문을 심는 중…',
  '광차 선로에 함정을 놓는 중…',
]

/**
 * 프롤로그 — 지금은 하드코딩(mock GM이 이 값을 반환).
 * [추후] 실제 GM의 시작 생성이 이번 판 세계에 맞춰 생성한다 (GenerateWorldResponse.prologue)
 */
export const FALLBACK_PROLOGUE: WorldPrologue = {
  title: '녹슨 곡괭이 광산',
  paragraphs: [
    '한때 은이 쏟아지던 광산이 문을 닫은 지 세 해. 갱도에 눌러앉은 몬스터들 때문에 마을 사람들은 근처에도 가지 못한다.',
    '용사를 부르기엔 돈이 없던 촌장은, 검 대신 혀가 잘 돌아간다는 소문의 기사를 불렀다. 보수는 착수금 없음, 성공 사례금 약간.',
    '당신은 계약서를 대충 읽고 서명했다. 어차피 몬스터도 말이 통하는 상대다 — 아마도.',
  ],
  objective: '광산의 몬스터 문제를 해결하라',
}

/**
 * 특징 없는 노드의 씬 묘사 — mock GM이 반환하고, 실제 GM 생성이 비면 화면이 이걸 쓴다
 * (decisions/0022). 전 맵 공용 3줄이고 배분은 core가 nodeId로 계산한다.
 *
 * 규칙(khai): "볼 것 없다"는 인상만 남기고 **사건·물건·존재를 등장시키지 않는다** —
 * 무언가 있을 것 같은 여운을 주면 플레이어가 헛걸음한다. 한 줄 30자 이내(LORE 7절).
 */
export const FALLBACK_AMBIENT: string[] = [
  '먼지 쌓인 갱도가 이어진다.',
  '눈에 걸리는 것이 없다.',
  '발소리만 낮게 울린다.',
]

/**
 * 탐사(비인카운터) 장면 자유행동의 GM 실패 폴백 서술 — 상대를 전제하지 않는다.
 * 인카운터의 준비 폴백(encounterDetails[].fallback)과 별개다: 해소된 노드·묘사·빈 칸의
 * 자유행동에 노드 ID가 같다는 이유로 상대를 전제한 인카운터 폴백을 쓰면 안 된다
 * (RULES.md 3절 가능 시점, Codex 리뷰 PR #25)
 */
// 폴백도 approve + diceRoll이라 이 멘트 뒤에 굴림이 이어진다 — 단정형이 아니라 여지를 남긴다
export const FALLBACK_EXPLORE_NARRATION = '아무 일도 일어나지 않는다 — 아직은.'

/**
 * 에필로그 폴백 — 엔딩 에필로그는 GM이 플레이 이력을 보고 생성하는 게 정본이고,
 * 이건 GM 실패·시간 초과 시 어떤 판에든 들어맞는 범용 문구다. 변형 중 랜덤 1개 출력.
 */
// 클리어는 보스 처치·설득 둘 다 포함하고(core/ending.ts), 사망 원인도 전투·함정·설득 대가로
// 다양하다 — 모든 변형은 해소·사망 방식을 특정하지 않는 중립 문구여야 한다 (Codex 리뷰 PR #20)
export const FALLBACK_EPILOGUES: Record<EndingInfo['type'], string[]> = {
  clear: [
    '광산에는 다시 곡괭이 소리가 울린다. 안에서 무슨 일이 있었는지 마을 사람들이 물을 때마다 당신은 웃기만 했고, 소문은 알아서 부풀었다.',
    '혓바닥 전사는 광산을 되찾았다. 마을에 도는 무용담은 절반쯤 과장이지만, 굳이 정정하지 않기로 했다.',
    '몬스터 문제는 해결되었다. 촌장은 계약서의 "성공 사례금 약간" 조항을 짚으며 정말 약간만 내밀었다. 다음부터는 계약서를 제대로 읽기로 했다.',
    '갱도의 몬스터 문제는 어떤 식으로든 해결되었다. 촌장이 비결을 물었지만, 당신은 영업 비밀이라고만 답했다.',
  ],
  // gameover는 사망 외에도 GM 강제 종료(도망 승인 등)를 포함한다 (decisions/0011) —
  // 변형은 죽음을 특정하지 않는 "이야기가 끝났다" 톤을 유지한다
  gameover: [
    '혓바닥 전사의 모험은 광산 어딘가에서 끝났다. 다음 모험가는 말주변이 더 낫기를.',
    '광산은 수다스러운 손님을 오래 붙잡아두지 않았다. 당신의 이야기는 갱도 어딘가에서 끝났다.',
    '광산은 조용해졌고, 당신도 조용해졌다. 마을 게시판에는 다음 날 의뢰서가 다시 붙었다 — 이번에는 "말재주 무관"이라는 조건과 함께.',
  ],
}

/**
 * 폴백 에필로그 선택 — 플레이 이력에서 유도한 결정적 인덱스.
 * 게임 진행 RNG를 쓰면 GM 성공/실패 여부에 따라 소비 횟수가 갈려 로드 후 d20 결과가
 * 비결정적으로 달라진다 (Codex 리뷰 PR #20) — 장식용 선택은 RNG 없이 상태에서 유도한다.
 * 판마다 이력이 다르므로 출력 다양성은 유지된다.
 */
export function pickFallbackEpilogue(ending: EndingInfo, history: PlayHistory): string {
  const pool = FALLBACK_EPILOGUES[ending.type]
  const index =
    (history.persuasionSuccess * 7 +
      history.persuasionFail * 5 +
      history.reachedFloor * 3 +
      history.defeatedMonsterIds.length * 2 +
      history.persuadedMonsterIds.length +
      history.approvedActions.length) %
    pool.length
  return pool[index]
}
