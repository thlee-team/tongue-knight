// 오토맵 표시 + 전장의 안개 계산 (UI 전용 순수 함수)
//
// - 좌표의 정본은 core 생성기가 부여한 격자 위치(MapNode.grid, decisions/0007)다 —
//   간선은 격자 인접 칸 사이에만 존재하므로 방위(상하좌우)가 축당 유일하게 성립한다.
//   여기서는 음수 col만 0 기준으로 정규화한다 (안개 상태와 무관한 고정 좌표계)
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
  const minCol = Math.min(...map.nodes.map((n) => n.grid.col))
  const position = new Map(
    map.nodes.map((n) => [n.id, { col: n.grid.col - minCol, row: n.grid.row }]),
  )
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
