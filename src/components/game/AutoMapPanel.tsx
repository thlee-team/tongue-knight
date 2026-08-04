import { useEffect, useRef, useState } from 'react'
import { ArrowUpToLine, DoorOpen, Gem, Skull, Swords, User } from 'lucide-react'
import type { AutoMapVM, MapMarker, MapNodeVM } from './viewModel'

/** 셀 크기 클램프 — 상한은 종전 고정값, 하한은 마커 가독 한계 (층당 ≤15칸이라 닿을 일 드묾) */
const CELL_MAX = 44
const CELL_MIN = 22
const PAD = 10

interface AutoMapPanelProps {
  map: AutoMapVM
}

// 좌측 오토맵 — 아래(시작)에서 위로 밝혀 나가는 노드 그래프 + 전장의 안개.
// 셀 크기는 **전체 격자 크기 기준으로 패널에 맞춰** 계산한다 (fit — 스크롤 없이 한눈 조망).
// 전체 격자 기준이라 층이 진행돼도 셀 크기·노드 위치가 변하지 않는다
export default function AutoMapPanel({ map }: AutoMapPanelProps) {
  const wellRef = useRef<HTMLDivElement>(null)
  const [cell, setCell] = useState(CELL_MAX)

  useEffect(() => {
    const el = wellRef.current
    if (!el) return
    const update = () => {
      const rect = el.getBoundingClientRect()
      const fit = Math.floor(
        Math.min((rect.width - PAD * 2) / map.cols, (rect.height - PAD * 2) / map.rows),
      )
      setCell(Math.max(CELL_MIN, Math.min(CELL_MAX, fit)))
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(el)
    return () => observer.disconnect()
  }, [map.cols, map.rows])

  const node = Math.round(cell * 0.64) // 종전 44:28 비율 유지
  const glyph = node >= 24 ? 15 : 11

  // 가로는 **보이는 노드 범위** 기준으로 정렬한다 — 전체 그래프 폭을 쓰면 미발견 분기용
  // 예약 칸이 비대칭 여백으로 드러나 갈림길의 존재가 새어 나간다 (상대 배치는 뷰모델 고정)
  const visMinCol = Math.min(...map.nodes.map((n) => n.col))
  const visMaxCol = Math.max(...map.nodes.map((n) => n.col))
  const width = (visMaxCol - visMinCol + 1) * cell + PAD * 2
  const height = map.rows * cell + PAD * 2
  const centerX = (col: number) => PAD + (col - visMinCol) * cell + node / 2
  const centerY = (row: number) => PAD + (map.rows - 1 - row) * cell + node / 2
  const byId = new Map(map.nodes.map((n) => [n.id, n]))

  return (
    // 좌측 열 래퍼(GameScreen area-map) 안에서 남는 높이 전부 — 하단은 상시 인벤토리
    <section className="panel-game min-h-0 flex-1" aria-label="던전 지도">
      <h2 className="panel-game-title">지도 — {map.floor}층 {map.floorName}</h2>
      {/* fit 셀 계산으로 스크롤은 정상 범위에서 없다 — overflow는 최후 방어만 */}
      <div ref={wellRef} className="well-pixel relative min-h-0 flex-1 overflow-hidden">
        <div className="relative mx-auto" style={{ width, height }}>
          <svg width={width} height={height} className="absolute inset-0" aria-hidden>
            {map.edges.map((edge) => {
              const from = byId.get(edge.fromId)!
              const to = byId.get(edge.toId)!
              return (
                <path
                  key={`${edge.fromId}-${edge.toId}`}
                  d={gridEdgePath(centerX(from.col), centerY(from.row), centerX(to.col), centerY(to.row), cell, node)}
                  fill="none"
                  stroke={edge.style === 'solid' ? 'oklch(0.34 0.03 110)' : 'oklch(0.26 0.02 115)'}
                  strokeWidth={2}
                  strokeDasharray={edge.style === 'dashed' ? '3 4' : undefined}
                />
              )
            })}
          </svg>
          {map.nodes.map((mapNode) => (
            <div
              key={mapNode.id}
              className={`map-node map-node--${mapNode.visibility}`}
              style={{
                left: PAD + (mapNode.col - visMinCol) * cell,
                top: PAD + (map.rows - 1 - mapNode.row) * cell,
                width: node,
                height: node,
              }}
              title={nodeTitle(mapNode)}
            >
              {mapNode.visibility === 'frontier' ? '?' : <NodeGlyph node={mapNode} size={glyph} />}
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
function gridEdgePath(x1: number, y1: number, x2: number, y2: number, cell: number, node: number): string {
  if (x1 === x2) return `M ${x1} ${y1} L ${x2} ${y2}` // 같은 열 — 수직선
  if (y1 === y2) {
    // 같은 행 — 이웃 칸이면 수평선, 멀면 노드 아래(y+DIP)로 우회 (row 0이 아래라 +y가 빈 틈)
    if (Math.abs(x2 - x1) <= cell) return `M ${x1} ${y1} L ${x2} ${y2}`
    const dip = y1 + node / 2 + 4
    return `M ${x1} ${y1} V ${dip} H ${x2} V ${y2}`
  }
  const midY = (y1 + y2) / 2
  return `M ${x1} ${y1} V ${midY} H ${x2} V ${y2}`
}

function NodeGlyph({ node, size }: { node: MapNodeVM; size: number }) {
  if (node.visibility === 'current') return <User size={size + 1} aria-hidden />
  if (!node.marker) return null
  const glyphs: Record<MapMarker, React.ReactNode> = {
    start: <DoorOpen size={size} aria-hidden />,
    end: <ArrowUpToLine size={size} aria-hidden />,
    encounter: <Swords size={size} className="text-[--lantern]" aria-hidden />,
    treasure: <Gem size={size} className="text-[--lantern]" aria-hidden />,
    boss: <Skull size={size} className="text-[--tongue-light]" aria-hidden />,
  }
  return glyphs[node.marker]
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
