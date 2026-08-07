import { describe, expect, it } from 'vitest'
import { STARTING_GOLD, STARTING_POTION_COUNT, STARTING_POTION_ID, initializeGame } from './initializeGame'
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

describe('initializeGame — 스펙 게이트 (시드 fan-out)', () => {
  it('시드 50개: 게임 시작 시 생성 항목의 불변식을 모두 만족한다 (RULES.md 1·7·8·9절)', () => {
    for (let seed = 0; seed < 50; seed++) {
      const ctx = `seed=${seed}`
      const state = initializeGame({ rng: createSeededRng(seed), log: () => {} })

      // 1절: 캐릭터 고정 스탯 30/10/6/10/10, HP = 생명력
      // (방어력 1 → 6은 밸런싱 2026-08-07 — 근거·게이트는 combatBalance.test.ts)
      expect(state.player.stats, ctx).toEqual({ vitality: 30, attack: 10, defense: 6, tongue: 10, luck: 10 })
      expect(state.player.hp, ctx).toBe(30)

      // 7절: 인벤토리 6칸 — 시작 지급은 골드 스택 1칸(재화, khai 2026-08-05)과
      // 회복 물약 스택 1칸(khai 2026-08-07), 나머지 빈 칸
      expect(state.player.inventory, ctx).toHaveLength(6)
      expect(state.player.inventory[0], ctx).toMatchObject({ name: '골드', count: STARTING_GOLD })
      expect(state.player.inventory[1], ctx).toMatchObject({
        id: STARTING_POTION_ID,
        type: 'usable',
        count: STARTING_POTION_COUNT,
      })
      expect(state.player.inventory.slice(2).every((slot) => slot === null), ctx).toBe(true)

      // 8절: 3층 구조, 1·2층 10~15칸, 3층 2칸
      expect(state.map, ctx).toHaveLength(3)
      for (const floor of state.map.slice(0, 2)) {
        expect(floor.nodes.length, `${ctx} floor=${floor.floor}`).toBeGreaterThanOrEqual(10)
        expect(floor.nodes.length, `${ctx} floor=${floor.floor}`).toBeLessThanOrEqual(15)
      }
      expect(state.map[2].nodes, ctx).toHaveLength(2)

      // 9절: 보스는 3층 끝 노드, 균열 2~3개 활성화
      const bossNode = state.map[2].nodes.at(-1)!
      expect(bossNode.content, ctx).toEqual({ type: 'boss', monsterId: state.boss.monsterId })
      expect(state.boss.cracks.length, ctx).toBeGreaterThanOrEqual(2)
      expect(state.boss.cracks.length, ctx).toBeLessThanOrEqual(3)

      // 9절: 단서는 균열당 1개, 1·2층에만 사전 배치
      expect(state.clues, ctx).toHaveLength(state.boss.cracks.length)
      const clueNodes = state.map.flatMap((f) => f.nodes.filter((n) => n.clueId))
      expect(clueNodes, ctx).toHaveLength(state.clues.length)
      expect(clueNodes.every((n) => !n.id.startsWith('f3')), ctx).toBe(true)
      expect(state.clues.every((c) => !c.collected), ctx).toBe(true)

      // 몬스터: HP = 생명력, 페르소나는 LLM 몫이라 null
      for (const monster of Object.values(state.monsters)) {
        expect(monster.hp, `${ctx} monster=${monster.id}`).toBe(monster.stats.vitality)
        expect(monster.persona, `${ctx} monster=${monster.id}`).toBeNull()
      }

      // 9절: 세이브 슬롯 3종 초기화 + 노트·이력 빈 상태
      expect(state.saves.gameStart.currentNodeId, ctx).toBe(state.map[0].startNodeId)
      expect(state.saves.floorStart[1], ctx).toBeDefined()
      expect(state.saves.lastNodeEntry.currentNodeId, ctx).toBe(state.map[0].startNodeId)
      expect(state.notes, ctx).toEqual([])
      expect(state.playHistory.approvedActions, ctx).toEqual([])
      expect(state.currentNodeId, ctx).toBe(state.map[0].startNodeId)
      expect(state.discoveredNodeIds, ctx).toEqual([state.map[0].startNodeId])
    }
  })

  it('생성 단계별 로그가 남는다 (어떤 항목을 만드는지 확인 목적)', () => {
    const { lines, log } = createLogCollector()
    initializeGame({ rng: createSeededRng(42), log })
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
