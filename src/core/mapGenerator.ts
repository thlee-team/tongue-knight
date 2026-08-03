// 층 맵 생성 (RULES.md 8절)
// - 각 방이 인접 방 목록을 갖는 그래프, 양방향 이동
// - Branch 1~3개, 사이클 허용
// - 1·2층: 노드 10~15칸, End Node 도달까지 최소 5칸 경유
// - 3층: 시작 → 보스 2칸
//
// 생성 방식: 메인 경로(체인)를 먼저 깔고, 남은 노드를 브랜치로 붙인 뒤,
// 최단 경유 제약을 깨지 않는 선에서 사이클 간선을 추가한다.

import type { FloorMap, MapNode } from './types'
import { randomInt, type Rng } from './rng'

/** 시작→끝 사이 최소 경유 칸 수 (시작·끝 제외) */
const MIN_INTERMEDIATE_NODES = 5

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
  const nodes: MapNode[] = Array.from({ length: nodeCount }, (_, i) => ({
    id: `f${floor}-n${i}`,
    adjacent: [],
    content: { type: 'none' },
    treasure: [],
  }))

  // 메인 경로: 시작 + 경유(최소 5) + 끝. 브랜치 몫으로 최소 1칸은 남긴다.
  const mainLength = randomInt(rng, MIN_INTERMEDIATE_NODES + 2, nodeCount - 1)
  for (let i = 0; i < mainLength - 1; i++) connect(nodes[i], nodes[i + 1])
  const start = nodes[0]
  const end = nodes[mainLength - 1]
  start.content = { type: 'start' }
  end.content = { type: 'end' }

  // 브랜치: 남은 노드를 1~3개 체인으로 나눠 메인 경로(끝 제외)에 붙인다
  const extras = nodes.slice(mainLength)
  const branchCount = Math.min(randomInt(rng, 1, 3), extras.length)
  const branchSizes = splitIntoChunks(rng, extras.length, branchCount)
  let cursor = 0
  for (const size of branchSizes) {
    let anchor = nodes[randomInt(rng, 0, mainLength - 2)]
    for (let i = 0; i < size; i++) {
      const branchNode = extras[cursor++]
      connect(anchor, branchNode)
      anchor = branchNode
    }
  }

  // 사이클 간선: 0~2개 시도. 최단 경유 제약이 깨지면 되돌린다.
  let cycleEdgeCount = 0
  const attempts = randomInt(rng, 0, 2)
  for (let i = 0; i < attempts; i++) {
    const a = nodes[randomInt(rng, 0, nodeCount - 1)]
    const b = nodes[randomInt(rng, 0, nodeCount - 1)]
    if (a === b || a.adjacent.includes(b.id)) continue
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
  const start: MapNode = { id: 'f3-n0', adjacent: ['f3-n1'], content: { type: 'start' }, treasure: [] }
  const end: MapNode = { id: 'f3-n1', adjacent: ['f3-n0'], content: { type: 'end' }, treasure: [] }
  return {
    map: { floor: 3, nodes: [start, end], startNodeId: start.id, endNodeId: end.id },
    meta: { branchCount: 0, cycleEdgeCount: 0, intermediateNodeCount: 0 },
  }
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
