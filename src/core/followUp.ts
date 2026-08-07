// 묘사 후속 콘텐츠 진행 (RULES.md 0절)
// - 묘사의 리액션(핫스팟 선택)이 후속을 발동한다: 묘사/이벤트/인카운터/꽝
// - 진행 포인터(followUpProgress)와 발동 중 인카운터(pendingFollowUpEncounter)를
//   GameState가 소유한다 — 이벤트 중복 지급 방지·이동 차단·세이브/로드가 일관되도록
//   호출자(스토어)에 흐름 제어를 맡기지 않는다.
// - 서술 텍스트·리액션 선택지는 GM 몫. core는 상태 전이와 발동 결과만 담당한다.

import type { FollowUpContent, GameState, Item, TriggeredEncounter } from './types'
import { addItem } from './inventory'

export type FollowUpOutcome =
  | { type: 'description' } // 묘사가 이어진다 — 다음 리액션 시 다시 advanceFollowUp
  | { type: 'event'; reward: Item; delivered: 'inventory' | 'node' } // 확정 보상 지급 결과
  | { type: 'encounter'; triggered: TriggeredEncounter } // 발동 — 해소 전 이동 차단
  | { type: 'none' } // 꽝 — 종결
  | { type: 'exhausted' } // 체인 소진 — 더 진행할 후속 없음 (재진입 시 재지급 없음)

/** 후속 체인 총 스텝 수 (선형 구조 — 0절). 진행 포인터와 비교해 소진 여부를 판단한다 */
export function followUpChainLength(followUp: FollowUpContent): number {
  return followUp.type === 'description' ? 1 + followUpChainLength(followUp.followUp) : 1
}

/**
 * 현재 노드(묘사)의 후속을 한 스텝 진행하고 진행 포인터를 전진시킨다.
 * - 이벤트 보상은 인벤토리 빈 칸에 지급, 가득 차면 현재 노드에 남긴다 (7절 6칸 상한,
 *   회수는 pickupTreasure). 포인터가 전진하므로 재호출해도 중복 지급되지 않는다
 * - 인카운터는 pendingFollowUpEncounter에 기록 — markEncounterResolved(해당 노드)가 푼다
 */
export function advanceFollowUp(state: GameState): { state: GameState; outcome: FollowUpOutcome } {
  const node = state.map[state.currentFloor - 1].nodes.find((n) => n.id === state.currentNodeId)!
  if (node.content.type !== 'description') {
    throw new Error(`묘사 노드가 아님: ${node.id} (${node.content.type})`)
  }
  if (state.pendingFollowUpEncounter !== null) {
    throw new Error(`미해결 후속 인카운터 진행 중: ${state.pendingFollowUpEncounter.nodeId}`)
  }

  // 진행 포인터 위치의 스텝 찾기 (체인은 묘사로만 이어지는 유한 선형 구조 — 0절)
  const progress = state.followUpProgress[node.id] ?? 0
  let step: FollowUpContent | null = node.content.followUp
  for (let i = 0; i < progress && step; i++) {
    step = step.type === 'description' ? step.followUp : null
  }
  if (!step) return { state, outcome: { type: 'exhausted' } }

  const next = structuredClone(state)
  next.followUpProgress[node.id] = progress + 1

  switch (step.type) {
    case 'description':
      return { state: next, outcome: { type: 'description' } }
    case 'none':
      return { state: next, outcome: { type: 'none' } }
    case 'event': {
      // 빈 칸에 꽂지 않고 addItem을 탄다 (Codex 리뷰 P1 PR #52) — 같은 보상을 두 번
      // 받으면 스택으로 합쳐져야 하고, 스택 상한도 그 경로에서만 걸린다. 직접 꽂으면
      // 한 칸씩 먹으면서 상한을 여러 슬롯으로 우회한다
      const added = addItem(next, step.reward)
      if (added.ok) {
        return { state: added.state, outcome: { type: 'event', reward: step.reward, delivered: 'inventory' } }
      }
      const nextNode = next.map[next.currentFloor - 1].nodes.find((n) => n.id === next.currentNodeId)!
      nextNode.treasure.push(step.reward)
      return { state: next, outcome: { type: 'event', reward: step.reward, delivered: 'node' } }
    }
    case 'encounter': {
      const triggered: TriggeredEncounter = {
        kind: step.kind,
        nodeId: next.currentNodeId,
        monsterId: step.monsterId,
        trapId: step.trapId,
      }
      next.pendingFollowUpEncounter = triggered
      return { state: next, outcome: { type: 'encounter', triggered } }
    }
  }
}
