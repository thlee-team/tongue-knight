// 게임 화면 에셋 URL 단일 저장소 — 출처·라이선스·프롬프트는 ASSETS.md (공통 규칙).
// 씬 배경은 층 × 출구 구성(SceneBackgroundKind)으로 고른다 — 파일명 규칙과 동일 코드
// (f=전진, l=좌, r=우; fr·r은 전용 파일 없이 fl·l의 좌우 반전 — ali 결정).
// 에셋이 없는 층·종류는 null — ScenePanel이 플레이스홀더(그라디언트 + 힌트 문구)로 폴백

import endingClear from '@/assets/ending_clear.png'
import endingGameover from '@/assets/ending_gameover.png'
import itemGold from '@/assets/item/gold.png'
import itemKey from '@/assets/item/key.png'
import itemLantern from '@/assets/item/lantern.png'
import itemMisc from '@/assets/item/misc.png'
import itemOre from '@/assets/item/ore.png'
import itemPotion from '@/assets/item/potion.png'
import monsterBat from '@/assets/monster/bat.png'
import monsterBoss from '@/assets/monster/boss.png'
import monsterGoblin from '@/assets/monster/goblin.png'
import monsterGolem from '@/assets/monster/golem.png'
import monsterKobold from '@/assets/monster/kobold.png'
import monsterMushroom from '@/assets/monster/mushroom.png'
import monsterSlime from '@/assets/monster/slime.png'
import gmApprove from '@/assets/portrait/gm_approve.png'
import gmNeutral from '@/assets/portrait/gm_neutral.png'
import gmReject from '@/assets/portrait/gm_reject.png'
import gmThinking from '@/assets/portrait/gm_thinking.png'
import gmWriting from '@/assets/portrait/gm_writing.png'
import portraitFlustered from '@/assets/portrait/hero_flustered.png'
import portraitNeutral from '@/assets/portrait/hero_neutral.png'
import portraitPleased from '@/assets/portrait/hero_pleased.png'
import propTrapSign from '@/assets/prop/trap_sign.png'
import scene1fDead from '@/assets/scene/1f_scene_dead.png'
import scene1fF from '@/assets/scene/1f_scene_f.png'
import scene1fFl from '@/assets/scene/1f_scene_fl.png'
import scene1fFlr from '@/assets/scene/1f_scene_flr.png'
import scene1fL from '@/assets/scene/1f_scene_l.png'
import scene1fLr from '@/assets/scene/1f_scene_lr.png'
import scene1fStairs from '@/assets/scene/1f_scene_stairs.png'
import scene2fDead from '@/assets/scene/2f_scene_dead.png'
import scene2fF from '@/assets/scene/2f_scene_f.png'
import scene2fFl from '@/assets/scene/2f_scene_fl.png'
import scene2fFlr from '@/assets/scene/2f_scene_flr.png'
import scene2fL from '@/assets/scene/2f_scene_l.png'
import scene2fLr from '@/assets/scene/2f_scene_lr.png'
import scene2fStairs from '@/assets/scene/2f_scene_stairs.png'
import scene3fBoss from '@/assets/scene/3f_scene_boss.png'
import scene3fF from '@/assets/scene/3f_scene_f.png'
import type { EndingInfo } from '@/core/types'
import type { ItemCategory } from './itemVisual'
import type { MonsterSpecies } from './monsterVisual'
import type { SceneBackgroundKind, StatusVM } from './viewModel'

/** 몬스터 종별 컬러 스프라이트 (128×128 투명) — 종 배정은 monsterVisualOf (id 해시) */
export const MONSTER_SPRITES: Record<MonsterSpecies, string> = {
  goblin: monsterGoblin,
  kobold: monsterKobold,
  slime: monsterSlime,
  bat: monsterBat,
  mushroom: monsterMushroom,
  golem: monsterGolem,
}

/** 보스(코볼트 대장) 전용 일러스트 (256×256 투명) — 종 배정·반전 없이 고정 (ART.md) */
export const BOSS_SPRITE: string = monsterBoss

/** AI GM 초상 (128×128) — 나레이션 패널 화자 (ART.md 9번, 마법사 차림 AI 로봇).
    표정 4종 세트 완성 — 현재 슬롯은 neutral 단일 노출, thinking(응답 대기)·
    approve/reject(verdict) 표정 전환 연동은 별도 작업 */
export const GM_PORTRAITS = {
  neutral: gmNeutral,
  thinking: gmThinking,
  approve: gmApprove,
  reject: gmReject,
} as const

/** GM 글쓰기 삽화 (256×256) — 로딩·에필로그 등 "GM이 글을 쓰는 중" 화면용 (ART.md 9번) */
export const GM_WRITING_ILLUST: string = gmWriting

/** 함정 경고 팻말 (96×96 투명) — trap-choice 씬 마커. 범용 마커라 GM의 함정 서술과
    충돌하지 않는다 (몬스터들이 세워둔 경고 팻말 — ASSETS.md 함정 경고 팻말 절) */
export const TRAP_SIGN: string = propTrapSign

/** 주인공 초상화 (96×96) — verdict 리액션 표정 전환 (승인=pleased / 거절=flustered) */
export const HERO_PORTRAITS: Record<StatusVM['portrait'], string> = {
  neutral: portraitNeutral,
  pleased: portraitPleased,
  flustered: portraitFlustered,
}

/** 아이템 카테고리 아이콘 (64×64 투명) — 매칭은 itemCategoryOf (이름 키워드) */
export const ITEM_CATEGORY_ICONS: Record<ItemCategory, string> = {
  potion: itemPotion,
  ore: itemOre,
  key: itemKey,
  lantern: itemLantern,
  gold: itemGold,
  misc: itemMisc,
}

/** 엔딩 삽화 (640×360) — type만 삽화를 가른다 (cause 불문 — decisions/0011) */
export const ENDING_ILLUSTRATIONS: Record<EndingInfo['type'], string> = {
  clear: endingClear,
  gameover: endingGameover,
}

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

const SCENE_2F: Partial<Record<SceneBackgroundKind, string>> = {
  f: scene2fF,
  fl: scene2fFl,
  flr: scene2fFlr,
  l: scene2fL,
  lr: scene2fLr,
  dead: scene2fDead,
  stairs: scene2fStairs,
}

/** 3층은 시작→보스 2칸 구조 — f(심층 통로)·boss(거대 공동)만 필요 */
const SCENE_3F: Partial<Record<SceneBackgroundKind, string>> = {
  f: scene3fF,
  boss: scene3fBoss,
}

const SCENES_BY_FLOOR: Record<1 | 2 | 3, Partial<Record<SceneBackgroundKind, string>>> = {
  1: SCENE_1F,
  2: SCENE_2F,
  3: SCENE_3F,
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
