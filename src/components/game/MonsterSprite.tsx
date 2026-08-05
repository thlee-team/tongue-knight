// 몬스터 스프라이트 비주얼 — 종별 컬러 스프라이트 (ART.md, 틴트 시스템 폐기).
// 씬의 실물 스프라이트(ScenePanel)와 처치 대역(SceneFxLayer)이 공유한다 — 같은 몬스터는
// 어디서 그려도 같은 외형·반전이어야 한다 (monsterVisualOf가 id에서 결정).
// 컬러 세트 재생성 동안 스프라이트가 없으면 플레이스홀더 박스로 폴백한다

import { Ghost } from 'lucide-react'
import { MONSTER_BASE_SPRITE } from './gameAssets'
import { monsterVisualOf } from './monsterVisual'

export default function MonsterSprite({ monsterId }: { monsterId: string }) {
  const visual = monsterVisualOf(monsterId)

  if (MONSTER_BASE_SPRITE === null) {
    return (
      <span
        className="monster-sprite-stack flex items-center justify-center bg-[oklch(0.24_0.03_300)] shadow-[inset_0_0_0_2px_var(--line-hard)]"
        aria-hidden
      >
        <Ghost size={40} className="text-[oklch(0.7_0.06_300)]" />
      </span>
    )
  }

  return (
    <span
      className="monster-sprite-stack"
      style={{ transform: visual.flip ? 'scaleX(-1)' : undefined }}
      aria-hidden
    >
      <img src={MONSTER_BASE_SPRITE} alt="" width={128} height={128} draggable={false} />
    </span>
  )
}
