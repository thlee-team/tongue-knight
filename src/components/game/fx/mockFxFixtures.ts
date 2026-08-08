// FX·화면 데모용 정적 픽스처 — DEV 데모 트리거(FxDemoBar)가 사용한다.
// 로딩·프롤로그 원문은 gm/fallbackContent.ts로 승격됨 — 재수출로 이중 관리 방지 (khai-0804c)

import { LOADING_LINES } from '@/gm/fallbackContent'
import { PROLOGUE } from '@/gm/prologue'
import type { EndingSequenceProps } from './fxEvents'

export const MOCK_LOADING_LINES = LOADING_LINES
export const MOCK_PROLOGUE = PROLOGUE

export const MOCK_ENDING_CLEAR: EndingSequenceProps = {
  ending: { type: 'clear', cause: 'boss-persuaded' },
  epilogue:
    '두목은 곡괭이를 내려놓고 무대로 떠났다. 몬스터들은 광산 관리 조합을 만들었고, 당신의 이름은 계약서 맨 아래 보증인 칸에 남았다. 사례금은 약간이었다. 정말 약간.',
  summary: { reachedFloor: 3, persuasionSuccess: 7, persuasionFail: 3 },
}

export const MOCK_ENDING_DEATH: EndingSequenceProps = {
  ending: { type: 'gameover', cause: 'player-death' },
  epilogue:
    '마지막 순간까지 당신은 말을 멈추지 않았다. 고블린은 훗날 회고했다 — "말은 청산유수였는데, 곤봉이 더 빨랐지."',
  summary: { reachedFloor: 2, persuasionSuccess: 4, persuasionFail: 5 },
}
