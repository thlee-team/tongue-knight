// 화면 → BGM 트랙 (순수 함수).
//
// 트랙 결정은 **화면 상태에서 파생**한다 — 별도 상태를 두면 전환 누락이 생긴다
// (표시 계층에서 이미 겪은 실패). App이 렌더 분기로 이미 화면 id를 계산하므로 그것을
// 그대로 입력으로 받는다.
//
// 게임 화면(`game`)만 예외로 여기서 정하지 않는다(`'in-game'` 반환) — 탐사/보스는
// **보스 등장 연출이 뜬 뒤에** 갈려야 하는데(음악이 등장을 앞지르면 누설이다) 그
// 시점을 아는 것은 표시 계층(GameScreenContainer)뿐이다. 스토어의 보스 전투 세션은
// 도착 즉시 서기 때문에 근거가 될 수 없다 (gameStore onTriggered — 인트로 낭독 전).

import type { BgmTrack } from './bgmPlayer'

/** App의 렌더 분기 key와 같은 값 */
export type BgmScreen = 'title' | 'prologue' | 'loading' | 'epilogue-writing' | 'ending' | 'game'

/** 게임 화면은 컨테이너가 정한다 — App은 손대지 않는다 */
export const IN_GAME = 'in-game' as const

export function bgmTrackForScreen(
  screen: BgmScreen,
  endingType: 'clear' | 'gameover' | null,
): BgmTrack | null | typeof IN_GAME {
  switch (screen) {
    // 프롤로그·로딩은 타이틀 곡을 이어 간다 — 도입부를 읽는 동안 곡이 끊기면 어색하고,
    // 시작 생성 대기(최대 1분)를 정적으로 두는 것보다 낫다
    case 'title':
    case 'prologue':
    case 'loading':
      return 'title'
    // GM이 에필로그를 쓰는 화면은 정적 — 엔딩 곡은 결과가 나온 뒤에 나온다
    case 'epilogue-writing':
      return null
    case 'ending':
      return endingType === 'clear' ? 'ending-clear' : 'ending-gameover'
    case 'game':
      return IN_GAME
  }
}
