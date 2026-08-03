import { describe, expect, it } from 'vitest'
import { generateFloorMap, shortestPathLength } from './mapGenerator'
import { createSeededRng } from './rng'
import type { MapNode } from './types'

const SEEDS = Array.from({ length: 100 }, (_, i) => i)

function assertBidirectional(nodes: MapNode[]) {
  const byId = new Map(nodes.map((n) => [n.id, n]))
  for (const node of nodes) {
    expect(node.adjacent).not.toContain(node.id) // 자기 자신 금지
    expect(new Set(node.adjacent).size).toBe(node.adjacent.length) // 중복 간선 금지
    for (const adjacentId of node.adjacent) {
      expect(byId.get(adjacentId)!.adjacent).toContain(node.id) // 양방향
    }
  }
}

describe('generateFloorMap — 1·2층', () => {
  it('100개 시드에서 8절 규칙을 모두 만족한다', () => {
    for (const seed of SEEDS) {
      const rng = createSeededRng(seed)
      for (const floor of [1, 2] as const) {
        const { map, meta } = generateFloorMap(rng, floor)

        // 노드 10~15칸
        expect(map.nodes.length).toBeGreaterThanOrEqual(10)
        expect(map.nodes.length).toBeLessThanOrEqual(15)

        // 그래프 무결성 (양방향·자기참조/중복 없음)
        assertBidirectional(map.nodes)

        // 전체 연결 (시작에서 모든 노드 도달 가능)
        for (const node of map.nodes) {
          expect(shortestPathLength(map.nodes, map.startNodeId, node.id)).toBeGreaterThanOrEqual(0)
        }

        // 시작→끝 최소 5칸 경유
        const pathLength = shortestPathLength(map.nodes, map.startNodeId, map.endNodeId)
        expect(pathLength).toBeGreaterThanOrEqual(6) // 간선 6개 = 경유 칸 5개
        expect(meta.intermediateNodeCount).toBe(pathLength - 1)

        // Branch 1~3개
        expect(meta.branchCount).toBeGreaterThanOrEqual(1)
        expect(meta.branchCount).toBeLessThanOrEqual(3)

        // 시작/끝 콘텐츠 지정
        expect(map.nodes.find((n) => n.id === map.startNodeId)!.content.type).toBe('start')
        expect(map.nodes.find((n) => n.id === map.endNodeId)!.content.type).toBe('end')
      }
    }
  })

  it('사이클이 생성되는 시드가 존재한다 (사이클 허용 확인)', () => {
    const cycleSeedExists = SEEDS.some((seed) => {
      const { map, meta } = generateFloorMap(createSeededRng(seed), 1)
      // 간선 수 = 노드-1 이면 트리(사이클 없음), 초과하면 사이클 존재
      const edgeCount = map.nodes.reduce((sum, n) => sum + n.adjacent.length, 0) / 2
      return meta.cycleEdgeCount > 0 && edgeCount > map.nodes.length - 1
    })
    expect(cycleSeedExists).toBe(true)
  })
})

describe('generateFloorMap — 3층', () => {
  it('시작 → 보스(끝) 2칸으로 연결된다', () => {
    const { map } = generateFloorMap(createSeededRng(0), 3)
    expect(map.nodes).toHaveLength(2)
    expect(shortestPathLength(map.nodes, map.startNodeId, map.endNodeId)).toBe(1)
  })
})

describe('재현성', () => {
  it('같은 시드는 같은 맵을 만든다', () => {
    const a = generateFloorMap(createSeededRng(11), 1)
    const b = generateFloorMap(createSeededRng(11), 1)
    expect(a).toEqual(b)
  })
})
