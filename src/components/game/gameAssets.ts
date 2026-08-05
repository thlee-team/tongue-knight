// 게임 화면 에셋 URL 단일 저장소 — 출처·라이선스·프롬프트는 ASSETS.md (공통 규칙).
// 씬 배경은 층 × 출구 구성(SceneBackgroundKind)으로 고른다 — 파일명 규칙과 동일 코드
// (f=전진, l=좌, r=우; fr·r은 전용 파일 없이 fl·l의 좌우 반전 — ali 결정).
// 에셋이 없는 층·종류는 null — ScenePanel이 플레이스홀더(그라디언트 + 힌트 문구)로 폴백

import scene1fDead from '@/assets/scene/1f_scene_dead.png'
import scene1fF from '@/assets/scene/1f_scene_f.png'
import scene1fFl from '@/assets/scene/1f_scene_fl.png'
import scene1fFlr from '@/assets/scene/1f_scene_flr.png'
import scene1fL from '@/assets/scene/1f_scene_l.png'
import scene1fLr from '@/assets/scene/1f_scene_lr.png'
import scene1fStairs from '@/assets/scene/1f_scene_stairs.png'
import type { SceneBackgroundKind } from './viewModel'

/** 몬스터 스프라이트 (128×128) — 종별 컬러 6종으로 재작업 중 (ART.md 표, 회색조 파일럿
    삭제). null 동안 MonsterSprite가 플레이스홀더로 폴백. 세트가 들어오면 종별 맵으로 교체 */
export const MONSTER_BASE_SPRITE: string | null = null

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
  2: {}, // 2층: 유니크 7종 생성 대기 (프롬프트 세트 — ASSETS.md)
  3: {}, // 3층: f(심층 통로)·boss(거대 공동) 2종만 필요 — 노드 2칸 구조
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
