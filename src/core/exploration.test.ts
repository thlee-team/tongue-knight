import { describe, expect, it } from 'vitest'
import {
  advanceFloor,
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

  it('진입 시 발견 표시와 스냅샷이 쌓인다', () => {
    const state = newGame()
    const nextId = currentFloorMap(state).nodes.find((n) => n.id === state.currentNodeId)!.adjacent[0]
    const { state: after } = moveToNode(state, nextId)
    expect(after.discoveredNodeIds).toContain(nextId)
    expect(after.snapshots.length).toBe(state.snapshots.length + 1)
    expect(after.snapshots.at(-1)!.nodeId).toBe(nextId)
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
})

describe('층 이동', () => {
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
