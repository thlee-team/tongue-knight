// 층 맵 생성 (RULES.md 8절 + decisions/0007 격자 제약)
// - 각 방이 인접 방 목록을 갖는 그래프, 양방향 이동
// - Branch 1~3개, 사이클 허용
// - 1·2층: 노드 10~15칸, End Node 도달까지 최소 5칸 경유
// - 3층: 시작 → 보스 2칸
// - **격자 제약 (decisions/0007, ali 기획 결정)**: 노드는 격자 칸에 놓이고 간선은
//   상하좌우로 붙은 칸 사이에만 존재한다 → 한 노드의 이웃(진행 방향)이 방향당 최대
//   1개로 구조 보장. 시작은 아래 간선 금지(상/좌/우), 끝은 위 간선 금지(하/좌/우)
//
// 생성 방식: 격자 위 **자기회피 워크**(위/좌/우 이동 — 아래로는 꺾지 않아 전진감 유지)로
// 메인 경로를 깔고, 브랜치도 배치된 앵커에서 같은 워크로 자란다 — 경로가 좌우로 꺾이고
// 감기는 2D 미로 형태가 나온다. 사이클 간선은 격자상 인접한 미연결 쌍에서만 추가한다.

import type { FloorMap, GridPosition, MapNode } from './types'
import { randomInt, type Rng } from './rng'

/** 시작→끝 사이 최소 경유 칸 수 (시작·끝 제외) */
const MIN_INTERMEDIATE_NODES = 5

/**
 * 격자 창 상한 — 오토맵이 최소 해상도(1280×720) 패널에서도 스크롤 없이 들어가는 범위.
 * 실측: 창 없이 생성하면 최대 13열이 나와 fit 셀 하한을 뚫는다 (UI 폴리싱 결정)
 */
const GRID_COL_MAX = 3 // |col| ≤ 3 → 최대 7열
const GRID_ROW_MAX = 11 // 최대 12행 (수직 직선 폴백의 최장 mainLength와 일치)

/** 워크 이동 후보 — 아래(0,-1)는 없다: 복도가 아래로 되꺾이면 전진 방향감이 무너진다 */
const WALK_STEPS: readonly GridPosition[] = [
  { col: 0, row: 1 }, // 위
  { col: -1, row: 0 }, // 왼쪽
  { col: 1, row: 0 }, // 오른쪽
]

export interface FloorMapMeta {
  branchCount: number
  /** 사이클을 만드는 추가 간선 수 */
  cycleEdgeCount: number
  /** 시작→끝 최단 경유 칸 수 (시작·끝 제외) */
  intermediateNodeCount: number
}

export function generateFloorMap(rng: Rng, floor: 1 | 2 | 3): { map: FloorMap; meta: FloorMapMeta } {
  if (floor === 3) return generateBossFloor()

  const nodeCount = randomInt(rng, 10, 15)
  // 메인이 노드를 독식하면 곁가지가 낱개로만 남는다 — 브랜치 몫을 최소 3칸 남긴다
  const mainLength = randomInt(rng, MIN_INTERMEDIATE_NODES + 2, nodeCount - 3)

  const nodes: MapNode[] = []
  const occupied = new Map<string, MapNode>()
  const key = (col: number, row: number) => `${col},${row}`
  const place = (grid: GridPosition): MapNode => {
    const node: MapNode = { id: `f${floor}-n${nodes.length}`, adjacent: [], grid, content: { type: 'none' }, treasure: [] }
    nodes.push(node)
    occupied.set(key(grid.col, grid.row), node)
    return node
  }
  const freeSteps = (from: GridPosition): GridPosition[] =>
    WALK_STEPS.map((s) => ({ col: from.col + s.col, row: from.row + s.row })).filter(
      (cell) =>
        cell.row >= 0 &&
        cell.row <= GRID_ROW_MAX &&
        Math.abs(cell.col) <= GRID_COL_MAX &&
        !occupied.has(key(cell.col, cell.row)),
    )

  // 메인 경로: (0,0)에서 자기회피 워크. 막다른 곳에 몰리면(희소 격자라 드묾) 전체 재시도,
  // 최후엔 수직 직선 폴백 — 어느 쪽이든 시드 결정적이다
  let walkDone = false
  for (let attempt = 0; attempt < 12 && !walkDone; attempt++) {
    nodes.length = 0
    occupied.clear()
    let cursor = place({ col: 0, row: 0 })
    walkDone = true
    for (let i = 1; i < mainLength; i++) {
      const steps = freeSteps(cursor.grid)
      if (steps.length === 0) {
        walkDone = false
        break
      }
      const next = place(steps[randomInt(rng, 0, steps.length - 1)])
      connect(cursor, next)
      cursor = next
    }
  }
  if (!walkDone) {
    nodes.length = 0
    occupied.clear()
    for (let row = 0; row < mainLength; row++) {
      const node = place({ col: 0, row })
      if (row > 0) connect(nodes[row - 1], node)
    }
  }
  const start = nodes[0]
  const end = nodes[mainLength - 1]
  start.content = { type: 'start' }
  end.content = { type: 'end' }

  // 브랜치: 남은 노드를 1~3개 워크로 — 앵커(끝 제외, 브랜치 포함)에서 자라며 좌우로 꺾인다
  const extraCount = nodeCount - mainLength
  const branchCount = Math.min(randomInt(rng, 1, 3), extraCount)
  const branchSizes = splitIntoChunks(rng, extraCount, branchCount)
  for (const size of branchSizes) {
    let remaining = size
    let cursor: MapNode | null = null
    let guard = 0
    while (remaining > 0) {
      if (guard++ > 200) throw new Error(`브랜치 배치 실패 (floor=${floor})`) // 희소 격자에선 도달 불가
      if (cursor === null) {
        // 빈 이웃 칸이 있는 앵커에서 시작 (끝 노드 제외 — 끝의 위 간선 금지와 무관하게 보수적으로)
        const anchors = nodes.filter((n) => n !== end && freeSteps(n.grid).length > 0)
        cursor = anchors[randomInt(rng, 0, anchors.length - 1)]
      }
      const steps = freeSteps(cursor.grid)
      if (steps.length === 0) {
        cursor = null // 막혔으면 다른 앵커에서 이어서 자란다 (같은 브랜치 몫)
        continue
      }
      const next = place(steps[randomInt(rng, 0, steps.length - 1)])
      connect(cursor, next)
      cursor = next
      remaining--
    }
  }

  // 사이클 간선: 격자상 상하좌우로 붙은 미연결 쌍에서만 추가 (decisions/0007 —
  // 인접 칸은 방향당 유일하므로 방향 중복이 생길 수 없다). 끝 노드의 위 간선은 금지.
  // 워크가 감긴 경로에선 사이클이 지름길이 될 수 있어 최단 경유 제약을 검증 후 되돌린다
  let cycleEdgeCount = 0
  const attempts = randomInt(rng, 0, 2)
  for (let i = 0; i < attempts; i++) {
    const pairs = adjacentUnconnectedPairs(nodes, occupied, key).filter(
      ([a, b]) => !(a === end && b.grid.row > a.grid.row) && !(b === end && a.grid.row > b.grid.row),
    )
    if (pairs.length === 0) break
    const [a, b] = pairs[randomInt(rng, 0, pairs.length - 1)]
    connect(a, b)
    if (shortestPathLength(nodes, start.id, end.id) < MIN_INTERMEDIATE_NODES + 1) {
      disconnect(a, b)
    } else {
      cycleEdgeCount++
    }
  }

  return {
    map: { floor, nodes, startNodeId: start.id, endNodeId: end.id },
    meta: {
      branchCount,
      cycleEdgeCount,
      intermediateNodeCount: shortestPathLength(nodes, start.id, end.id) - 1,
    },
  }
}

