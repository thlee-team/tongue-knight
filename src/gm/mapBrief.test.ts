// 스펙 게이트 — GM 지도 골격 (decisions/0024, RULES.md 8절 맵 구조)
//
// 잠그는 것은 두 가지다:
//   ① 간선은 실제 adjacent와 **정확히 일치**한다. 격자에 붙어 있어도 연결되지 않은 쌍
//      (브랜치가 옆으로 자란 벽)이 판당 0~6개 있으므로, 좌표로 유추하면 없는 통로가 생긴다
//   ② 규율 문구가 지도와 함께 실린다 — 지도만 주고 열람 제한을 빼면 GM이 미발견 노드의
//      내용을 그대로 말한다

import { describe, expect, it } from 'vitest'
import { initializeGame } from '@/core/initializeGame'
import { createSeededRng } from '@/core/rng'
import type { FollowUpContent, GameState } from '@/core/types'
import { buildMapBrief, mapSections } from './mapBrief'

const newGame = (seed: number): GameState => initializeGame({ rng: createSeededRng(seed), log: () => {} })

describe('buildMapBrief — 간선 (decisions/0024)', () => {
  it('시드 50판: 링크 목록이 노드의 adjacent와 정확히 일치한다 (벽을 통로로 만들지 않는다)', () => {
    for (let seed = 0; seed < 50; seed++) {
      const state = newGame(seed)
      const brief = buildMapBrief(state)
      for (const floor of state.map) {
        const briefFloor = brief.floors.find((f) => f.floor === floor.floor)!
        for (const node of floor.nodes) {
          const links = briefFloor.nodes.find((n) => n.id === node.id)!.links
          expect(links.map((l) => l.to).sort(), `시드 ${seed} ${node.id}`).toEqual([...node.adjacent].sort())
        }
      }
    }
  })

  it('시드 50판: 방위는 격자 관계와 일치하고 축당 최대 1개다 (decisions/0007)', () => {
    for (let seed = 0; seed < 50; seed++) {
      const state = newGame(seed)
      const brief = buildMapBrief(state)
      for (const floor of state.map) {
        const byId = new Map(floor.nodes.map((n) => [n.id, n]))
        for (const briefNode of brief.floors.find((f) => f.floor === floor.floor)!.nodes) {
          const from = byId.get(briefNode.id)!.grid
          const dirs = briefNode.links.map((l) => l.dir)
          expect(new Set(dirs).size, `시드 ${seed} ${briefNode.id} 축 중복`).toBe(dirs.length)
          for (const link of briefNode.links) {
            const to = byId.get(link.to)!.grid
            const expected = to.row > from.row ? '북' : to.row < from.row ? '남' : to.col > from.col ? '동' : '서'
            expect(link.dir, `시드 ${seed} ${briefNode.id}→${link.to}`).toBe(expected)
          }
        }
      }
    }
  })
})

describe('buildMapBrief — 배치 라벨', () => {
  it('시드 30판: 인카운터는 종류까지 드러난다 — 복선의 재료 (khai 지시 2026-08-06)', () => {
    for (let seed = 0; seed < 30; seed++) {
      const state = newGame(seed)
      const brief = buildMapBrief(state)
      for (const floor of state.map) {
        for (const node of floor.nodes) {
          if (node.content.type !== 'encounter') continue
          const label = brief.floors
            .find((f) => f.floor === floor.floor)!
            .nodes.find((n) => n.id === node.id)!.label
          expect(label, `시드 ${seed} ${node.id}`).toContain(node.content.kind === 'trap' ? '함정' : '전투')
        }
      }
    }
  })

  it('보물·단서가 있는 노드는 라벨에 표시된다', () => {
    const state = newGame(1)
    const brief = buildMapBrief(state)
    const all = state.map.flatMap((f) => f.nodes)
    const withTreasure = all.find((n) => n.treasure.length > 0)!
    const withClue = all.find((n) => n.clueId)!
    const labelOf = (id: string) => brief.floors.flatMap((f) => f.nodes).find((n) => n.id === id)!.label
    expect(labelOf(withTreasure.id)).toContain(`보물:${withTreasure.treasure[0].name}`)
    expect(labelOf(withClue.id)).toContain('단서')
  })

  // 이벤트 보상이 카탈로그 품목이 되면서 이름을 싣는다 (khai 2026-08-07) —
  // placeholder 시절에는 'mock' 문구가 서술로 샐 여지 때문에 이름을 뺐다
  it('묘사 후속의 이벤트 보상은 품목 이름까지 라벨에 실린다', () => {
    for (let seed = 0; seed < 30; seed++) {
      const state = newGame(seed)
      const brief = buildMapBrief(state)
      for (const floor of state.map) {
        for (const node of floor.nodes) {
          if (node.content.type !== 'description') continue
          let step: FollowUpContent | null = node.content.followUp
          while (step) {
            if (step.type === 'event') {
              const label = brief.floors.flatMap((f) => f.nodes).find((n) => n.id === node.id)!.label
              expect(label, `seed=${seed} node=${node.id}`).toContain(`보상:${step.reward.name}`)
              expect(label, `seed=${seed} node=${node.id}`).not.toContain('mock')
            }
            step = step.type === 'description' ? step.followUp : null
          }
        }
      }
    }
  })

  it('마지막 층의 끝은 보스방이다 (계단이 아니다)', () => {
    const state = newGame(7)
    const brief = buildMapBrief(state)
    const last = brief.floors[brief.floors.length - 1]
    expect(last.nodes.find((n) => n.id === last.endNodeId)!.label).toContain('보스방')
    expect(brief.floors[0].nodes.find((n) => n.id === brief.floors[0].endNodeId)!.label).toContain('계단')
  })
})

describe('mapSections — 안정 구간 렌더', () => {
  it('모든 노드가 실리고, 열람 규율이 함께 간다', () => {
    const state = newGame(3)
    const sections = mapSections(buildMapBrief(state))
    expect(sections).toHaveLength(1)
    const body = sections[0].body
    for (const node of state.map.flatMap((f) => f.nodes)) {
      expect(body, `${node.id} 누락`).toContain(node.id)
    }
    // 지도만 주고 제한을 빼면 GM이 미발견 노드의 내용을 그대로 말한다 (khai 지시 2026-08-06)
    expect(body).toContain('GM만 안다')
    // 규율은 변동 구간의 **키 이름을 그대로 지목**한다 — 이름이 어긋나면 GM이 배치표와
    // 발견 목록을 잇지 못한다. 이 단언이 llmGmClient.turnAux의 키와 묶어 둔다
    expect(body).toContain('discoveredNodeIds')
    expect(body).toContain('resolvedNodeIds')
  })

  it('안정 구간에 쓸 수 있다 — 판 내내 같은 바이트다 (프롬프트 캐시 프리픽스)', () => {
    const a = mapSections(buildMapBrief(newGame(11)))
    const b = mapSections(buildMapBrief(newGame(11)))
    expect(a[0].body).toBe(b[0].body)
    // 다른 판은 달라야 한다 — 같으면 지도를 안 싣고 있다는 뜻
    expect(mapSections(buildMapBrief(newGame(12)))[0].body).not.toBe(a[0].body)
  })
})
