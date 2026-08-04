import { describe, expect, it } from 'vitest'
import { bossResolution, checkEnding } from './ending'
import { recordPersuadedMonster } from './notes'
import { initializeGame } from './initializeGame'
import { createSeededRng } from './rng'
import type { GameState } from './types'

function newGame(): GameState {
  return initializeGame({ rng: createSeededRng(42), log: () => {} })
}

describe('checkEnding (RULES.md 9절)', () => {
  it('시작 상태는 엔딩이 아니다', () => {
    expect(checkEnding(newGame())).toBeNull()
  })

  it('보스 처치(HP 0) 즉시 클리어', () => {
    const state = structuredClone(newGame())
    state.monsters[state.boss.monsterId].hp = 0
    expect(bossResolution(state)).toBe('defeated')
    expect(checkEnding(state)).toEqual({ type: 'clear', cause: 'boss-defeated' })
  })

  it('보스 설득 성공 즉시 클리어 (처치 없이)', () => {
    const state = recordPersuadedMonster(newGame(), newGame().boss.monsterId)
    expect(state.monsters[state.boss.monsterId].hp).toBeGreaterThan(0)
    expect(bossResolution(state)).toBe('persuaded')
    expect(checkEnding(state)).toEqual({ type: 'clear', cause: 'boss-persuaded' })
  })

  it('플레이어 HP 0 → 사망 엔딩', () => {
    const state = structuredClone(newGame())
    state.player.hp = 0
    expect(checkEnding(state)).toEqual({ type: 'gameover', cause: 'player-death' })
  })

  it('일반 몬스터 처치·설득은 엔딩이 아니다', () => {
    const state = structuredClone(newGame())
    const normalId = Object.keys(state.monsters).find((id) => id !== state.boss.monsterId)
    if (normalId) {
      state.monsters[normalId].hp = 0
      expect(checkEnding(recordPersuadedMonster(state, normalId))).toBeNull()
    }
  })

  it('클리어와 사망 동시 성립 시 클리어 우선 (몬스터 문제는 해결됨)', () => {
    const state = structuredClone(newGame())
    state.monsters[state.boss.monsterId].hp = 0
    state.player.hp = 0
    expect(checkEnding(state)).toEqual({ type: 'clear', cause: 'boss-defeated' })
  })

  it('GM 강제 엔딩(gmEnding)이 core 판정보다 우선한다 (decisions/0011)', () => {
    const state = structuredClone(newGame())
    state.monsters[state.boss.monsterId].hp = 0 // core 판정으로는 클리어인 상태
    state.gmEnding = { type: 'gameover', cause: '겁에 질려 광산을 떠났다' }
    expect(checkEnding(state)).toEqual({ type: 'gameover', cause: '겁에 질려 광산을 떠났다' })
  })
})
