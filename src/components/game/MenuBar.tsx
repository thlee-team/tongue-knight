import { Backpack, DoorOpen, NotebookPen, Save } from 'lucide-react'
import type { OverlayKind } from './OverlayPanels'
import type { Item } from '@/core/types'

interface MenuBarProps {
  inventory: (Item | null)[]
  activeOverlay: OverlayKind | null
  onToggleOverlay: (kind: OverlayKind) => void
  onBack: () => void
}

// 최하단 메뉴바 — 타이틀 복귀·자동 저장 안내·노트/인벤토리 토글.
// 수동 저장/불러오기 버튼은 두지 않는다 (세이브는 노드 진입 시 자동 스냅샷,
// 로드는 사망 엔딩 후 로드 지점 선택으로만 — RULES.md 9절)
export default function MenuBar({
  inventory,
  activeOverlay,
  onToggleOverlay,
  onBack,
}: MenuBarProps) {
  const itemCount = inventory.filter((item) => item !== null).length

  return (
    <footer className="game-menubar">
      <button type="button" className="btn-pixel btn-pixel-sm btn-pixel-ghost" onClick={onBack}>
        <DoorOpen size={13} className="mr-1.5 inline-block align-[-2px]" aria-hidden />
        타이틀로<span className="key-hint">[Esc]</span>
      </button>

      <span className="font-pixel text-xs text-[--ink-dim]">
        <Save size={12} className="mr-1.5 inline-block align-[-2px]" aria-hidden />
        노드 진입 시 자동 저장
      </span>

      <span className="flex-1" />

      <button
        type="button"
        className="btn-pixel btn-pixel-sm btn-pixel-ghost"
        aria-pressed={activeOverlay === 'note'}
        onClick={() => onToggleOverlay('note')}
      >
        <NotebookPen size={13} className="mr-1.5 inline-block align-[-2px]" aria-hidden />
        노트<span className="key-hint">[N]</span>
      </button>
      <button
        type="button"
        className="btn-pixel btn-pixel-sm btn-pixel-ghost"
        aria-pressed={activeOverlay === 'inventory'}
        onClick={() => onToggleOverlay('inventory')}
      >
        <Backpack size={13} className="mr-1.5 inline-block align-[-2px]" aria-hidden />
        인벤토리 {itemCount}/{inventory.length}
        <span className="key-hint">[I]</span>
      </button>
    </footer>
  )
}
