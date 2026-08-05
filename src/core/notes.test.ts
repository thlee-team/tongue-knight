import { describe, expect, it } from 'vitest'
import {
  addNote,
  collectClueAtCurrentNode,
  recordApprovedAction,
  recordPersuadedMonster,
  recordPersuasion,
} from './notes'
import { initializeGame } from './initializeGame'
import { createSeededRng } from './rng'
import type { GameState } from './types'

function newGame(seed = 42): GameState {
  return initializeGame({ rng: createSeededRng(seed), log: () => {} })
}

/** 단서가 배치된 노드에 서 있는 상태를 구성 */
function stateAtClueNode(): GameState {
  const state = newGame()
  for (const floor of state.map) {
    const node = floor.nodes.find((n) => n.clueId)
    if (node) return { ...state, currentFloor: floor.floor, currentNodeId: node.id }
  }
  throw new Error('단서 배치 노드가 없음')
}

describe('collectClueAtCurrentNode', () => {
  it('단서를 획득하면 노트에 서술이 기록되고 수집 표시된다 — 식별자 원문 노출 금지 (ali 피드백)', () => {
    const state = stateAtClueNode()
    const clueId = state.clues.find((c) => state.map.some((f) => f.nodes.some((n) => n.id === state.currentNodeId && n.clueId === c.id)))!.id
    const { state: after, collected } = collectClueAtCurrentNode(state, {
      [clueId]: '벽에 "월급날이 대체 언제야"라는 낙서가 새겨져 있다.',
    })
    expect(collected).toBeDefined()
    expect(collected!.collected).toBe(true)
    expect(after.notes).toHaveLength(1)
    expect(after.notes[0]).toBe('단서: 벽에 "월급날이 대체 언제야"라는 낙서가 새겨져 있다.')
    expect(after.notes[0]).not.toContain(collected!.id) // clue-crack-2 같은 id가 새면 안 된다
    expect(state.clues.every((c) => !c.collected)).toBe(true) // 원본 불변
  })

  it('서술이 없으면(폴백 세계) 중립 문구로 기록된다 — 여전히 id는 노출하지 않는다', () => {
    const state = stateAtClueNode()
    const { state: after, collected } = collectClueAtCurrentNode(state)
    expect(after.notes[0]).toBe('단서: 보스의 균열에 대한 흔적을 발견했다.')
    expect(after.notes[0]).not.toContain(collected!.id)
  })

  it('같은 단서를 두 번 획득할 수 없다', () => {
    const state = stateAtClueNode()
    const first = collectClueAtCurrentNode(state).state
    const second = collectClueAtCurrentNode(first)
    expect(second.collected).toBeUndefined()
    expect(second.state.notes).toHaveLength(1)
  })

  it('단서 없는 노드에서는 아무 일도 없다', () => {
    const state = newGame() // 시작 노드에는 단서가 없다 (묘사/인카운터에만 배치)
    const result = collectClueAtCurrentNode(state)
    expect(result.collected).toBeUndefined()
    expect(result.state).toBe(state)
  })
})

describe('addNote', () => {
  it('노트에 기록이 쌓인다', () => {
    const after = addNote(addNote(newGame(), '첫 기록'), '둘째 기록')
    expect(after.notes).toEqual(['첫 기록', '둘째 기록'])
  })
})

describe('플레이 이력 축적 (RULES.md 10절)', () => {
  it('설득 성공/실패 횟수가 집계된다', () => {
    let state = newGame()
    state = recordPersuasion(state, true)
    state = recordPersuasion(state, true)
    state = recordPersuasion(state, false)
    expect(state.playHistory.persuasionSuccess).toBe(2)
    expect(state.playHistory.persuasionFail).toBe(1)
  })

  it('승인된 자유행동 요약이 기록된다', () => {
    const state = recordApprovedAction(newGame(), '횃불로 거미줄을 태워 길을 뚫음')
    expect(state.playHistory.approvedActions).toEqual(['횃불로 거미줄을 태워 길을 뚫음'])
  })

  it('설득한 몬스터가 중복 없이 기록된다', () => {
    let state = newGame()
    state = recordPersuadedMonster(state, 'boss')
    state = recordPersuadedMonster(state, 'boss')
    expect(state.playHistory.persuadedMonsterIds).toEqual(['boss'])
  })
})
