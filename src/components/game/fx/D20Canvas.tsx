import { useEffect, useRef } from 'react'
import {
  FACE_NORMALS,
  FACES,
  VERTICES,
  alignToCamera,
  applyM,
  convexHull,
  mulM,
  normalizeV,
  rotAxis,
  type M3,
  type V3,
} from './d20Math'

// 정이십면체(d20) — 의존성 없는 Canvas 직교 투영 (수학은 d20Math.ts).
// three.js는 새 의존성 + 게임엔진급이라 도입하지 않았다 (AGENTS.md — 무거운 이펙트만
// 예외적으로 Canvas). 저해상도 캔버스를 정수배 확대해 픽셀 톤을 유지한다.
//
// "굴림" 모델 (구글 d20 참고): 던져진 임펄스로 빠르게 텀블 → 마찰 감속 →
// 거의 멈추면 정면에 가장 가까운 면을 easeOutBack으로 정확히 스냅 안착
// (최근접 면이라 보정각 ≤ ~37°, 역재생 느낌 없음). 면에는 숫자가 없고
// 결과 숫자는 정지 후 DiceRollFx가 정면에 띄운다 (애니메이션·표기 분리).

const SIZE = 96
const SCALE = 20
const SNAP_MS = 300

// 텀블 축 2개 — 사이를 세차 운동으로 오가며 "구르는" 축 변화를 만든다 (결정적 고정값)
const TUMBLE_A = normalizeV([0.8, 0.55, 0.25])
const TUMBLE_B = normalizeV([0.15, 0.9, -0.45])

/** 살짝 넘었다 돌아오는 안착 이징 */
function easeOutBack(p: number): number {
  const c1 = 1.70158
  const c3 = c1 + 1
  return 1 + c3 * (p - 1) ** 3 + c1 * (p - 1) ** 2
}

/** 굴리는 쪽별 주사위 팔레트 — 플레이어=랜턴 앰버 / 몬스터=보라 (몬스터 체력바와 동일 계열) */
const DIE_PALETTES = {
  player: { edge: 'oklch(0.82 0.13 85)', inner: 'oklch(0.82 0.13 85 / 0.85)', face: 'oklch(0.82 0.13 85)' },
  monster: { edge: 'oklch(0.66 0.13 300)', inner: 'oklch(0.66 0.13 300 / 0.85)', face: 'oklch(0.66 0.13 300)' },
} as const

interface D20CanvasProps {
  /** true면 회전, false면 자연 감속 정지 */
  spinning: boolean
  /** 스냅 안착이 실제로 끝난 순간 1회 호출 — 결과 표기는 이 신호 이후에만 (ART.md 순서) */
  onSettled?: () => void
  /** 굴리는 쪽 — 주사위 색 (기본 플레이어) */
  tone?: 'player' | 'monster'
}

