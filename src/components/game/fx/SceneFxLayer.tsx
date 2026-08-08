import { AnimatePresence, motion } from 'framer-motion'
import { NotebookPen } from 'lucide-react'
import { BOSS_SPRITE, ITEM_CATEGORY_ICONS } from '../gameAssets'
import { itemCategoryOf } from '../itemVisual'
import MonsterSprite from '../MonsterSprite'
import DiceRollFx from './DiceRollFx'
import InitiativeRollFx from './InitiativeRollFx'
import { SPARKS } from './stampDecorFx'
import type { FxEvent } from './fxEvents'

interface SceneFxLayerProps {
  event: FxEvent | null
  /** 재생 시퀀스 — key에 반영해 같은 유형 연속 재생도 리마운트시킨다 */
  seq: number
  /** 씬에 실제 몬스터 스프라이트가 있는가 — 있으면 팝인은 ScenePanel이 재생하고,
      없는 경로(FX 데모 등)만 이 레이어가 대역 스프라이트 팝인으로 대신한다 */
  sceneHasMonster?: boolean
}

// 스파클·낙담 줄기 산개와 스탬프 장식(글로우/낙담)은 stampDecorFx 공용 모듈 소유 —
// verdict·주사위·주도권 스탬프가 같은 연출 어휘를 차용한다 (ali 기획)

