// d20 기하 게이트 테스트 — 렌더러(D20Canvas)가 의존하는 정이십면체 불변식 검증

import { describe, expect, it } from 'vitest'
import { createSeededRng } from '@/core/rng'
import {
  FACE_NORMALS,
  FACES,
  TARGET,
  VERTICES,
  alignToCamera,
  applyM,
  convexHull,
  mulM,
  rotAxis,
  type M3,
} from './d20Math'

/** 시드 기반 임의 회전 행렬 — 3축 무작위 각도 합성 */
function randomRotation(seed: number): M3 {
  const rng = createSeededRng(seed)
  const angle = () => rng() * Math.PI * 2
  return mulM(
    rotAxis([0, 0, 1], angle()),
    mulM(rotAxis([0, 1, 0], angle()), rotAxis([1, 0, 0], angle())),
  )
}

describe('d20Math — 정이십면체 불변식', () => {
  it('정점 12개·면 20개·법선 20개', () => {
    expect(VERTICES).toHaveLength(12)
    expect(FACES).toHaveLength(20)
    expect(FACE_NORMALS).toHaveLength(20)
  })

  it('법선은 단위 길이·바깥 방향(면 중심과 같은 방향)이다', () => {
    FACES.forEach(([i, j, k], faceIndex) => {
      const normal = FACE_NORMALS[faceIndex]
      expect(Math.hypot(...normal)).toBeCloseTo(1, 6)
      const cx = (VERTICES[i][0] + VERTICES[j][0] + VERTICES[k][0]) / 3
      const cy = (VERTICES[i][1] + VERTICES[j][1] + VERTICES[k][1]) / 3
      const cz = (VERTICES[i][2] + VERTICES[j][2] + VERTICES[k][2]) / 3
      expect(normal[0] * cx + normal[1] * cy + normal[2] * cz).toBeGreaterThan(0)
    })
  })

  it('임의 회전에서도 길이가 보존된다 (회전 행렬 직교성, 시드 fan-out)', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const rotation = randomRotation(seed * 11)
      for (const vertex of VERTICES) {
        const rotated = applyM(rotation, vertex)
        expect(Math.hypot(...rotated), `seed=${seed}`).toBeCloseTo(Math.hypot(...vertex), 6)
      }
    }
  })

  it('최근접 면 스냅: 임의 회전에서 정면에 가장 가까운 면의 보정각은 작고, 스냅 후 정확히 정면이다', () => {
    for (let seed = 1; seed <= 60; seed++) {
      const rotation = randomRotation(seed * 5)
      let frontNormal = applyM(rotation, FACE_NORMALS[0])
      for (const normal of FACE_NORMALS) {
        const world = applyM(rotation, normal)
        if (world[2] < frontNormal[2]) frontNormal = world
      }
      const { axis, theta } = alignToCamera(frontNormal)
      // 최근접 면이므로 보정각은 법선 20방향의 커버리지 한계(~37.4°) 이내 — 역재생 느낌 방지 근거
      expect(theta, `seed=${seed}`).toBeLessThanOrEqual(0.66)
      const snapped = applyM(rotAxis(axis, theta), frontNormal)
      const dot = snapped[0] * TARGET[0] + snapped[1] * TARGET[1] + snapped[2] * TARGET[2]
      expect(dot, `seed=${seed}`).toBeGreaterThan(0.9999)
    }
  })

  it('임의 회전의 투영 볼록 껍질은 모든 투영 정점을 포함한다 (실루엣 무결성)', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const rotation = randomRotation(seed * 17)
      const points = VERTICES.map((v) => {
        const [x, y] = applyM(rotation, v)
        return [x, y] as const
      })
      const hull = convexHull(points)
      expect(hull.length, `seed=${seed}`).toBeGreaterThanOrEqual(3)
      // 껍질 밖 정점이 없어야 한다 — 모든 점이 껍질 다각형 내부/경계 (CCW 감김 기준)
      for (const [px, py] of points) {
        for (let h = 0; h < hull.length; h++) {
          const [ax, ay] = hull[h]
          const [bx, by] = hull[(h + 1) % hull.length]
          const cross = (bx - ax) * (py - ay) - (by - ay) * (px - ax)
          expect(cross, `seed=${seed}`).toBeGreaterThanOrEqual(-1e-9)
        }
      }
    }
  })
})
