import { describe, expect, it } from 'vitest'
import {
  abandonNegotiation,
  advanceFloor,
  canAbandonNegotiation,
  canAdvanceFloor,
  currentFloorMap,
  isEncounterResolved,
  markEncounterResolved,
  moveToNode,
} from './exploration'
import { initializeGame } from './initializeGame'
import { createSeededRng } from './rng'
import type { GameState } from './types'

function newGame(seed = 42): GameState {
  return initializeGame({ rng: createSeededRng(seed), log: () => {} })
}

/** 시작 노드에서 BFS 순서로 endNode까지 실제 이동을 반복한다 */
function walkToEndNode(state: GameState): GameState {
  const floor = currentFloorMap(state)
  // BFS로 경로 계산
  const prev = new Map<string, string>()
  const queue = [state.currentNodeId]
  const seen = new Set(queue)
  while (queue.length > 0) {
    const id = queue.shift()!
    if (id === floor.endNodeId) break
    for (const next of floor.nodes.find((n) => n.id === id)!.adjacent) {
      if (!seen.has(next)) {
        seen.add(next)
        prev.set(next, id)
        queue.push(next)
      }
    }
  }
  const path: string[] = []
  for (let id = floor.endNodeId; id !== state.currentNodeId; id = prev.get(id)!) path.unshift(id)

  let current = state
  for (const nodeId of path) {
    const result = moveToNode(current, nodeId)
    expect(result.ok).toBe(true)
    current = result.state
    // 경로상 인카운터는 해소하고 진행 (미해결 인카운터 위에서는 이동 차단)
    if (result.triggered) current = markEncounterResolved(current, nodeId)
  }
  return current
}

describe('moveToNode', () => {
  it('인접 노드로만 이동할 수 있다', () => {
    const state = newGame()
    const floor = currentFloorMap(state)
    const startNode = floor.nodes.find((n) => n.id === state.currentNodeId)!

    const ok = moveToNode(state, startNode.adjacent[0])
    expect(ok.ok).toBe(true)
    expect(ok.state.currentNodeId).toBe(startNode.adjacent[0])

    const notAdjacent = floor.nodes.find((n) => n.id !== state.currentNodeId && !startNode.adjacent.includes(n.id))!
    expect(moveToNode(state, notAdjacent.id)).toMatchObject({ ok: false, error: 'not-adjacent' })
    expect(moveToNode(state, 'no-such-node')).toMatchObject({ ok: false, error: 'unknown-node' })
  })

  it('원본 상태를 변경하지 않는다', () => {
    const state = newGame()
    const before = structuredClone(state)
    moveToNode(state, currentFloorMap(state).nodes.find((n) => n.id === state.currentNodeId)!.adjacent[0])
    expect(state).toEqual(before)
  })

  it('진입 시 발견 표시와 진입 스냅샷이 저장된다', () => {
    const state = newGame()
    const nextId = currentFloorMap(state).nodes.find((n) => n.id === state.currentNodeId)!.adjacent[0]
    const { state: after } = moveToNode(state, nextId)
    expect(after.discoveredNodeIds).toContain(nextId)
    expect(after.saves.lastNodeEntry.currentNodeId).toBe(nextId)
  })

  it('역방향 이동이 가능하다 (양방향 그래프)', () => {
    const state = newGame()
    const startId = state.currentNodeId
    const nextId = currentFloorMap(state).nodes.find((n) => n.id === startId)!.adjacent[0]
    const forward = moveToNode(state, nextId)
    const back = moveToNode(forward.state, startId)
    expect(back.ok).toBe(true)
    expect(back.state.currentNodeId).toBe(startId)
  })

  it('인카운터 노드 진입 시 발동하고, 해소된 노드는 재발동하지 않는다', () => {
    // 여러 시드에서 인카운터 인접 사례를 찾아 검증
    for (let seed = 0; seed < 50; seed++) {
      const state = newGame(seed)
      const floor = currentFloorMap(state)
      const encounterNode = floor.nodes.find((n) => n.content.type === 'encounter')
      if (!encounterNode) continue
      // 인카운터 노드 옆 노드에서 진입하는 상황을 구성
      const neighborId = encounterNode.adjacent[0]
      const staged: GameState = { ...state, currentNodeId: neighborId }

      const result = moveToNode(staged, encounterNode.id)
      expect(result.ok).toBe(true)
      expect(result.triggered).toMatchObject({ nodeId: encounterNode.id })

      const resolved = markEncounterResolved(result.state, encounterNode.id)
      expect(isEncounterResolved(resolved, encounterNode.id)).toBe(true)
      const again = moveToNode({ ...resolved, currentNodeId: neighborId }, encounterNode.id)
      expect(again.triggered).toBeUndefined()
      return
    }
    throw new Error('인카운터 노드가 있는 시드를 찾지 못함')
  })

  it('미해결 인카운터 위에서는 이동이 차단되고, 해소 후 이동할 수 있다', () => {
    for (let seed = 0; seed < 50; seed++) {
      const state = newGame(seed)
      const floor = currentFloorMap(state)
      const encounterNode = floor.nodes.find((n) => n.content.type === 'encounter')
      if (!encounterNode) continue
      const ctx = `seed=${seed} node=${encounterNode.id}`
      const neighborId = encounterNode.adjacent[0]
      const entered = moveToNode({ ...state, currentNodeId: neighborId }, encounterNode.id)
      expect(entered.triggered, ctx).toBeDefined()

      // 해소 없이 벗어나려는 시도는 거부된다 (인카운터 스킵 방지)
      const escape = moveToNode(entered.state, neighborId)
      expect(escape, ctx).toMatchObject({ ok: false, error: 'encounter-unresolved' })

      // 해소하면 이동 가능
      const resolved = markEncounterResolved(entered.state, encounterNode.id)
      expect(moveToNode(resolved, neighborId).ok, ctx).toBe(true)
      return
    }
    throw new Error('인카운터 노드가 있는 시드를 찾지 못함')
  })
})

