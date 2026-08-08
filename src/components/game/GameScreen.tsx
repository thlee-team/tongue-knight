import { useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { Terminal } from 'lucide-react'
import AutoMapPanel from './AutoMapPanel'
import DevGmDirectiveOverlay from './DevGmDirectiveOverlay'
import FreeActionPanel from './FreeActionPanel'
import GmPendingCard from './GmPendingCard'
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
import { StampGlowFx, StampTearsFx } from './fx/stampDecorFx'
import { useFxQueue } from './fx/useFxQueue'
import type { FxEvent } from './fx/fxEvents'
import { playFxSfx, playSfx } from './sfx/sfxPlayer'
import { isAudioMuted, setAudioMuted } from './sfx/audioMute'
import EndingScreen from './screens/EndingScreen'
import LoadingScreen from './screens/LoadingScreen'
import PrologueScreen from './screens/PrologueScreen'
import { IS_DEV } from '@/lib/dev'
import type { GameActionId, GameScreenVM, MonsterSpriteVM, MoveDirection } from './viewModel'

/** 씬 이동 단축키 — 물리 키(e.code) → 방위. 한글 IME 상태에서도 자판 위치가 불변이다 */
const MOVE_KEY_CODES: Record<string, MoveDirection> = {
  KeyW: 'up',
  KeyA: 'left',
  KeyS: 'down',
  KeyD: 'right',
}

/** e.code가 빈 합성 이벤트(자동화 도구 등) 폴백 — 실키보드에선 위 code 매핑이 먼저 잡는다 */
const MOVE_KEY_FALLBACK: Record<string, MoveDirection> = {
  w: 'up',
  a: 'left',
  s: 'down',
  d: 'right',
}

// DEV — FX 데모 패널이 열려 있는 동안 씬에 세우는 데모 몬스터 (실물 스프라이트 경로로
// 피격 플래시·팝인·HP 증감 시인성을 검증하기 위한 대상 — 데모 이벤트의 demo-goblin과 동일 id)
const DEMO_MONSTER: MonsterSpriteVM = {
  monsterId: 'demo-goblin',
  name: '고블린',
  isBoss: false,
  hp: 14,
  maxHp: 20,
  // 태세·우물쭈물 데모 — FX 데모가 열려 있는 동안 상시 노출해 방패·땀 연출을 확인한다
  defending: true,
  fidgeting: true,
}

/** 화면 → 스토어 액션 브리지 — 매핑은 GameScreenContainer가 소유한다 */
export interface GameScreenActions {
  onAction: (id: GameActionId) => void
  onMove: (nodeId: string) => void
  onFreeAction: (text: string) => void
  /** 승인된 설득의 주사위 굴림 확정 (RULES.md 3절 — awaitingDice일 때만 유효) */
  onRollDice: () => void
  /** 대기 굴림을 굴리지 않고 파기 — 판정 대기 카드 '굴리지 않는다' (ali UI 폴리싱 ⑧) */
  onDeclineRoll: () => void
  onUseItem: (slot: number) => void
  /** 노트 확인 통지 — 노트 오버레이가 열려 있는 동안 호출 (레드닷 소등, markNotesSeen) */
  onNotesSeen: () => void
}

/** 발화 재생기 표시 상태 — 페이스는 컨테이너의 useUtterancePlayer가 소유 (DISPLAY-SPEC) */
export interface NarrationVM {
  /** 나레이션 패널 텍스트 (포맷 완료본) */
  text: string
  /** 이번 텍스트 즉시 표시 — 재방문 도착·수치 라인 부착 표기 */
  instant: boolean
  /** 발화 식별자 — 같은 문구의 새 발화 재낭독 신호 (TypewriterText runSeq) */
  seq: number
  /** 타이핑 진행 중 (①) — 진행 인풋은 스킵으로 해석된다 */
  typing: boolean
  /** ▼ 진행 대기 (②) — 진행 인풋이 발사(③)를 당긴다 */
  awaitingNext: boolean
  /** 발화 대기열·연출이 전부 비었다 — 행동 가능 조건 (1절: 진행 중 인풋은 스킵·다음뿐) */
  idle: boolean
  /** ▼ 진행 인풋 */
  onNext: () => void
}

interface GameScreenProps {
  vm: GameScreenVM
  /** GM verdict 응답 대기 중 — 판정 대기 카드(전체 차단)를 띄운다 (컨테이너가 추적) */
  awaitingVerdict?: boolean
  narration: NarrationVM
  /** 발화 재생기의 현재 연출 이벤트 — Scene/ScreenFxLayer 계약은 기존 그대로 */
  liveFx: { event: FxEvent | null; seq: number }
  /** 팝인 전 몬스터 숨김 (인지 먼저, 등장은 팝인) — 재생기가 판정 */
  monsterHiddenForPopIn?: boolean
  /** 함정 팻말 숨김 — 경고(trap-alert) 재생 전·중 (재생기가 판정) */
  trapSignHidden?: boolean
  /** 이동 암전 베일 — 도착 발화의 발사(③)가 걷는다 (컨테이너 소유, DISPLAY-SPEC 3절) */
  moveVeil?: boolean
  /** 나레이션 타이핑 완료 통지 (텍스트 + 발화 식별자) — 재생기 typingDone(①→②) */
  onNarrationDone?: (text: string, runSeq: number) => void
  actions: GameScreenActions
  onBack: () => void
}

// 게임 화면 — 상단(지도/씬/로그)은 남는 공간, 하단(상태/자유행동/행동 선택)은 고정 높이로
// 행동 UI의 위상을 보장한다. 씬 비주얼은 가로 풀블리드 연속 스케일 (ScenePanel). 최하단 메뉴바.
// 표시 페이스는 발화 재생기(컨테이너)가 소유한다 (DISPLAY-SPEC) — 여기는 렌더·인풋만.
// DEV 데모 트리거(FxDemoBar)는 연출 단독 검증용 전용 재생 대기열을 따로 쓴다
export default function GameScreen({ vm, awaitingVerdict = false, narration, liveFx, monsterHiddenForPopIn = false, trapSignHidden = false, moveVeil = false, onNarrationDone, actions, onBack }: GameScreenProps) {
  const [overlay, setOverlay] = useState<OverlayKind | null>(null)
  // 나레이션 스킵 신호 — 증가할 때마다 TypewriterText가 클릭 스킵과 동일하게 완료
  const [narrationSkipSeq, setNarrationSkipSeq] = useState(0)
  const [preview, setPreview] = useState<ScreenPreview | null>(null)
  const [fxDemoOpen, setFxDemoOpen] = useState(false)
  // DEV — GM 판정 대기 카드 데모 토글 (비동기 verdict 대기 인터페이스 미구현 —
  // 스토어에 대기 상태가 생기면 이 로컬 상태 대신 셀렉터로 노출을 전환한다)
  const [verdictPendingDemo, setVerdictPendingDemo] = useState(false)
  // DEV — mock GM 지시 도우미 모달 + 레시피 → 자유행동 입력창 채움 (MOCK-GM-GUIDE 요약본)
  const [gmGuideOpen, setGmGuideOpen] = useState(false)
  const [directivePreset, setDirectivePreset] = useState<{ text: string; seq: number } | null>(null)

  // DEV 데모 전용 재생 대기열 — 실플레이 연출(발화 재생기)과 독립. 데모 재생 중에는
  // 데모 이벤트가 우선한다 (seq는 큰 오프셋으로 라이브와 key 충돌 방지)
  const demoFx = useFxQueue()
  const demoActive = demoFx.current !== null
  const fxEvent = demoActive ? demoFx.current : liveFx.event
  const fxSeq = demoActive ? demoFx.seq + 1_000_000 : liveFx.seq

  // ── SFX — 계기는 표시 계층과 동일한 신호를 쓴다 (별도 상태 없음) ──
  const sfxReducedMotion = useReducedMotion() ?? false
  // 토글 하나가 효과음·BGM을 함께 끈다 (audioMute 공유 상태)
  const [sfxMuted, setSfxMutedState] = useState(isAudioMuted)
  const toggleSfxMuted = () => {
    setAudioMuted(!sfxMuted)
    setSfxMutedState(!sfxMuted)
  }
  // ① 연출 이벤트 시작 → 매핑 SFX (데모 재생도 같은 경로 — FX 데모에서 소리 검증 가능).
  //    seq 가드는 StrictMode 이중 effect의 중복 재생 방지 (ref는 재실행에도 유지된다)
  const sfxFxSeqRef = useRef(-1)
  useEffect(() => {
    if (fxEvent === null || fxSeq === sfxFxSeqRef.current) return
    sfxFxSeqRef.current = fxSeq
    playFxSfx(fxEvent, sfxReducedMotion)
  }, [fxEvent, fxSeq, sfxReducedMotion])
  // 판정 성공/실패 스팅은 여기가 아니라 굴림 연출의 스탬프 순간이 낸다 (DiceRollFx·
  // InitiativeRollFx) — 결과가 눈에 드러나는 바로 그 박자여야 한다 (ali 리포트 2026-08-08)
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

  // DEV — FX 데모 패널이 열려 있으면 씬에 데모 몬스터를 세워 실물 스프라이트 경로
  // (ScenePanel 팝인·피격, HP 증감 겹침)로 연출을 검증한다. 처치 재생 중에는 실게임처럼
  // 비운다 (처치는 대역 붕괴가 재생되므로 실물이 남아 있으면 둘이 겹친다)
  let scene =
    IS_DEV && fxDemoOpen && vm.scene.monster === null && fxEvent?.type !== 'monster-defeat'
      ? { ...vm.scene, monster: DEMO_MONSTER }
      : vm.scene
  // 조우 예고·팝인 대기 동안 몬스터를 숨긴다 (인지 먼저, 등장은 팝인 — 재생기가 판정)
  if ((monsterHiddenForPopIn || fxEvent?.type === 'encounter-alert') && scene.monster !== null) {
    scene = { ...scene, monster: null }
  }
  // 함정 팻말도 같은 문법 — 경고(trap-alert) 재생 전·중 숨기고 종료 후 팝인 (ScenePanel)
  const signHidden = trapSignHidden || fxEvent?.type === 'trap-alert'
  // 발화 진행 중·이동 암전 중에는 행동을 잠근다 — 진행 중 인풋은 스킵/다음뿐
  // (DISPLAY-SPEC 1절: 대기열이 비어야 행동 가능. Codex 리뷰 P1 PR #55 — 씬 실드가
  // 하단 패널을 덮지 않아 타이핑·▼ 대기 중 제출·사용이 기존 발화 사이에 끼어들었다)
  const inputLocked = !narration.idle || moveVeil
  // 같은 근거로 씬 행동도 숨긴다 — 인카운터 패널(전투·함정 선택지)과 중앙 액션
  // (줍기·살펴본다·단서·아래층) 모두. 돌입 연출이 끝나기 전에 선택지가 먼저 떠서 결과를
  // 앞지르면 안 되고(ali 리포트 2026-08-07), 처치 붕괴 연출 중에 "떨어진 것을 줍는다"가
  // 먼저 뜨는 것도 같은 결함이다 (ali 리포트 2026-08-07 재검증).
  // 베일 중(idle이어도)까지 잠그는 이유: 도착 발화가 없는 경로는 안전판(600ms)이 걷을
  // 때까지 idle·베일이 공존하고, 그동안 실드가 없어 암전 화면 위 클릭이 버튼에 닿는다
  // (Codex 리뷰 P2 PR #58 — 키 경로는 fxBusy가 이미 막고 있었다).
  // 방위 이동 버튼만 상시 노출 유지 (ali 결정 — 발화마다 사라졌다 나타나는 깜빡임이 크다)
  if (inputLocked && (scene.encounterActions.length > 0 || scene.centerActions.length > 0)) {
    scene = { ...scene, encounterActions: [], centerActions: [] }
  }
  const status = inputLocked
    ? { ...vm.status, freeAction: { ...vm.status.freeAction, enabled: false } }
    : vm.status

  // 진행 인풋 (▼ / 스킵) — 타이핑 중이면 빨리 감기, 대기 중이면 다음 발사 (2절 확정:
  // 진행 중 인풋은 스킵(①)과 다음(②)뿐)
  const advanceNarration = () => {
    if (narration.typing) setNarrationSkipSeq((s) => s + 1)
    else if (narration.awaitingNext) {
      playSfx('advance') // ▼ 발사에만 — 스킵은 타이핑 블립이 이미 울리는 중이다
      narration.onNext()
    }
  }

  // 판정 대기 카드 — 실연동(persuade 왕복)·verdict 결과 재생·DEV 데모 토글이 한 카드를
  // 공유한다: 대기(awaitingVerdict) → 결과(verdictFx — 큐가 이어받아 표정·스탬프 전환) →
  // 승인이면 같은 카드가 결정 상태(굴린다/굴리지 않는다)로 이어진다 (ali UI 폴리싱 ⑧)
  const verdictCardOpen = awaitingVerdict || verdictFx !== null || verdictPendingDemo
  // 굴림 결정 카드 — 승인 서술 전달까지 끝난 뒤 등장 (대기 굴림이 있는 동안 상시.
  // 이어하기 복원(awaiting-dice 상태)도 이 조건 하나로 같은 카드가 뜬다).
  // 카드의 굴림 버튼이 진행 인풋(②)과 같은 지위다 (DISPLAY-SPEC 6절)
  const rollDecision = !verdictCardOpen && narration.idle && fxEvent === null ? vm.scene.dicePrompt : null

  const toggleOverlay = (kind: OverlayKind) =>
    setOverlay((prev) => (prev === kind ? null : kind))

  // 몬스터가 사라지면(처치·해소) 살펴보기 근거도 사라진다 — useEffect 동기화 대신 렌더 중 무효화
  const activeOverlay = overlay === 'examine' && vm.monsterDetail === null ? null : overlay
  const anyModalOpen = activeOverlay !== null || gmGuideOpen

  // 노트 확인 — 오버레이가 열려 있는 동안은 새 기록도 즉시 확인된 것으로 (레드닷 소등).
  // 파생 상태 동기화가 아니라 "봤다"는 이벤트 통지다 — 스토어 액션이 중복 호출을 걸러낸다
  const { onNotesSeen } = actions
  const noteCount = vm.notes.length
  useEffect(() => {
    if (activeOverlay === 'note') onNotesSeen()
  }, [activeOverlay, noteCount, onNotesSeen])

  // 씬 단축키 대상 — 리스너는 안정 유지하고 값만 ref로 최신화 (매 렌더 재구독 방지).
  // 노출 여부는 뷰모델이 이미 판정했다 (버튼과 같은 근거 — 빈 배열이면 자연히 no-op).
  // 갱신은 effect에서 — 렌더 중 ref 쓰기 금지(react-compiler), keydown은 렌더 후에만 온다
  const sceneKeys = {
    moveTargets: vm.scene.moveTargets,
    centerActions: vm.scene.centerActions,
    onMove: actions.onMove,
    onAction: actions.onAction,
    blocked: anyModalOpen,
    // 발화 진행 중에는 이동·행동 키를 잠근다 (1절 — 대기열이 비어야 행동 가능).
    // Space/Enter는 예외 — 진행 인풋(스킵·다음)이 목적이다
    fxBusy: moveVeil || !narration.idle || demoActive,
    advance: advanceNarration,
  }
  const sceneKeysRef = useRef(sceneKeys)
  useEffect(() => {
    sceneKeysRef.current = sceneKeys
  })

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (verdictCardOpen) {
        // 판정 대기 중에는 단축키도 차단 (포인터는 오버레이가 삼킨다). Esc 해제는 데모 토글
        // 전용 탈출구 — 실연동 대기(awaitingVerdict)는 응답 도착만이 해제 조건
        if (e.key === 'Escape') setVerdictPendingDemo(false)
        return
      }
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return // 자유행동 입력 중에는 단축키 무시
      if (e.key === 'n' || e.key === 'N') {
        toggleOverlay('note')
        return
      }
      // Esc는 모달 닫기 전용 — 타이틀 복귀까지 겸하면 연타로 게임을 이탈하게 된다
      if (e.key === 'Escape') {
        setOverlay(null)
        setGmGuideOpen(false)
        return
      }
      // 씬 행동 단축키 — WASD = 방위 이동, 숫자 1~n = 중앙 액션 노출 순서 (물리 키 e.code
      // 기준 — 한글 IME여도 동작). 모달 열림 동안은 잠금 (백드롭이 포인터를 삼키는 것과 대칭)
      const keys = sceneKeysRef.current
      if (keys.blocked || e.metaKey || e.ctrlKey || e.altKey || e.repeat) return
      const direction = MOVE_KEY_CODES[e.code] ?? MOVE_KEY_FALLBACK[e.key.toLowerCase()]
      if (direction) {
        if (keys.fxBusy) return // 연출 중 이동 금지 — 버튼과 달리 키는 연타가 쉽다
        const target = keys.moveTargets.find((t) => t.direction === direction)
        if (target) keys.onMove(target.nodeId)
        return
      }
      const digit = /^Digit([1-9])$/.exec(e.code) ?? /^([1-9])$/.exec(e.key)
      if (digit) {
        if (keys.fxBusy) return
        const action = keys.centerActions[Number(digit[1]) - 1]
        if (action) keys.onAction(action.id)
        return
      }
      // Space/Enter = 진행 인풋 — 타이핑 중엔 스킵, ▼ 대기 중엔 다음 발사 (2절 확정:
      // "다음" 인풋은 씬 어디든 클릭 + Space/Enter). Space는 스크롤 방지
      if (e.code === 'Space' || e.key === ' ' || e.key === 'Enter') {
        if (e.code === 'Space' || e.key === ' ') e.preventDefault()
        keys.advance()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [verdictCardOpen])

  return (
    <div className="game-stage-wrap">
    <main className={screenShake ? 'game-screen fx-shake-screen' : 'game-screen'}>
      {/* 단일 그리드 — 1행: 지도/씬/로그, 2행: 상태/자유행동(핵심 입력, 씬과 같은 세로축)/행동 선택 */}
      {/* 좌측 열 — 지도(남는 높이) + 상시 인벤토리 (모달에서 승격, 회복 물약 즉시 사용 동선) */}
      <div className="area-map flex min-h-0 flex-col gap-[6px]">
        <AutoMapPanel map={vm.map} />
        <InventoryPanel
          inventory={vm.inventory}
          // 발화 진행 중 사용 차단 — 다음 상태 전이가 기존 발화 사이에 끼어들지 않게 (위 inputLocked)
          onUse={(slot) => {
            if (!inputLocked) actions.onUseItem(slot)
          }}
          // 획득 연출과 동기화된 슬롯 글로우 — 씬 칩 팝(SceneFxLayer)과 같은 이벤트 (⑦)
          gainNames={fxEvent?.type === 'item-gain' ? fxEvent.names : null}
        />
      </div>
      <ScenePanel
        scene={scene}
        fxShake={sceneShake}
        narrationText={narration.text}
        moveVeil={moveVeil}
        onNarrationDone={onNarrationDone}
        narrationSkipSeq={narrationSkipSeq}
        narrationInstant={narration.instant}
        narrationRunSeq={narration.seq}
        awaitingNext={narration.awaitingNext}
        advanceActive={!narration.idle}
        onAdvanceInput={advanceNarration}
        monsterPopInSeq={monsterPopInSeq}
        monsterHitSeq={monsterHitSeq}
        onMove={actions.onMove}
        onAction={actions.onAction}
        onExamineMonster={() => vm.monsterDetail && setOverlay('examine')}
        trapSignHidden={signHidden}
        overlay={
          <>
            <SceneFxLayer event={fxEvent} seq={fxSeq} sceneHasMonster={scene.monster !== null} />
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
        freeAction={status.freeAction}
        rejectPulse={verdictFx === 'reject'}
        preset={directivePreset}
        onSubmit={actions.onFreeAction}
      />
      <StatusPanel
        status={status}
        portraitOverride={verdictFx === 'approve' ? 'pleased' : verdictFx === 'reject' ? 'flustered' : null}
        healGlow={fxEvent?.type === 'heal'}
        fxSeq={fxSeq}
      />
      <MenuBar
        activeOverlay={activeOverlay}
        onToggleOverlay={toggleOverlay}
        onBack={onBack}
        sfxMuted={sfxMuted}
        onToggleSfxMuted={toggleSfxMuted}
        hasUnseenNotes={vm.hasUnseenNotes}
        // 획득 연출과 동기화된 노트 버튼 글로우 — 씬 카드 팝(SceneFxLayer)과 같은 이벤트
        noteGainFx={fxEvent?.type === 'note-gain'}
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
              <FxDemoBar
                fx={demoFx}
                onPreview={setPreview}
                onOpenChange={setFxDemoOpen}
                onToggleVerdictPending={() => setVerdictPendingDemo((v) => !v)}
              />
            </>
          ) : undefined
        }
      />

      <ScreenFxLayer event={fxEvent} seq={fxSeq} />

      {/* GM 판정 대기 — 화면 전체를 덮는 차단 오버레이 (대기 중에는 어떤 조작도 불가:
          백드롭이 포인터를 삼키고 키보드 단축키는 위 keydown 가드가 막는다).
          실연동: persuade 왕복(awaitingVerdict) → verdict FX가 이어받아 결과 상태
          (스탬프·표정 전환) → 재생 종료로 닫힘. DEV 데모 토글도 같은 카드를 공유 */}
      {verdictCardOpen && (
        // 백드롭 클릭·Esc는 데모 토글 전용 탈출구 (verdictPendingDemo만 끈다 — 실연동
        // 대기·결과 재생에는 영향 없음). 장식(글로우/낙담)은 카드가 clip-path 프레임이라
        // 밖으로 못 나가므로 백드롭 레벨에서 재생
        <div
          className="absolute inset-0 z-40 flex items-center justify-center bg-[oklch(0_0_0/0.45)]"
          onClick={() => setVerdictPendingDemo(false)}
        >
          <GmPendingCard verdict={verdictFx} />
          {/* 장식은 카드 위 레이어 — 카드(clip-path 프레임)가 스태킹 컨텍스트를 만들어
              z 지정 없는 형제는 카드 뒤로 깔린다 (실측 발견) */}
          {verdictFx !== null && (
            <div className="pointer-events-none absolute inset-0 z-10">
              {verdictFx === 'approve' ? <StampGlowFx /> : <StampTearsFx />}
            </div>
          )}
        </div>
      )}

      {/* 굴림 결정 — 승인 재생이 끝난 같은 카드·같은 자리에서 굴림/파기를 받는다 (⑧ 시각
          흐름 고정). 비차단: 백드롭 없이 카드만 포인터를 받아, 대기 유지가 허용된 부가
          행동(줍기·단서·아이템 사용)과 재제안 입력(파기 경고 플레이스홀더)이 살아 있다 */}
      {rollDecision !== null && (
        <div className="pointer-events-none absolute inset-0 z-40 flex items-center justify-center">
          <div className="pointer-events-auto">
            <GmPendingCard
              decision={{
                dc: rollDecision.dc,
                apCost: rollDecision.apCost,
                expected: rollDecision.expected,
                onRoll: actions.onRollDice,
                onDecline: actions.onDeclineRoll,
              }}
            />
          </div>
        </div>
      )}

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
