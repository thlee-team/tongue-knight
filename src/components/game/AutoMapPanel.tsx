import { ArrowUpToLine, DoorOpen, Gem, Skull, Swords, User } from 'lucide-react'
import type { AutoMapVM, MapMarker, MapNodeVM } from './viewModel'

const CELL = 44
const NODE = 28
const PAD = 10

interface AutoMapPanelProps {
  map: AutoMapVM
}

// 좌측 오토맵 — 아래(시작)에서 위로 밝혀 나가는 노드 그래프 + 전장의 안개
export default function AutoMapPanel({ map }: AutoMapPanelProps) {
  // 가로는 **보이는 노드 범위** 기준으로 정렬한다 — 전체 그래프 폭을 쓰면 미발견 분기용
  // 예약 칸이 비대칭 여백으로 드러나 갈림길의 존재가 새어 나간다 (상대 배치는 뷰모델 고정)
  const visMinCol = Math.min(...map.nodes.map((n) => n.col))
  const visMaxCol = Math.max(...map.nodes.map((n) => n.col))
  const width = (visMaxCol - visMinCol + 1) * CELL + PAD * 2
  const height = map.rows * CELL + PAD * 2
  const centerX = (col: number) => PAD + (col - visMinCol) * CELL + NODE / 2
  const centerY = (row: number) => PAD + (map.rows - 1 - row) * CELL + NODE / 2
  const byId = new Map(map.nodes.map((n) => [n.id, n]))

  return (
    // area-map: 좌측 열 상·하단 행을 모두 차지 — 상태 패널이 우하단으로 이동하며 지도가
    // 세로로 확장됐다 (UI 폴리싱 결정)
    <section className="panel-game area-map" aria-label="던전 지도">
      <h2 className="panel-game-title">지도 — {map.floor}층 {map.floorName}</h2>
      <div className="well-pixel relative min-h-0 flex-1 overflow-auto">
        <div className="relative mx-auto" style={{ width, height }}>
          <svg width={width} height={height} className="absolute inset-0" aria-hidden>
            {map.edges.map((edge) => {
              const from = byId.get(edge.fromId)!
              const to = byId.get(edge.toId)!
              return (
                <path
                  key={`${edge.fromId}-${edge.toId}`}
                  d={gridEdgePath(centerX(from.col), centerY(from.row), centerX(to.col), centerY(to.row))}
                  fill="none"
                  stroke={edge.style === 'solid' ? 'oklch(0.34 0.03 110)' : 'oklch(0.26 0.02 115)'}
                  strokeWidth={2}
                  strokeDasharray={edge.style === 'dashed' ? '3 4' : undefined}
                />
              )
            })}
          </svg>
          {map.nodes.map((node) => (
            <div
              key={node.id}
              className={`map-node map-node--${node.visibility}`}
              style={{
                left: PAD + (node.col - visMinCol) * CELL,
                top: PAD + (map.rows - 1 - node.row) * CELL,
                width: NODE,
                height: NODE,
              }}
              title={nodeTitle(node)}
            >
              {node.visibility === 'frontier' ? '?' : <NodeGlyph node={node} />}
            </div>
          ))}
        </div>
      </div>
      <p className="font-pixel mt-2 shrink-0 text-[11px] leading-relaxed text-[--ink-dim]">
        ? = 인접 미탐색 · 마커는 발견 후 표시
      </p>
    </section>
  )
}

/**
 * 간선 직각 라우팅 — 갈림길을 대각선 대신 수직→수평→수직 격자 선으로 잇는다
 * (그리드 오토맵 표현). 행 사이 중간 높이에서 좌우로 꺾어 T자 분기가 만들어진다.
 * 같은 행의 사이클 간선은 노드 상자를 지나지 않도록 상자 바로 아래로 우회한다
 */
function gridEdgePath(x1: number, y1: number, x2: number, y2: number): string {
  if (x1 === x2) return `M ${x1} ${y1} L ${x2} ${y2}` // 같은 열 — 수직선
  if (y1 === y2) {
    // 같은 행 — 이웃 칸이면 수평선, 멀면 노드 아래(y+DIP)로 우회 (row 0이 아래라 +y가 빈 틈)
    if (Math.abs(x2 - x1) <= CELL) return `M ${x1} ${y1} L ${x2} ${y2}`
    const dip = y1 + NODE / 2 + 4
    return `M ${x1} ${y1} V ${dip} H ${x2} V ${y2}`
  }
  const midY = (y1 + y2) / 2
  return `M ${x1} ${y1} V ${midY} H ${x2} V ${y2}`
}

function NodeGlyph({ node }: { node: MapNodeVM }) {
  if (node.visibility === 'current') return <User size={16} aria-hidden />
  if (!node.marker) return null
  return MARKER_GLYPHS[node.marker]
}

const MARKER_GLYPHS: Record<MapMarker, React.ReactNode> = {
  start: <DoorOpen size={15} aria-hidden />,
  end: <ArrowUpToLine size={15} aria-hidden />,
  encounter: <Swords size={15} className="text-[--lantern]" aria-hidden />,
  treasure: <Gem size={15} className="text-[--lantern]" aria-hidden />,
  boss: <Skull size={15} className="text-[--tongue-light]" aria-hidden />,
}

function nodeTitle(node: MapNodeVM): string {
  if (node.visibility === 'frontier') return '미탐색'
  if (node.visibility === 'current') return '현재 위치'
  return node.marker ? MARKER_LABELS[node.marker] : '방문한 곳'
}

const MARKER_LABELS: Record<MapMarker, string> = {
  start: '입구',
  end: '다음 층 계단',
  encounter: '인카운터',
  treasure: '보물',
  boss: '보스',
}