function generateBossFloor(): { map: FloorMap; meta: FloorMapMeta } {
  const start: MapNode = { id: 'f3-n0', adjacent: ['f3-n1'], grid: { col: 0, row: 0 }, content: { type: 'start' }, treasure: [] }
  const end: MapNode = { id: 'f3-n1', adjacent: ['f3-n0'], grid: { col: 0, row: 1 }, content: { type: 'end' }, treasure: [] }
  return {
    map: { floor: 3, nodes: [start, end], startNodeId: start.id, endNodeId: end.id },
    meta: { branchCount: 0, cycleEdgeCount: 0, intermediateNodeCount: 0 },
  }
}

/** 격자에서 상하좌우로 붙어 있으면서 아직 간선이 없는 노드 쌍 (사이클 간선 후보) */
function adjacentUnconnectedPairs(
  nodes: MapNode[],
  occupied: Map<string, MapNode>,
  key: (col: number, row: number) => string,
): [MapNode, MapNode][] {
  const pairs: [MapNode, MapNode][] = []
  for (const node of nodes) {
    // 오른쪽·위쪽만 보면 쌍이 한 번씩만 잡힌다
    for (const [dc, dr] of [[1, 0], [0, 1]] as const) {
      const neighbor = occupied.get(key(node.grid.col + dc, node.grid.row + dr))
      if (neighbor && !node.adjacent.includes(neighbor.id)) pairs.push([node, neighbor])
    }
  }
  return pairs
}

/** total개를 chunkCount개 덩어리로 랜덤 분배 (각 덩어리 최소 1) */
function splitIntoChunks(rng: Rng, total: number, chunkCount: number): number[] {
  const sizes = Array<number>(chunkCount).fill(1)
  for (let i = 0; i < total - chunkCount; i++) sizes[randomInt(rng, 0, chunkCount - 1)]++
  return sizes
}

function connect(a: MapNode, b: MapNode): void {
  a.adjacent.push(b.id)
  b.adjacent.push(a.id)
}

function disconnect(a: MapNode, b: MapNode): void {
  a.adjacent.splice(a.adjacent.indexOf(b.id), 1)
  b.adjacent.splice(b.adjacent.indexOf(a.id), 1)
}

/** BFS 최단 거리 (간선 수). 도달 불가면 -1 */
export function shortestPathLength(nodes: MapNode[], fromId: string, toId: string): number {
  const byId = new Map(nodes.map((n) => [n.id, n]))
  const distance = new Map<string, number>([[fromId, 0]])
  const queue = [fromId]
  while (queue.length > 0) {
    const id = queue.shift()!
    if (id === toId) return distance.get(id)!
    for (const next of byId.get(id)!.adjacent) {
      if (!distance.has(next)) {
        distance.set(next, distance.get(id)! + 1)
        queue.push(next)
      }
    }
  }
  return -1
}
