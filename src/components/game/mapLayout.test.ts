// 오토맵 배치·전장의 안개 게이트 테스트 — decisions/0004 스펙 게이트 방식.
// 대상 스펙: RULES.md 8절(그래프 구조) 위에서의 UI 배치 규칙 + ART.md 오토맵
// (마커는 발견 후 표시, 미탐색은 숨김 — 인접 미탐색만 ? 노출은 게임 화면 작업에서 확정).

import { describe, expect, it } from 'vitest'
import { generateFloorMap } from '@/core/mapGenerator'
import { createSeededRng } from '@/core/rng'
import type { FloorMap } from '@/core/types'
import { computeAutoMapVM } from './mapLayout'

const SEEDS = Array.from({ length: 200 }, (_, i) => i * 7 + 1)

describe('computeAutoMapVM — 배치 (시드 fan-out)', () => {
  it.each([1, 2] as const)('%d층: 시작은 최하단 행(row 0), 생성기 격자 좌표가 그대로 노출된다', (floor) => {
    // 최소 5칸 경유는 그래프(간선 수) 속성 — mapGenerator 게이트가 검증한다.
    // 워크 기반 생성에선 끝의 row가 낮을 수 있다 (경로가 좌우로 감김 — decisions/0007)
    for (const seed of SEEDS) {
      const { map } = generateFloorMap(createSeededRng(seed), floor)
      const allIds = map.nodes.map((n) => n.id)
      const vm = computeAutoMapVM(map, allIds, map.startNodeId, '테스트')
      const byId = new Map(vm.nodes.map((n) => [n.id, n]))
      expect(byId.get(map.startNodeId)!.row, `seed=${seed}`).toBe(0)
      // 정규화는 col 이동뿐 — 상대 격자 관계는 생성기 좌표와 동일해야 한다
      const minCol = Math.min(...map.nodes.map((n) => n.grid.col))
      for (const node of map.nodes) {
        expect(byId.get(node.id), `seed=${seed} node=${node.id}`).toMatchObject({
          col: node.grid.col - minCol,
          row: node.grid.row,
        })
      }
    }
  })

  it('전 노드가 서로 다른 (col,row)를 갖고 정수 격자 범위 안에 있다', () => {
    for (const seed of SEEDS) {
      const { map } = generateFloorMap(createSeededRng(seed), 1)
      const allIds = map.nodes.map((n) => n.id)
      const vm = computeAutoMapVM(map, allIds, map.startNodeId, '테스트')
      const positions = vm.nodes.map((n) => `${n.col},${n.row}`)
      expect(new Set(positions).size, `seed=${seed}`).toBe(vm.nodes.length)
      for (const node of vm.nodes) {
        // 그리드 오토맵 — col은 정수 칸에 스냅 (반 칸 오프셋 금지, 간선 직각 라우팅 전제)
        expect(Number.isInteger(node.col), `seed=${seed} node=${node.id}`).toBe(true)
        expect(node.col, `seed=${seed}`).toBeGreaterThanOrEqual(0)
        expect(node.col, `seed=${seed}`).toBeLessThanOrEqual(vm.cols - 1)
        expect(node.row, `seed=${seed}`).toBeGreaterThanOrEqual(0)
        expect(node.row, `seed=${seed}`).toBeLessThanOrEqual(vm.rows - 1)
      }
    }
  })

  it('갈림길 표시 — 생성기 격자 좌표를 그대로 쓰고 음수 col만 정규화한다 (decisions/0007)', () => {
    // 손으로 쓴 갈림길 픽스처: n1에서 3갈래 — n2(끝으로 가는 직진)·n3·n4(막다른 분기)
    const map: FloorMap = {
      floor: 1,
      startNodeId: 'n0',
      endNodeId: 'n5',
      nodes: [
        { id: 'n0', adjacent: ['n1'], grid: { col: 0, row: 0 }, content: { type: 'start' }, treasure: [] },
        { id: 'n1', adjacent: ['n0', 'n2', 'n3', 'n4'], grid: { col: 0, row: 1 }, content: { type: 'none' }, treasure: [] },
        { id: 'n2', adjacent: ['n1', 'n5'], grid: { col: 0, row: 2 }, content: { type: 'none' }, treasure: [] },
        { id: 'n3', adjacent: ['n1'], grid: { col: -1, row: 1 }, content: { type: 'none' }, treasure: [] },
        { id: 'n4', adjacent: ['n1'], grid: { col: 1, row: 1 }, content: { type: 'none' }, treasure: [] },
        { id: 'n5', adjacent: ['n2'], grid: { col: 0, row: 3 }, content: { type: 'end' }, treasure: [] },
      ],
    }
    const vm = computeAutoMapVM(map, map.nodes.map((n) => n.id), 'n1', '테스트')
    const byId = new Map(vm.nodes.map((n) => [n.id, n]))
    const n1 = byId.get('n1')!
    expect(byId.get('n0')).toMatchObject({ col: n1.col, row: n1.row - 1 }) // 온 길 = 바로 아래
    expect(byId.get('n2')).toMatchObject({ col: n1.col, row: n1.row + 1 }) // 직진 = 바로 위
    expect(byId.get('n3')).toMatchObject({ col: n1.col - 1, row: n1.row }) // 분기 = 왼쪽
    expect(byId.get('n4')).toMatchObject({ col: n1.col + 1, row: n1.row }) // 분기 = 오른쪽
    expect(byId.get('n3')!.col, '음수 col 정규화').toBeGreaterThanOrEqual(0)
  })

  it('노드 위치는 안개 상태와 무관하게 고정된다 (부분 발견 vs 전체 발견)', () => {
    for (const seed of SEEDS) {
      const { map } = generateFloorMap(createSeededRng(seed), 1)
      const allIds = map.nodes.map((n) => n.id)
      const partial = computeAutoMapVM(map, [map.startNodeId], map.startNodeId, '테스트')
      const full = computeAutoMapVM(map, allIds, map.startNodeId, '테스트')
      const fullById = new Map(full.nodes.map((n) => [n.id, n]))
      for (const node of partial.nodes) {
        expect(fullById.get(node.id)!.col, `seed=${seed} node=${node.id}`).toBe(node.col)
        expect(fullById.get(node.id)!.row, `seed=${seed} node=${node.id}`).toBe(node.row)
      }
    }
  })

  it('격자 크기(cols·rows)도 안개 상태와 무관하게 전체 그래프 기준으로 고정된다', () => {
    // 보이는 노드만으로 cols를 계산하면 탐색 중 컨테이너 폭이 늘어나
    // mx-auto 정렬로 기존 노드가 옆으로 밀린다 (Codex 리뷰 P2)
    for (const seed of SEEDS) {
      const { map } = generateFloorMap(createSeededRng(seed), 1)
      const allIds = map.nodes.map((n) => n.id)
      const full = computeAutoMapVM(map, allIds, map.startNodeId, '테스트')
      // 시작만 발견 → 한 노드씩 발견을 넓혀도 격자 크기는 항상 전체 기준과 같아야 한다
      for (let count = 1; count <= allIds.length; count++) {
        const vm = computeAutoMapVM(map, allIds.slice(0, count), map.startNodeId, '테스트')
        expect(vm.cols, `seed=${seed} discovered=${count}`).toBe(full.cols)
        expect(vm.rows, `seed=${seed} discovered=${count}`).toBe(full.rows)
      }
    }
  })
})

