import { useMemo, useState } from 'react'
import { AnimatePresence, MotionConfig, motion } from 'framer-motion'
import TitleScreen from '@/components/TitleScreen'
import GameScreenContainer from '@/components/game/GameScreenContainer'
import { FALLBACK_PROLOGUE } from '@/components/game/gameText'
import EndingScreen from '@/components/game/screens/EndingScreen'
import LoadingScreen from '@/components/game/screens/LoadingScreen'
import PrologueScreen from '@/components/game/screens/PrologueScreen'
import ResolutionStage from '@/components/ResolutionStage'
import { plainText } from '@/core/log'
import { useGameStore } from '@/store/gameStore'
import { selectPhase } from '@/store/selectors'

// 화면 플로우: title → loading → prologue → game → ending.
// 국면은 selectPhase 하나로 전환한다 (docs/UI-STORE-GUIDE.md). 스토어 국면 밖의 표시 상태
// 2개(타이틀 복귀, 프롤로그 열람 완료)만 App이 로컬로 가진다 — 게임 규칙과 무관한 연출 상태다.
function App() {
  const phase = useGameStore(selectPhase)
  const log = useGameStore((s) => s.log)
  const ending = useGameStore((s) => s.ending)
  const epilogue = useGameStore((s) => s.epilogue)
  const playHistory = useGameStore((s) => s.game?.playHistory ?? null)
  const busy = useGameStore((s) => s.busy)
  const newGame = useGameStore((s) => s.newGame)
  const loadFrom = useGameStore((s) => s.loadFrom)

  const [atTitle, setAtTitle] = useState(true)
  const [prologueSeen, setPrologueSeen] = useState(false)

  // 로딩 티커 라인 — 생성 상세는 dev 채널로 스트리밍된다 (플레이 화면 로그와 별개 표시)
  const loadingLines = useMemo(
    () => log.filter((entry) => entry.channel === 'dev').map(plainText),
    [log],
  )

  const startAdventure = () => {
    // 진행 중 GM 응답(busy)이 있으면 스토어 newGame이 무시된다 — 로컬 화면 상태만 리셋되어
    // 유령 프롤로그가 뜨지 않도록 여기서도 대칭으로 가드 (Codex 리뷰 P1)
    if (busy) return
    setAtTitle(false)
    setPrologueSeen(false)
    // 시드는 UI 경계에서 시각으로 생성 — core/스토어는 주입받은 시드로만 결정적으로 동작한다
    void newGame(Date.now() % 2147483647)
  }

  let key: string
  let screen: React.ReactNode
  if (atTitle || phase === 'title') {
    key = 'title'
    screen = <TitleScreen onStart={startAdventure} />
  } else if (phase === 'loading') {
    key = 'loading'
    screen = <LoadingScreen lines={loadingLines} />
  } else if (!prologueSeen) {
    // GM 계약에 프롤로그 필드가 아직 없어 폴백 문구를 쓴다 (STATE ali-0803d 협의 중)
    key = 'prologue'
    screen = <PrologueScreen prologue={FALLBACK_PROLOGUE} onStart={() => setPrologueSeen(true)} />
  } else if (phase === 'ending' && ending && playHistory) {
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
        onTitle={() => setAtTitle(true)}
        onLoadFrom={loadFrom}
      />
    )
  } else {
    key = 'game'
    screen = <GameScreenContainer onBackToTitle={() => setAtTitle(true)} />
  }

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