describe('이동 — 스펙 게이트 (시드 fan-out, RULES.md 8·9절)', () => {
  it('시드 30개: 시작 노드의 모든 인접 이동에서 진입 처리 불변식을 지킨다', () => {
    for (let seed = 0; seed < 30; seed++) {
      const state = newGame(seed)
      const floor = currentFloorMap(state)
      const start = floor.nodes.find((n) => n.id === state.currentNodeId)!
      for (const adjacentId of start.adjacent) {
        const ctx = `seed=${seed} node=${adjacentId}`
        const result = moveToNode(state, adjacentId)
        expect(result.ok, ctx).toBe(true)
        expect(result.state.currentNodeId, ctx).toBe(adjacentId)
        expect(result.state.discoveredNodeIds, ctx).toContain(adjacentId) // 8절 오토맵 발견
        expect(result.state.saves.lastNodeEntry.currentNodeId, ctx).toBe(adjacentId) // 9절 진입 스냅샷
        // 인카운터 노드에서만 발동한다
        const node = floor.nodes.find((n) => n.id === adjacentId)!
        if (node.content.type === 'encounter') expect(result.triggered, ctx).toBeDefined()
        else expect(result.triggered, ctx).toBeUndefined()
      }
      expect(moveToNode(state, 'no-such-node').ok, `seed=${seed}`).toBe(false)
    }
  })
})

describe('abandonNegotiation — 교섭 물러서기 (RULES.md 3·6절, 소프트락 방지)', () => {
  it('현재 노드의 미해결 교섭을 결렬 종결(해소)한다', () => {
    for (let seed = 0; seed < 50; seed++) {
      const state = newGame(seed)
      for (const floor of state.map) {
        const node = floor.nodes.find((n) => n.content.type === 'encounter' && n.content.kind === 'negotiation')
        if (!node) continue
        const staged: GameState = { ...state, currentFloor: floor.floor, currentNodeId: node.id }
        expect(canAbandonNegotiation(staged)).toBe(true)
        const result = abandonNegotiation(staged)
        expect(result.ok).toBe(true)
        expect(isEncounterResolved(result.state, node.id)).toBe(true) // 재발동 없음
        // 해소 후에는 다시 물러설 대상이 없다
        expect(canAbandonNegotiation(result.state)).toBe(false)
        expect(abandonNegotiation(result.state).ok).toBe(false)
        return
      }
    }
    throw new Error('교섭 인카운터 시드를 찾지 못함')
  })

  it('pending 후속 교섭도 물러서기로 해소된다 (이동 차단 해제)', () => {
    const state = structuredClone(newGame())
    state.pendingFollowUpEncounter = { kind: 'negotiation', nodeId: state.currentNodeId, monsterId: 'm-x' }
    expect(canAbandonNegotiation(state)).toBe(true)
    const result = abandonNegotiation(state)
    expect(result.ok).toBe(true)
    expect(result.state.pendingFollowUpEncounter).toBeNull()
  })

  it('교섭이 아닌 상황(전투·함정·일반 노드)에서는 물러설 수 없다', () => {
    const state = newGame() // 시작 노드
    expect(canAbandonNegotiation(state)).toBe(false)
    expect(abandonNegotiation(state)).toMatchObject({ ok: false })

    const pendingTrap = structuredClone(state)
    pendingTrap.pendingFollowUpEncounter = { kind: 'trap', nodeId: state.currentNodeId, trapId: 't-x' }
    expect(canAbandonNegotiation(pendingTrap)).toBe(false)
  })
})

describe('층 이동 (RULES.md 8절)', () => {
  it('End Node에서만 다음 층으로 이동할 수 있다', () => {
    const state = newGame()
    expect(canAdvanceFloor(state)).toBe(false)
    expect(() => advanceFloor(state)).toThrow()

    const atEnd = walkToEndNode(state)
    expect(canAdvanceFloor(atEnd)).toBe(true)
    const floor2 = advanceFloor(atEnd)
    expect(floor2.currentFloor).toBe(2)
    expect(floor2.currentNodeId).toBe(floor2.map[1].startNodeId)
    expect(floor2.playHistory.reachedFloor).toBe(2)
  })

  it('3층(최상층) End Node에서는 층 이동이 불가하다', () => {
    let state = newGame()
    state = advanceFloor(walkToEndNode(state)) // 2층
    state = advanceFloor(walkToEndNode(state)) // 3층
    expect(state.currentFloor).toBe(3)
    const atBoss = walkToEndNode(state) // 보스 노드
    expect(canAdvanceFloor(atBoss)).toBe(false)
  })
})
