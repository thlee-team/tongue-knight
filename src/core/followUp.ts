// 묘사 후속 콘텐츠 진행 (RULES.md 0절)
// - 묘사의 리액션(핫스팟 선택)이 후속을 발동한다: 묘사/이벤트/인카운터/꽝
// - 이벤트는 판정 없이 결과 확정 — 확정 보상을 core가 지급한다
// - 서술 텍스트·리액션 선택지는 GM 몫. core는 상태 전이와 발동 결과만 담당한다.
// - 같은 후속을 중복 진행하지 않는 흐름 제어(리액션 1회 소비)는 호출자(스토어) 몫.

import type { FollowUpContent, GameState, Item } from './types'
import type { TriggeredEncounter } from './exploration'

export type FollowUpOutcome =
  | { type: 'description'; next: FollowUpContent } // 다음 리액션으로 이어짐
  | { type: 'event'; reward: Item; delivered: 'inventory' | 'node' } // 확정 보상 지급 결과
  | { type: 'encounter'; triggered: TriggeredEncounter } // 전투/함정/교섭 발동 — 각 모듈로 해소
  | { type: 'none' } // 꽝 — 종결

/**
 * 후속 콘텐츠 한 단계 진행.
 * - 이벤트 보상은 인벤토리 빈 칸에 지급, 가득 차면 현재 노드에 남긴다 (7절 6칸 상한,
 *   회수는 pickupTreasure)
 * - 인카운터는 발동 정보만 반환 — 해소는 combat/trap/자유행동 모듈이 담당
 */
export function advanceFollowUp(
  state: GameState,
  followUp: FollowUpContent,
): { state: GameState; outcome: FollowUpOutcome } {
  switch (followUp.type) {
    case 'description':
      return { state, outcome: { type: 'description', next: followUp.followUp } }
    case 'event': {
      const next = structuredClone(state)
      const slot = next.player.inventory.findIndex((s) => s === null)
      if (slot !== -1) {
        next.player.inventory[slot] = followUp.reward
        return { state: next, outcome: { type: 'event', reward: followUp.reward, delivered: 'inventory' } }
      }
      const node = next.map[next.currentFloor - 1].nodes.find((n) => n.id === next.currentNodeId)!
      node.treasure.push(followUp.reward)
      return { state: next, outcome: { type: 'event', reward: followUp.reward, delivered: 'node' } }
    }
    case 'encounter':
      return {
        state,
        outcome: {
          type: 'encounter',
          triggered: {
            kind: followUp.kind,
            nodeId: state.currentNodeId,
            monsterId: followUp.monsterId,
            trapId: followUp.trapId,
          },
        },
      }
    case 'none':
      return { state, outcome: { type: 'none' } }
  }
}
