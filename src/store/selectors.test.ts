import { beforeEach, describe, expect, it } from 'vitest'
import { useGameStore } from './gameStore'
import {
  selectAdjacentNodeIds,
  selectCanMove,
  selectCanPersuade,
  selectCurrentNode,
  selectPhase,
} from './selectors'
import { createFreeActionState } from '@/core/freeAction'
import { initializeGame } from '@/core/initializeGame'
import { moveToNode } from '@/core/exploration'
import { createSeededRng } from '@/core/rng'
import type { EncounterKind, GameState } from '@/core/types'

function newGame(seed = 42): GameState {
  return initializeGame({ rng: createSeededRng(seed), log: () => {} })
}

/** 특정 종류 인카운터 노드에 서 있는(미해결) 상태 */
function stateAtEncounter(kind: EncounterKind): GameState {
  for (let seed = 0; seed < 100; seed++) {
    const state = newGame(seed)
    for (const floor of state.map) {
      const node = floor.nodes.find((n) => n.content.type === 'encounter' && n.content.kind === kind)
      if (node) return { ...state, currentFloor: floor.floor, currentNodeId: node.id }
    }
  }
  throw new Error(`${kind} 인카운터 시드를 찾지 못함`)
}

function resetStore(partial: Partial<ReturnType<typeof useGameStore.getState>>) {
  useGameStore.setState({
    game: null,
    narrative: null,
    combat: null,
    trapSession: null,
    freeAction: null,
    log: [],
    busy: false,
    ending: null,
    epilogue: null,
    ...partial,
  })
}

beforeEach(() => resetStore({}))

describe('selectPhase — 화면 국면 판별', () => {
  it('게임 없음 → title, 생성 중 → loading', () => {
    expect(selectPhase(useGameStore.getState())).toBe('title')
    resetStore({ busy: true })
    expect(selectPhase(useGameStore.getState())).toBe('loading')
  })

  it('시작 노드 → explore', () => {
    resetStore({ game: newGame() })
    expect(selectPhase(useGameStore.getState())).toBe('explore')
    expect(selectCanMove(useGameStore.getState())).toBe(true)
  })

  it('엔딩 → ending (다른 상태보다 우선)', () => {
    resetStore({ game: newGame(), ending: { type: 'gameover', cause: 'player-death' } })
    expect(selectPhase(useGameStore.getState())).toBe('ending')
  })

  it('전투 세션 진행 중 → combat', () => {
    const game = stateAtEncounter('combat')
    resetStore({
      game,
      combat: { nodeId: game.currentNodeId, monsterId: 'boss', turn: 'player', ap: 3, status: 'ongoing' },
    })
    expect(selectPhase(useGameStore.getState())).toBe('combat')
  })

  it('함정 세션(지각 성공 — 해제 선택 대기) → trap-choice', () => {
    const game = newGame()
    resetStore({
      game,
      trapSession: {
        trapId: 't-x',
        nodeId: game.currentNodeId,
        perception: { kind: 'perception', roll: 15, modifier: 0, total: 15, dc: 10, success: true },
      },
    })
    expect(selectPhase(useGameStore.getState())).toBe('trap-choice')
  })

  it('미해결 함정 노드 → trap-choice, 미해결 전투 노드 → combat (교섭 인카운터 폐지)', () => {
    resetStore({ game: stateAtEncounter('trap') })
    expect(selectPhase(useGameStore.getState())).toBe('trap-choice')
    resetStore({ game: stateAtEncounter('combat'), freeAction: createFreeActionState() })
    expect(selectPhase(useGameStore.getState())).toBe('combat')
  })

  it('해소된 인카운터 노드 → explore', () => {
    const game = stateAtEncounter('trap')
    const resolved = structuredClone(game)
    resolved.resolvedNodeIds.push(game.currentNodeId)
    resetStore({ game: resolved })
    expect(selectPhase(useGameStore.getState())).toBe('explore')
  })

  it('후속 인카운터 대기(pending) → 종류별 국면', () => {
    const game = structuredClone(newGame())
    game.pendingFollowUpEncounter = { kind: 'trap', nodeId: game.currentNodeId, trapId: 't-x' }
    resetStore({ game })
    expect(selectPhase(useGameStore.getState())).toBe('trap-choice')
    expect(selectCanMove(useGameStore.getState())).toBe(false)
  })

  it('묘사 노드: 체인이 남으면 description, 소진하면 explore', () => {
    for (let seed = 0; seed < 100; seed++) {
      const state = newGame(seed)
      for (const floor of state.map) {
        const node = floor.nodes.find((n) => n.content.type === 'description')
        if (!node) continue
        const at = { ...state, currentFloor: floor.floor, currentNodeId: node.id }
        resetStore({ game: at })
        expect(selectPhase(useGameStore.getState())).toBe('description')

        const drained = structuredClone(at)
        drained.followUpProgress[node.id] = 99 // 소진
        resetStore({ game: drained })
        expect(selectPhase(useGameStore.getState())).toBe('explore')
        return
      }
    }
    throw new Error('묘사 노드 시드를 찾지 못함')
  })
})

