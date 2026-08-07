// GM에게 주는 던전 지도 (khai 결정 2026-08-06, decisions/0024)
//
// GM은 지금까지 **현재 노드가 무엇인지**만 알았다 (GMTurnRequest.node). 어디에 있고
// 어디로 이어지는지, 다른 방에 무엇이 있는지는 몰랐다. 그래서 "저 앞에서 쇳소리가 난다"
// 같은 복선도, teleport·reveal-nodes 대상 선택도 근거 없이 굴러갔다.
//
// 지도는 절차 생성 시점에 확정되어 판이 끝날 때까지 바뀌지 않는다 — 그래서 턴 세션의
// **안정 구간**에 얹는다 (llmGmClient.turnSession). 매 턴 바뀌는 것(현재 위치·발견 여부)은
// 변동 구간(aux)으로 간다. 이 분리를 어기고 위치를 안정 구간에 넣으면 캐시 프리픽스가
// 매 턴 깨져 룰셋·세계관까지 다시 계산된다.
//
// 간선은 명시한다. 격자에서 상하좌우로 붙어 있어도 간선이 없는 쌍이 판당 0~6개 있다
// (브랜치가 옆으로 자란 자리 — 벽이다). 좌표만 주면 GM이 없는 통로를 있다고 판단한다.

import type { FollowUpContent, GameState, GridPosition, MapNode } from '@/core/types'
import type { PromptSection } from '@tongue-knight/prompt-engine'

/** 격자 방위 (decisions/0007 — row는 위로 증가) */
export type MapDir = '북' | '남' | '동' | '서'

export interface MapNodeBrief {
  id: string
  /** 실제 간선만 — 격자에 붙어 있어도 연결되지 않았으면 없다 */
  links: { dir: MapDir; to: string }[]
  /** 사람이 읽는 한 줄 라벨 ('전투(m-2)', '함정', '묘사 보상:회복 물약' 등) */
  label: string
}

export interface FloorBrief {
  floor: number
  startNodeId: string
  endNodeId: string
  nodes: MapNodeBrief[]
}

export interface WorldMapBrief {
  floors: FloorBrief[]
}

function dirOf(from: GridPosition, to: GridPosition): MapDir {
  if (to.row > from.row) return '북'
  if (to.row < from.row) return '남'
  return to.col > from.col ? '동' : '서'
}

/** 묘사 체인이 무엇으로 끝나는지 — 복선의 재료 (내용까지는 주지 않는다) */
function followUpLabel(node: MapNode): string {
  if (node.content.type !== 'description') return ''
  const parts: string[] = []
  let step: FollowUpContent | null = node.content.followUp
  while (step) {
    // 보상 이름을 싣는다 — 보물(`보물:이름`)과 같은 층위다. 2026-08-07 전에는 core의
    // placeholder('이벤트 보상(mock)')라 이름이 줄 정보가 없었고 그 문구가 서술로 샐
    // 여지만 있었다. 미발견 노드의 내용을 흘리지 않는 것은 이 섹션의 열람 규율이 맡는다
    if (step.type === 'event') parts.push(`보상:${step.reward.name}`)
    if (step.type === 'encounter') parts.push(`후속:${step.kind === 'trap' ? '함정' : '전투'}`)
    step = step.type === 'description' ? step.followUp : null
  }
  return parts.join(' ')
}

function labelOf(node: MapNode, isLastFloor: boolean): string {
  const extra: string[] = []
  if (node.treasure.length > 0) extra.push(`보물:${node.treasure.map((t) => t.name).join(',')}`)
  if (node.clueId) extra.push('단서')

  let head: string
  switch (node.content.type) {
    case 'start':
      head = '입구'
      break
    case 'end':
      // 3층 끝은 보스방이다 (mockGm.buildGenerateWorldRequest의 boss.nodeId와 같은 자리)
      head = isLastFloor ? '보스방' : '계단'
      break
    case 'boss':
      head = '보스방'
      break
    case 'encounter':
      head = node.content.kind === 'trap' ? '함정' : `전투${node.content.monsterId ? `(${node.content.monsterId})` : ''}`
      break
    case 'description': {
      const follow = followUpLabel(node)
      head = follow ? `묘사 ${follow}` : '묘사'
      break
    }
    case 'none':
      head = '빈 방'
      break
  }
  return [head, ...extra].join(' ')
}

/** 절차 생성된 맵 → GM용 골격. 상태를 읽기만 한다 */
export function buildMapBrief(state: GameState): WorldMapBrief {
  const lastFloor = state.map[state.map.length - 1].floor
  return {
    floors: state.map.map((floor) => {
      const byId = new Map(floor.nodes.map((n) => [n.id, n]))
      return {
        floor: floor.floor,
        startNodeId: floor.startNodeId,
        endNodeId: floor.endNodeId,
        nodes: floor.nodes.map((node) => ({
          id: node.id,
          links: node.adjacent.map((to) => ({ dir: dirOf(node.grid, byId.get(to)!.grid), to })),
          label: labelOf(node, floor.floor === lastFloor),
        })),
      }
    }),
  }
}

/**
 * 지도 + 열람 규율을 안정 구간 섹션으로 렌더한다.
 *
 * 규율을 지도와 **같은 섹션에** 둔다 — 무엇을 아는지와 무엇을 말해도 되는지가 한 자리에
 * 있어야 한다. 명령형으로 쓴다: 괄호 메모로는 준수율이 떨어졌다 (llmGmClient turnPrompt 주석)
 */
export function mapSections(brief: WorldMapBrief): PromptSection[] {
  if (brief.floors.length === 0) return []
  const body = brief.floors
    .map((f) => {
      const head = `${f.floor}층 (입구 ${f.startNodeId}, 나가는 곳 ${f.endNodeId})`
      const lines = f.nodes.map((n) => {
        const links = n.links.map((l) => `${l.dir}:${l.to}`).join(' ')
        return `${n.id}[${n.label}] ${links}`
      })
      return [head, ...lines].join('\n')
    })
    .join('\n\n')

  return [
    {
      id: 'dungeon-map',
      title: '던전 지도 (GM만 아는 정보)',
      body: [
        '노드 한 줄 = `노드ID[내용] 방위:이웃노드ID`. 적힌 방위로만 이동할 수 있다.',
        '',
        body,
        '',
        '이 배치표는 GM만 안다. 플레이어가 밟은 노드는 매 턴 `discoveredNodeIds`로 알려준다.',
        '그 목록에 없는 노드의 내용을 서술로 알려주지 않는다. 무엇이 있는지 지목하지 않고,',
        '종류를 짐작하게 하는 단서도 주지 않는다. 분위기로만 암시하고, 확인은 플레이어가 가서 한다.',
        '`resolvedNodeIds`의 노드는 끝난 일이다. 그 몬스터나 함정이 아직 있는 것처럼 쓰지 않는다.',
      ].join('\n'),
    },
  ]
}
