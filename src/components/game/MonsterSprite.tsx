// 몬스터 스프라이트 비주얼 — 종별 컬러 스프라이트 (ART.md, 틴트 시스템 폐기).
// 씬의 실물 스프라이트(ScenePanel)와 처치 대역(SceneFxLayer)이 공유한다 — 같은 몬스터는
// 어디서 그려도 같은 외형·반전이어야 한다 (monsterVisualOf가 id에서 종·반전을 결정).

import { BOSS_SPRITE, MONSTER_SPRITES } from './gameAssets'
import { monsterVisualOf } from './monsterVisual'

/**
 * 보스는 종 배정을 타지 않는다 — 전용 일러스트 고정, 일반 몬스터의 2배(256) (ART.md,
 * monsterVisual 주석의 명시 예외). **이 분기는 여기 한 곳에만 둔다**: 호출부마다
 * 따로 분기하면 한쪽만 누락돼 같은 몬스터가 자리마다 다르게 그려진다
 * (ali 리포트 2026-08-08 실플레이 — 보스 처치 붕괴 대역이 고블린으로 바뀌었다)
 */
export default function MonsterSprite({ monsterId, boss = false }: { monsterId: string; boss?: boolean }) {
  if (boss) {
    return (
      <span className="monster-sprite-stack monster-sprite-stack--boss" aria-hidden>
        <img src={BOSS_SPRITE} alt="" width={256} height={256} draggable={false} />
      </span>
    )
  }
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