// 씬 영역 위에 재생되는 연출 — 주사위 롤 / 몬스터 팝인 / 보스 대사 카드.
// 함정 떨림·비네트·층 전환은 ScreenFxLayer(화면 레벨)가 담당한다
export default function SceneFxLayer({ event, seq, sceneHasMonster = false }: SceneFxLayerProps) {
  return (
    <AnimatePresence>
      {event?.type === 'encounter-start' && event.kind !== 'trap' && !sceneHasMonster && event.monsterId !== undefined && (
        // 팝인 대역 — 씬에 실제 스프라이트가 없는 경로(FX 데모 등)만. 실게임 팝인은
        // ScenePanel의 스프라이트 자체가 스프링 낙하한다 (monsterPopInSeq — 같은 물리값).
        // id 없는 이벤트는 대역을 세우지 않는다 — 유령 플레이스홀더가 실플레이에 노출되던
        // 자리 (ali 리포트 2026-08-07 실플레이 2R)
        <motion.div
          key={`pop-in-${seq}`}
          className="pointer-events-none absolute inset-x-0 z-30 flex justify-center"
          // 인게임 스프라이트와 같은 바닥선 — HP바 하단 배치로 바닥 47px (ScenePanel과 정합)
          style={{ bottom: 'calc(var(--stage-bottom, 0px) + 47px * var(--scene-scale, 1))' }}
          initial={{ y: -200, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ type: 'spring', stiffness: 300, damping: 13 }}
          aria-hidden
        >
          {/* 스테이지는 scale 변환 안에 있어 스프라이트가 함께 커진다 — 대역도 같은 배율 적용 */}
          <span className="origin-bottom" style={{ transform: 'scale(var(--scene-scale, 1))' }}>
            <MonsterSprite monsterId={event.monsterId} />
          </span>
        </motion.div>
      )}

      {event?.type === 'encounter-alert' && (
        // 조우 경고 — 씬이 위험색으로 어두워지며 중앙 밴드에 경고 문구가 스탬프처럼 박힌다
        // (팝인 직전 예고, UI 폴리싱 ② — 문구 배너로 강화: ali 요청 2026-08-06).
        // 몬스터 스프라이트는 이 동안 숨겨진다 (GameScreen이 게이팅)
        <motion.div
          key={`alert-${seq}`}
          className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center"
          exit={{ opacity: 0, transition: { duration: 0.12 } }}
          aria-hidden
        >
          <motion.div
            className="absolute inset-0 bg-[oklch(0.12_0.03_25)]"
            initial={{ opacity: 0 }}
            animate={{ opacity: [0, 0.6, 0.4, 0.6, 0.3] }}
            transition={{ duration: 0.7, times: [0, 0.2, 0.45, 0.7, 1] }}
          />
          <motion.div
            className="fx-alert-banner fx-alert-banner--danger absolute inset-x-0"
            initial={{ opacity: 0, scaleY: 0.4 }}
            animate={{ opacity: 1, scaleY: 1 }}
            transition={{ duration: 0.14, ease: 'easeOut' }}
          >
            <motion.span
              className="fx-alert-banner-text font-pixel-display"
              initial={{ scale: 2.2, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ type: 'spring', stiffness: 420, damping: 15 }}
            >
              몬스터와 만났다!!
            </motion.span>
          </motion.div>
        </motion.div>
      )}

      {event?.type === 'item-gain' && (
        // 아이템 획득 — 씬 하단에서 아이콘·이름 칩이 팝하며 떠오른다 (여러 개면 순차 팝).
        // 같은 이벤트로 인벤토리 슬롯 글로우가 함께 재생된다 (GameScreen — UI 폴리싱 ⑦)
        <motion.div
          key={`item-gain-${seq}`}
          className="pointer-events-none absolute inset-x-0 bottom-[26%] z-30 flex flex-row items-end justify-center gap-5"
          initial={{ y: 10, opacity: 1 }}
          animate={{ y: -12, opacity: 1 }}
          exit={{ opacity: 0, transition: { duration: 0.2 } }}
          transition={{ duration: 0.9, ease: 'easeOut' }}
          aria-hidden
        >
          {event.names.map((name, i) => (
            // 보상 진열 — 큰 아이콘 위·이름 플레이트 아래의 세로 카드 (ali 피드백: 아이콘 강조)
            <motion.span
              key={i}
              className="fx-item-gain-card"
              initial={{ scale: 0.4, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ type: 'spring', stiffness: 380, damping: 14, delay: i * 0.12 }}
            >
              <img
                src={ITEM_CATEGORY_ICONS[itemCategoryOf({ name, type: 'normal' })]}
                alt=""
                width={64}
                height={64}
                draggable={false}
                className="[image-rendering:pixelated]"
              />
              <span className="fx-item-gain-chip font-pixel">{name}</span>
            </motion.span>
          ))}
        </motion.div>
      )}

      {event?.type === 'note-gain' && (
        // 노트 기록 획득(단서) — 아이템 획득과 같은 진열 문법: 노트 아이콘 위·단서 플레이트
        // 아래의 세로 카드. 색은 노트의 정체성인 랜턴 호박 (tok-clue·노트 오버레이 연동).
        // 같은 이벤트로 메뉴바 노트 버튼 글로우가 함께 재생된다 (GameScreen — 슬롯 글로우 대칭)
        <motion.div
          key={`note-gain-${seq}`}
          className="pointer-events-none absolute inset-x-0 bottom-[26%] z-30 flex flex-row items-end justify-center gap-5"
          initial={{ y: 10, opacity: 1 }}
          animate={{ y: -12, opacity: 1 }}
          exit={{ opacity: 0, transition: { duration: 0.2 } }}
          transition={{ duration: 0.9, ease: 'easeOut' }}
          aria-hidden
        >
          {event.texts.map((text, i) => (
            <motion.span
              key={i}
              className="fx-note-gain-card"
              initial={{ scale: 0.4, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ type: 'spring', stiffness: 380, damping: 14, delay: i * 0.12 }}
            >
              <NotebookPen size={52} strokeWidth={1.6} aria-hidden />
              <span className="fx-item-gain-chip fx-note-gain-chip font-pixel">{text}</span>
            </motion.span>
          ))}
        </motion.div>
      )}

      {event?.type === 'trap-alert' && (
        // 함정 발견 — 발밑에서 위험 글로우가 고동치고 하단 밴드에 경고 문구 (지각 성공의
        // 예고 어휘, UI 폴리싱 ④ — 문구 배너로 강화: ali 요청 2026-08-06).
        // 발동 떨림+플래시와 달리 "아직 밟지 않았다"는 정지된 긴장감
        <motion.div
          key={`trap-alert-${seq}`}
          className="pointer-events-none absolute inset-0 z-30"
          exit={{ opacity: 0, transition: { duration: 0.15 } }}
          aria-hidden
        >
          <motion.div
            className="fx-trap-alert-glow absolute inset-0"
            initial={{ opacity: 0 }}
            animate={{ opacity: [0, 1, 0.5, 1, 0.7] }}
            transition={{ duration: 0.75, times: [0, 0.18, 0.42, 0.66, 1] }}
          />
          <motion.div
            className="fx-alert-banner fx-alert-banner--trap absolute inset-x-0 bottom-[22%]"
            initial={{ opacity: 0, scaleY: 0.4 }}
            animate={{ opacity: 1, scaleY: 1 }}
            transition={{ duration: 0.14, ease: 'easeOut' }}
          >
            <motion.span
              className="fx-alert-banner-text font-pixel-display"
              initial={{ scale: 2.2, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ type: 'spring', stiffness: 420, damping: 15 }}
            >
              함정 발견!
            </motion.span>
          </motion.div>
        </motion.div>
      )}

      {/* move-transition은 여기서 그리지 않는다 — 암전 베일은 ScenePanel(moveVeil)이
          소유하고 나레이션 타이핑 완료까지 유지된다 (피드백 ① — 이벤트는 타이밍 앵커) */}

      {event?.type === 'encounter-start' && event.kind === 'trap' && (
        // 함정 돌입 — 씬 영역 백색 플래시 2~3회 번쩍 (씬 떨림은 ScenePanel fx-shake-scene).
        // 위험 신호의 순간성 — 길게 덮지 않고 짧은 점멸로 끝낸다 (재생 창 800ms 안)
        <motion.div
          key={`trap-flash-${seq}`}
          className="pointer-events-none absolute inset-0 z-20 bg-[oklch(0.97_0.01_95)]"
          initial={{ opacity: 0 }}
          animate={{ opacity: [0, 0.5, 0, 0.35, 0, 0.22, 0] }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.55, times: [0, 0.1, 0.28, 0.4, 0.58, 0.72, 1] }}
          aria-hidden
        />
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

      {event?.type === 'monster-hit' && !sceneHasMonster && event.monsterId !== undefined && (
        // 피격 대역 — 씬에 실물 스프라이트가 없는 경로(FX 데모 등)만: 실게임에서 스프라이트
        // 자체에 붙는 플래시+떨림(ScenePanel fx-monster-hit)을 같은 자리의 대역이 재생.
        // 실게임 피격 이벤트는 id가 없다 — 대역 없이 피해 숫자(아래 블록)만 재생한다
        // (유령 플레이스홀더 노출 방지 — ali 리포트 2026-08-07 실플레이 2R)
        <motion.div
          key={`hit-standin-${seq}`}
          className="pointer-events-none absolute inset-x-0 z-20 flex justify-center"
          // 실물 스프라이트 바닥선 — HP바가 아래로 이동해 바닥이 47px로 올라왔다 (ScenePanel)
          style={{ bottom: 'calc(var(--stage-bottom, 0px) + 47px * var(--scene-scale, 1))' }}
          initial={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          aria-hidden
        >
          <span className="origin-bottom" style={{ transform: 'scale(var(--scene-scale, 1))' }}>
            <span className="fx-monster-hit block">
              <MonsterSprite monsterId={event.monsterId} />
            </span>
          </span>
        </motion.div>
      )}

      {event?.type === 'monster-hit' && (
        // 몬스터 피격 — 피해 숫자가 스프라이트 블록(체력바 포함) 위에서 튀어오른다.
        // 스프라이트와 겹치지 않는 높이 + 칩 플레이트로 시인성 확보 (ali 피드백).
        // 플래시·떨림은 스프라이트 자체에 붙는다 (ScenePanel monsterHitSeq)
        <motion.div
          key={`monster-hit-${seq}`}
          className="pointer-events-none absolute inset-x-0 z-30 flex justify-center"
          style={{ bottom: 'calc(var(--stage-bottom, 0px) + 208px * var(--scene-scale, 1))' }}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.08 }}
        >
          <motion.span
            className="fx-amount font-pixel-display text-3xl text-[oklch(0.72_0.19_25)] [text-shadow:0_3px_0_var(--line-hard)]"
            initial={{ opacity: 0, y: 10, scale: 0.7 }}
            animate={{ opacity: [0, 1, 1, 0], y: -30, scale: 1 }}
            transition={{ duration: 0.55, ease: 'easeOut' }}
          >
            -{event.amount}
          </motion.span>
        </motion.div>
      )}

      {event?.type === 'monster-defeat' && event.monsterId !== undefined && (
        // 처치 — 씬의 실제 스프라이트는 이미 사라졌으므로(스토어 상태) 같은 위치에 대역
        // 스프라이트를 세워 플래시 → 붕괴(찌부러지며 침몰)로 퇴장시킨다. 막타 피해 숫자와
        // 파편(스파클)이 종결감을 만든다 (전투 종료가 싱겁다는 피드백 — ali).
        // id 없는 이벤트는 대역 없음 — 유령 플레이스홀더 노출 방지 (ali 리포트 2026-08-07 실플레이 2R)
        <motion.div
          key={`defeat-${seq}`}
          className="fx-monster-defeat pointer-events-none absolute inset-x-0 z-30 flex justify-center"
          // 실물 스프라이트가 사라진 자리를 그대로 잇는다 — 같은 바닥선·같은 배율 (아래 span)
          // 실물 스프라이트 바닥선 — HP바가 아래로 이동해 바닥이 47px로 올라왔다 (ScenePanel)
          style={{ bottom: 'calc(var(--stage-bottom, 0px) + 47px * var(--scene-scale, 1))' }}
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
              {/* 살아있는 동안과 같은 외형·반전으로 붕괴해야 대역임이 안 들킨다 (MonsterSprite 공유).
                  보스도 같은 함수를 타야 전용 일러스트가 유지된다 (isBoss — ali 리포트 2026-08-08) */}
              <MonsterSprite monsterId={event.monsterId} boss={event.isBoss ?? false} />
            </motion.div>
          </span>
          {event.amount !== undefined && (
            <motion.span
              className="fx-amount font-pixel-display absolute text-3xl text-[oklch(0.72_0.19_25)] [text-shadow:0_3px_0_var(--line-hard)]"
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

      {/* verdict(승인/거절) 씬 중앙 스탬프는 제거 — 판정 대기 카드(GmPendingCard)가
          결과 표현(스탬프 + 표정 교체 + 백드롭 장식)을 전담한다 (ali 결정). 화면 떨림·
          초상 리액션·입력창 펄스는 여전히 verdict 이벤트에서 유도된다 (GameScreen) */}

      {event?.type === 'damage' && (
        // 피해 보강 — 회복과 대칭: 씬 중앙에서 피해량이 가라앉는다 (비네트·셰이크는 화면 레벨)
        <motion.div
          key={`damage-${seq}`}
          className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.1 }}
        >
          <motion.span
            className="fx-amount font-pixel-display text-3xl text-[oklch(0.72_0.19_25)] [text-shadow:0_3px_0_var(--line-hard)]"
            initial={{ opacity: 0, y: -22, scale: 0.8 }}
            animate={{ opacity: [0, 1, 1, 0], y: 26, scale: 1 }}
            transition={{ duration: 0.55, ease: 'easeOut' }}
          >
            -{event.amount} HP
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
            className="fx-amount font-pixel-display text-3xl text-[oklch(0.78_0.15_140)] [text-shadow:0_3px_0_var(--line-hard)]"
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

      {event?.type === 'stat-gain' && (
        // 능력치 상승 — 회복과 같은 연출 어휘(녹색 팝 + 스파클 상승)로 좋은 일임을 말하되
        // HP 표기를 쓰지 않는다 ("+2 HP" 오표기 — ali 리포트 2026-08-07 실플레이 2R. 표기는 "+2 말빨")
        <motion.div
          key={`stat-gain-${seq}`}
          className="absolute inset-0 z-30 flex items-center justify-center"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.1 }}
        >
          <motion.span
            className="fx-amount font-pixel-display text-3xl text-[oklch(0.78_0.15_140)] [text-shadow:0_3px_0_var(--line-hard)]"
            initial={{ opacity: 0, y: 26, scale: 0.8 }}
            animate={{ opacity: [0, 1, 1, 0], y: -34, scale: 1 }}
            transition={{ duration: 0.85, ease: 'easeOut' }}
          >
            +{event.amount} {event.label}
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
          {/* 보스 전용 일러스트(256) 줌인 — 씬 스프라이트와 같은 BOSS_SPRITE 단일 출처.
              플레이스홀더 시절의 프레임 박스 없이 투명 일러스트가 어둠에서 확대 안착한다 */}
          <motion.img
            src={BOSS_SPRITE}
            alt=""
            width={256}
            height={256}
            draggable={false}
            className="h-44 w-44 [image-rendering:pixelated] drop-shadow-[0_6px_0_oklch(0_0_0/0.45)]"
            initial={{ scale: 2.4, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ duration: 0.45, ease: 'easeOut' }}
            aria-hidden
          />
          <motion.p
            className="font-pixel-display max-w-md px-6 text-center text-lg leading-relaxed text-[--ink-pale]"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.5 }}
          >
            {/* 등장 서술 낭독은 GM 발화(나레이션 패널)가 담당 — 여기는 조우 배너만
                (문구 중복 제거, ali 확정 2026-08-07) */}
            보스와 조우했다
          </motion.p>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
