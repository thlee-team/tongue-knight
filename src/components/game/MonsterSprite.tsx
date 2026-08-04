// 몬스터 스프라이트 비주얼 — 회색조 베이스 + multiply 틴트 오버레이 (ART.md 틴트 시스템).
// 씬의 실물 스프라이트(ScenePanel)와 처치 대역(SceneFxLayer)이 공유한다 — 같은 몬스터는
// 어디서 그려도 같은 틴트·반전이어야 한다 (monsterVisualOf가 id에서 결정)

import { MONSTER_BASE_SPRITE } from './gameAssets'
import { monsterVisualOf } from './monsterVisual'

export default function MonsterSprite({ monsterId }: { monsterId: string }) {
  const visual = monsterVisualOf(monsterId)
  return (
    <span
      className="monster-sprite-stack"
      style={{ transform: visual.flip ? 'scaleX(-1)' : undefined }}
      aria-hidden
    >
      <img src={MONSTER_BASE_SPRITE} alt="" width={128} height={128} draggable={false} />
      {/* 틴트는 스프라이트 알파에 마스크된다 — 검정 외곽선은 multiply 특성상 그대로 남는다 */}
      <span
        className="monster-tint"
        style={{
          backgroundColor: visual.tint,
          maskImage: `url(${MONSTER_BASE_SPRITE})`,
          WebkitMaskImage: `url(${MONSTER_BASE_SPRITE})`,
        }}
      />
    </span>
  )
}
