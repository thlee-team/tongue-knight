// 판정 스탬프 장식 — 긍정(빛 버스트+스파클)·부정(낙담 줄기)의 공용 연출 어휘 (ali 기획:
// verdict 승인/거절에서 시작한 효과를 주사위 성공/실패·주도권 스탬프가 그대로 차용한다).
// 산개 좌표는 결정적 고정값 (연출에 Math.random 금지 — docs/CODING-GUIDE.md)

import { motion } from 'framer-motion'

/** 스파클 산개 위치 — 씬 폭을 넓게 쓰도록 반경을 크게, 크기 2종 혼합 (시인성 피드백 반영).
    회복·처치 파편 등 다른 FX도 이 좌표를 부분 사용한다 */
export const SPARKS = [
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

/** 낙담 줄기 산개 — 스파클과 같은 넓은 범위(X ±260px)에 Y 시작점도 제각각 (커튼처럼
    일렬로 늘어서지 않게 — ali 레퍼런스: 만화적 낙담 연출) */
export const TEARS = [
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

/** 긍정 스탬프 장식 — 빛 버스트 + 픽셀 스파클. tone은 스탬프 색과 맞춘다:
    lantern(승인 — 랜턴 앰버) / success(판정 성공·주도권 획득 — 성공 스탬프 녹색).
    부모가 position 컨텍스트(스탬프를 감싼 relative 등)여야 그 중심 기준으로 산개한다 */
export function StampGlowFx({ tone = 'lantern' }: { tone?: 'lantern' | 'success' }) {
  return (
    <div className="pointer-events-none absolute inset-0" aria-hidden>
      <motion.div
        className={tone === 'success' ? 'fx-light-burst fx-light-burst--success' : 'fx-light-burst'}
        initial={{ opacity: 0, scale: 0.5 }}
        animate={{ opacity: [0, 0.8, 0], scale: [0.5, 1.35, 1.5] }}
        transition={{ duration: 0.8, ease: 'easeOut' }}
      />
      {SPARKS.map((spark) => (
        <motion.span
          key={`${spark.x},${spark.y}`}
          className={tone === 'success' ? 'fx-spark fx-spark--success' : 'fx-spark fx-spark--lantern'}
          style={{
            left: `calc(50% + ${spark.x}px)`,
            top: `calc(50% + ${spark.y}px)`,
            width: spark.size,
            height: spark.size,
          }}
          initial={{ opacity: 0, scale: 0 }}
          animate={{ opacity: [0, 1, 0], scale: [0, 1.2, 0.6], y: spark.y < 0 ? -34 : -18 }}
          transition={{ delay: spark.delay, duration: 0.75, ease: 'easeOut' }}
        />
      ))}
    </div>
  )
}

/** 부정 스탬프 장식 — 낙담 줄기가 easeIn(중력감)으로 흘러내리다 말미 페이드
    (거절·판정 실패·주도권 상실 등 부정 FX 공용) */
export function StampTearsFx() {
  return (
    <div className="pointer-events-none absolute inset-0" aria-hidden>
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
        />
      ))}
    </div>
  )
}
