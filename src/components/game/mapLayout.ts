// 오토맵 배치 + 전장의 안개 계산 (UI 전용 순수 함수 — core에는 좌표 개념이 없다)
//
// - 정수 격자 배치 (ART.md 그리드 오토맵, 간선 직각 라우팅은 AutoMapPanel):
//   직진(시작→끝 최단 경로) 이웃은 **위 칸**(row+1), 갈림길의 나머지 분기는
//   **현재 노드와 같은 행의 좌우 칸**(col∓1)에 놓는다 — 분기 통로는 옆으로 갈라진 뒤
//   각자 위로 뻗는 공간형 던전 지도가 된다 (배치는 전체 그래프 기준으로 고정 계산 —
//   안개가 걷혀도 노드 위치가 움직이지 않는다)
// - 안개 3단계: 방문(visited/current) / 방문 노드에 인접한 미탐색(frontier, ?표시) /
//   그 외는 뷰모델에서 제외 (존재 자체가 보이지 않음)

import type { FloorMap, MapNode, NodeContent } from '@/core/types'
import type { AutoMapVM, MapEdgeVM, MapMarker, MapNodeVM } from './viewModel'

export function computeAutoMapVM(
  map: FloorMap,
  discoveredNodeIds: string[],
  currentNodeId: string,
  floorName: string,
): AutoMapVM {
  const byId = new Map(map.nodes.map((n) => [n.id, n]))
  const position = layoutFullGraph(map)
  const discovered = new Set(discoveredNodeIds)

  const frontier = new Set<string>()
  for (const id of discovered) {
    for (const adj of byId.get(id)?.adjacent ?? []) {
      if (!discovered.has(adj)) frontier.add(adj)
    }
  }

  const nodes: MapNodeVM[] = []
  for (const node of map.nodes) {
    const pos = position.get(node.id)!
    if (discovered.has(node.id)) {
      nodes.push({
        id: node.id,
        col: pos.col,
        row: pos.row,
        visibility: node.id === currentNodeId ? 'current' : 'visited',
        marker: markerOf(node),
      })
    } else if (frontier.has(node.id)) {
      nodes.push({ id: node.id, col: pos.col, row: pos.row, visibility: 'frontier' })
    }
  }

  const visible = new Set(nodes.map((n) => n.id))
  const edges: MapEdgeVM[] = []
  const drawn = new Set<string>()
  for (const node of map.nodes) {
    for (const adjId of node.adjacent) {
      const key = node.id < adjId ? `${node.id}|${adjId}` : `${adjId}|${node.id}`
      if (drawn.has(key)) continue
      drawn.add(key)
      if (!visible.has(node.id) || !visible.has(adjId)) continue
      const bothVisited = discovered.has(node.id) && discovered.has(adjId)
      // frontier끼리의 간선은 미지 영역 정보라 그리지 않는다
      if (!discovered.has(node.id) && !discovered.has(adjId)) continue
      edges.push({ fromId: node.id, toId: adjId, style: bothVisited ? 'solid' : 'dashed' })
    }
  }

  // 격자 크기(cols·rows)는 전체 그래프 기준 — 좌표계가 안개 상태와 무관하게 고정된다.
  // 단, 가로 표시는 AutoMapPanel이 보이는 범위로 다시 정렬한다 (전체 폭을 그대로 쓰면
  // 미발견 분기용 예약 칸이 비대칭 여백으로 드러나 갈림길 존재가 새어 나간다)
  const allPositions = [...position.values()]
  const maxCol = Math.max(...allPositions.map((p) => p.col))
  const maxRow = Math.max(...allPositions.map((p) => p.row))
  return {
    floor: map.floor,
    floorName,
    nodes,
    edges,
    cols: maxCol + 1,
    rows: maxRow + 1,
  }
}

interface GridPos {
  col: number
  row: number
}

/**
 * 전체 그래프의 고정 배치 — **복도 단위** 규칙:
 * 모든 복도(체인)는 수직 일직선으로 위로 뻗고, 옆으로 꺾이는 것은 갈림길 진입 한 칸뿐이다.
 * (전진 이웃은 항상 활성 노드의 바로 위 칸에 보인다 — 칸 단위 충돌 회피로 복도 중간이
 * 꺾이지 않도록, 가지 전체가 들어갈 수 있는 열을 통째로 찾아 배치한다)
 * - 메인 경로(시작→끝 최단 경로): col 0에 일직선
 * - 분기: 분기점 옆 칸(왼쪽부터 교대)에서 시작해 자기 열을 따라 위로. 열이 막히면
 *   같은 측의 더 바깥 열 → 반대 측 순으로 체인 전체가 들어갈 열을 찾는다
 * - 사이클 간선은 배치에 관여하지 않고 간선으로만 그려진다 (직각 라우팅)
 */
