// 몬스터 스프라이트 비주얼 — 종별 컬러 스프라이트 (ART.md, 틴트 시스템 폐기).
// 씬의 실물 스프라이트(ScenePanel)와 처치 대역(SceneFxLayer)이 공유한다 — 같은 몬스터는
// 어디서 그려도 같은 외형·반전이어야 한다 (monsterVisualOf가 id에서 종·반전을 결정).

import { MONSTER_SPRITES } from './gameAssets'
import { monsterVisualOf } from './monsterVisual'

export default function MonsterSprite({ monsterId }: { monsterId: string }) {
  const visual = monsterVisualOf(monsterId)

  return (
    <span
      className="monster-sprite-stack"
      style={{ transform: visual.flip ? 'scaleX(-1)' : undefined }}
      aria-hidden
    >
      <img src={MONSTER_SPRITES[visual.species]} alt="" width={128} height={128} draggable={false} />
    </span>
  )
}
