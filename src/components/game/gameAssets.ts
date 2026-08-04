// 게임 화면 에셋 URL 단일 저장소 — 출처·라이선스·프롬프트는 ASSETS.md (공통 규칙).
// 씬 배경은 층 × 출구 구성(SceneBackgroundKind)으로 고른다 — 파일명 규칙과 동일 코드
// (f=전진, l=좌, r=우; fr·r은 전용 파일 없이 fl·l의 좌우 반전 — ali 결정).
// 에셋이 없는 층·종류는 null — ScenePanel이 플레이스홀더(그라디언트 + 힌트 문구)로 폴백

import goblinSprite from '@/assets/monster/goblin.png'
import scene1fDead from '@/assets/scene/1f_scene_dead.png'
import scene1fF from '@/assets/scene/1f_scene_f.png'
import scene1fFl from '@/assets/scene/1f_scene_fl.png'
import scene1fFlr from '@/assets/scene/1f_scene_flr.png'
import scene1fL from '@/assets/scene/1f_scene_l.png'
import scene1fLr from '@/assets/scene/1f_scene_lr.png'
import scene1fStairs from '@/assets/scene/1f_scene_stairs.png'
import type { SceneBackgroundKind } from './viewModel'

/** 몬스터 베이스 (128×128) — [기획 변경 진행 중] 틴트 다변화 폐기, 종별 컬러 스프라이트로
    전환 예정 (ali 결정). 컬러 세트가 들어올 때까지 회색조 고블린 + 틴트를 임시 유지 */
export const MONSTER_BASE_SPRITE = goblinSprite

/** 유니크 배경 에셋 (640×360) — 반전 파생(fr·r)은 파일이 없다는 것 자체가 규칙 */
const SCENE_1F: Partial<Record<SceneBackgroundKind, string>> = {
  f: scene1fF,
  fl: scene1fFl,
  flr: scene1fFlr,
  l: scene1fL,
  lr: scene1fLr,
  dead: scene1fDead,
  stairs: scene1fStairs,
}

const SCENES_BY_FLOOR: Record<1 | 2 | 3, Partial<Record<SceneBackgroundKind, string>>> = {
  1: SCENE_1F,
  2: {}, // 2·3층은 미제작 — 1층 검증 후 양산 (STATE-ali 에셋 트랙)
  3: {},
}

/** 좌우 반전으로 파생하는 종류 → 원본 종류 */
const MIRROR_SOURCE: Partial<Record<SceneBackgroundKind, SceneBackgroundKind>> = {
  fr: 'fl',
  r: 'l',
}

export interface SceneBackground {
  url: string
  /** true면 좌우 반전 렌더 (CSS scaleX(-1)) — 픽셀아트 미러링은 무손실 */
  flip: boolean
}

export function sceneBackgroundOf(
  floor: 1 | 2 | 3,
  kind: SceneBackgroundKind,
): SceneBackground | null {
  const scenes = SCENES_BY_FLOOR[floor]
  const source = MIRROR_SOURCE[kind]
  const url = scenes[source ?? kind]
  return url === undefined ? null : { url, flip: source !== undefined }
}
