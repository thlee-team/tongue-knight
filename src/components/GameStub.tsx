import { useEffect } from 'react'

interface GameStubProps {
  onBack: () => void
}

// 게임 화면 자리 표시 — src/core/ 연동과 함께 실제 화면으로 교체된다
export default function GameStub({ onBack }: GameStubProps) {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onBack()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onBack])

  return (
    <main className="title-scene flex min-h-dvh items-center justify-center px-6">
      <div className="panel-pixel relative z-10 flex max-w-md flex-col items-center gap-5 text-center">
        <h2 className="title-main text-3xl">던전 입구</h2>
        <p className="text-sm text-[--ink-dim]">
          낡은 갱도가 어둠 속으로 이어져 있다.
          <br />
          게임 화면은 core 연동과 함께 열린다.
        </p>
        <button type="button" className="btn-pixel" onClick={onBack} autoFocus>
          돌아가기<span className="key-hint">[Esc]</span>
        </button>
      </div>
    </main>
  )
}
