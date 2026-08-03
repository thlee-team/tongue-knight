// FX·화면 데모용 정적 픽스처 — 스토어 연동 전 DEV 데모 트리거가 사용한다

import type { PrologueContent } from '../screens/PrologueScreen'
import type { EndingSequenceProps } from './fxEvents'

export const MOCK_LOADING_LINES = [
  '갱도 22칸을 뚫는 중…',
  '몬스터 다섯 마리가 이력서를 내는 중…',
  '고블린이 말버릇을 고르는 중…',
  '두목의 약점 소문을 심는 중…',
  '광차 선로에 함정을 놓는 중…',
]

export const MOCK_PROLOGUE: PrologueContent = {
  title: '녹슨 곡괭이 광산',
  paragraphs: [
    '한때 은이 쏟아지던 광산이 문을 닫은 지 세 해. 갱도에 눌러앉은 몬스터들 때문에 마을 사람들은 근처에도 가지 못한다.',
    '용사를 부르기엔 돈이 없던 촌장은, 검 대신 혀가 잘 돌아간다는 소문의 기사를 불렀다. 보수는 착수금 없음, 성공 사례금 약간.',
    '당신은 계약서를 대충 읽고 서명했다. 어차피 몬스터도 말이 통하는 상대다 — 아마도.',
  ],
  objective: '광산의 몬스터 문제를 해결하라',
}

export const MOCK_ENDING_CLEAR: EndingSequenceProps = {
  ending: 'clear',
  epilogue:
    '두목은 곡괭이를 내려놓고 무대로 떠났다. 몬스터들은 광산 관리 조합을 만들었고, 당신의 이름은 계약서 맨 아래 보증인 칸에 남았다. 사례금은 약간이었다. 정말 약간.',
  summary: { reachedFloor: 3, persuasionSuccess: 7, persuasionFail: 3 },
}

export const MOCK_ENDING_DEATH: EndingSequenceProps = {
  ending: 'death',
  epilogue:
    '마지막 순간까지 당신은 말을 멈추지 않았다. 고블린은 훗날 회고했다 — "말은 청산유수였는데, 곤봉이 더 빨랐지."',
  summary: { reachedFloor: 2, persuasionSuccess: 4, persuasionFail: 5 },
}
