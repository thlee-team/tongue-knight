import type { ChoiceVM, GameActionId } from './viewModel'

interface ChoicePanelProps {
  choices: ChoiceVM[]
  onChoose: (id: GameActionId) => void
}

// 하단 중앙 — 인카운터 정의 선택지 (RULES.md 3절).
// 설득은 여기 없다 — 자유행동 프롬프트가 유일한 설득 경로 (RULES.md 3·6절)
export default function ChoicePanel({ choices, onChoose }: ChoicePanelProps) {
  return (
    <section className="panel-game" aria-label="행동 선택">
      <h2 className="panel-game-title">행동 선택</h2>
      {choices.length > 0 ? (
        // pb-1: 버튼 눌림 연출(translateY 3px)이 스크롤 오버플로로 잡혀 스크롤바가 깜빡이는 것 방지
        <div className="flex flex-wrap content-start gap-2 overflow-y-auto pb-1">
          {choices.map((choice) => (
            <button
              key={choice.id}
              type="button"
              className="btn-pixel btn-pixel-sm btn-pixel-accent"
              onClick={() => onChoose(choice.id)}
            >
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
