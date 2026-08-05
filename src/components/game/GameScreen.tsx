import { useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { Terminal } from 'lucide-react'
import AutoMapPanel from './AutoMapPanel'
import DevGmDirectiveOverlay from './DevGmDirectiveOverlay'
import FreeActionPanel from './FreeActionPanel'
import InventoryPanel from './InventoryPanel'
import LogPanel from './LogPanel'
import MenuBar from './MenuBar'
import { ExamineOverlay, NoteOverlay, type OverlayKind } from './OverlayPanels'
import ScenePanel from './ScenePanel'
import StatusPanel from './StatusPanel'
import FxDemoBar, { type ScreenPreview } from './fx/FxDemoBar'
import { MOCK_ENDING_CLEAR, MOCK_ENDING_DEATH, MOCK_LOADING_LINES, MOCK_PROLOGUE } from './fx/mockFxFixtures'
import SceneFxLayer from './fx/SceneFxLayer'
import ScreenFxLayer from './fx/ScreenFxLayer'
import type { FxController } from './fx/useFxQueue'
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
  /** 승인된 설득의 주사위 굴림 확정 (RULES.md 3절 — awaitingDice일 때만 유효) */
  onRollDice: () => void
  onUseItem: (slot: number) => void
}

interface GameScreenProps {
  vm: GameScreenVM
  /** FX 재생 컨트롤러 — 라이브 구동(로그·상태 diff 큐잉)은 컨테이너의 useLiveFx가 소유 */
  fx: FxController
  actions: GameScreenActions
  onBack: () => void
}

// 게임 화면 — 상단(지도/씬/로그)은 남는 공간, 하단(상태/자유행동/행동 선택)은 고정 높이로
// 행동 UI의 위상을 보장한다. 씬 비주얼은 가로 풀블리드 연속 스케일 (ScenePanel). 최하단 메뉴바.
// FX는 로그 스트림·상태 diff에서 구동된다 (ali-0804c 합의 — 매핑은 fx/logFx).
// DEV 데모 트리거(FxDemoBar)는 연출 단독 검증용으로 유지한다
export default function GameScreen({ vm, fx, actions, onBack }: GameScreenProps) {
  const [overlay, setOverlay] = useState<OverlayKind | null>(null)
  const [preview, setPreview] = useState<ScreenPreview | null>(null)
  // DEV — mock GM 지시 도우미 모달 + 레시피 → 자유행동 입력창 채움 (MOCK-GM-GUIDE 요약본)
  const [gmGuideOpen, setGmGuideOpen] = useState(false)
  const [directivePreset, setDirectivePreset] = useState<{ text: string; seq: number } | null>(null)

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
  // 몬스터 피격 = 스프라이트 플래시+떨림 (피해 숫자는 SceneFxLayer가 같은 이벤트로 재생)
  const monsterHitSeq = fxEvent?.type === 'monster-hit' ? fxSeq : null

  const toggleOverlay = (kind: OverlayKind) =>
    setOverlay((prev) => (prev === kind ? null : kind))

  // 몬스터가 사라지면(처치·해소) 살펴보기 근거도 사라진다 — useEffect 동기화 대신 렌더 중 무효화
  const activeOverlay = overlay === 'examine' && vm.monsterDetail === null ? null : overlay
  const anyModalOpen = activeOverlay !== null || gmGuideOpen

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return // 자유행동 입력 중에는 단축키 무시
      if (e.key === 'n' || e.key === 'N') toggleOverlay('note')
      // Esc는 모달 닫기 전용 — 타이틀 복귀까지 겸하면 연타로 게임을 이탈하게 된다
      else if (e.key === 'Escape') {
        setOverlay(null)
        setGmGuideOpen(false)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  return (
    <div className="game-stage-wrap">
    <main className={screenShake ? 'game-screen fx-shake-screen' : 'game-screen'}>
      {/* 단일 그리드 — 1행: 지도/씬/로그, 2행: 상태/자유행동(핵심 입력, 씬과 같은 세로축)/행동 선택 */}
      {/* 좌측 열 — 지도(남는 높이) + 상시 인벤토리 (모달에서 승격, 회복 물약 즉시 사용 동선) */}
      <div className="area-map flex min-h-0 flex-col gap-[6px]">
        <AutoMapPanel map={vm.map} />
        <InventoryPanel inventory={vm.inventory} onUse={actions.onUseItem} />
      </div>
      <ScenePanel
        scene={vm.scene}
        fxShake={sceneShake}
        monsterPopInSeq={monsterPopInSeq}
        monsterHitSeq={monsterHitSeq}
        // 판정 대기 카드는 승인 스탬프 등 연출이 끝난 뒤 등장 (재생 중에는 숨김)
        dicePrompt={fxEvent === null ? vm.scene.dicePrompt : null}
        onRollDice={actions.onRollDice}
        onMove={actions.onMove}
        onAction={actions.onAction}
        onExamineMonster={() => vm.monsterDetail && setOverlay('examine')}
        overlay={
          <>
            <SceneFxLayer event={fxEvent} seq={fxSeq} sceneHasMonster={vm.scene.monster !== null} />
            <AnimatePresence>
              {anyModalOpen && (
                <motion.div
                  key="overlay-backdrop"
                  className="overlay-backdrop"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.15 }}
                  onClick={() => {
                    setOverlay(null)
                    setGmGuideOpen(false)
                  }}
                />
              )}
              {activeOverlay === 'note' && (
                <NoteOverlay notes={vm.notes} onClose={() => setOverlay(null)} />
              )}
              {activeOverlay === 'examine' && vm.monsterDetail && (
                <ExamineOverlay detail={vm.monsterDetail} onClose={() => setOverlay(null)} />
              )}
              {IS_DEV && gmGuideOpen && (
                <DevGmDirectiveOverlay
                  onClose={() => setGmGuideOpen(false)}
                  onUseRecipe={(text) => {
                    setDirectivePreset((prev) => ({ text, seq: (prev?.seq ?? 0) + 1 }))
                    setGmGuideOpen(false)
                  }}
                />
              )}
            </AnimatePresence>
          </>
        }
      />
      <LogPanel log={vm.log} />
      {/* 하단 행: 자유행동(씬 아래·같은 세로축) + 상태(로그 아래 — 행동 선택 패널 자리로 이동) */}
      <FreeActionPanel
        freeAction={vm.status.freeAction}
        rejectPulse={verdictFx === 'reject'}
        preset={directivePreset}
        onSubmit={actions.onFreeAction}
      />
      <StatusPanel
        status={vm.status}
        portraitOverride={verdictFx === 'approve' ? 'pleased' : verdictFx === 'reject' ? 'flustered' : null}
        healGlow={fxEvent?.type === 'heal'}
        fxSeq={fxSeq}
      />
      <MenuBar
        activeOverlay={activeOverlay}
        onToggleOverlay={toggleOverlay}
        onBack={onBack}
        devTools={
          IS_DEV && preview === null ? (
            <>
              <button
                type="button"
                className="btn-pixel btn-pixel-sm btn-pixel-ghost"
                aria-pressed={gmGuideOpen}
                onClick={() => setGmGuideOpen((open) => !open)}
              >
                <Terminal size={13} className="mr-1.5 inline-block align-[-2px]" aria-hidden />
                GM 지시
              </button>
              <FxDemoBar fx={fx} onPreview={setPreview} />
            </>
          ) : undefined
        }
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
    </main>
    </div>
  )
}
