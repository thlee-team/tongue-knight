import { Ghost, Hand, MoveUp } from 'lucide-react'
import type { SceneVM } from './viewModel'

interface ScenePanelProps {
  scene: SceneVM
  /** 노트·인벤토리 오버레이가 이 영역 위에 겹쳐 렌더된다 (GameScreen이 주입) */
  overlay?: React.ReactNode
}

// 중앙 1인칭 던전 씬 — 배경·스프라이트 에셋 도입 전까지 플레이스홀더로 구도만 잡는다
export default function ScenePanel({ scene, overlay }: ScenePanelProps) {
  return (
    <section className="scene-viewport" aria-label="던전 씬">
      <p className="font-pixel absolute inset-x-0 top-2 z-0 text-center text-[11px] text-[--ink-dim]">
        {scene.backgroundHint}
      </p>

      {scene.monster && (
        <div className="absolute inset-0 flex items-end justify-center pb-16" aria-hidden={false}>
          <div className="flex h-32 w-32 flex-col items-center justify-center gap-1 bg-[oklch(0.24_0.03_300)] shadow-[inset_0_0_0_2px_var(--line-hard)]">
            <Ghost size={40} className="text-[oklch(0.7_0.06_300)]" aria-hidden />
            <span className="font-pixel text-[11px] text-[oklch(0.7_0.06_300)]">
              {scene.monster.name} — {scene.monster.spriteHint}
            </span>
          </div>
        </div>
      )}

      <div className="absolute left-4 top-10 flex flex-col items-start gap-2">
        {scene.hotspots.map((hotspot) => (
          <button key={hotspot.id} type="button" className="btn-pixel btn-pixel-sm">
            <Hand size={13} className="mr-1.5 inline-block align-[-2px]" aria-hidden />
            {hotspot.label}
          </button>
        ))}
      </div>

      <nav className="absolute inset-x-0 bottom-3 flex justify-center gap-2" aria-label="이동">
        {scene.moveTargets.map((target) => (
          <button key={target.nodeId} type="button" className="btn-pixel btn-pixel-sm">
            <MoveUp size={13} className="mr-1.5 inline-block align-[-2px]" aria-hidden />
            {target.label}
          </button>
        ))}
      </nav>

      {overlay}
    </section>
  )
}
