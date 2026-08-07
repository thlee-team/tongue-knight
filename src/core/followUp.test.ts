import { describe, expect, it } from 'vitest'
import { advanceFollowUp } from './followUp'
import { markEncounterResolved, moveToNode } from './exploration'
import { addItem } from './inventory'
import { stackLimit } from './itemCatalog'
import { initializeGame } from './initializeGame'
import { loadSave } from './snapshot'
import { createSeededRng } from './rng'
import type { FollowUpContent, GameState } from './types'

function newGame(seed = 42): GameState {
  const state = initializeGame({ rng: createSeededRng(seed), log: () => {} })
  // 시작 지급 골드를 비운다 — 보상 지급 수를 인벤토리 개수로 세는 테스트라 빈 판 전제
  state.player.inventory.fill(null)
  return state
}

function chainSteps(followUp: FollowUpContent): FollowUpContent[] {
  return followUp.type === 'description' ? [followUp, ...chainSteps(followUp.followUp)] : [followUp]
}

/** 시드를 훑어 특정 타입 스텝을 포함한 묘사 노드에 서 있는 상태를 찾는다 */
function stateAtFollowUp(type: FollowUpContent['type'], startSeed = 0): GameState {
  for (let seed = startSeed; seed < startSeed + 100; seed++) {
    const state = newGame(seed)
    for (const floor of state.map) {
      for (const node of floor.nodes) {
        if (node.content.type !== 'description') continue
        if (chainSteps(node.content.followUp).some((s) => s.type === type)) {
          return { ...state, currentFloor: floor.floor, currentNodeId: node.id }
        }
      }
    }
  }
  throw new Error(`${type} 후속을 가진 시드를 찾지 못함`)
}

/** 같은 판에서 이벤트 후속을 가진 **다른** 묘사 노드로 옮긴다 (진행 포인터는 노드별이다) */
function pickAnotherEventNode(
  state: GameState,
  exclude: string,
): Pick<GameState, 'currentFloor' | 'currentNodeId'> {
  for (const floor of state.map) {
    for (const node of floor.nodes) {
      if (node.id === exclude || node.content.type !== 'description') continue
      if (chainSteps(node.content.followUp).some((s) => s.type === 'event')) {
        return { currentFloor: floor.floor, currentNodeId: node.id }
      }
    }
  }
  throw new Error('이벤트 후속을 가진 다른 노드를 찾지 못함')
}

/** 체인을 끝(소진 또는 인카운터)까지 진행 */
function drainChain(state: GameState): { state: GameState; outcomes: ReturnType<typeof advanceFollowUp>['outcome'][] } {
  const outcomes: ReturnType<typeof advanceFollowUp>['outcome'][] = []
  let current = state
  for (let guard = 10; guard > 0; guard--) {
    const result = advanceFollowUp(current)
    current = result.state
    outcomes.push(result.outcome)
    if (result.outcome.type !== 'description') break
  }
  return { state: current, outcomes }
}

