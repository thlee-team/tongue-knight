import { useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp } from 'lucide-react'
import { BOSS_SPRITE, GM_PORTRAITS, sceneBackgroundOf, TRAP_SIGN } from './gameAssets'
import MonsterSprite from './MonsterSprite'
import PixelShield from './PixelShield'
import TypewriterText from './TypewriterText'
import type { GameActionId, MoveDirection, MoveTargetVM, SceneVM } from './viewModel'

interface ScenePanelProps {
  scene: SceneVM
  /** 노트·인벤토리 오버레이·씬 FX가 이 영역 위에 겹쳐 렌더된다 (GameScreen이 주입) */
  overlay?: React.ReactNode
  /** 함정 돌입 씬 떨림 (ART.md — 함정은 몬스터 팝인 대신 중앙 화면 떨림) */
  fxShake?: boolean
  /** 표시할 나레이션 (포맷 완료본 — FX 진행에 동기화, GameScreenContainer 소유) */
  narrationText: string
  /** 이동 암전 베일 — 켜지면 스테이지를 덮고, 새 장소 서술 타이핑이 끝나면 걷힌다 (①) */
  moveVeil?: boolean
  /** 나레이션 타이핑 완료 통지 (텍스트 + 발화 식별자) — 재생기 typingDone(①→②) */
  onNarrationDone?: (text: string, runSeq: number) => void
  /** 나레이션 스킵 신호 (Space — GameScreen 키바인딩). 클릭 스킵과 동일 효과 */
  narrationSkipSeq?: number
  /** 이번 나레이션을 타이핑 없이 즉시 표시 — 재방문 노드 도착 (컨테이너가 판정) */
  narrationInstant?: boolean
  /** 발화 식별자 — 같은 문구의 새 발화 재낭독 신호 (TypewriterText runSeq) */
  narrationRunSeq?: number
  /** ▼ 진행 대기 (발화 사이클 ② — DISPLAY-SPEC 1절) */
  awaitingNext?: boolean
  /** 발화 진행 중 — 스테이지에 진행 인풋 실드를 깐다 ("씬 어디든 클릭" = 스킵/다음.
      행동 버튼도 이 실드가 가린다 — 대기열이 비어야 행동 가능, 1절) */
  advanceActive?: boolean
  /** 진행 인풋 (씬·나레이션 패널 클릭) — 스킵/다음 분기는 GameScreen이 판정 */
  onAdvanceInput?: () => void
  /** 전투·보스 돌입 팝인 — 재생 시퀀스 (null=평상시). 값이 바뀔 때마다 낙하 재생 */
  monsterPopInSeq?: number | null
  /** 몬스터 피격 — 스프라이트 플래시+떨림 재생 시퀀스 (피해 숫자는 SceneFxLayer) */
  monsterHitSeq?: number | null
  onMove: (nodeId: string) => void
  onAction: (id: GameActionId) => void
  /** 씬 몬스터 클릭 — 개체 살펴보기 (RULES.md 3절: 무제한 무료, 턴 소비 없음) */
  onExamineMonster: () => void
  /** 함정 팻말 숨김 — 경고(trap-alert) 재생·대기 동안 (인지 먼저, 등장은 팝인 — 몬스터와 동일 문법) */
  trapSignHidden?: boolean
}

/** 이동 방위별 씬 가장자리 배치 — 전진=상단, 후퇴=하단, 좌우=수직 중앙의 양끝 (UI 폴리싱 결정) */
const MOVE_SLOT_CLASS: Record<MoveDirection, string> = {
  up: 'absolute inset-x-0 top-3 flex justify-center gap-2',
  down: 'absolute inset-x-0 bottom-3 flex justify-center gap-2',
  left: 'absolute left-3 top-1/2 flex -translate-y-1/2 flex-col gap-2',
  right: 'absolute right-3 top-1/2 flex -translate-y-1/2 flex-col gap-2',
}

