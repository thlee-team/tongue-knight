// 도착 장소 묘사 선택 — 어느 노드에 도착했을 때 GM이 읽어줄 한 줄.
//
// 스토어가 arrival cue와 함께 로그로 방출한다 (DISPLAY-SPEC 5절 확정 2026-08-08).
// 이전에는 UI(deriveViewModel)가 같은 계산을 해서 합성 발화로 재생기에 밀어 넣었다 —
// 사건은 로그가 나른다는 원칙(4절)에 어긋나고, 기록에도 남지 않았다.
//
// 씬 묘사(scene.description)도 같은 함수를 쓴다 — 표시 두 곳이 어긋나지 않게 한 곳에서
// 계산한다 (UI가 이 모듈을 import — 방향은 UI → store).

import { ambientTextFor } from '@/core/ambient'
import { currentFloorMap } from '@/core/exploration'
import type { GameState } from '@/core/types'
import type { WorldNarrative } from '@/gm/session'

/** 생성물이 비었을 때의 층별 폴백 (구세이브·mock 실패) — GM 3줄이 정상 경로다 */
export const FLOOR_AMBIENT: Record<1 | 2 | 3, string> = {
  1: '버려진 갱도가 어둠 속으로 이어진다. 벽의 곡괭이 자국이 아직 선명하다.',
  2: '광차 선로가 어지럽게 갈라진다. 무너진 구간 사이로 찬 바람이 새어 나온다.',
  3: '천장이 보이지 않는 거대한 공동. 발소리가 오래 울린다.',
}

/** 도착 서술에 필요한 GM 생성물만 (전체 WorldNarrative를 요구하지 않는다) */
export type ArrivalNarrative = Pick<WorldNarrative, 'descriptionDetails' | 'ambientTexts'> | null

/**
 * 현재 노드의 도착 서술. 우선순위:
 * 묘사 노드의 공개된 스텝 → 미탐색 묘사 노드 예고 → 시작·층계 노드 안내 → 앰비언트.
 *
 * `inDescriptionPhase`는 아직 살펴보지 않은 묘사 노드인지 (스토어는 selectPhase를 쓰고,
 * UI는 이미 계산해 둔 phase를 넘긴다 — 같은 사실의 두 표현)
 */
export function arrivalTextFor(
  game: GameState,
  narrative: ArrivalNarrative,
  inDescriptionPhase: boolean,
  canAdvanceFloor: boolean,
): string {
  const node = currentFloorMap(game).nodes.find((n) => n.id === game.currentNodeId)
  if (!node) return ''
  if (node.content.type === 'description') {
    // 살펴보기 결과는 로그만이 아니라 나레이션이 읽어준다 (ali UI 폴리싱 ⑤) —
    // 마지막으로 공개된 스텝 서술을 표시하고, 체인 소진 후에도 노드에 있는 동안 유지한다
    const progress = game.followUpProgress[node.id] ?? 0
    const revealed = progress > 0 ? narrative?.descriptionDetails[node.id]?.[progress - 1] : undefined
    if (revealed) return revealed
    if (inDescriptionPhase) return '눈길을 끄는 것이 있다. 더 살펴볼 수 있을 것 같다.'
  }
  if (node.content.type === 'start' && game.currentFloor === 1)
    return '광산 입구다. 갱도가 어둠 속으로 이어진다.'
  if (node.content.type === 'end' && canAdvanceFloor) return '아래층으로 내려가는 길이 열려 있다.'
  // 특징 없는 자리 — GM이 판마다 만든 3줄을 맵이 나눠 쓴다 (decisions/0022).
  // 어느 노드가 어느 줄인지는 nodeId로 계산하므로 재방문에도 같은 줄이 나온다
  return ambientTextFor(node.id, narrative?.ambientTexts) ?? FLOOR_AMBIENT[game.currentFloor]
}
