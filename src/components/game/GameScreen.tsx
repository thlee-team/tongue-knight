import { useEffect, useState } from 'react'
import { AnimatePresence } from 'framer-motion'
import AutoMapPanel from './AutoMapPanel'
import LogPanel from './LogPanel'
import { InventoryOverlay, NoteOverlay } from './OverlayPanels'
import ScenePanel from './ScenePanel'
import StatusBar, { type OverlayKind } from './StatusBar'
import type { GameScreenVM } from './viewModel'

interface GameScreenProps {
  vm: GameScreenVM
  onBack: () => void
}

// 게임 화면 — ART.md 확정 배치: 좌 지도 / 중앙 1인칭 씬 / 우 로그 / 하단 상태.
// 지금은 정적 뷰모델만 소비한다 (core 연동 시 vm을 GameState에서 유도).
export default function GameScreen({ vm, onBack }: GameScreenProps) {
  const [overlay, setOverlay] = useState<OverlayKind | null>(null)

  const toggleOverlay = (kind: OverlayKind) =>
    setOverlay((prev) => (prev === kind ? null : kind))

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement) return // 자유행동 입력 중에는 단축키 무시
      if (e.key === 'n' || e.key === 'N') toggleOverlay('note')
      else if (e.key === 'i' || e.key === 'I') toggleOverlay('inventory')
      else if (e.key === 'Escape') {
        setOverlay((prev) => {
          if (prev === null) onBack()
          return null
        })
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onBack])

  return (
    <main className="game-screen">
      <AutoMapPanel map={vm.map} />
      <ScenePanel
        scene={vm.scene}
        overlay={
          <AnimatePresence>
            {overlay === 'note' && <NoteOverlay notes={vm.notes} />}
            {overlay === 'inventory' && <InventoryOverlay inventory={vm.inventory} />}
          </AnimatePresence>
        }
      />
      <LogPanel log={vm.log} />
      <StatusBar status={vm.status} activeOverlay={overlay} onToggleOverlay={toggleOverlay} />
    </main>
  )
}
