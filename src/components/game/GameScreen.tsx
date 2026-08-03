import { useEffect, useState } from 'react'
import { AnimatePresence } from 'framer-motion'
import AutoMapPanel from './AutoMapPanel'
import ChoicePanel from './ChoicePanel'
import FreeActionPanel from './FreeActionPanel'
import LogPanel from './LogPanel'
import MenuBar from './MenuBar'
import { InventoryOverlay, NoteOverlay, type OverlayKind } from './OverlayPanels'
import ScenePanel from './ScenePanel'
import StatusPanel from './StatusPanel'
import type { GameScreenVM } from './viewModel'

interface GameScreenProps {
  vm: GameScreenVM
  onBack: () => void
}

// 게임 화면 — 상단(지도/씬/로그)은 남는 공간, 하단(상태/행동 선택/자유행동)은 고정 높이로
// 행동 UI의 위상을 보장한다. 씬 비주얼은 정수배 확대만 (ScenePanel). 최하단 메뉴바.
// 지금은 정적 뷰모델만 소비한다 (core 연동 시 vm을 GameState에서 유도).
export default function GameScreen({ vm, onBack }: GameScreenProps) {
  const [overlay, setOverlay] = useState<OverlayKind | null>(null)

  const toggleOverlay = (kind: OverlayKind) =>
    setOverlay((prev) => (prev === kind ? null : kind))

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return // 자유행동 입력 중에는 단축키 무시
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
    <div className="game-stage-wrap">
    <main className="game-screen">
      {/* 단일 그리드 — 1행: 지도/씬/로그, 2행: 상태/자유행동(핵심 입력, 씬과 같은 세로축)/행동 선택 */}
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
      <StatusPanel status={vm.status} />
      <FreeActionPanel freeAction={vm.status.freeAction} />
      <ChoicePanel choices={vm.status.choices} />
      <MenuBar
        inventory={vm.inventory}
        activeOverlay={overlay}
        onToggleOverlay={toggleOverlay}
        onBack={onBack}
      />
    </main>
    </div>
  )
}