const MOVE_ARROWS: Record<MoveDirection, React.ReactNode> = {
  up: <ArrowUp size={13} className="mr-1.5 inline-block align-[-2px]" aria-hidden />,
  down: <ArrowDown size={13} className="mr-1.5 inline-block align-[-2px]" aria-hidden />,
  left: <ArrowLeft size={13} className="mr-1.5 inline-block align-[-2px]" aria-hidden />,
  right: <ArrowRight size={13} className="mr-1.5 inline-block align-[-2px]" aria-hidden />,
}

const DIRECTIONS: MoveDirection[] = ['up', 'down', 'left', 'right']

/** 이동 단축키 힌트 — GameScreen의 WASD 바인딩(MOVE_KEY_CODES)과 방위 일치 */
const MOVE_KEY_HINTS: Record<MoveDirection, string> = {
  up: 'W',
  down: 'S',
  left: 'A',
  right: 'D',
}

/** 인카운터 패널의 종류별 액센트·타이틀 — 행동 id에서 유도하는 표시용 매핑 (교섭 인카운터 폐지) */
type EncounterPanelKind = 'combat' | 'trap'

const ENCOUNTER_PANEL_TITLES: Record<EncounterPanelKind, string> = {
  combat: '전투',
  trap: '함정',
}

function encounterPanelKindOf(actionIds: GameActionId[]): EncounterPanelKind {
  if (actionIds.includes('trap-disarm')) return 'trap'
  return 'combat'
}

