import { describe, expect, it } from 'vitest'
import { initializeGame } from './initializeGame'
import { createSeededRng } from './rng'

// 로그를 vitest 출력으로도 보여주고, 검증용으로도 수집한다
function createLogCollector() {
  const lines: string[] = []
  const log = (message: string) => {
    lines.push(message)
    console.log(message)
  }
  return { lines, log }
}

describe('initializeGame', () => {
  it('게임 시작 시 필요한 항목을 모두 생성한다', () => {
    const { lines, log } = createLogCollector()
    const state = initializeGame({ rng: createSeededRng(42), log })

    // 플레이어 — 고정 스탯 30/10/1/10/10, 인벤토리 6칸 (RULES.md 1·7절)
    expect(state.player.stats).toEqual({ vitality: 30, attack: 10, defense: 1, tongue: 10, luck: 10 })
    expect(state.player.hp).toBe(30)
    expect(state.player.inventory).toHaveLength(6)
    expect(state.player.inventory.every((slot) => slot === null)).toBe(true)

    // 맵 — 3층, 1·2층 10~15칸, 3층 2칸 (RULES.md 8절)
    expect(state.map).toHaveLength(3)
    for (const floor of state.map.slice(0, 2)) {
      expect(floor.nodes.length).toBeGreaterThanOrEqual(10)
      expect(floor.nodes.length).toBeLessThanOrEqual(15)
    }
    expect(state.map[2].nodes).toHaveLength(2)

    // 보스 — 3층 끝 노드 배치, 균열 2~3개 (RULES.md 9절)
    const bossNode = state.map[2].nodes.at(-1)!
    expect(bossNode.content).toEqual({ type: 'boss', monsterId: state.boss.monsterId })
    expect(state.boss.cracks.length).toBeGreaterThanOrEqual(2)
    expect(state.boss.cracks.length).toBeLessThanOrEqual(3)

    // 단서 — 균열당 1개, 1·2층에만 배치
    expect(state.clues).toHaveLength(state.boss.cracks.length)
    const clueNodes = state.map.flatMap((f) => f.nodes.filter((n) => n.clueId))
    expect(clueNodes).toHaveLength(state.clues.length)
    expect(clueNodes.every((n) => !n.id.startsWith('f3'))).toBe(true)

    // 몬스터 — 페르소나는 LLM 몫이라 이니셜라이즈 시점엔 null
    expect(Object.values(state.monsters).every((m) => m.persona === null)).toBe(true)

    // 노트·이력 빈 상태, 세이브 슬롯 3종 초기화
    expect(state.notes).toEqual([])
    expect(state.playHistory.approvedActions).toEqual([])
    expect(state.saves.gameStart.currentNodeId).toBe(state.map[0].startNodeId)
    expect(state.saves.floorStart[1]).toBeDefined()
    expect(state.saves.lastNodeEntry.currentNodeId).toBe(state.map[0].startNodeId)
    expect(state.currentNodeId).toBe(state.map[0].startNodeId)

    // 생성 로그가 남았는지 (어떤 항목을 만드는지 확인 목적)
    expect(lines.some((l) => l.includes('플레이어 생성'))).toBe(true)
    expect(lines.some((l) => l.includes('보스 생성'))).toBe(true)
    expect(lines.some((l) => l.includes('이니셜라이즈 완료'))).toBe(true)
  })

  it('같은 시드로 호출하면 같은 결과가 나온다 (재현성)', () => {
    const a = initializeGame({ rng: createSeededRng(7), log: () => {} })
    const b = initializeGame({ rng: createSeededRng(7), log: () => {} })
    expect(a).toEqual(b)
  })
})
