import { useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Dices } from 'lucide-react'
import { BOSS_SPRITE, GM_PORTRAITS, sceneBackgroundOf } from './gameAssets'
import MonsterSprite from './MonsterSprite'
import { formatNarration } from './narrationFormat'
import type { GameActionId, MoveDirection, MoveTargetVM, SceneVM } from './viewModel'

interface ScenePanelProps {
  scene: SceneVM
  /** 노트·인벤토리 오버레이·씬 FX가 이 영역 위에 겹쳐 렌더된다 (GameScreen이 주입) */
  overlay?: React.ReactNode
  /** 함정 돌입 씬 떨림 (ART.md — 함정은 몬스터 팝인 대신 중앙 화면 떨림) */
  fxShake?: boolean
  /** 전투·보스 돌입 팝인 — 재생 시퀀스 (null=평상시). 값이 바뀔 때마다 낙하 재생 */
  monsterPopInSeq?: number | null
  /** 몬스터 피격 — 스프라이트 플래시+떨림 재생 시퀀스 (피해 숫자는 SceneFxLayer) */
  monsterHitSeq?: number | null
  /** 판정 대기 카드 표시 여부 — 승인 연출이 끝난 뒤에만 값이 온다 (GameScreen이 게이팅) */
  dicePrompt?: SceneVM['dicePrompt']
  /** 판정 대기 카드의 굴림 확정 */
  onRollDice: () => void
  onMove: (nodeId: string) => void
  onAction: (id: GameActionId) => void
  /** 씬 몬스터 클릭 — 개체 살펴보기 (RULES.md 3절: 무제한 무료, 턴 소비 없음) */
  onExamineMonster: () => void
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

/** 인카운터 패널의 종류별 액센트·타이틀 — 행동 id에서 유도하는 표시용 매핑 */
type EncounterPanelKind = 'combat' | 'trap' | 'negotiation'

const ENCOUNTER_PANEL_TITLES: Record<EncounterPanelKind, string> = {
  combat: '전투',
  trap: '함정',
  negotiation: '교섭',
}

function encounterPanelKindOf(actionIds: GameActionId[]): EncounterPanelKind {
  if (actionIds.includes('attack')) return 'combat'
  if (actionIds.includes('trap-disarm')) return 'trap'
  return 'negotiation'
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
  monsterPopInSeq = null,
  monsterHitSeq = null,
  dicePrompt = null,
  onRollDice,
  onMove,
  onAction,
  onExamineMonster,
}: ScenePanelProps) {
  const stageAreaRef = useRef<HTMLDivElement>(null)
  const [fit, setFit] = useState({ scale: 1, cropVertical: false, stageBottom: 0 })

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

  return (
    <section className={fxShake ? 'scene-panel fx-shake-scene' : 'scene-panel'} aria-label="던전 씬">
      <h2 className="scene-header">현재 장소 — {scene.locationLabel}</h2>

      <div
        ref={stageAreaRef}
        className="scene-stage-area"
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
            <div className="absolute inset-x-0 bottom-10 flex flex-col items-center gap-1.5">
              {/* 몬스터 체력바 — 생명력은 공개 정보 (RULES.md 3절), 바 + 현재/최대 표기 */}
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
              {/* 피격 재생: 래퍼 리마운트로 플래시+떨림 애니메이션 재시작 (연속 피격 대응).
                  팝인 재생 시 리마운트되어 위에서 스프링 낙하 (씬 안의 스프라이트 자체가 등장).
                  클릭 = 개체 살펴보기 (RULES.md 3절) */}
              <div
                key={monsterHitSeq !== null ? `hit-${monsterHitSeq}` : 'no-hit'}
                className={monsterHitSeq !== null ? 'fx-monster-hit' : undefined}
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
              </div>
            </div>
          )}
        </div>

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

        {/* 중앙 액션 — 판정 대기 카드(주요 행동 위계) + 층 이동·조사·획득 세로 스택 */}
        {(dicePrompt !== null || scene.centerActions.length > 0) && (
          <div className="absolute left-1/2 top-1/2 flex -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-2">
            <AnimatePresence>
              {dicePrompt !== null && (
                // 승인 후 선택지를 화면 문법으로 명시 — 굴린다(주 행동) / 재제안(입력창, 파기)
                <motion.div
                  key="dice-prompt"
                  className="scene-dice-prompt"
                  initial={{ opacity: 0, scale: 0.6, y: 14 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.85 }}
                  transition={{ type: 'spring', stiffness: 320, damping: 18 }}
                  role="group"
                  aria-label="판정 대기"
                >
                  <span className="font-pixel text-xs tracking-wider text-[--lantern]">
                    승인 — 판정 준비 (DC {dicePrompt.dc})
                  </span>
                  <button type="button" className="btn-pixel btn-pixel-sm btn-pixel-strong" onClick={onRollDice}>
                    <Dices size={13} className="mr-1.5 inline-block align-[-2px]" aria-hidden />
                    주사위를 굴린다
                  </button>
                  <span className="font-pixel text-[11px] text-[--ink-dim]">
                    다른 제안을 입력하면 이 굴림은 파기된다
                  </span>
                </motion.div>
              )}
            </AnimatePresence>
            {scene.centerActions.map((action) => (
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
              </button>
            ))}
          </div>
        )}

        {/* 인카운터 행동 — 우하단 소형 픽셀 패널 (패널·모달과 같은 계단 프레임 상속,
            종류별 액센트 + 타이틀로 어떤 인카운터인지 첫눈에 보인다 — RULES.md 3절 선택지) */}
        {scene.encounterActions.length > 0 && (() => {
          const kind = encounterPanelKindOf(scene.encounterActions.map((a) => a.id))
          return (
            <div
              className={`scene-action-panel scene-action-panel--${kind}`}
              role="group"
              aria-label={`인카운터 행동 (${ENCOUNTER_PANEL_TITLES[kind]})`}
            >
              <span className="scene-action-title">— {ENCOUNTER_PANEL_TITLES[kind]} —</span>
              {scene.encounterActions.map((action) => (
                <button
                  key={action.id}
                  type="button"
                  className="btn-pixel btn-pixel-sm btn-pixel-accent"
                  onClick={() => onAction(action.id)}
                >
                  {action.label}
                </button>
              ))}
            </div>
          )
        })()}

        {overlay}
      </div>

      {/* 나레이션 패널 — GM 초상(화자) + 문장 단위 분절 서술 (narrationFormat, pre-line 렌더).
          표정 전환(thinking·verdict 연동)은 GM_PORTRAITS 세트 완성 후 별도 작업 */}
      <div className="scene-description">
        <span className="gm-portrait-slot" aria-hidden>
          <img src={GM_PORTRAITS.neutral} alt="" width={128} height={128} draggable={false} />
        </span>
        <p className="scene-description-text">{formatNarration(scene.description)}</p>
      </div>
    </section>
  )
}
