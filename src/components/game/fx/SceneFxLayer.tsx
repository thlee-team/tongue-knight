import { AnimatePresence, motion } from 'framer-motion'
import { Ghost, Skull } from 'lucide-react'
import MonsterSprite from '../MonsterSprite'
import DiceRollFx from './DiceRollFx'
import InitiativeRollFx from './InitiativeRollFx'
import type { FxEvent } from './fxEvents'

interface SceneFxLayerProps {
  event: FxEvent | null
  /** 재생 시퀀스 — key에 반영해 같은 유형 연속 재생도 리마운트시킨다 */
  seq: number
  /** 씬에 실제 몬스터 스프라이트가 있는가 — 있으면 팝인은 ScenePanel이 재생하고,
      없는 경로(FX 데모 등)만 이 레이어가 대역 스프라이트 팝인으로 대신한다 */
  sceneHasMonster?: boolean
}

// 거절 낙담 줄기 — 스탬프를 중심으로 승인 스파클과 같은 넓은 산개(X ±260px)에서
// 세로 직선들이 흘러내린다. Y 시작점도 제각각이라 커튼처럼 일렬로 늘어서지 않는다
// (만화적 낙담 연출 차용 — ali 레퍼런스). 부정 FX 공용 문법 — 이후 부정 연출은
// 이 효과를 차용한다 (ali 기획). 결정적 고정값
const TEARS = [
  { x: -250, y: -90, len: 34, delay: 0.04 },
  { x: -210, y: 40, len: 20, delay: 0.16 },
  { x: -170, y: -30, len: 46, delay: 0 },
  { x: -130, y: 80, len: 26, delay: 0.12 },
  { x: -90, y: -110, len: 38, delay: 0.2 },
  { x: -50, y: 10, len: 22, delay: 0.07 },
  { x: -10, y: -60, len: 50, delay: 0.14 },
  { x: 30, y: 60, len: 28, delay: 0.02 },
  { x: 70, y: -100, len: 40, delay: 0.18 },
  { x: 110, y: -10, len: 24, delay: 0.09 },
  { x: 150, y: 50, len: 44, delay: 0.05 },
  { x: 190, y: -70, len: 30, delay: 0.22 },
  { x: 230, y: 20, len: 36, delay: 0.11 },
  { x: 260, y: -40, len: 18, delay: 0.15 },
]

// 승인·회복 스파클 산개 위치 — 결정적 고정값 (연출에 Math.random 금지 — docs/CODING-GUIDE.md).
// 씬 폭을 넓게 쓰도록 산개 반경을 크게, 크기 2종 혼합 (시인성 피드백 반영)
const SPARKS = [
  { x: -210, y: -70, delay: 0, size: 6 },
  { x: 180, y: -110, delay: 0.05, size: 4 },
  { x: -120, y: 90, delay: 0.1, size: 6 },
  { x: 230, y: 40, delay: 0.08, size: 4 },
  { x: 20, y: -140, delay: 0.14, size: 6 },
  { x: -260, y: 20, delay: 0.16, size: 4 },
  { x: 120, y: 110, delay: 0.12, size: 6 },
  { x: 270, y: -50, delay: 0.2, size: 6 },
  { x: -60, y: -100, delay: 0.04, size: 4 },
  { x: 60, y: 70, delay: 0.18, size: 4 },
  { x: -170, y: -130, delay: 0.22, size: 4 },
  { x: 150, y: -20, delay: 0.02, size: 6 },
]

