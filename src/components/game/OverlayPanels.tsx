import { useRef } from 'react'
import { motion } from 'framer-motion'
import { Eye, NotebookPen, X } from 'lucide-react'
import { useFocusTrap } from '@/lib/useFocusTrap'
import type { MonsterDetailVM } from './viewModel'

// 노트·살펴보기 — 씬 위 토글 오버레이. 노트는 메뉴바 버튼(N), 살펴보기는 씬 몬스터 클릭.
// 인벤토리는 좌측 상시 패널로 승격되어 오버레이가 아니다 (UI 폴리싱 결정 — InventoryPanel).
// 모달별 전용 색(overlay-note/overlay-examine)으로 어떤 창인지 구분한다

export type OverlayKind = 'note' | 'examine'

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
  const panelRef = useRef<HTMLDivElement>(null)
  useFocusTrap(panelRef)
  return (
    <motion.div
      {...overlayMotion}
      ref={panelRef}
      className="overlay-panel overlay-note"
      role="dialog"
      aria-modal="true"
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

interface ExamineOverlayProps {
  detail: MonsterDetailVM
  onClose: () => void
}

/** 개체 살펴보기 — 공개 범위는 RULES.md 3절 (이름/성격/말버릇/생명력/공격력/방어력, 무료·턴 소비 없음) */
export function ExamineOverlay({ detail, onClose }: ExamineOverlayProps) {
  const panelRef = useRef<HTMLDivElement>(null)
  useFocusTrap(panelRef)
  const rows: { label: string; value: string }[] = [
    { label: '성격', value: detail.personality },
    { label: '말버릇', value: detail.habit },
    { label: '생명력', value: `${detail.hp}` },
    { label: '공격력', value: `${detail.attack}` },
    { label: '방어력', value: `${detail.defense}` },
  ]
  return (
    <motion.div
      {...overlayMotion}
      ref={panelRef}
      className="overlay-panel overlay-examine"
      role="dialog"
      aria-modal="true"
      aria-label="개체 살펴보기"
    >
      <OverlayHeader
        icon={<Eye size={16} className="mr-2 inline-block align-[-2px]" aria-hidden />}
        title={`살펴보기 — ${detail.name}`}
        onClose={onClose}
      />
      <dl className="flex max-w-md flex-col gap-2 text-[13px] leading-relaxed">
        {rows.map((row) => (
          <div key={row.label} className="flex gap-3">
            <dt className="font-pixel w-16 shrink-0 text-[--modal-accent]">{row.label}</dt>
            <dd className="text-[--ink-pale]">{row.value}</dd>
          </div>
        ))}
      </dl>
      <p className="font-pixel mt-3 text-xs text-[--ink-dim]">말빨과 운은 겉만 봐서는 가늠할 수 없다.</p>
    </motion.div>
  )
}
