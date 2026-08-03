import { useEffect, useState, type ReactNode } from 'react'

// 최소 지원 해상도 — 미만이면 게임을 렌더하지 않고 안내 화면을 표시한다
export const MIN_RESOLUTION = { width: 1280, height: 720 } as const

function measure() {
  return { width: window.innerWidth, height: window.innerHeight }
}

export default function ResolutionStage({ children }: { children: ReactNode }) {
  const [viewport, setViewport] = useState(() => measure())

  useEffect(() => {
    const update = () => setViewport(measure())
    window.addEventListener('resize', update)
    return () => window.removeEventListener('resize', update)
  }, [])

  const supported =
    viewport.width >= MIN_RESOLUTION.width && viewport.height >= MIN_RESOLUTION.height

  if (supported) return <>{children}</>

  return (
    <main className="res-block">
      <div className="panel-pixel flex max-w-md flex-col items-center gap-4 text-center">
        <h2 className="font-pixel-display text-2xl text-[--lantern]">지원하지 않는 해상도</h2>
        <p className="text-sm text-[--ink-dim]">
          이 게임은 <span className="font-pixel text-[--ink-pale]">1280×720</span> 이상의
          데스크톱 브라우저 화면에서 동작합니다.
          <br />
          창 크기를 키우거나 더 큰 화면에서 접속해 주세요.
        </p>
        <p className="font-pixel text-xs text-[--ink-dim]">
          현재 화면: {viewport.width}×{viewport.height}
        </p>
      </div>
    </main>
  )
}
