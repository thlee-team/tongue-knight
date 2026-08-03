import { motion } from 'framer-motion'
import { Backpack, NotebookPen, X } from 'lucide-react'
import type { Item } from '@/core/types'

// 노트·인벤토리 — 메뉴바 버튼(N/I)으로 여닫는 씬 위 토글 오버레이 (배치 확정: 상시 표시 안 함).
// 모달별 전용 색(overlay-note/overlay-inventory)으로 어떤 창이 떠 있는지 구분한다

export type OverlayKind = 'note' | 'inventory'

const overlayMotion = {
  initial: { opacity: 0, y: 8 },
  animate: { opacity: 1, y: 0 },
  exit: { opacity: 0, y: 8 },
  transition: { duration: 0.15 },
}

interface OverlayHeaderProps {
  icon: React.ReactNode
  title: string
  onClose: () => void
}

function OverlayHeader({ icon, title, onClose }: OverlayHeaderProps) {
  return (
    <div className="mb-3 flex shrink-0 items-center gap-2">
      <h2 className="overlay-title">
        {icon}
        {title}
      </h2>
      <span className="flex-1" />
      <button type="button" className="btn-pixel btn-pixel-sm btn-pixel-ghost" onClick={onClose}>
        <X size={13} className="mr-1 inline-block align-[-2px]" aria-hidden />
        닫기<span className="key-hint">Esc</span>
      </button>
    </div>
  )
}

interface NoteOverlayProps {
  notes: string[]
  onClose: () => void
}

export function NoteOverlay({ notes, onClose }: NoteOverlayProps) {
  return (
    <motion.div
      {...overlayMotion}
      className="overlay-panel overlay-note"
      role="dialog"
      aria-label="노트"
    >
      <OverlayHeader
        icon={<NotebookPen size={16} className="mr-2 inline-block align-[-2px]" aria-hidden />}
        title="노트 — 얻은 단서"
        onClose={onClose}
      />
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
  onClose: () => void
}

export function InventoryOverlay({ inventory, onClose }: InventoryOverlayProps) {
  return (
    <motion.div
      {...overlayMotion}
      className="overlay-panel overlay-inventory"
      role="dialog"
      aria-label="인벤토리"
    >
      <OverlayHeader
        icon={<Backpack size={16} className="mr-2 inline-block align-[-2px]" aria-hidden />}
        title="인벤토리 — 6칸"
        onClose={onClose}
      />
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
