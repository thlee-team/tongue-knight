import { DoorOpen, NotebookPen, Save, Volume2, VolumeX } from 'lucide-react'
import type { OverlayKind } from './OverlayPanels'
import GmModeBadge from '@/components/GmModeBadge'

interface MenuBarProps {
  activeOverlay: OverlayKind | null
  onToggleOverlay: (kind: OverlayKind) => void
  onBack: () => void
  /** 소리 음소거 토글 — 효과음·BGM 공용 (상태는 audioMute 모듈, localStorage 보존) */
  sfxMuted: boolean
  onToggleSfxMuted: () => void
  /** 확인하지 않은 새 노트 기록 존재 — 노트 버튼 레드닷 (selectHasUnseenNotes) */
  hasUnseenNotes?: boolean
  /** 노트 기록 획득 연출 재생 중 — 노트 버튼 글로우 (note-gain FX, 인벤토리 슬롯 글로우 대칭) */
  noteGainFx?: boolean
  /** DEV 도구 슬롯 — 노트 버튼 왼쪽에 자리한다 (FX 데모 등, 프로덕션에선 undefined) */
  devTools?: React.ReactNode
}

// 최하단 메뉴바 — 타이틀 복귀·자동 저장 안내·노트 토글.
// 인벤토리는 좌측 상시 패널로 승격되어 토글이 없다 (UI 폴리싱 결정).
// 수동 저장/불러오기 버튼은 두지 않는다 (세이브는 노드 진입 시 자동 스냅샷,
// 로드는 사망 엔딩 후 로드 지점 선택으로만 — RULES.md 9절)
export default function MenuBar({ activeOverlay, onToggleOverlay, onBack, sfxMuted, onToggleSfxMuted, hasUnseenNotes = false, noteGainFx = false, devTools }: MenuBarProps) {
  return (
    <footer className="game-menubar">
      <button type="button" className="btn-pixel btn-pixel-sm btn-pixel-ghost" onClick={onBack}>
        <DoorOpen size={13} className="mr-1.5 inline-block align-[-2px]" aria-hidden />
        타이틀로
      </button>

      <button
        type="button"
        className="btn-pixel btn-pixel-sm btn-pixel-ghost"
        aria-pressed={!sfxMuted}
        aria-label={sfxMuted ? '소리 켜기' : '소리 끄기'}
        onClick={onToggleSfxMuted}
      >
        {sfxMuted ? (
          <VolumeX size={13} className="inline-block align-[-2px]" aria-hidden />
        ) : (
          <Volume2 size={13} className="inline-block align-[-2px]" aria-hidden />
        )}
      </button>

      <span className="font-pixel text-xs text-[--ink-dim]">
        <Save size={12} className="mr-1.5 inline-block align-[-2px]" aria-hidden />
        노드 진입 시 자동 저장
      </span>

      <GmModeBadge variant="compact" />

      <span className="flex-1" />

      {devTools}

      <button
        type="button"
        className={`btn-pixel btn-pixel-sm btn-pixel-ghost relative${noteGainFx ? ' fx-slot-gain' : ''}`}
        aria-pressed={activeOverlay === 'note'}
        onClick={() => onToggleOverlay('note')}
      >
        <NotebookPen size={13} className="mr-1.5 inline-block align-[-2px]" aria-hidden />
        노트<span className="key-hint">N</span>
        {hasUnseenNotes && (
          <span className="note-dot" aria-hidden />
        )}
        {hasUnseenNotes && <span className="sr-only">확인하지 않은 새 기록 있음</span>}
      </button>
    </footer>
  )
}
