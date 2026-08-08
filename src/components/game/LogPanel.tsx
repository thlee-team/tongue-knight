import { useEffect, useRef } from 'react'
import { Compass } from 'lucide-react'
import { breakSentences } from './narrationFormat'
import type { LogVM } from './viewModel'

interface LogPanelProps {
  log: LogVM
}

// 우측 모험 기록 — 이동·관찰·판정 결과가 서술로 쌓인다.
// 렌더 계약은 UI-STORE-GUIDE 4절: 줄 톤은 log-{kind}, 인라인 강조는 tok-{tag} span.
// 모르는 태그는 클래스 미정의로 기본 스타일에 폴백된다. data-ref는 hover popup 확장용
export default function LogPanel({ log }: LogPanelProps) {
  const scrollRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const el = scrollRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [log.entries.length])

  return (
    // 전역 user-select: none(index.css base)의 유일한 패널 예외 — 기록은 긁어 복사할 수 있어야 한다 (ali)
    <section className="panel-game select-text" aria-label="모험 기록">
      <h2 className="panel-game-title">모험 기록</h2>
      {/* 14px — 13에서 한 단계 상향 (ali 2026-08-05, 분절 도입과 함께 가독성 조정) */}
      <div ref={scrollRef} className="well-pixel min-h-0 flex-1 overflow-y-auto text-sm leading-relaxed">
        {/* pre-line — GM 서술의 줄바꿈(\n) 보존 (LLM 문단 구분이 공백으로 접히면 가독성 저하) */}
        <ul className="flex flex-col gap-1.5 whitespace-pre-line">
          {log.entries.map((entry) => (
            <li
              key={entry.id}
              className={entry.channel === 'dev' ? `log-${entry.kind} log-dev` : `log-${entry.kind}`}
            >
              {entry.tokens.map((token, i) =>
                typeof token === 'string' ? (
                  // 문장 단위 분절 (조각 안전 — trim 없음). 강조 span 토큰은 짧아 분절 불필요
                  breakSentences(token)
                ) : (
                  // 토큰 배열은 항목 내 재배열이 없는 append-only 데이터 — index key 충분
                  <span key={i} className={`tok-${token.tag}`} data-ref={token.ref}>
                    {token.text}
                  </span>
                ),
              )}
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
