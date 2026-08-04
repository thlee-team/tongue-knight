import { describe, expect, it } from 'vitest'
import { generateFloorMap, shortestPathLength } from './mapGenerator'
import { createSeededRng } from './rng'
import type { MapNode } from './types'

const SEEDS = Array.from({ length: 100 }, (_, i) => i)

function assertBidirectional(nodes: MapNode[], ctx: string) {
  const byId = new Map(nodes.map((n) => [n.id, n]))
  for (const node of nodes) {
    expect(node.adjacent, `${ctx} node=${node.id}`).not.toContain(node.id) // 자기 자신 금지
    expect(new Set(node.adjacent).size, `${ctx} node=${node.id}`).toBe(node.adjacent.length) // 중복 간선 금지
    for (const adjacentId of node.adjacent) {
      expect(byId.get(adjacentId)!.adjacent, `${ctx} node=${node.id}`).toContain(node.id) // 양방향
    }
  }
}

describe('generateFloorMap — 스펙 게이트 (시드 fan-out, RULES.md 8절)', () => {
  it('시드 100개 × 1·2층: 방 연결 구조·층 구성 규칙을 모두 만족한다', () => {
    for (const seed of SEEDS) {
      const rng = createSeededRng(seed)
      for (const floor of [1, 2] as const) {
        const { map, meta } = generateFloorMap(rng, floor)
        const ctx = `seed=${seed} floor=${floor}`

        // 8절 층 구성: 노드 10~15칸
        expect(map.nodes.length, ctx).toBeGreaterThanOrEqual(10)
        expect(map.nodes.length, ctx).toBeLessThanOrEqual(15)

        // 8절 방 연결: 그래프 무결성 (양방향·자기참조/중복 없음)
        assertBidirectional(map.nodes, ctx)

        // 전체 연결 (시작에서 모든 노드 도달 가능)
        for (const node of map.nodes) {
          expect(shortestPathLength(map.nodes, map.startNodeId, node.id), `${ctx} node=${node.id}`,
          ).toBeGreaterThanOrEqual(0)
        }

        // 8절: End Node 도달까지 최소 5칸 경유
        const pathLength = shortestPathLength(map.nodes, map.startNodeId, map.endNodeId)
        expect(pathLength, ctx).toBeGreaterThanOrEqual(6) // 간선 6개 = 경유 칸 5개
        expect(meta.intermediateNodeCount, ctx).toBe(pathLength - 1)

        // 8절: Branch 1~3개
        expect(meta.branchCount, ctx).toBeGreaterThanOrEqual(1)
        expect(meta.branchCount, ctx).toBeLessThanOrEqual(3)

        // 시작/끝 콘텐츠 지정
        expect(map.nodes.find((n) => n.id === map.startNodeId)!.content.type, ctx).toBe('start')
        expect(map.nodes.find((n) => n.id === map.endNodeId)!.content.type, ctx).toBe('end')

        // decisions/0007 격자 제약: 좌표 유일 + 간선은 격자 인접 칸 사이에만
        // (인접 칸은 축당 유일하므로 이웃이 축당 최대 1개임이 자동 보장된다)
        const byId = new Map(map.nodes.map((n) => [n.id, n]))
        const cells = map.nodes.map((n) => `${n.grid.col},${n.grid.row}`)
        expect(new Set(cells).size, ctx).toBe(map.nodes.length)
        for (const node of map.nodes) {
          const offsets = node.adjacent.map((id) => {
            const adj = byId.get(id)!
            return `${adj.grid.col - node.grid.col},${adj.grid.row - node.grid.row}`
          })
          for (const offset of offsets) {
            expect(['0,1', '0,-1', '1,0', '-1,0'], `${ctx} node=${node.id}`).toContain(offset)
          }
          expect(new Set(offsets).size, `${ctx} node=${node.id} 축당 이웃 1개`).toBe(offsets.length)
        }
        // 시작은 아래(0,-1) 이웃 금지, 끝은 위(0,1) 이웃 금지 — 시작 상/좌/우, 끝 하/좌/우
        const startOffsets = byId.get(map.startNodeId)!.adjacent.map((id) => {
          const adj = byId.get(id)!
          const s = byId.get(map.startNodeId)!
          return `${adj.grid.col - s.grid.col},${adj.grid.row - s.grid.row}`
        })
        expect(startOffsets, ctx).not.toContain('0,-1')
        const endOffsets = byId.get(map.endNodeId)!.adjacent.map((id) => {
          const adj = byId.get(id)!
          const e = byId.get(map.endNodeId)!
          return `${adj.grid.col - e.grid.col},${adj.grid.row - e.grid.row}`
        })
        expect(endOffsets, ctx).not.toContain('0,1')
      }
    }
  })

  it('사이클이 생성되는 시드가 존재한다 (8절 — 사이클 허용 확인)', () => {
    const cycleSeedExists = SEEDS.some((seed) => {
      const { map, meta } = generateFloorMap(createSeededRng(seed), 1)
      // 간선 수 = 노드-1 이면 트리(사이클 없음), 초과하면 사이클 존재
      const edgeCount = map.nodes.reduce((sum, n) => sum + n.adjacent.length, 0) / 2
      return meta.cycleEdgeCount > 0 && edgeCount > map.nodes.length - 1
    })
    expect(cycleSeedExists).toBe(true)
  })
})

describe('generateFloorMap — 3층 (RULES.md 8절)', () => {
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
