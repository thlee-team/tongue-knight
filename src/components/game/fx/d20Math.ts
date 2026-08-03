// d20(정이십면체) 기하·회전 수학 — React 무관 순수 모듈 (D20Canvas가 소비).
// 컴포넌트 파일과 분리해 게이트 테스트 대상이자 react-refresh 경고를 피한다.

const PHI = (1 + Math.sqrt(5)) / 2

export type V3 = readonly [number, number, number]
export type M3 = readonly [V3, V3, V3]

// 정이십면체 12개 정점 — (0,±1,±φ) 순환 배치
export const VERTICES: V3[] = []
for (const s1 of [-1, 1]) {
  for (const s2 of [-1, 1]) {
    VERTICES.push([0, s1, s2 * PHI], [s1, s2 * PHI, 0], [s1 * PHI, 0, s2])
  }
}

const near = (d2: number) => Math.abs(d2 - 4) < 1e-6
const dist2 = (a: number, b: number) => {
  const [ax, ay, az] = VERTICES[a]
  const [bx, by, bz] = VERTICES[b]
  return (ax - bx) ** 2 + (ay - by) ** 2 + (az - bz) ** 2
}

// 면 20개 — 세 정점이 모두 변 길이(2)로 이어진 삼각형
export const FACES: [number, number, number][] = []
for (let i = 0; i < 12; i++) {
  for (let j = i + 1; j < 12; j++) {
    if (!near(dist2(i, j))) continue
    for (let k = j + 1; k < 12; k++) {
      if (near(dist2(i, k)) && near(dist2(j, k))) FACES.push([i, j, k])
    }
  }
}

// 면별 로컬 바깥 법선 — 볼록체라 중심 방향 내적으로 바깥쪽 판별
export const FACE_NORMALS: V3[] = FACES.map(([i, j, k]) => {
  const [a, b, c] = [VERTICES[i], VERTICES[j], VERTICES[k]]
  let nx = (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1])
  let ny = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2])
  let nz = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
  const cx = (a[0] + b[0] + c[0]) / 3
  const cy = (a[1] + b[1] + c[1]) / 3
  const cz = (a[2] + b[2] + c[2]) / 3
  if (nx * cx + ny * cy + nz * cz < 0) {
    nx = -nx
    ny = -ny
    nz = -nz
  }
  const len = Math.hypot(nx, ny, nz)
  return [nx / len, ny / len, nz / len]
})

export function mulM(a: M3, b: M3): M3 {
  return [0, 1, 2].map((r) =>
    [0, 1, 2].map((c) => a[r][0] * b[0][c] + a[r][1] * b[1][c] + a[r][2] * b[2][c]),
  ) as unknown as M3
}

export function applyM(m: M3, v: V3): V3 {
  return [
    m[0][0] * v[0] + m[0][1] * v[1] + m[0][2] * v[2],
    m[1][0] * v[0] + m[1][1] * v[1] + m[1][2] * v[2],
    m[2][0] * v[0] + m[2][1] * v[1] + m[2][2] * v[2],
  ]
}

/** 축·각 회전 행렬 (Rodrigues) — axis는 단위 벡터 */
export function rotAxis([x, y, z]: V3, angle: number): M3 {
  const c = Math.cos(angle)
  const s = Math.sin(angle)
  const t = 1 - c
  return [
    [t * x * x + c, t * x * y - s * z, t * x * z + s * y],
    [t * x * y + s * z, t * y * y + c, t * y * z - s * x],
    [t * x * z - s * y, t * y * z + s * x, t * z * z + c],
  ]
}

export const TARGET: V3 = [0, 0, -1] // 카메라 방향 (nz<0 면이 화면을 향한다)

export function normalizeV([x, y, z]: V3): V3 {
  const len = Math.hypot(x, y, z)
  return [x / len, y / len, z / len]
}

/**
 * 월드 법선을 카메라(TARGET)로 돌리는 축·각 — 굴림 종료 시 "가장 가까운 면"을
 * 정확히 정면으로 스냅시키는 데 쓴다 (최근접 면이라 보정각이 작아 자연스럽다)
 */
export function alignToCamera(normal: V3): { axis: V3; theta: number } {
  const dot = Math.max(
    -1,
    Math.min(1, normal[0] * TARGET[0] + normal[1] * TARGET[1] + normal[2] * TARGET[2]),
  )
  let axis: V3 = [
    normal[1] * TARGET[2] - normal[2] * TARGET[1],
    normal[2] * TARGET[0] - normal[0] * TARGET[2],
    normal[0] * TARGET[1] - normal[1] * TARGET[0],
  ]
  const axisLen = Math.hypot(axis[0], axis[1], axis[2])
  // 이미 정렬(축 소실)이면 임의 수직축
  axis = axisLen < 1e-6 ? [0, 1, 0] : [axis[0] / axisLen, axis[1] / axisLen, axis[2] / axisLen]
  return { axis, theta: Math.acos(dot) }
}

/** 2D 볼록 껍질 (모노톤 체인) — 투영된 몸통 실루엣 계산용 */
export function convexHull(points: (readonly [number, number])[]): (readonly [number, number])[] {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1])
  const cross = (
    o: readonly [number, number],
    a: readonly [number, number],
    b: readonly [number, number],
  ) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
  const build = (input: (readonly [number, number])[]) => {
    const chain: (readonly [number, number])[] = []
    for (const p of input) {
      while (chain.length >= 2 && cross(chain[chain.length - 2], chain[chain.length - 1], p) <= 0) {
        chain.pop()
      }
      chain.push(p)
    }
    chain.pop()
    return chain
  }
  return [...build(sorted), ...build([...sorted].reverse())]
}
