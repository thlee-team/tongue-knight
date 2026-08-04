import { useEffect, useRef, useState } from 'react'
import { motion } from 'framer-motion'
import { Ghost, Hand, MoveUp } from 'lucide-react'
import type { GameActionId, SceneVM } from './viewModel'

interface ScenePanelProps {
  scene: SceneVM
  /** 노트·인벤토리 오버레이·씬 FX가 이 영역 위에 겹쳐 렌더된다 (GameScreen이 주입) */
  overlay?: React.ReactNode
  /** 함정 돌입 씬 떨림 (ART.md — 함정은 몬스터 팝인 대신 중앙 화면 떨림) */
  fxShake?: boolean
  /** 전투·보스 돌입 팝인 — 재생 시퀀스 (null=평상시). 값이 바뀔 때마다 낙하 재생 */
  monsterPopInSeq?: number | null
  onMove: (nodeId: string) => void
  onHotspot: (id: GameActionId) => void
  /** 씬 몬스터 클릭 — 개체 살펴보기 (RULES.md 3절: 무제한 무료, 턴 소비 없음) */
  onExamineMonster: () => void
}

// 중앙 씬 패널 — 헤더(장소) / 640×360 정수배 스테이지 / GM 묘사 텍스트.
// 비주얼은 공간에 들어가는 최대 정수배로만 확대하고 남는 공간은 레터박스로 남긴다
// (ART.md 정수배 규칙 — 고해상도에서 비주얼이 과도하게 커지지 않는다).
export default function ScenePanel({
  scene,
  overlay,
  fxShake,
  monsterPopInSeq = null,
  onMove,
  onHotspot,
  onExamineMonster,
}: ScenePanelProps) {
  const stageAreaRef = useRef<HTMLDivElement>(null)
  const [scale, setScale] = useState(1)

  useEffect(() => {
    const el = stageAreaRef.current
    if (!el) return
    const update = () => {
      const rect = el.getBoundingClientRect()
      // 정수배만 허용 (ART.md). 가로 90%·세로 75% 이상 덮이면 2×를 골라 가장자리를
      // 크롭한다 — 세로 크롭은 바닥 기준 정렬이라 천장 쪽만 잘리고(아래 transform-origin),
      // 씬의 몬스터·바닥·소실점은 보존된다. 상한 2× (비주얼은 거들 뿐)
      setScale(rect.width / 1280 >= 0.9 && rect.height / 720 >= 0.75 ? 2 : 1)
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  return (
    <section className={fxShake ? 'scene-panel fx-shake-scene' : 'scene-panel'} aria-label="던전 씬">
      <h2 className="scene-header">현재 장소 — {scene.locationLabel}</h2>

      <div ref={stageAreaRef} className="scene-stage-area">
        {/* 배경 힌트는 크롭·스케일과 무관하게 보이도록 스테이지 밖(영역 좌표)에 둔다 */}
        <p className="font-pixel absolute inset-x-0 top-2 z-10 text-center text-[11px] text-[--ink-dim]">
          {scene.backgroundHint}
        </p>
        <div
          className="scene-stage"
          style={
            {
              '--scene-scale': scale,
              // 2×는 항상 세로 크롭 상황 — 바닥을 영역 하단에 붙이고 위로 확대한다
              alignSelf: scale > 1 ? 'flex-end' : 'center',
              transformOrigin: scale > 1 ? 'center bottom' : 'center',
            } as React.CSSProperties
          }
          aria-hidden
        >
          {scene.monster && (
            <div className="absolute inset-x-0 bottom-10 flex justify-center">
              {/* 팝인 재생 시 리마운트되어 위에서 스프링 낙하 (씬 안의 스프라이트 자체가 등장).
                  클릭 = 개체 살펴보기 (RULES.md 3절) */}
              <motion.button
                type="button"
                key={monsterPopInSeq !== null ? `pop-in-${monsterPopInSeq}` : 'idle'}
                className="flex h-32 w-32 cursor-pointer flex-col items-center justify-center gap-1 bg-[oklch(0.24_0.03_300)] shadow-[inset_0_0_0_2px_var(--line-hard)] hover:shadow-[inset_0_0_0_2px_var(--lantern)]"
                initial={monsterPopInSeq !== null ? { y: -200, opacity: 0 } : false}
                animate={{ y: 0, opacity: 1 }}
                transition={{ type: 'spring', stiffness: 300, damping: 13 }}
                onClick={onExamineMonster}
                aria-label={`${scene.monster.name} 살펴보기`}
                title="클릭해서 살펴본다"
              >
                <Ghost size={40} className="text-[oklch(0.7_0.06_300)]" aria-hidden />
                <span className="font-pixel text-[11px] text-[oklch(0.7_0.06_300)]">
                  {scene.monster.name} — {scene.monster.spriteHint}
                </span>
              </motion.button>
            </div>
          )}
        </div>

        <div className="absolute left-4 top-4 flex flex-col items-start gap-2">
          {scene.hotspots.map((hotspot) => (
            <button
              key={hotspot.id}
              type="button"
              className="btn-pixel btn-pixel-sm btn-pixel-ghost"
              onClick={() => onHotspot(hotspot.id)}
            >
              <Hand size={13} className="mr-1.5 inline-block align-[-2px]" aria-hidden />
              {hotspot.label}
            </button>
          ))}
        </div>

        <nav className="absolute inset-x-0 bottom-3 flex justify-center gap-2" aria-label="이동">
          {scene.moveTargets.map((target) => (
            <button
              key={target.nodeId}
              type="button"
              className="btn-pixel btn-pixel-sm btn-pixel-ghost"
              onClick={() => onMove(target.nodeId)}
            >
              <MoveUp size={13} className="mr-1.5 inline-block align-[-2px]" aria-hidden />
              {target.label}
            </button>
          ))}
        </nav>

        {overlay}
      </div>

      <p className="scene-description">{scene.description}</p>
    </section>
  )
}