function layoutFullGraph(map: FloorMap): Map<string, GridPos> {
  const byId = new Map(map.nodes.map((n) => [n.id, n]))
  const mainPath = mainPathList(map, byId)
  const position = new Map<string, GridPos>()
  const occupied = new Set<string>()
  const place = (id: string, pos: GridPos) => {
    position.set(id, pos)
    occupied.add(`${pos.col},${pos.row}`)
  }
  const isFree = (col: number, row: number) => !occupied.has(`${col},${row}`)

  mainPath.forEach((id, i) => place(id, { col: 0, row: i }))

  // 배치된 노드를 순서대로 훑으며 미배치 이웃(분기 머리)마다 수직 복도를 하나씩 놓는다.
  // 체인의 노드도 대기열에 들어가므로 가지의 가지도 같은 규칙으로 처리된다
  const pending: string[] = [...mainPath]
  while (pending.length > 0) {
    const id = pending.shift()!
    const fork = position.get(id)!
    let side: -1 | 1 = -1 // 한 분기점에 가지가 여럿이면 왼쪽부터 교대
    for (const head of byId.get(id)!.adjacent.filter((adj) => !position.has(adj)).sort()) {
      if (position.has(head)) continue // 앞선 체인이 이미 흡수한 이웃
      const chain = extractChain(head, id)
      placeChain(chain, fork, side)
      side = side === -1 ? 1 : -1
      pending.push(...chain)
    }
  }

  // 왼쪽 분기로 생긴 음수 col을 0 기준으로 정규화
  const minCol = Math.min(...[...position.values()].map((p) => p.col))
  for (const [id, pos] of position) position.set(id, { col: pos.col - minCol, row: pos.row })
  return position

  /** 분기 머리에서 미배치 이웃을 따라간 복도 체인 — 하위 분기는 대기열 처리가 이어받는다 */
  function extractChain(head: string, from: string): string[] {
    const chain = [head]
    let prev = from
    let cursor = head
    for (;;) {
      const next = byId
        .get(cursor)!
        .adjacent.filter((adj) => adj !== prev && !position.has(adj) && !chain.includes(adj))
        .sort()
      if (next.length === 0) return chain
      chain.push(next[0]) // 첫 이웃이 복도 연장 — 나머지는 그 노드의 하위 분기로 남는다
      prev = cursor
      cursor = next[0]
    }
  }

  /** 체인을 분기점 옆에서 시작하는 수직 열에 통째로 배치 — 머리는 분기점과 같은 행 */
  function placeChain(chain: string[], fork: GridPos, side: -1 | 1) {
    for (let distance = 1; ; distance++) {
      for (const s of [side, -side] as const) {
        const col = fork.col + s * distance
        if (chain.every((_, i) => isFree(col, fork.row + i))) {
          chain.forEach((nodeId, i) => place(nodeId, { col, row: fork.row + i }))
          return
        }
      }
    }
  }
}

/** 시작→끝 최단 경로 (순서 보존) — 오토맵의 '직진' 축 */
function mainPathList(map: FloorMap, byId: Map<string, MapNode>): string[] {
  const parent = new Map<string, string>()
  const seen = new Set([map.startNodeId])
  const queue = [map.startNodeId]
  while (queue.length > 0) {
    const id = queue.shift()!
    if (id === map.endNodeId) break
    for (const adj of byId.get(id)!.adjacent) {
      if (!seen.has(adj)) {
        seen.add(adj)
        parent.set(adj, id)
        queue.push(adj)
      }
    }
  }
  const path: string[] = []
  let cursor: string | undefined = map.endNodeId
  while (cursor !== undefined) {
    path.unshift(cursor)
    cursor = parent.get(cursor)
  }
  return path
}

/** 방문 노드의 마커 — 발견 후 표시 (ART.md). 우선순위: 콘텐츠 유형 > 보물 */
function markerOf(node: MapNode): MapMarker | undefined {
  const marker = contentMarker(node.content)
  if (marker) return marker
  if (node.treasure.length > 0) return 'treasure'
  return undefined
}

function contentMarker(content: NodeContent): MapMarker | undefined {
  switch (content.type) {
    case 'start':
      return 'start'
    case 'end':
      return 'end'
    case 'boss':
      return 'boss'
    case 'encounter':
      return 'encounter'
    case 'description':
    case 'none':
      return undefined
  }
}
