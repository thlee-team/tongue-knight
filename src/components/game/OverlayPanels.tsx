import { motion } from 'framer-motion'
import { Backpack, NotebookPen } from 'lucide-react'
import type { Item } from '@/core/types'

// 노트·인벤토리 — 메뉴바 버튼(N/I)으로 여닫는 씬 위 토글 오버레이 (배치 확정: 상시 표시 안 함)

export type OverlayKind = 'note' | 'inventory'

const overlayMotion = {
  initial: { opacity: 0, y: 8 },
  animate: { opacity: 1, y: 0 },
  exit: { opacity: 0, y: 8 },
  transition: { duration: 0.15 },
}

interface NoteOverlayProps {
  notes: string[]
}

export function NoteOverlay({ notes }: NoteOverlayProps) {
  return (
    <motion.div {...overlayMotion} className="overlay-panel" role="dialog" aria-label="노트">
      <h2 className="panel-game-title">
        <NotebookPen size={14} className="mr-1.5 inline-block align-[-2px]" aria-hidden />
        노트 — 얻은 단서
        <span className="key-hint">[N] 닫기</span>
      </h2>
      {notes.length > 0 ? (
        <ul className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto text-[13px] leading-relaxed text-[--ink-pale]">
          {notes.map((note) => (
            <li key={note}>· {note}</li>
          ))}
        </ul>
      ) : (
        <p className="text-[13px] text-[--ink-dim]">아직 기록된 단서가 없다.</p>
      )}
    </motion.div>
  )
}

interface InventoryOverlayProps {
  inventory: (Item | null)[]
}

export function InventoryOverlay({ inventory }: InventoryOverlayProps) {
  return (
    <motion.div {...overlayMotion} className="overlay-panel" role="dialog" aria-label="인벤토리">
      <h2 className="panel-game-title">
        <Backpack size={14} className="mr-1.5 inline-block align-[-2px]" aria-hidden />
        인벤토리 — 6칸
        <span className="key-hint">[I] 닫기</span>
      </h2>
      <div className="grid max-w-md grid-cols-6 gap-2">
        {inventory.map((item, i) => (
          <div
            key={item ? item.id : `empty-${i}`}
            className={item ? 'inv-slot' : 'inv-slot inv-slot--empty'}
            title={item?.description}
          >
            {item && (
              <span className="font-pixel px-1 text-center text-[11px] leading-tight text-[--ink-pale]">
                {item.name}
              </span>
            )}
          </div>
        ))}
      </div>
      <p className="font-pixel mt-3 text-xs text-[--ink-dim]">
        {inventory
          .filter((item): item is Item => item !== null)
          .map((item) => (item.heal !== undefined ? `${item.name} (HP +${item.heal})` : item.name))
          .join(' · ') || '비어 있음'}
      </p>
    </motion.div>
  )
}