describe('advanceFollowUp — 스펙 게이트 (RULES.md 0절)', () => {
  it('이벤트 보상은 정확히 1회만 지급된다 — 재호출·소진 후 재진입 모두 (중복 방지)', () => {
    const state = stateAtFollowUp('event')
    const { state: after } = drainChain(state)
    const granted = after.player.inventory.filter(Boolean).length + countNodeTreasureGain(state, after)
    expect(granted).toBe(1) // 체인당 이벤트는 종결 스텝 1개

    // 소진 후 재호출 — 추가 지급 없음
    const again = advanceFollowUp(after)
    expect(again.outcome.type).toBe('exhausted')
    expect(again.state.player.inventory.filter(Boolean).length).toBe(after.player.inventory.filter(Boolean).length)
  })

  // Codex 리뷰 P1 (PR #52): 보상을 빈 칸에 직접 꽂으면 같은 보상을 두 번 받을 때
  // 한 칸씩 먹으면서 스택 상한도 여러 슬롯으로 우회한다. addItem 경로를 타야 한다
  it('같은 보상을 두 번 받으면 한 칸에 쌓이고, 상한을 슬롯으로 우회하지 못한다', () => {
    const first = stateAtFollowUp('event')
    const { state: afterFirst, outcomes } = drainChain(first)
    const reward = outcomes.find((o) => o.type === 'event')!
    if (reward.type !== 'event') throw new Error('이벤트 보상을 찾지 못함')
    expect(afterFirst.player.inventory.filter(Boolean)).toHaveLength(1)

    // 같은 판의 다른 이벤트 노드를 밟은 셈 치고 한 번 더 지급 — 진행 포인터는 노드별이라
    // 같은 상태에서 다른 노드로 옮겨 체인을 돌린다
    const another: GameState = { ...afterFirst, ...pickAnotherEventNode(afterFirst, afterFirst.currentNodeId) }
    const { state: afterSecond } = drainChain(another)
    const slots = afterSecond.player.inventory.filter(Boolean)
    expect(slots, '같은 품목이 두 칸을 먹으면 병합 경로를 안 탄 것이다').toHaveLength(1)
    expect(slots[0]!.count).toBe(2)

    // 상한까지 채운 뒤 또 받아도 상한을 넘지 않는다
    const full = afterSecond
    full.player.inventory[0]!.count = stackLimit(full.player.inventory[0]!)
    const third: GameState = { ...full, ...pickAnotherEventNode(full, full.currentNodeId) }
    const { state: afterThird } = drainChain(third)
    const stacked = afterThird.player.inventory.find((s) => s?.id === reward.reward.id)!
    expect(stacked.count).toBe(stackLimit(stacked))
  })

  it('인벤토리가 가득 차면 보상이 현재 노드에 남는다 (7절 6칸 상한)', () => {
    let state = stateAtFollowUp('event')
    for (let i = 0; i < 6; i++) state = addItem(state, { id: `fill${i}`, name: `채움${i}`, type: 'normal', stackable: false }).state
    const { state: after, outcomes } = drainChain(state)
    const event = outcomes.find((o) => o.type === 'event')
    expect(event).toBeDefined()
    if (event?.type === 'event') {
      expect(event.delivered).toBe('node')
      const node = after.map[after.currentFloor - 1].nodes.find((n) => n.id === after.currentNodeId)!
      expect(node.treasure.map((t) => t.id)).toContain(event.reward.id)
    }
  })

  it('세이브/로드와 일관된다 — 진행 포인터가 스냅샷에 포함되어 타임라인이 갈라지지 않는다', () => {
    const state = stateAtFollowUp('event')
    // 진입 스냅샷을 현재 노드 기준으로 만들기 위해 인접 노드에서 실제 진입
    const floor = state.map[state.currentFloor - 1]
    const target = floor.nodes.find((n) => n.id === state.currentNodeId)!
    const staged = { ...state, currentNodeId: target.adjacent[0] }
    const entered = moveToNode(staged, target.id)
    expect(entered.ok).toBe(true)

    const consumed = drainChain(entered.state).state
    const loaded = loadSave(consumed, 'encounter-entry') // 진입 직전으로 로드
    // 로드하면 보상도, 진행 포인터도 진입 시점으로 함께 되돌아간다 (복제 불가)
    expect(loaded.followUpProgress[target.id] ?? 0).toBe(0)
    expect(loaded.player.inventory.filter(Boolean).length).toBe(0)
  })

  it('후속 인카운터 발동 중에는 이동이 차단되고, 해소하면 풀린다', () => {
    const state = stateAtFollowUp('encounter')
    const { state: after, outcomes } = drainChain(state)
    const encounter = outcomes.find((o) => o.type === 'encounter')
    expect(encounter).toBeDefined()
    if (encounter?.type !== 'encounter') return

    expect(after.pendingFollowUpEncounter).toEqual(encounter.triggered)

    // 이동 차단 (묘사 노드 위지만 후속 인카운터가 미해결)
    const node = after.map[after.currentFloor - 1].nodes.find((n) => n.id === after.currentNodeId)!
    const escape = moveToNode(after, node.adjacent[0])
    expect(escape).toMatchObject({ ok: false, error: 'encounter-unresolved' })

    // 발동 중에는 후속 추가 진행도 불가
    expect(() => advanceFollowUp(after)).toThrow()

    // 해소(전투 종결·도망, 함정 적용, 교섭 종결이 부르는 경로)하면 이동 가능
    const resolved = markEncounterResolved(after, node.id)
    expect(resolved.pendingFollowUpEncounter).toBeNull()
    expect(moveToNode(resolved, node.adjacent[0]).ok).toBe(true)
  })

  it('묘사 노드가 아니면 던진다', () => {
    const state = newGame() // 시작 노드는 start
    expect(() => advanceFollowUp(state)).toThrow()
  })

  it('시드 30개: 모든 묘사 체인이 유한하게 소진되고 스텝 타입이 콘텐츠와 일치한다', () => {
    for (let seed = 0; seed < 30; seed++) {
      const state = newGame(seed)
      for (const floor of state.map) {
        for (const node of floor.nodes) {
          if (node.content.type !== 'description') continue
          const ctx = `seed=${seed} node=${node.id}`
          const expected = chainSteps(node.content.followUp).map((s) => s.type)
          let current: GameState = { ...state, currentFloor: floor.floor, currentNodeId: node.id }
          const seen: string[] = []
          for (let guard = 10; guard > 0; guard--) {
            const result = advanceFollowUp(current)
            if (result.outcome.type === 'exhausted') break
            seen.push(result.outcome.type)
            current = result.state
            // 인카운터는 해소해야 다음 진행 가능
            if (result.outcome.type === 'encounter') current = markEncounterResolved(current, node.id)
            if (result.outcome.type !== 'description') break
          }
          expect(seen, ctx).toEqual(expected)
        }
      }
    }
  })
})

/** 진행 전후 현재 노드 treasure 증가량 */
function countNodeTreasureGain(before: GameState, after: GameState): number {
  const nodeBefore = before.map[before.currentFloor - 1].nodes.find((n) => n.id === before.currentNodeId)!
  const nodeAfter = after.map[after.currentFloor - 1].nodes.find((n) => n.id === after.currentNodeId)!
  return nodeAfter.treasure.length - nodeBefore.treasure.length
}
