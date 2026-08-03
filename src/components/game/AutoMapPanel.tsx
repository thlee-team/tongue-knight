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
  const width = map.cols * CELL + PAD * 2
  const height = map.rows * CELL + PAD * 2
  const centerX = (col: number) => PAD + col * CELL + NODE / 2
  const centerY = (row: number) => PAD + (map.rows - 1 - row) * CELL + NODE / 2
  const byId = new Map(map.nodes.map((n) => [n.id, n]))

  return (
    <section className="panel-game" aria-label="던전 지도">
      <h2 className="panel-game-title">지도 — {map.floor}층 {map.floorName}</h2>
      <div className="well-pixel relative min-h-0 flex-1 overflow-auto">
        <div className="relative mx-auto" style={{ width, height }}>
          <svg width={width} height={height} className="absolute inset-0" aria-hidden>
            {map.edges.map((edge) => {
              const from = byId.get(edge.fromId)!
              const to = byId.get(edge.toId)!
              return (
                <line
                  key={`${edge.fromId}-${edge.toId}`}
                  x1={centerX(from.col)}
                  y1={centerY(from.row)}
                  x2={centerX(to.col)}
                  y2={centerY(to.row)}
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
                left: PAD + node.col * CELL,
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
