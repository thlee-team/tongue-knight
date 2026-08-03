// 오토맵 배치 + 전장의 안개 계산 (UI 전용 순수 함수 — core에는 좌표 개념이 없다)
//
// - 세로 진행: 시작 노드에서의 BFS 깊이 = row (0이 아래·시작, 커질수록 위·끝 방향)
// - 가로 배치: 같은 row 안에서는 이전 row 이웃들의 평균 col 순으로 정렬 후 중앙 정렬
//   (배치는 전체 그래프 기준으로 고정 계산 — 안개가 걷혀도 노드 위치가 움직이지 않는다)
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

  // 격자 크기는 보이는 노드가 아니라 전체 그래프 기준 — 안개가 걷혀도 컨테이너 폭이
  // 변하지 않아야 기존 노드가 옆으로 밀리지 않는다 (rows와 동일한 원칙)
  const allPositions = [...position.values()]
  const maxCol = Math.max(...allPositions.map((p) => p.col))
  const maxRow = Math.max(...allPositions.map((p) => p.row))
  return {
    floor: map.floor,
    floorName,
    nodes,
    edges,
    cols: Math.floor(maxCol) + 1,
    rows: maxRow + 1,
  }
}

interface GridPos {
  col: number
  row: number
}

/** 전체 그래프의 고정 배치 — row는 BFS 깊이, col은 이웃 평균 기반 정렬 후 중앙 정렬 */
function layoutFullGraph(map: FloorMap): Map<string, GridPos> {
  const byId = new Map(map.nodes.map((n) => [n.id, n]))
  const depth = bfsDepth(map)
  const maxDepth = Math.max(...depth.values())

  const rows: MapNode[][] = Array.from({ length: maxDepth + 1 }, () => [])
  for (const node of map.nodes) rows[depth.get(node.id)!].push(node)

  const maxRowSize = Math.max(...rows.map((r) => r.length))
  const position = new Map<string, GridPos>()
  rows.forEach((rowNodes, row) => {
    if (row > 0) {
      // 이전 row에 배치된 이웃들의 평균 col 순으로 정렬 (간선 교차 최소화)
      const score = new Map<string, number>()
      for (const node of rowNodes) {
        const anchors = node.adjacent
          .map((id) => position.get(id))
          .filter((p): p is GridPos => p !== undefined && p.row < row)
        score.set(
          node.id,
          anchors.length > 0
            ? anchors.reduce((sum, p) => sum + p.col, 0) / anchors.length
            : maxRowSize / 2,
        )
      }
      rowNodes.sort((a, b) => score.get(a.id)! - score.get(b.id)! || a.id.localeCompare(b.id))
    }
    rowNodes.forEach((node, i) => {
      const col = i + (maxRowSize - rowNodes.length) / 2
      position.set(node.id, { col, row })
    })
  })
  return position

  function bfsDepth(m: FloorMap): Map<string, number> {
    const result = new Map<string, number>([[m.startNodeId, 0]])
    const queue = [m.startNodeId]
    while (queue.length > 0) {
      const id = queue.shift()!
      for (const adj of byId.get(id)!.adjacent) {
        if (!result.has(adj)) {
          result.set(adj, result.get(id)! + 1)
          queue.push(adj)
        }
      }
    }
    return result
  }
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
