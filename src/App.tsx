import { useCallback, useEffect, useState } from 'react'
import { AnimatePresence, MotionConfig, motion } from 'framer-motion'
import TitleScreen from '@/components/TitleScreen'
import GameScreenContainer from '@/components/game/GameScreenContainer'
import EndingScreen from '@/components/game/screens/EndingScreen'
import EpilogueWritingScreen from '@/components/game/screens/EpilogueWritingScreen'
import LoadingScreen from '@/components/game/screens/LoadingScreen'
import PrologueScreen from '@/components/game/screens/PrologueScreen'
import ResolutionStage from '@/components/ResolutionStage'
import { PROLOGUE } from '@/gm/prologue'
import { installSfxUnlock } from '@/components/game/sfx/sfxPlayer'
import { playBgm } from '@/components/game/sfx/bgmPlayer'
import { bgmTrackForScreen, IN_GAME, type BgmScreen } from '@/components/game/sfx/bgmTrack'
import { useGameStore } from '@/store/gameStore'
import { selectPhase } from '@/store/selectors'

// 화면 플로우: title → loading → prologue → game → ending.
// 국면은 selectPhase 하나로 전환한다 (docs/UI-STORE-GUIDE.md). 스토어 국면 밖의 표시 상태
// 2개(타이틀 복귀, 프롤로그 열람 완료)만 App이 로컬로 가진다 — 게임 규칙과 무관한 연출 상태다.
function App() {
  // SFX 오디오 컨텍스트 해제 — 첫 유저 제스처(타이틀 클릭 등)에서 깨우고 버퍼를 선로드한다.
  // 게임 화면 진입 후 첫 소리(도착 나레이션 블립)까지 준비를 끝내 두는 위치가 App뿐이다
  useEffect(() => {
    installSfxUnlock()
  }, [])

  const phase = useGameStore(selectPhase)
  const ending = useGameStore((s) => s.ending)
  const epilogue = useGameStore((s) => s.epilogue)
  const playHistory = useGameStore((s) => s.game?.playHistory ?? null)
  const busy = useGameStore((s) => s.busy)
  const newGame = useGameStore((s) => s.newGame)
  const resumeGame = useGameStore((s) => s.resumeGame)
  const hasSavedRun = useGameStore((s) => s.hasSavedRun)
  const loadFrom = useGameStore((s) => s.loadFrom)

  const [atTitle, setAtTitle] = useState(true)
  const [prologueSeen, setPrologueSeen] = useState(false)
  // 엔딩 화면 전환은 잔여 연출(치명타 굴림·피해·로그 공개)이 끝난 뒤에 — 즉시 전환하면
  // 막타 연출이 게임 화면 언마운트로 잘린다 (Codex 리뷰 P1 PR #27). 신호는 컨테이너가 준다
  const [endingFxDone, setEndingFxDone] = useState(false)
  const onEndingFxDone = useCallback(() => setEndingFxDone(true), [])

  const startAdventure = () => {
    // 진행 중 GM 응답(busy)이 있으면 스토어 newGame이 무시된다 — 로컬 화면 상태만 리셋되어
    // 유령 프롤로그가 뜨지 않도록 여기서도 대칭으로 가드 (Codex 리뷰 P1)
    if (busy) return
    setAtTitle(false)
    setPrologueSeen(false)
    setEndingFxDone(false)
    // 시드는 UI 경계에서 시각으로 생성 — core/스토어는 주입받은 시드로만 결정적으로 동작한다
    void newGame(Date.now() % 2147483647)
  }

  const resumeAdventure = () => {
    if (busy) return
    setAtTitle(false)
    setPrologueSeen(true) // 이어하기는 이미 본 판 — 프롤로그를 다시 틀지 않는다
    setEndingFxDone(false)
    resumeGame(Date.now() % 2147483647)
  }

  let key: string
  let screen: React.ReactNode
  if (atTitle || phase === 'title') {
    key = 'title'
    screen = <TitleScreen onStart={startAdventure} canResume={hasSavedRun} onResume={resumeAdventure} />
  } else if (!prologueSeen) {
    // **로딩 분기보다 먼저 온다** — 프롤로그는 고정 텍스트라(src/gm/prologue.ts) 생성을
    // 기다릴 이유가 없고, 도입부를 읽는 시간이 곧 시작 생성 대기를 갚는다. 남은 대기는
    // 이 화면 하단이 맡는다 (worldReady=false → 대기 스트립. ali 결정 2026-08-08).
    // 텍스트는 상수를 직접 쓴다 — narrative를 거치면 생성 완료 시점에 글이 갈아끼워진다
    key = 'prologue'
    screen = (
      <PrologueScreen
        prologue={PROLOGUE}
        worldReady={phase !== 'loading'}
        onStart={() => setPrologueSeen(true)}
      />
    )
  } else if (phase === 'loading') {
    // 프롤로그를 건너뛴 경로(이어하기 등)의 안전판 — 새 게임은 위 분기가 먼저 잡는다
    key = 'loading'
    screen = <LoadingScreen />
  } else if (phase === 'ending' && endingFxDone && ending && playHistory && epilogue === null) {
    // 에필로그 도착 전 — 글쓰기 삽화 단독 화면 (로딩 → 프롤로그와 같은 문법, ali 결정)
    key = 'epilogue-writing'
    screen = <EpilogueWritingScreen />
  } else if (phase === 'ending' && endingFxDone && ending && playHistory) {
    key = 'ending'
    screen = (
      <EndingScreen
        ending={ending}
        epilogue={epilogue}
        summary={{
          reachedFloor: playHistory.reachedFloor,
          persuasionSuccess: playHistory.persuasionSuccess,
          persuasionFail: playHistory.persuasionFail,
        }}
        // 엔딩을 떠나는 모든 경로에서 게이트를 되감는다 — 다음 사망 때 즉시 전환 방지
        onTitle={() => {
          setAtTitle(true)
          setEndingFxDone(false)
        }}
        onLoadFrom={(point) => {
          setEndingFxDone(false)
          loadFrom(point)
        }}
      />
    )
  } else {
    // 엔딩 국면이라도 잔여 연출이 끝날 때까지는 게임 화면을 유지한다 (막타 연출 재생)
    key = 'game'
    screen = <GameScreenContainer onBackToTitle={() => setAtTitle(true)} onEndingFxDone={onEndingFxDone} />
  }

  // BGM — 화면에서 파생한다 (별도 상태 없음). 게임 화면만 컨테이너가 정한다:
  // 탐사↔보스는 **보스 등장 연출이 뜬 뒤에** 갈려야 하는데 그 시점은 표시 계층만 안다
  const bgm = bgmTrackForScreen(key as BgmScreen, ending?.type ?? null)
  useEffect(() => {
    if (bgm !== IN_GAME) playBgm(bgm)
  }, [bgm])

  return (
    <ResolutionStage>
      {/* OS 모션 감소 설정 존중 — framer-motion 트랜지션 전체(화면 전환·모달)에 일괄 적용 */}
      <MotionConfig reducedMotion="user">
      <AnimatePresence mode="wait">
      <motion.div
        key={key}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.35 }}
      >
        {screen}
      </motion.div>
      </AnimatePresence>
      </MotionConfig>
    </ResolutionStage>
  )
}

export default App