describe('셀렉터 안정 참조 (리뷰 P1 — 무한 리렌더 방지)', () => {
  it('같은 상태에서 반복 호출하면 같은 참조를 반환한다', () => {
    resetStore({ game: newGame() })
    const s = useGameStore.getState()
    expect(selectAdjacentNodeIds(s)).toBe(selectAdjacentNodeIds(s))
    expect(selectCurrentNode(s)).toBe(selectCurrentNode(s))
    // 게임 없음 상태의 빈 배열도 안정 참조
    resetStore({})
    const empty = useGameStore.getState()
    expect(selectAdjacentNodeIds(empty)).toBe(selectAdjacentNodeIds(empty))
  })
})

describe('selectCanPersuade — 자유행동 입력창 활성 조건', () => {
  it('자유행동 잔여·busy·엔딩을 모두 반영한다', () => {
    const game = stateAtEncounter('combat')
    resetStore({ game, freeAction: createFreeActionState() })
    expect(selectCanPersuade(useGameStore.getState())).toBe(true)

    resetStore({ game, freeAction: createFreeActionState(), busy: true })
    expect(selectCanPersuade(useGameStore.getState())).toBe(false)

    resetStore({ game, freeAction: { phase: 'idle', usesLeft: 0, retriesLeft: null } })
    expect(selectCanPersuade(useGameStore.getState())).toBe(false) // 3회 소진 — 선택지 제거

    resetStore({ game, freeAction: { phase: 'rejected', usesLeft: 3, retriesLeft: 1 } })
    expect(selectCanPersuade(useGameStore.getState())).toBe(true) // 재시도 가능
  })
})

describe('loadFrom — 로드 직후 인카운터 재발동 (갇힘 방지)', () => {
  it('전투 인카운터 진입 직전 로드 시 전투 세션이 복구된다', () => {
    const game = stateAtEncounter('combat')
    // 인접 노드에서 실제 진입해 lastNodeEntry를 전투 노드로 만든다
    const floor = game.map[game.currentFloor - 1]
    const node = floor.nodes.find((n) => n.id === game.currentNodeId)!
    const entered = moveToNode({ ...game, currentNodeId: node.adjacent[0] }, node.id)
    expect(entered.ok).toBe(true)

    resetStore({ game: entered.state, ending: { type: 'gameover', cause: 'player-death' }, epilogue: '사망' })
    useGameStore.getState().loadFrom('encounter-entry')

    const s = useGameStore.getState()
    expect(s.ending).toBeNull()
    expect(s.game!.currentNodeId).toBe(node.id)
    expect(s.combat).not.toBeNull() // 전투 세션 재시작
    expect(s.freeAction).not.toBeNull()
    expect(selectPhase(s)).toBe('combat')
  })

  it('함정 인카운터 진입 직전 로드 시 함정이 재발동된다 (지각 자동 — RULES.md 5절)', () => {
    const game = stateAtEncounter('trap')
    const floor = game.map[game.currentFloor - 1]
    const node = floor.nodes.find((n) => n.id === game.currentNodeId)!
    const entered = moveToNode({ ...game, currentNodeId: node.adjacent[0] }, node.id)

    resetStore({ game: entered.state, ending: { type: 'gameover', cause: 'player-death' } })
    useGameStore.getState().loadFrom('encounter-entry')

    const s = useGameStore.getState()
    expect(s.combat).toBeNull()
    if (s.trapSession) {
      // 지각 성공 — 해제 선택 대기
      expect(selectPhase(s)).toBe('trap-choice')
    } else {
      // 지각 실패 — 회피 판정까지 자동 해소 (선택 없음)
      expect(s.game!.resolvedNodeIds).toContain(node.id)
      expect(selectPhase(s)).toBe('explore')
    }
  })
})