describe('computeAutoMapVM — 전장의 안개 (시드 fan-out)', () => {
  it('시작만 발견한 상태: 시작 + 인접 frontier만 보이고 그 너머는 없다', () => {
    for (const seed of SEEDS) {
      const { map } = generateFloorMap(createSeededRng(seed), 1)
      const start = map.nodes.find((n) => n.id === map.startNodeId)!
      const vm = computeAutoMapVM(map, [start.id], start.id, '테스트')
      const expected = new Set([start.id, ...start.adjacent])
      expect(new Set(vm.nodes.map((n) => n.id)), `seed=${seed}`).toEqual(expected)
      const current = vm.nodes.find((n) => n.id === start.id)!
      expect(current.visibility, `seed=${seed}`).toBe('current')
      for (const node of vm.nodes.filter((n) => n.id !== start.id)) {
        expect(node.visibility, `seed=${seed}`).toBe('frontier')
        // frontier는 ?로만 보인다 — 마커(정보) 누출 금지
        expect(node.marker, `seed=${seed}`).toBeUndefined()
      }
      // 간선은 방문(시작)↔frontier만, 전부 dashed
      for (const edge of vm.edges) {
        expect([edge.fromId, edge.toId], `seed=${seed}`).toContain(start.id)
        expect(edge.style, `seed=${seed}`).toBe('dashed')
      }
    }
  })

  it('전체 발견 상태: 모든 노드·간선이 보이고 간선은 전부 solid', () => {
    for (const seed of SEEDS) {
      const { map } = generateFloorMap(createSeededRng(seed), 1)
      const allIds = map.nodes.map((n) => n.id)
      const vm = computeAutoMapVM(map, allIds, map.startNodeId, '테스트')
      expect(vm.nodes.length, `seed=${seed}`).toBe(map.nodes.length)
      const edgeCount = map.nodes.reduce((sum, n) => sum + n.adjacent.length, 0) / 2
      expect(vm.edges.length, `seed=${seed}`).toBe(edgeCount)
      for (const edge of vm.edges) expect(edge.style, `seed=${seed}`).toBe('solid')
    }
  })

  it('frontier 노드끼리를 잇는 간선은 그리지 않는다 (미지 영역 정보 차단)', () => {
    for (const seed of SEEDS) {
      const { map } = generateFloorMap(createSeededRng(seed), 1)
      const discovered = [map.startNodeId]
      const vm = computeAutoMapVM(map, discovered, map.startNodeId, '테스트')
      const discoveredSet = new Set(discovered)
      for (const edge of vm.edges) {
        expect(
          discoveredSet.has(edge.fromId) || discoveredSet.has(edge.toId),
          `seed=${seed}`,
        ).toBe(true)
      }
    }
  })
})