// 중앙 씬 패널 — 헤더(장소) / 640×360 풀블리드 스테이지 / GM 묘사 텍스트.
// 씬이 곧 행동 무대다: 이동은 방위에 맞는 가장자리, 층 이동·조사·획득은 중앙 스택,
// 인카운터 행동은 우하단 패널 (행동 선택 패널 제거 — UI 폴리싱 결정).
// 비주얼은 영역 가로를 항상 가득 채우는 연속 스케일 (좌우 레터박스 금지 — ali 결정,
// 정수배 규칙 번복). 상한 2× — 그 이상 해상도에서만 여백 허용
export default function ScenePanel({
  scene,
  overlay,
  fxShake,
  narrationText,
  moveVeil = false,
  onNarrationDone,
  narrationSkipSeq = 0,
  narrationInstant = false,
  narrationRunSeq = 0,
  awaitingNext = false,
  advanceActive = false,
  onAdvanceInput,
  monsterPopInSeq = null,
  monsterHitSeq = null,
  onMove,
  onAction,
  onExamineMonster,
  trapSignHidden = false,
}: ScenePanelProps) {
  const stageAreaRef = useRef<HTMLDivElement>(null)
  const [fit, setFit] = useState({ scale: 1, cropVertical: false, stageBottom: 0 })

  // 걸음 줌 — 베일이 걷히는 순간(도착) 스테이지가 1.045→1로 내려앉는다 (UI 폴리싱 ③).
  // 베일 유지 중에는 보이지 않으므로 닫힘 전이에만 건다
  const [arrivePulse, setArrivePulse] = useState(false)
  const prevVeilRef = useRef(moveVeil)
  useEffect(() => {
    const wasVeiled = prevVeilRef.current
    prevVeilRef.current = moveVeil
    if (wasVeiled && !moveVeil) {
      setArrivePulse(true)
      const timer = window.setTimeout(() => setArrivePulse(false), 650)
      return () => window.clearTimeout(timer)
    }
  }, [moveVeil])

  useEffect(() => {
    const el = stageAreaRef.current
    if (!el) return
    const update = () => {
      const rect = el.getBoundingClientRect()
      // 가로 가득(연속 스케일, 상한 2×) — 세로가 넘치면 바닥 기준 크롭: 천장 쪽만 잘리고
      // 씬의 몬스터·바닥·소실점은 보존된다 (아래 transform-origin)
      const scale = Math.min(rect.width / 640, 2)
      const cropVertical = 360 * scale > rect.height
      setFit({
        scale,
        cropVertical,
        // 스케일된 스테이지 바닥의 영역 하단 기준 오프셋 — 오버레이 FX(SceneFxLayer 대역
        // 스프라이트)가 스테이지 좌표계와 같은 크기·바닥선을 재현하는 근거 (CSS 변수로 노출)
        stageBottom: cropVertical ? 0 : (rect.height - 360 * scale) / 2,
      })
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  const movesByDirection = (direction: MoveDirection): MoveTargetVM[] =>
    scene.moveTargets.filter((t) => t.direction === direction)

  const background = sceneBackgroundOf(scene.background.floor, scene.background.kind)

  // 활성 인카운터 종류 — 함정이면 상주 글로우로 위험을 시각화한다 (행동 패널 외 단서가
  // 없다는 ali 지적 2026-08-06 ①. 함정 마커 에셋 팝인은 에셋 수급 후 후속)
  const encounterKind =
    scene.encounterActions.length > 0 ? encounterPanelKindOf(scene.encounterActions.map((a) => a.id)) : null

  return (
    <section className={fxShake ? 'scene-panel fx-shake-scene' : 'scene-panel'} aria-label="던전 씬">
      <h2 className="scene-header">현재 장소 — {scene.locationLabel}</h2>

      <div
        ref={stageAreaRef}
        // key 리마운트 금지 — ResizeObserver가 이 요소에 붙어 있다 (mount 1회 effect)
        className={arrivePulse ? 'scene-stage-area fx-move-scene' : 'scene-stage-area'}
        // 스테이지 좌표계를 오버레이(FX 대역)에 전파 — 자식 어디서든 var로 참조 가능
        style={
          {
            '--scene-scale': fit.scale,
            '--stage-bottom': `${fit.stageBottom}px`,
          } as React.CSSProperties
        }
      >
        {/* 배경 에셋이 없는 층·종류만 플레이스홀더 힌트 표기 (파일럿 — 1층만 실제 배경) */}
        {background === null && (
          <p className="font-pixel absolute inset-x-0 top-2 z-10 text-center text-[11px] text-[--ink-dim]">
            {scene.backgroundHint}
          </p>
        )}
        <div
          className="scene-stage"
          style={
            {
              '--scene-scale': fit.scale,
              // 세로가 넘치는 크롭 상황 — 바닥을 영역 하단에 붙이고 위로 확대한다
              alignSelf: fit.cropVertical ? 'flex-end' : 'center',
              transformOrigin: fit.cropVertical ? 'center bottom' : 'center',
            } as React.CSSProperties
          }
          aria-hidden
        >
          {/* 배경 레이어 — 반전은 배경에만 적용한다 (스테이지 자체를 뒤집으면 몬스터·연출까지
              뒤집힌다). fr·r 씬은 fl·l 에셋의 좌우 반전 (gameAssets MIRROR_SOURCE) */}
          {background !== null && (
            <div
              className="absolute inset-0"
              style={{
                backgroundImage: `url(${background.url})`,
                backgroundSize: '100% 100%',
                transform: background.flip ? 'scaleX(-1)' : undefined,
              }}
            />
          )}
          {scene.monster && (
            <div className="absolute inset-x-0 bottom-4 flex flex-col items-center gap-1.5">
              {/* 피격 재생: 래퍼 리마운트로 플래시+떨림 애니메이션 재시작 (연속 피격 대응).
                  팝인 재생 시 리마운트되어 위에서 스프링 낙하 (씬 안의 스프라이트 자체가 등장).
                  클릭 = 개체 살펴보기 (RULES.md 3절) */}
              <div
                key={monsterHitSeq !== null ? `hit-${monsterHitSeq}` : 'no-hit'}
                className={monsterHitSeq !== null ? 'fx-monster-hit relative' : 'relative'}
              >
                <motion.button
                  type="button"
                  key={monsterPopInSeq !== null ? `pop-in-${monsterPopInSeq}` : 'idle'}
                  className="monster-sprite-button"
                  initial={monsterPopInSeq !== null ? { y: -200, opacity: 0 } : false}
                  animate={{ y: 0, opacity: 1 }}
                  transition={{ type: 'spring', stiffness: 300, damping: 13 }}
                  onClick={onExamineMonster}
                  aria-label={`${scene.monster.name} 살펴보기`}
                  title="클릭해서 살펴본다"
                >
                  {scene.monster.isBoss ? (
                    // 보스 전용 일러스트 — 일반 몬스터의 2배(256), 종 배정·반전 없이 고정 (ART.md).
                    // 기본 스택은 128 고정이라 보스 모디파이어로 크기를 분리한다 (Codex 리뷰 P1)
                    <span className="monster-sprite-stack monster-sprite-stack--boss" aria-hidden>
                      <img src={BOSS_SPRITE} alt="" width={256} height={256} draggable={false} />
                    </span>
                  ) : (
                    <MonsterSprite monsterId={scene.monster.monsterId} />
                  )}
                </motion.button>
                {/* 방어 태세 — 스프라이트 왼쪽에 픽셀 방패 (monsterDefendActive, decisions/0017) */}
                <AnimatePresence>
                  {scene.monster.defending && (
                    <motion.span
                      key="shield"
                      className="monster-shield"
                      initial={{ scale: 0.3, opacity: 0 }}
                      animate={{ scale: 1, opacity: 1 }}
                      exit={{ scale: 0.6, opacity: 0, transition: { duration: 0.18 } }}
                      transition={{ type: 'spring', stiffness: 420, damping: 16 }}
                      aria-label="방어 태세"
                      role="img"
                    >
                      <PixelShield />
                    </motion.span>
                  )}
                </AnimatePresence>
              </div>
              {/* 몬스터 체력바 — 스프라이트 아래 (보스 256이 위 배치를 화면 밖으로 밀어냄 —
                  ali 확정 2026-08-07). 생명력은 공개 정보 (RULES.md 3절) */}
              <div className="flex w-32 flex-col items-center gap-0.5">
                <div
                  className="hp-bar h-2 w-full"
                  role="meter"
                  aria-label={`${scene.monster.name} 생명력`}
                  aria-valuenow={scene.monster.hp}
                  aria-valuemin={0}
                  aria-valuemax={scene.monster.maxHp}
                >
                  <div
                    className="hp-bar-fill hp-bar-fill--monster"
                    style={{ width: `${(scene.monster.hp / scene.monster.maxHp) * 100}%` }}
                  />
                </div>
                <span className="font-pixel text-[10px] text-[--ink-pale] [text-shadow:0_1px_0_var(--line-hard)]">
                  {scene.monster.name} {scene.monster.hp}/{scene.monster.maxHp}
                </span>
              </div>
            </div>
          )}
          {/* 우물쭈물 — 땀방울 루프. 스프라이트 상대가 아니라 **스테이지 절대 좌표**로 둔다
              (보스 256 스프라이트 기준 상대 배치는 화면 밖으로 나간다 — ali 확정 2026-08-07) */}
          {scene.monster?.fidgeting && (
            <span
              className={
                scene.monster.isBoss ? 'monster-sweat monster-sweat--boss' : 'monster-sweat'
              }
              aria-label="우물쭈물하는 중"
              role="img"
            >
              <span />
              <span />
              <span />
            </span>
          )}

          {/* 함정 경고 팻말 — trap-choice 씬 마커 (몬스터 팝인과 같은 스프링 물리, 한 단계
              작은 96px). 경고(trap-alert) 재생 후 등장한다 — 상주 글로우가 발밑 받침 */}
          {encounterKind === 'trap' && !trapSignHidden && (
            <div className="absolute inset-x-0 bottom-8 flex justify-center">
              <motion.img
                src={TRAP_SIGN}
                alt=""
                width={96}
                height={96}
                draggable={false}
                className="[image-rendering:pixelated] drop-shadow-[0_5px_0_oklch(0_0_0/0.4)]"
                initial={{ y: -140, opacity: 0 }}
                animate={{ y: 0, opacity: 1 }}
                transition={{ type: 'spring', stiffness: 300, damping: 13 }}
              />
            </div>
          )}
        </div>

        {/* 함정 상주 글로우 — trap-choice 국면 동안 발밑 위험을 저강도 펄스로 유지
            (경고 trap-alert의 순간 연출과 같은 앰버 어휘 — "아직 밟지 않았다") */}
        {encounterKind === 'trap' && (
          <div className="fx-trap-resident-glow pointer-events-none absolute inset-0" aria-hidden />
        )}

        {/* 이동 — 방위에 맞는 가장자리 슬롯 (전진=상단, 후퇴=하단, 좌우=수직 중앙 양끝) */}
        {DIRECTIONS.map((direction) => {
          const targets = movesByDirection(direction)
          if (targets.length === 0) return null
          return (
            <nav key={direction} className={MOVE_SLOT_CLASS[direction]} aria-label={`이동 (${direction})`}>
              {targets.map((target) => (
                // 아트 위에 뜨는 버튼 — 고스트 대신 불투명 고대비 변형(btn-scene-move).
                // 미탐색 목적지는 랜턴 액센트 + ? 배지로 구분 (오토맵 frontier와 같은 어휘)
                <button
                  key={target.nodeId}
                  type="button"
                  className={
                    target.visited
                      ? 'btn-pixel btn-pixel-sm btn-scene-move'
                      : 'btn-pixel btn-pixel-sm btn-scene-move btn-scene-move--new'
                  }
                  title={target.visited ? '가 본 통로' : '미탐색 통로'}
                  aria-label={`${target.label} — ${target.visited ? '가 본 통로' : '미탐색 통로'}`}
                  onClick={() => onMove(target.nodeId)}
                >
                  {MOVE_ARROWS[target.direction]}
                  {target.label}
                  <span className="key-hint" aria-hidden>
                    {MOVE_KEY_HINTS[target.direction]}
                  </span>
                  {!target.visited && (
                    <span className="btn-scene-move-badge" aria-hidden>
                      ?
                    </span>
                  )}
                </button>
              ))}
            </nav>
          )
        })}

        {/* 중앙 액션 — 층 이동·조사·획득 세로 스택 (판정 대기·굴림 결정은 GmPendingCard가
            화면 레벨에서 담당한다 — ali UI 폴리싱 ⑧: 대기→결과→굴림이 한 위치) */}
        {scene.centerActions.length > 0 && (
          <div className="absolute left-1/2 top-1/2 flex -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-2">
            {scene.centerActions.map((action, index) => (
              <button
                key={action.id}
                type="button"
                className={
                  action.strong
                    ? 'btn-pixel btn-pixel-sm btn-pixel-strong'
                    : 'btn-pixel btn-pixel-sm btn-pixel-accent'
                }
                onClick={() => onAction(action.id)}
              >
                {action.label}
                {/* 숫자 단축키 힌트 — 노출 순서 그대로 1부터 (GameScreen Digit 바인딩과 일치) */}
                {index < 9 && (
                  <span className="key-hint" aria-hidden>
                    {index + 1}
                  </span>
                )}
              </button>
            ))}
          </div>
        )}

        {/* 인카운터 행동 — 우하단 소형 픽셀 패널 (패널·모달과 같은 계단 프레임 상속,
            종류별 액센트 + 타이틀로 어떤 인카운터인지 첫눈에 보인다 — RULES.md 3절 선택지) */}
        {encounterKind !== null && (() => {
          const kind = encounterKind
          return (
            <div
              className={`scene-action-panel scene-action-panel--${kind}`}
              role="group"
              aria-label={`인카운터 행동 (${ENCOUNTER_PANEL_TITLES[kind]})`}
            >
              <span className="scene-action-title">— {ENCOUNTER_PANEL_TITLES[kind]} —</span>
              {/* 잔여 AP 점 게이지 — 플레이어 턴 예산 (RULES.md 4절, "왜 아직 내 턴이지?"의 답) */}
              {scene.combatAp !== null && (
                <span
                  className="ap-gauge"
                  role="meter"
                  aria-label="잔여 행동력"
                  aria-valuenow={scene.combatAp}
                  aria-valuemin={0}
                  aria-valuemax={3}
                >
                  <span className="font-pixel text-[10px] tracking-wider text-[--ink-dim]">AP</span>
                  {[0, 1, 2].map((i) => (
                    <span key={i} className={i < scene.combatAp! ? 'ap-dot' : 'ap-dot ap-dot--spent'} />
                  ))}
                </span>
              )}
              {scene.encounterActions.map((action) => (
                <button
                  key={action.id}
                  type="button"
                  className="btn-pixel btn-pixel-sm btn-pixel-accent"
                  onClick={() => onAction(action.id)}
                >
                  {action.label}
                  {/* AP 비용 배지 — 예산 조합을 버튼에서 바로 읽는다 (0 포함 전 행동 표기) */}
                  {action.cost !== undefined && (
                    <span className="ap-cost-badge" aria-label={`행동력 ${action.cost} 소모`}>
                      {action.cost}
                    </span>
                  )}
                </button>
              ))}
            </div>
          )
        })()}

        {/* 진행 인풋 실드 — 발화 진행 중 씬 어디를 클릭해도 스킵/다음 (DISPLAY-SPEC 2절
            확정). 행동 버튼 위를 덮어 진행 중 행동을 함께 차단한다 (1절 — 오클릭 방지) */}
        {advanceActive && (
          <div
            className="absolute inset-0 z-30 cursor-pointer"
            onClick={onAdvanceInput}
            aria-hidden
          />
        )}

        {/* 이동 암전 베일 — 페이드아웃 후 암전을 유지한 채 아래 나레이션이 타이핑되고,
            도착 발화의 발사(▼ 인풋)가 페이드인으로 새 장소를 드러낸다 (DISPLAY-SPEC 3절) */}
        <AnimatePresence>
          {moveVeil && (
            <motion.div
              key="move-veil"
              className="pointer-events-none absolute inset-0 z-40 bg-[oklch(0.05_0.005_130)]"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0, transition: { duration: 0.45, ease: 'easeOut' } }}
              transition={{ duration: 0.25 }}
              aria-hidden
            />
          )}
        </AnimatePresence>

        {overlay}
      </div>

      {/* 나레이션 패널 — GM 초상(화자) + 문장 단위 분절 서술 (narrationFormat, pre-line 렌더).
          서술은 타이핑 공개로 GM이 읽어주는 느낌을 준다 (TypewriterText — 클릭 스킵).
          패널 클릭도 진행 인풋이다 (2절 — 씬 어디든 + 패널). ▼ = 진행 대기 인디케이터.
          표정 전환(thinking·verdict 연동)은 GM_PORTRAITS 세트 완성 후 별도 작업 */}
      <div
        className={advanceActive ? 'scene-description cursor-pointer' : 'scene-description'}
        onClick={advanceActive ? onAdvanceInput : undefined}
      >
        <span className="gm-portrait-slot" aria-hidden>
          <img src={GM_PORTRAITS.neutral} alt="" width={128} height={128} draggable={false} />
        </span>
        <div className="relative h-full min-w-0">
          <TypewriterText
            className="scene-description-text"
            text={narrationText}
            onDone={onNarrationDone}
            skipSeq={narrationSkipSeq}
            instant={narrationInstant}
            runSeq={narrationRunSeq}
          />
          {awaitingNext && (
            <span className="narration-next-indicator" aria-label="다음으로 진행">
              ▼
            </span>
          )}
        </div>
      </div>
    </section>
  )
}
