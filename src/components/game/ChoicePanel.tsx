import type { ChoiceVM } from './viewModel'

interface ChoicePanelProps {
  choices: ChoiceVM[]
}

// 하단 중앙 — 인카운터 정의 선택지 (RULES.md 3절).
// 설득은 여기 없다 — 자유행동 프롬프트가 유일한 설득 경로 (RULES.md 3·6절)
export default function ChoicePanel({ choices }: ChoicePanelProps) {
  return (
    <section className="panel-game" aria-label="행동 선택">
      <h2 className="panel-game-title">행동 선택</h2>
      {choices.length > 0 ? (
        <div className="flex flex-wrap content-start gap-2 overflow-y-auto">
          {choices.map((choice) => (
            <button key={choice.id} type="button" className="btn-pixel btn-pixel-sm">
              {choice.label}
            </button>
          ))}
        </div>
      ) : (
        <p className="text-[13px] text-[--ink-dim]">지금 고를 수 있는 행동이 없다.</p>
      )}
    </section>
  )
}