export default function D20Canvas({ spinning, onSettled, tone = 'player' }: D20CanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const spinningRef = useRef(spinning)
  const onSettledRef = useRef(onSettled)

  useEffect(() => {
    spinningRef.current = spinning
  }, [spinning])
  useEffect(() => {
    onSettledRef.current = onSettled
  }, [onSettled])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    let rotation = mulM(rotAxis([1, 0, 0], 0.6), rotAxis([0, 1, 0], 0.2))
    let tumblePhase = 0
    let speed = 1 // 던져진 직후 = 최고 속도, 이후 마찰로만 감속 (등속 회전 금지)
    let snap: { axis: V3; theta: number; base: M3; startedAt: number } | null = null
    let stopped = false
    let settledNotified = false
    let last = performance.now()
    let raf = 0

    const draw = (now: number) => {
      const dt = Math.min((now - last) / 16.67, 3) // 프레임 시간 정규화
      last = now

      if (snap === null) {
        // 마찰 감속 — 굴리는 동안에도 서서히, 판정 확정 후엔 급히 느려진다
        speed *= (spinningRef.current ? 0.988 : 0.87) ** dt
        // 텀블 — 두 축 사이를 세차 운동으로 오가며 구른다 (축이 계속 변해야 "굴림")
        tumblePhase += 0.045 * dt
        const blend = Math.sin(tumblePhase)
        const axis = normalizeV([
          TUMBLE_A[0] + TUMBLE_B[0] * blend,
          TUMBLE_A[1] + TUMBLE_B[1] * blend,
          TUMBLE_A[2] + TUMBLE_B[2] * blend,
        ])
        rotation = mulM(rotAxis(axis, 0.38 * speed * dt), rotation)

        // 거의 멈추면 정면에 가장 가까운 면으로 스냅 시작
        if (!spinningRef.current && speed < 0.06) {
          let frontNormal = applyM(rotation, FACE_NORMALS[0])
          for (const normal of FACE_NORMALS) {
            const world = applyM(rotation, normal)
            if (world[2] < frontNormal[2]) frontNormal = world
          }
          const { axis: snapAxis, theta } = alignToCamera(frontNormal)
          snap = { axis: snapAxis, theta, base: rotation, startedAt: now }
        }
      } else {
        const progress = Math.min(1, (now - snap.startedAt) / SNAP_MS)
        rotation = mulM(rotAxis(snap.axis, snap.theta * easeOutBack(progress)), snap.base)
        stopped = progress >= 1
        if (stopped && !settledNotified) {
          settledNotified = true
          onSettledRef.current?.()
        }
      }

      const rotated = VERTICES.map((v) => applyM(rotation, v))
      const px = (v: V3) => SIZE / 2 + v[0] * SCALE
      const py = (v: V3) => SIZE / 2 + v[1] * SCALE

      ctx.clearRect(0, 0, SIZE, SIZE)

      // 1) 몸통 — 투영 정점의 볼록 껍질을 통째로 채우고 외곽선을 한 번에 긋는다
      //    (edge-on 면의 획 조각이 실루엣 밖으로 삐져나와 보이던 문제 제거)
      const hull = convexHull(rotated.map((v) => [px(v), py(v)] as const))
      ctx.beginPath()
      hull.forEach(([hx, hy], i) => (i === 0 ? ctx.moveTo(hx, hy) : ctx.lineTo(hx, hy)))
      ctx.closePath()
      ctx.fillStyle = 'oklch(0.19 0.02 120)'
      ctx.fill()
      ctx.strokeStyle = DIE_PALETTES[tone].edge
      ctx.lineWidth = 1.6
      ctx.stroke()

      // 2) 정면을 충분히 향한 면만 내부 선 (sliver 획 금지). 정지하면 정면 면을
      //    랜턴색으로 채워 "결과 자리"를 밝힌다 — 숫자는 DiceRollFx가 위에 띄운다
      let frontIndex = 0
      let frontFacing = -Infinity
      FACE_NORMALS.forEach((normal, i) => {
        const facing = -applyM(rotation, normal)[2]
        if (facing > frontFacing) {
          frontFacing = facing
          frontIndex = i
        }
      })
      FACES.forEach((face, faceIndex) => {
        const facing = -applyM(rotation, FACE_NORMALS[faceIndex])[2]
        if (facing < 0.3) return
        const [a, b, c] = face.map((i) => rotated[i])
        ctx.beginPath()
        ctx.moveTo(px(a), py(a))
        ctx.lineTo(px(b), py(b))
        ctx.lineTo(px(c), py(c))
        ctx.closePath()
        if (stopped && faceIndex === frontIndex) {
          ctx.fillStyle = DIE_PALETTES[tone].face
          ctx.fill()
        }
        ctx.globalAlpha = Math.min(1, (facing - 0.3) / 0.5)
        ctx.strokeStyle = DIE_PALETTES[tone].inner
        ctx.lineWidth = 1
        ctx.stroke()
        ctx.globalAlpha = 1
      })
      raf = requestAnimationFrame(draw)
    }
    draw(last) // 첫 프레임은 동기로 — rAF 대기 없이 즉시 표시
    return () => cancelAnimationFrame(raf)
  }, [tone])

  return <canvas ref={canvasRef} width={SIZE} height={SIZE} className="fx-d20-canvas" aria-hidden />
}
