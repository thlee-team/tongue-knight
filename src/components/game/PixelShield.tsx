// 픽셀아트 방패 — 방어 태세 아이콘 (RULES.md 4절, decisions/0017).
// 몬스터(씬 스프라이트 옆)와 플레이어(상태 초상 로켓) 양쪽이 같은 어휘로 공유한다.
// 강철 몸체 + 랜턴색 십자 문장, 10×12 픽셀 격자를 SVG rect로 그린다 (crispEdges)

const SHIELD_ROWS = [
  '.oooooooo.',
  'ollllllllo',
  'olllgglllo',
  'olllgglllo',
  'olgggggglo',
  'olgggggglo',
  'olllgglllo',
  'ommmggmmmo',
  '.ommggmmo.',
  '.ommmmmmo.',
  '..ommmmo..',
  '...oooo...',
]

const SHIELD_COLORS: Record<string, string> = {
  o: 'oklch(0.28 0.03 250)', // 테두리 — 어두운 강철
  l: 'oklch(0.72 0.04 250)', // 상판 — 밝은 강철
  m: 'oklch(0.5 0.05 250)', // 하판 — 그늘
  g: 'oklch(0.82 0.13 85)', // 십자 문장 — 랜턴 앰버
}

export default function PixelShield({ size = 30 }: { size?: number }) {
  return (
    <svg viewBox="0 0 10 12" width={size} height={size * 1.2} shapeRendering="crispEdges" aria-hidden>
      {SHIELD_ROWS.flatMap((row, y) =>
        [...row].map((ch, x) =>
          ch === '.' ? null : <rect key={`${x}-${y}`} x={x} y={y} width={1} height={1} fill={SHIELD_COLORS[ch]} />,
        ),
      )}
    </svg>
  )
}
