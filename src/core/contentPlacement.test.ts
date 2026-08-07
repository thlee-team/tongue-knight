import { describe, expect, it } from 'vitest'
import { MAX_DESCRIPTION_DEPTH, placeNodeContents } from './contentPlacement'
import { generateFloorMap } from './mapGenerator'
import { catalogItem } from './itemCatalog'
import { createSeededRng } from './rng'
import type { FollowUpContent, MapNode, Monster } from './types'
import type { Rng } from './rng'

function placedFloor(seed: number): { nodes: MapNode[]; monsters: Record<string, Monster> } {
  const rng: Rng = createSeededRng(seed)
  const { map } = generateFloorMap(rng, 1)
  const placed = placeNodeContents(rng, map.nodes)
  return { nodes: placed.nodes, monsters: placed.monsters }
}

function followUpChainDepth(followUp: FollowUpContent): number {
  return followUp.type === 'description' ? 1 + followUpChainDepth(followUp.followUp) : 0
}

function collectFollowUps(followUp: FollowUpContent): FollowUpContent[] {
  return followUp.type === 'description' ? [followUp, ...collectFollowUps(followUp.followUp)] : [followUp]
}

describe('placeNodeContents — 스펙 게이트 (시드 fan-out, RULES.md 0·8절)', () => {
  it('시드 50개: 배치 비율(묘사 20~60%, 인카운터 30~40%)을 정수 경계까지 엄격히 지킨다 (8절)', () => {
    for (let seed = 0; seed < 50; seed++) {
      const { nodes } = placedFloor(seed)
      const ctx = `seed=${seed}`
      const middle = nodes.filter((n) => n.content.type !== 'start' && n.content.type !== 'end')
      const descriptions = middle.filter((n) => n.content.type === 'description').length
      const encounters = middle.filter((n) => n.content.type === 'encounter').length
      expect(descriptions, ctx).toBeGreaterThanOrEqual(Math.ceil(middle.length * 0.2))
      expect(descriptions, ctx).toBeLessThanOrEqual(Math.floor(middle.length * 0.6))
      expect(encounters, ctx).toBeGreaterThanOrEqual(Math.ceil(middle.length * 0.3))
      expect(encounters, ctx).toBeLessThanOrEqual(Math.floor(middle.length * 0.4))
    }
  })

  it('시드 20개: 입력 노드·레지스트리를 변경하지 않는다 (순수성)', () => {
    for (let seed = 0; seed < 20; seed++) {
      const rng: Rng = createSeededRng(seed)
      const { map } = generateFloorMap(rng, 1)
      const before = structuredClone(map.nodes)
      placeNodeContents(rng, map.nodes)
      expect(map.nodes, `seed=${seed}`).toEqual(before)
    }
  })

  it('시드 50개: 모든 묘사에 후속이 있고, 묘사→묘사 연쇄는 유한 종결된다 (0절)', () => {
    for (let seed = 0; seed < 50; seed++) {
      const { nodes } = placedFloor(seed)
      for (const node of nodes) {
        if (node.content.type !== 'description') continue
        const ctx = `seed=${seed} node=${node.id}`
        expect(node.content.followUp, ctx).toBeDefined()
        expect(followUpChainDepth(node.content.followUp), ctx).toBeLessThanOrEqual(MAX_DESCRIPTION_DEPTH)
      }
    }
  })

  it('시드 50개: 이벤트는 노드 단독 배치가 없고 묘사의 후속으로만 등장한다 (0절)', () => {
    for (let seed = 0; seed < 50; seed++) {
      const { nodes } = placedFloor(seed)
      // 노드 레벨 콘텐츠에 event 타입 자체가 없어야 한다 (타입으로도 막혀 있지만 데이터로 재확인)
      const topLevelTypes = new Set(nodes.map((n) => n.content.type))
      expect(topLevelTypes.has('event' as never), `seed=${seed}`).toBe(false)
    }
  })

  // RULES.md 7절 — 이벤트 보상은 카탈로그 품목이다 (khai 지시 2026-08-07,
  // 이전에는 노드별 고유 ID의 placeholder라 인벤을 한 칸씩 잡아먹고 이름도 'mock'이었다)
  it('시드 50개: 이벤트 보상은 카탈로그 품목이고 스택으로 쌓인다', () => {
    let eventSeen = 0
    for (let seed = 0; seed < 50; seed++) {
      const { nodes } = placedFloor(seed)
      for (const node of nodes) {
        if (node.content.type !== 'description') continue
        for (const f of collectFollowUps(node.content.followUp)) {
          if (f.type !== 'event') continue
          eventSeen++
          const ctx = `seed=${seed} node=${node.id}`
          expect(catalogItem(f.reward.id), ctx).toBeDefined()
          expect(f.reward.stackable, ctx).toBe(true)
          expect(f.reward.name, ctx).not.toContain('mock')
        }
      }
    }
    expect(eventSeen, '시드 50판에 이벤트가 한 번도 안 나오면 이 게이트는 아무것도 안 잠근다').toBeGreaterThan(0)
  })

  it('시드 50개: 전투 인카운터(노드·후속 모두)는 밸런싱된 상대 몬스터가 등록된다 (RULES.md 4절, 3절 살펴보기)', () => {
    let combatSeen = 0
    for (let seed = 0; seed < 50; seed++) {
      const { nodes, monsters } = placedFloor(seed)
      for (const node of nodes) {
        const ctx = `seed=${seed} node=${node.id}`
        const withMonster: { kind: string; monsterId?: string }[] = []
        if (node.content.type === 'encounter' && node.content.kind !== 'trap') withMonster.push(node.content)
        if (node.content.type === 'description') {
          for (const f of collectFollowUps(node.content.followUp)) {
            if (f.type === 'encounter' && f.kind !== 'trap') withMonster.push(f)
          }
        }
        for (const encounter of withMonster) {
          expect(encounter.kind, ctx).toBe('combat') // 교섭 인카운터는 폐지 — 전투/함정 2종뿐
          combatSeen++
          expect(encounter.monsterId, ctx).toBeDefined()
          const monster = monsters[encounter.monsterId!]
          expect(monster, ctx).toBeDefined()
          expect(monster.hp, ctx).toBe(monster.stats.vitality)
          expect(monster.persona, ctx).toBeNull() // 페르소나는 LLM 몫
        }
      }
    }
    expect(combatSeen).toBeGreaterThan(0) // 전투 케이스가 실제로 검증됐는지 (공허한 통과 방지)
  })

  it('배치 위치가 셔플된다 (항상 앞쪽부터 몰리지 않음)', () => {
    // 어떤 시드에서든 "꽝이 묘사보다 먼저 나오는" 사례가 존재하면 순차 배치가 아니다
    const shuffled = Array.from({ length: 50 }, (_, seed) => seed).some((seed) => {
      const { nodes } = placedFloor(seed)
      const middle = nodes.filter((n) => n.content.type !== 'start' && n.content.type !== 'end')
      const firstDescription = middle.findIndex((n) => n.content.type === 'description')
      const firstNone = middle.findIndex((n) => n.content.type === 'none')
      return firstNone !== -1 && firstDescription !== -1 && firstNone < firstDescription
    })
    expect(shuffled).toBe(true)
  })
})