// 씬 영역 위에 재생되는 연출 — 주사위 롤 / 몬스터 팝인 / 보스 대사 카드.
// 함정 떨림·비네트·층 전환은 ScreenFxLayer(화면 레벨)가 담당한다
export default function SceneFxLayer({ event, seq, sceneHasMonster = false }: SceneFxLayerProps) {
  return (
    <AnimatePresence>
      {event?.type === 'encounter-start' && event.kind !== 'trap' && !sceneHasMonster && (
        // 팝인 대역 — 씬에 실제 스프라이트가 없는 경로(FX 데모)만. 실게임 팝인은
        // ScenePanel의 스프라이트 자체가 스프링 낙하한다 (monsterPopInSeq — 같은 물리값)
        <motion.div
          key={`pop-in-${seq}`}
          className="pointer-events-none absolute inset-x-0 z-30 flex justify-center"
          // 인게임 스프라이트와 같은 바닥선 — 스테이지 바닥 + bottom-10(40px)의 스케일 반영
          style={{ bottom: 'calc(var(--stage-bottom, 0px) + 40px * var(--scene-scale, 1))' }}
          initial={{ y: -200, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ type: 'spring', stiffness: 300, damping: 13 }}
          aria-hidden
        >
          {/* 스테이지는 scale 변환 안에 있어 스프라이트가 함께 커진다 — 대역도 같은 배율 적용 */}
          <span className="origin-bottom" style={{ transform: 'scale(var(--scene-scale, 1))' }}>
            {event.monsterId ? (
              <MonsterSprite monsterId={event.monsterId} />
            ) : (
              <span className="flex h-32 w-32 flex-col items-center justify-center gap-1 bg-[oklch(0.24_0.03_300)] shadow-[inset_0_0_0_2px_var(--line-hard)]">
                <Ghost size={40} className="text-[oklch(0.7_0.06_300)]" aria-hidden />
                {event.monsterName && (
                  <span className="font-pixel text-[11px] text-[oklch(0.7_0.06_300)]">{event.monsterName}</span>
                )}
              </span>
            )}
          </span>
        </motion.div>
      )}

      {event?.type === 'dice-roll' && (
        <motion.div
          key={`dice-${seq}`}
          className="absolute inset-0 z-30"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.12 }}
        >
          <DiceRollFx event={event} />
        </motion.div>
      )}

      {event?.type === 'initiative-roll' && (
        <motion.div
          key={`initiative-${seq}`}
          className="absolute inset-0 z-30"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.12 }}
        >
          <InitiativeRollFx event={event} />
        </motion.div>
      )}

      {event?.type === 'monster-hit' && (
        // 몬스터 피격 — 피해 숫자가 스프라이트 위치(하단 중앙)에서 튀어오른다.
        // 플래시·떨림은 스프라이트 자체에 붙는다 (ScenePanel monsterHitSeq)
        <motion.div
          key={`monster-hit-${seq}`}
          className="pointer-events-none absolute inset-x-0 bottom-36 z-30 flex justify-center"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.08 }}
        >
          <motion.span
            className="font-pixel-display text-3xl text-[oklch(0.72_0.19_25)] [text-shadow:0_3px_0_var(--line-hard)]"
            initial={{ opacity: 0, y: 10, scale: 0.7 }}
            animate={{ opacity: [0, 1, 1, 0], y: -30, scale: 1 }}
            transition={{ duration: 0.55, ease: 'easeOut' }}
          >
            -{event.amount}
          </motion.span>
        </motion.div>
      )}

      {event?.type === 'monster-defeat' && (
        // 처치 — 씬의 실제 스프라이트는 이미 사라졌으므로(스토어 상태) 같은 위치에 대역
        // 스프라이트를 세워 플래시 → 붕괴(찌부러지며 침몰)로 퇴장시킨다. 막타 피해 숫자와
        // 파편(스파클)이 종결감을 만든다 (전투 종료가 싱겁다는 피드백 — ali)
        <motion.div
          key={`defeat-${seq}`}
          className="fx-monster-defeat pointer-events-none absolute inset-x-0 z-30 flex justify-center"
          // 실물 스프라이트가 사라진 자리를 그대로 잇는다 — 같은 바닥선·같은 배율 (아래 span)
          style={{ bottom: 'calc(var(--stage-bottom, 0px) + 40px * var(--scene-scale, 1))' }}
          initial={{ opacity: 1 }}
          exit={{ opacity: 0 }}
        >
          <span className="origin-bottom" style={{ transform: 'scale(var(--scene-scale, 1))' }}>
            <motion.div
              className="flex origin-bottom flex-col items-center justify-center gap-1"
              initial={{ scaleY: 1, opacity: 1, filter: 'brightness(2.8) saturate(0.2)' }}
              animate={{
                scaleY: [1, 1.06, 0.12],
                scaleX: [1, 0.96, 1.18],
                opacity: [1, 1, 0],
                filter: ['brightness(2.8) saturate(0.2)', 'brightness(1.6)', 'brightness(0.6)'],
              }}
              transition={{ duration: 0.9, times: [0, 0.35, 1], ease: 'easeIn' }}
              aria-hidden
            >
              {/* 살아있는 동안과 같은 틴트·반전으로 붕괴해야 대역임이 안 들킨다 (MonsterSprite 공유).
                  id가 없는 경로(데모 등)만 구 플레이스홀더 폴백 */}
              {event.monsterId ? (
                <MonsterSprite monsterId={event.monsterId} />
              ) : (
                <span className="flex h-32 w-32 flex-col items-center justify-center gap-1 bg-[oklch(0.24_0.03_300)] shadow-[inset_0_0_0_2px_var(--line-hard)]">
                  <Ghost size={40} className="text-[oklch(0.7_0.06_300)]" aria-hidden />
                  {event.monsterName && (
                    <span className="font-pixel text-[11px] text-[oklch(0.7_0.06_300)]">{event.monsterName}</span>
                  )}
                </span>
              )}
            </motion.div>
          </span>
          {event.amount !== undefined && (
            <motion.span
              className="font-pixel-display absolute text-3xl text-[oklch(0.72_0.19_25)] [text-shadow:0_3px_0_var(--line-hard)]"
              // 숫자·파편은 인게임 피격 숫자와 같은 화면 크기 유지 — 위치만 스케일된 스프라이트 상단 기준
              style={{ bottom: 'calc(128px * var(--scene-scale, 1) + 12px)' }}
              initial={{ opacity: 0, y: 10, scale: 0.7 }}
              animate={{ opacity: [0, 1, 1, 0], y: -26, scale: 1 }}
              transition={{ duration: 0.6, ease: 'easeOut' }}
            >
              -{event.amount}
            </motion.span>
          )}
          {SPARKS.slice(0, 10).map((spark) => (
            <motion.span
              key={`${spark.x},${spark.y}`}
              className="fx-spark"
              style={{
                left: `calc(50% + ${spark.x * 0.5}px * var(--scene-scale, 1))`,
                bottom: 'calc(40px * var(--scene-scale, 1))',
                width: spark.size,
                height: spark.size,
                background: 'oklch(0.7 0.06 300)',
              }}
              initial={{ opacity: 0, scale: 0, y: 0 }}
              animate={{ opacity: [0, 1, 0], scale: [0, 1.2, 0.4], y: -40 - Math.abs(spark.y) * 0.4, x: spark.x * 0.4 }}
              transition={{ delay: 0.3 + spark.delay, duration: 0.7, ease: 'easeOut' }}
              aria-hidden
            />
          ))}
        </motion.div>
      )}

      {event?.type === 'verdict' && (
        // verdict 스탬프 — 씬 중앙 (초상화 리액션은 좌하단이라 시선에서 멀어 부가 요소로만).
        // 승인은 랜턴 빛 버스트 + 픽셀 스파클로 보강 (피해/거절의 셰이크에 대응하는 피드백)
        <motion.div
          key={`verdict-${seq}`}
          className="absolute inset-0 z-30 flex items-center justify-center"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.1 }}
        >
          {event.verdict === 'approve' && (
            <>
              <motion.div
                className="fx-light-burst"
                initial={{ opacity: 0, scale: 0.5 }}
                animate={{ opacity: [0, 0.8, 0], scale: [0.5, 1.35, 1.5] }}
                transition={{ duration: 0.8, ease: 'easeOut' }}
                aria-hidden
              />
              {SPARKS.map((spark) => (
                <motion.span
                  key={`${spark.x},${spark.y}`}
                  className="fx-spark fx-spark--lantern"
                  style={{
                    left: `calc(50% + ${spark.x}px)`,
                    top: `calc(50% + ${spark.y}px)`,
                    width: spark.size,
                    height: spark.size,
                  }}
                  initial={{ opacity: 0, scale: 0 }}
                  animate={{ opacity: [0, 1, 0], scale: [0, 1.2, 0.6], y: spark.y < 0 ? -34 : -18 }}
                  transition={{ delay: spark.delay, duration: 0.75, ease: 'easeOut' }}
                  aria-hidden
                />
              ))}
            </>
          )}
          {event.verdict === 'reject' && (
            // 거절 — 화면 떨림(ScreenFx)에 더해 스탬프 주변 넓은 산개에서 낙담 줄기가
            // 흘러내린다. 낙하는 easeIn(중력감) + 말미 페이드 (재생 창 1100ms 안에 소산)
            <>
              {TEARS.map((tear) => (
                <motion.span
                  key={`${tear.x},${tear.y}`}
                  className="fx-tear"
                  style={{
                    left: `calc(50% + ${tear.x}px)`,
                    top: `calc(50% + ${tear.y}px)`,
                    height: tear.len,
                  }}
                  initial={{ opacity: 0, y: 0 }}
                  animate={{ opacity: [0, 0.85, 0.85, 0], y: 68 }}
                  transition={{ delay: tear.delay, duration: 0.8, ease: 'easeIn' }}
                  aria-hidden
                />
              ))}
            </>
          )}
          <motion.span
            className={
              event.verdict === 'approve' ? 'fx-stamp fx-stamp--approve' : 'fx-stamp fx-stamp--fail'
            }
            initial={{ opacity: 0, scale: 2.2 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.18, ease: 'easeIn' }}
          >
            {event.verdict === 'approve' ? '승인' : '거절'}
          </motion.span>
        </motion.div>
      )}

      {event?.type === 'heal' && (
        // 회복 보강 — 씬 중앙에서 회복량이 떠오르고 녹색 스파클 상승 (비네트는 화면 레벨)
        <motion.div
          key={`heal-${seq}`}
          className="absolute inset-0 z-30 flex items-center justify-center"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.1 }}
        >
          <motion.span
            className="font-pixel-display text-3xl text-[oklch(0.78_0.15_140)] [text-shadow:0_3px_0_var(--line-hard)]"
            initial={{ opacity: 0, y: 26, scale: 0.8 }}
            animate={{ opacity: [0, 1, 1, 0], y: -34, scale: 1 }}
            transition={{ duration: 0.85, ease: 'easeOut' }}
          >
            +{event.amount} HP
          </motion.span>
          {SPARKS.slice(0, 9).map((spark) => (
            <motion.span
              key={`${spark.x},${spark.y}`}
              className="fx-spark fx-spark--heal"
              style={{
                left: `calc(50% + ${spark.x}px)`,
                top: `calc(50% + ${spark.y + 40}px)`,
                width: spark.size,
                height: spark.size,
              }}
              initial={{ opacity: 0, scale: 0 }}
              animate={{ opacity: [0, 1, 0], scale: [0, 1.2, 0.5], y: -60 }}
              transition={{ delay: spark.delay + 0.06, duration: 0.85, ease: 'easeOut' }}
              aria-hidden
            />
          ))}
        </motion.div>
      )}

      {event?.type === 'boss-intro' && (
        // 보스 등장 — 일러스트 줌인 + 대사 단독 카드 (ART.md). 진동은 ScreenFxLayer
        <motion.div
          key={`boss-${seq}`}
          className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-4 bg-[oklch(0_0_0/0.6)]"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
        >
          <motion.div
            className="flex h-44 w-44 flex-col items-center justify-center gap-2 bg-[oklch(0.22_0.04_20)] shadow-[inset_0_0_0_3px_var(--line-hard)]"
            initial={{ scale: 2.4, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ duration: 0.45, ease: 'easeOut' }}
            aria-hidden
          >
            <Skull size={52} className="text-[--tongue-light]" />
            <span className="font-pixel text-xs text-[--tongue-light]">보스 일러스트 (전용 1장)</span>
          </motion.div>
          <motion.p
            className="font-pixel-display max-w-md px-6 text-center text-lg leading-relaxed text-[--ink-pale]"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.5 }}
          >
            {/* GM 등장 서술 전문을 그대로 — 서술 안에 화자·대사가 이미 있어 이름 접두를
                붙이면 중복 표기가 된다 (실플레이 검증에서 발견) */}
            {event.line}
          </motion.p>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
