import { useEffect, useRef } from 'react'
import { Compass } from 'lucide-react'
import type { LogVM } from './viewModel'

interface LogPanelProps {
  log: LogVM
}

// 우측 모험 기록 — 이동·관찰·판정 결과가 서술로 쌓인다. 판정은 색상 강조 (ART.md)
export default function LogPanel({ log }: LogPanelProps) {
  const scrollRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const el = scrollRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [log.entries.length])

  return (
    <section className="panel-game" aria-label="모험 기록">
      <h2 className="panel-game-title">모험 기록</h2>
      <div ref={scrollRef} className="well-pixel min-h-0 flex-1 overflow-y-auto text-[13px] leading-relaxed">
        <ul className="flex flex-col gap-1.5">
          {log.entries.map((entry) => (
            <li key={entry.id} className={`log-${entry.kind}`}>
              {entry.text}
            </li>
          ))}
        </ul>
      </div>
      <p className="font-pixel mt-2 shrink-0 border-t-2 border-[oklch(0.3_0.025_110)] pt-2 text-xs text-[--lantern]">
        <Compass size={13} className="mr-1.5 inline-block align-[-2px]" aria-hidden />
        목표: {log.objective}
      </p>
    </section>
  )
}
