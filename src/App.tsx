import { useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import TitleScreen from '@/components/TitleScreen'
import GameStub from '@/components/GameStub'

type Screen = 'title' | 'game'

function App() {
  const [screen, setScreen] = useState<Screen>('title')

  return (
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
          <GameStub onBack={() => setScreen('title')} />
        )}
      </motion.div>
    </AnimatePresence>
  )
}

export default App
