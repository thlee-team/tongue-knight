import { describe, expect, it } from 'vitest'
import { captureState, loadSave } from './snapshot'
import { advanceFloor, currentFloorMap, markEncounterResolved, moveToNode } from './exploration'
import { initializeGame } from './initializeGame'
import { createSeededRng } from './rng'
import type { GameState } from './types'

function newGame(seed = 42): GameState {
  return initializeGame({ rng: createSeededRng(seed), log: () => {} })
}

/** 시작 노드에서 endNode까지 BFS 경로대로 실제 이동 */
function walkToEndNode(state: GameState): GameState {
  const floor = currentFloorMap(state)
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
    current = result.state
    // 경로상 인카운터는 해소하고 진행 (미해결 인카운터 위에서는 이동 차단)
    if (result.triggered) current = markEncounterResolved(current, nodeId)
  }
  return current
}

describe('captureState', () => {
  it('saves를 제외한 깊은 복사를 만든다', () => {
    const state = newGame()
    const captured = captureState(state)
    expect('saves' in captured).toBe(false)
    expect(captured.player).toEqual(state.player)
    expect(captured.player).not.toBe(state.player) // 깊은 복사
  })
})

describe('loadSave — 사망 후 로드 지점 3종 (RULES.md 9절)', () => {
  function damagedAtFloor2(): { state: GameState; entryNodeId: string } {
    let state = newGame()
    state = advanceFloor(walkToEndNode(state)) // 2층 진입
    const nextId = currentFloorMap(state).nodes.find((n) => n.id === state.currentNodeId)!.adjacent[0]
    state = moveToNode(state, nextId).state // 2층 두 번째 노드 진입 (여기서 사망했다 치자)
    const entryNodeId = state.currentNodeId
    state = structuredClone(state)
    state.player.hp = 0
    return { state, entryNodeId }
  }

  it('인카운터 진입 직전 — 진입 시점 상태(HP 포함)로 복원된다', () => {
    const { state, entryNodeId } = damagedAtFloor2()
    const loaded = loadSave(state, 'encounter-entry')
    expect(loaded.currentNodeId).toBe(entryNodeId)
    expect(loaded.player.hp).toBe(30) // 진입 시점 HP
    expect(loaded.currentFloor).toBe(2)
  })

  it('해당 층 처음 — 층 시작 노드 최초 진입 시점으로 복원된다', () => {
    const { state } = damagedAtFloor2()
    const loaded = loadSave(state, 'floor-start')
    expect(loaded.currentFloor).toBe(2)
    expect(loaded.currentNodeId).toBe(state.map[1].startNodeId)
    expect(loaded.player.hp).toBe(30)
  })

  it('처음부터 — 게임 시작 시점으로 복원된다', () => {
    const { state } = damagedAtFloor2()
    const loaded = loadSave(state, 'game-start')
    expect(loaded.currentFloor).toBe(1)
    expect(loaded.currentNodeId).toBe(state.map[0].startNodeId)
    expect(loaded.discoveredNodeIds).toEqual([state.map[0].startNodeId])
    expect(loaded.playHistory.reachedFloor).toBe(1)
  })

  it('로드 후에도 세이브 슬롯이 유지되어 재로드가 가능하다', () => {
    const { state } = damagedAtFloor2()
    const loaded = loadSave(state, 'encounter-entry')
    expect(loaded.saves.gameStart).toBeDefined()
    const reloaded = loadSave(loaded, 'game-start')
    expect(reloaded.currentFloor).toBe(1)
  })

  it('저장이 없는 로드 지점은 던진다', () => {
    const state = newGame()
    const broken = structuredClone(state)
    delete broken.saves.floorStart[1]
    expect(() => loadSave(broken, 'floor-start')).toThrow()
  })
})

describe('loadSave — 스펙 게이트 (시드 fan-out, RULES.md 9절)', () => {
  it('시드 10개: 1층 한 칸 이동 후 사망해도 로드 지점 3종이 모두 복원된다', () => {
    for (let seed = 0; seed < 10; seed++) {
      const ctx = `seed=${seed}`
      let state = newGame(seed)
      const startId = state.currentNodeId
      const nextId = currentFloorMap(state).nodes.find((n) => n.id === startId)!.adjacent[0]
      state = moveToNode(state, nextId).state
      state = structuredClone(state)
      state.player.hp = 0 // 사망

      const entry = loadSave(state, 'encounter-entry')
      expect(entry.currentNodeId, ctx).toBe(nextId)
      expect(entry.player.hp, ctx).toBe(30)

      const floorStart = loadSave(state, 'floor-start')
      expect(floorStart.currentNodeId, ctx).toBe(startId)
      expect(floorStart.player.hp, ctx).toBe(30)

      const gameStart = loadSave(state, 'game-start')
      expect(gameStart.currentNodeId, ctx).toBe(startId)
      expect(gameStart.player.hp, ctx).toBe(30)
      expect(gameStart.discoveredNodeIds, ctx).toEqual([startId])
    }
  })
})

describe('로드 후 층 재진입 시 floorStart 갱신 (RULES.md 9절)', () => {
  it('이전 타임라인의 층 시작 스냅샷이 남지 않는다', () => {
    // 1차 타임라인: HP를 깎은 채 2층 진입 → floorStart[2]에 낮은 HP가 저장됨
    let state = walkToEndNode(newGame())
    state = structuredClone(state)
    state.player.hp = 20
    state = advanceFloor(state)
    expect(state.saves.floorStart[2]!.player.hp).toBe(20)

    // 사망 → 처음부터 로드 → 2차 타임라인: 만피로 다시 2층 진입
    state = structuredClone(state)
    state.player.hp = 0
    let reborn = loadSave(state, 'game-start')
    reborn = advanceFloor(walkToEndNode(reborn))

    // floorStart[2]는 현재 타임라인(만피)으로 덮어써져야 한다
    expect(reborn.saves.floorStart[2]!.player.hp).toBe(30)
    expect(loadSave(reborn, 'floor-start').player.hp).toBe(30)
  })
})

describe('진입 스냅샷은 인카운터 발동 전 상태를 담는다 (RULES.md 9절)', () => {
  it('전투 피해 후에도 lastNodeEntry는 진입 시 HP를 유지한다', () => {
    let state = newGame()
    const nextId = currentFloorMap(state).nodes.find((n) => n.id === state.currentNodeId)!.adjacent[0]
    state = moveToNode(state, nextId).state
    const damaged = structuredClone(state)
    damaged.player.hp = 3 // 인카운터에서 피해를 입었다 치자
    expect(damaged.saves.lastNodeEntry.player.hp).toBe(30)
  })
})
