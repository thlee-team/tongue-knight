import { useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import AutoMapPanel from './AutoMapPanel'
import ChoicePanel from './ChoicePanel'
import FreeActionPanel from './FreeActionPanel'
import LogPanel from './LogPanel'
import MenuBar from './MenuBar'
import { ExamineOverlay, InventoryOverlay, NoteOverlay, type OverlayKind } from './OverlayPanels'
import ScenePanel from './ScenePanel'
import StatusPanel from './StatusPanel'
import FxDemoBar, { type ScreenPreview } from './fx/FxDemoBar'
import { MOCK_ENDING_CLEAR, MOCK_ENDING_DEATH, MOCK_LOADING_LINES, MOCK_PROLOGUE } from './fx/mockFxFixtures'
import SceneFxLayer from './fx/SceneFxLayer'
import ScreenFxLayer from './fx/ScreenFxLayer'
import { useFxQueue } from './fx/useFxQueue'
import EndingScreen from './screens/EndingScreen'
import LoadingScreen from './screens/LoadingScreen'
import PrologueScreen from './screens/PrologueScreen'
import { IS_DEV } from '@/lib/dev'
import type { GameActionId, GameScreenVM } from './viewModel'

/** 화면 → 스토어 액션 브리지 — 매핑은 GameScreenContainer가 소유한다 */
export interface GameScreenActions {
  onAction: (id: GameActionId) => void
  onMove: (nodeId: string) => void
  onFreeAction: (text: string) => void
  onUseItem: (slot: number) => void
}

interface GameScreenProps {
  vm: GameScreenVM
  actions: GameScreenActions
  onBack: () => void
}

// 게임 화면 — 상단(지도/씬/로그)은 남는 공간, 하단(상태/자유행동/행동 선택)은 고정 높이로
// 행동 UI의 위상을 보장한다. 씬 비주얼은 정수배 확대만 (ScenePanel). 최하단 메뉴바.
// FX는 아직 DEV 데모 트리거로만 재생한다
// (스토어의 FxEvent 방출은 khai와 조율 — fx/fxEvents.ts 계약 참조, STATE ali-0803c).
export default function GameScreen({ vm, actions, onBack }: GameScreenProps) {
  const [overlay, setOverlay] = useState<OverlayKind | null>(null)
  const [preview, setPreview] = useState<ScreenPreview | null>(null)
  const fx = useFxQueue()

  const fxEvent = fx.current
  const fxSeq = fx.seq
  const verdictFx = fxEvent?.type === 'verdict' ? fxEvent.verdict : null
  // 함정 돌입 = 씬 떨림, reject·피해·보스 등장 = 화면 진동 (ART.md 연출 절 + 피드백)
  const sceneShake = fxEvent?.type === 'encounter-start' && fxEvent.kind === 'trap'
  const screenShake =
    verdictFx === 'reject' || fxEvent?.type === 'boss-intro' || fxEvent?.type === 'damage'
  // 전투·보스 돌입 = 씬 안의 몬스터 스프라이트가 위에서 스프링 낙하로 등장 (seq로 재생마다 리마운트)
  const monsterPopInSeq =
    fxEvent?.type === 'encounter-start' && fxEvent.kind !== 'trap' ? fxSeq : null

  const toggleOverlay = (kind: OverlayKind) =>
    setOverlay((prev) => (prev === kind ? null : kind))

  // 몬스터가 사라지면(처치·해소) 살펴보기 근거도 사라진다 — useEffect 동기화 대신 렌더 중 무효화
  const activeOverlay = overlay === 'examine' && vm.monsterDetail === null ? null : overlay

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return // 자유행동 입력 중에는 단축키 무시
      if (e.key === 'n' || e.key === 'N') toggleOverlay('note')
      else if (e.key === 'i' || e.key === 'I') toggleOverlay('inventory')
      // Esc는 모달 닫기 전용 — 타이틀 복귀까지 겸하면 연타로 게임을 이탈하게 된다
      else if (e.key === 'Escape') setOverlay(null)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  return (
    <div className="game-stage-wrap">
    <main className={screenShake ? 'game-screen fx-shake-screen' : 'game-screen'}>
      {/* 단일 그리드 — 1행: 지도/씬/로그, 2행: 상태/자유행동(핵심 입력, 씬과 같은 세로축)/행동 선택 */}
      <AutoMapPanel map={vm.map} />
      <ScenePanel
        scene={vm.scene}
        fxShake={sceneShake}
        monsterPopInSeq={monsterPopInSeq}
        onMove={actions.onMove}
        onHotspot={actions.onAction}
        onExamineMonster={() => vm.monsterDetail && setOverlay('examine')}
        overlay={
          <>
            <SceneFxLayer event={fxEvent} seq={fxSeq} />
            <AnimatePresence>
              {activeOverlay !== null && (
                <motion.div
                  key="overlay-backdrop"
                  className="overlay-backdrop"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.15 }}
                  onClick={() => setOverlay(null)}
                />
              )}
              {activeOverlay === 'note' && (
                <NoteOverlay notes={vm.notes} onClose={() => setOverlay(null)} />
              )}
              {activeOverlay === 'inventory' && (
                <InventoryOverlay
                  inventory={vm.inventory}
                  onClose={() => setOverlay(null)}
                  onUse={actions.onUseItem}
                />
              )}
              {activeOverlay === 'examine' && vm.monsterDetail && (
                <ExamineOverlay detail={vm.monsterDetail} onClose={() => setOverlay(null)} />
              )}
            </AnimatePresence>
          </>
        }
      />
      <LogPanel log={vm.log} />
      <StatusPanel
        status={vm.status}
        portraitOverride={verdictFx === 'approve' ? 'pleased' : verdictFx === 'reject' ? 'flustered' : null}
        healGlow={fxEvent?.type === 'heal'}
        fxSeq={fxSeq}
      />
      <FreeActionPanel
        freeAction={vm.status.freeAction}
        rejectPulse={verdictFx === 'reject'}
        onSubmit={actions.onFreeAction}
      />
      <ChoicePanel choices={vm.status.choices} onChoose={actions.onAction} />
      <MenuBar
        inventory={vm.inventory}
        activeOverlay={activeOverlay}
        onToggleOverlay={toggleOverlay}
        onBack={onBack}
      />

      <ScreenFxLayer event={fxEvent} seq={fxSeq} />

      {/* DEV 전용 — 연출 데모 트리거 + 화면 미리보기 (스토어 연동 전 검증 장치) */}
      {IS_DEV && preview !== null && (
        <div className="absolute inset-0 z-[60] overflow-hidden">
          {preview === 'loading' && <LoadingScreen lines={MOCK_LOADING_LINES} />}
          {preview === 'prologue' && (
            <PrologueScreen prologue={MOCK_PROLOGUE} onStart={() => setPreview(null)} />
          )}
          {preview === 'ending-clear' && (
            <EndingScreen
              {...MOCK_ENDING_CLEAR}
              onTitle={() => setPreview(null)}
              onLoadFrom={() => setPreview(null)}
            />
          )}
          {preview === 'ending-death' && (
            <EndingScreen
              {...MOCK_ENDING_DEATH}
              onTitle={() => setPreview(null)}
              onLoadFrom={() => setPreview(null)}
            />
          )}
          <button
            type="button"
            className="btn-pixel btn-pixel-sm btn-pixel-ghost absolute left-2 top-2 z-10"
            onClick={() => setPreview(null)}
          >
            데모 닫기
          </button>
        </div>
      )}
      {IS_DEV && preview === null && <FxDemoBar fx={fx} onPreview={setPreview} />}
    </main>
    </div>
  )
}
