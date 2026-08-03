import { useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import TitleScreen from '@/components/TitleScreen'
import GameScreen from '@/components/game/GameScreen'
import { MOCK_GAME_SCREEN_VM } from '@/components/game/mockViewModel'
import ResolutionStage from '@/components/ResolutionStage'

type Screen = 'title' | 'game'

function App() {
  const [screen, setScreen] = useState<Screen>('title')

  return (
    <ResolutionStage>
      <AnimatePresence mode="wait">
      <motion.div
        key={screen}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.35 }}
      >
        {screen === 'title' ? (
          <TitleScreen onStart={() => setScreen('game')} />
        ) : (
          <GameScreen vm={MOCK_GAME_SCREEN_VM} onBack={() => setScreen('title')} />
        )}
      </motion.div>
      </AnimatePresence>
    </ResolutionStage>
  )
}

export default App
