// GameState → GameScreenVM 유도 (UI 전용 순수 함수 — mapLayout과 같은 계층).
// 국면·가능 액션 같은 게임 규칙 판단은 셀렉터 결과를 입력으로 받는다 — 여기서 재판정하지
// 않는다 (docs/UI-STORE-GUIDE.md). core는 읽기 전용 유틸만 사용한다.

import type { CombatSession } from '@/core/combat'
import { canAdvanceFloor, currentFloorMap } from '@/core/exploration'
import type { FreeActionState } from '@/core/freeAction'
import type { GameState, MapNode, Monster } from '@/core/types'
import type { WorldNarrative } from '@/gm/session'
import type { GamePhase } from '@/store/selectors'
import { backgroundHintOf, FLOOR_AMBIENT, FLOOR_NAMES, OBJECTIVE } from './gameText'
import { computeAutoMapVM } from './mapLayout'
import type {
  ChoiceVM,
  GameScreenVM,
  HotspotVM,
  LogEntryKind,
  LogEntryVM,
  MonsterDetailVM,
  MonsterSpriteVM,
  MoveTargetVM,
} from './viewModel'

export interface DeriveGameScreenInput {
  game: GameState
  phase: GamePhase
  narrative: WorldNarrative | null
  combat: CombatSession | null
  freeAction: FreeActionState | null
  log: string[]
  /** 셀렉터 결과 (selectCanMove / selectCanPersuade / selectCanLeave) */
  canMove: boolean
  canPersuade: boolean
  canLeave: boolean
}

export function deriveGameScreenVM(input: DeriveGameScreenInput): GameScreenVM {
  const { game, phase, combat, freeAction, canMove, canPersuade, canLeave } = input
  const floorMap = currentFloorMap(game)
  const node = floorMap.nodes.find((n) => n.id === game.currentNodeId)!
  const floor = game.currentFloor

  // 활성 인카운터 — 전투 세션 > 묘사 후속 pending > 현재 노드의 미해결 인카운터 순
  const pending = game.pendingFollowUpEncounter
  const nodeEncounterActive =
    (node.content.type === 'encounter' || node.content.type === 'boss') &&
    !game.resolvedNodeIds.includes(node.id)
  const encounterNodeId =
    combat && combat.status === 'ongoing'
      ? combat.nodeId
      : (pending?.nodeId ?? (nodeEncounterActive ? node.id : null))
  const monsterId =
    combat && combat.status === 'ongoing'
      ? combat.monsterId
      : (pending?.monsterId ??
        (nodeEncounterActive && 'monsterId' in node.content ? node.content.monsterId : undefined) ??
        null)
  const monster = monsterId ? (game.monsters[monsterId] ?? null) : null
  const isBossFight = monster !== null && game.boss.monsterId === monster.id

  return {
    map: computeAutoMapVM(floorMap, game.discoveredNodeIds, game.currentNodeId, FLOOR_NAMES[floor]),
    scene: {
      locationLabel: `${floor}층 ${FLOOR_NAMES[floor]}`,
      description: deriveSceneDescription(input, node, encounterNodeId),
      backgroundHint: backgroundHintOf(floor),
      monster: deriveMonsterSprite(monster),
      hotspots: deriveHotspots(game, phase, node, canMove),
      moveTargets: deriveMoveTargets(game, node, canMove),
    },
    log: {
      objective: OBJECTIVE,
      entries: input.log.map(toLogEntry),
    },
    status: {
      name: '혓바닥 전사',
      hp: game.player.hp,
      maxHp: game.player.stats.vitality,
      portrait: 'neutral', // verdict 리액션 표정은 FX가 덮어쓴다 (StatusPanel portraitOverride)
      choices: deriveChoices(game, phase, combat, isBossFight, canMove, canLeave),
      freeAction: {
        enabled: canPersuade,
        remainingUses: freeAction?.usesLeft ?? 0,
        remainingRetries: freeAction?.phase === 'rejected' ? freeAction.retriesLeft : null,
        placeholder: freeActionPlaceholderOf(phase),
      },
    },
    monsterDetail: deriveMonsterDetail(monster),
    notes: game.notes,
    inventory: game.player.inventory,
  }
}

/** 인카운터 돌입 서술은 GM 시작 생성물(intro)을 쓰고, 없으면 유형별 폴백 (RULES.md 10절 폴백 계층) */
function deriveSceneDescription(
  input: DeriveGameScreenInput,
  node: MapNode,
  encounterNodeId: string | null,
): string {
  const { game, phase, narrative } = input
  if (encounterNodeId) {
    const intro = narrative?.encounterDetails[encounterNodeId]?.intro
    if (intro) return intro
    if (phase === 'combat') return '적의가 느껴진다. 상대가 이쪽을 노려보고 있다.'
    if (phase === 'trap-choice') return '발밑이 수상하다. 잘못 디디면 큰일이 날 것 같다.'
    if (phase === 'persuasion') return '상대가 길을 막고 서서 말을 걸어온다.'
    return FLOOR_AMBIENT[game.currentFloor]
  }
  if (phase === 'description') return '눈길을 끄는 것이 있다. 더 살펴볼 수 있을 것 같다.'
  if (node.content.type === 'start' && game.currentFloor === 1)
    return '광산 입구다. 갱도가 어둠 속으로 이어진다.'
  if (node.content.type === 'end' && canAdvanceFloor(game))
    return '아래층으로 내려가는 길이 열려 있다.'
  return FLOOR_AMBIENT[game.currentFloor]
}

function deriveMonsterSprite(monster: Monster | null): MonsterSpriteVM | null {
  if (!monster) return null
  return {
    monsterId: monster.id,
    name: monster.persona?.name ?? '정체불명의 몬스터',
    spriteHint: '몬스터 스프라이트 128×128',
  }
}

/** 살펴보기 공개 범위 (RULES.md 3절): 이름/성격/말버릇/생명력/공격력/방어력 — 말빨·운 비공개 */
function deriveMonsterDetail(monster: Monster | null): MonsterDetailVM | null {
  if (!monster) return null
  return {
    name: monster.persona?.name ?? '정체불명의 몬스터',
    personality: monster.persona?.personality ?? '아직 파악하지 못했다',
    habit: monster.persona?.habit ?? '아직 파악하지 못했다',
    hp: monster.hp,
    attack: monster.stats.attack,
    defense: monster.stats.defense,
  }
}

/** 씬 핫스팟 — 묘사 리액션·단서·보물. 탐사/묘사 국면(canMove)에서만 노출 */
function deriveHotspots(game: GameState, phase: GamePhase, node: MapNode, canMove: boolean): HotspotVM[] {
  if (!canMove) return []
  const hotspots: HotspotVM[] = []
  if (phase === 'description') hotspots.push({ id: 'advance-description', label: '살펴본다' })
  if (node.clueId && !game.clues.find((c) => c.id === node.clueId)?.collected) {
    hotspots.push({ id: 'collect-clue', label: '단서를 살핀다' })
  }
  if (node.treasure.length > 0) hotspots.push({ id: 'pickup', label: '떨어진 것을 줍는다' })
  return hotspots
}

function deriveMoveTargets(game: GameState, node: MapNode, canMove: boolean): MoveTargetVM[] {
  if (!canMove) return []
  const discovered = new Set(game.discoveredNodeIds)
  const targets = node.adjacent.map((nodeId) => ({
    nodeId,
    label: discovered.has(nodeId) ? '왔던 길' : '어두운 통로',
  }))
  // 같은 라벨이 여럿이면 번호로 구분한다
  const counts = new Map<string, number>()
  for (const t of targets) counts.set(t.label, (counts.get(t.label) ?? 0) + 1)
  const seen = new Map<string, number>()
  return targets.map((t) => {
    if ((counts.get(t.label) ?? 0) < 2) return t
    const n = (seen.get(t.label) ?? 0) + 1
    seen.set(t.label, n)
    return { ...t, label: `${t.label} ${n}` }
  })
}

/** 국면별 선택지 (RULES.md 3절 — 인카운터 정의에 따른 선택지. 설득은 자유행동 전용) */
function deriveChoices(
  game: GameState,
  phase: GamePhase,
  combat: CombatSession | null,
  isBossFight: boolean,
  canMove: boolean,
  canLeave: boolean,
): ChoiceVM[] {
  switch (phase) {
    case 'combat':
      // 몬스터 턴은 자동 진행된다 (컨테이너 소유) — 플레이어 턴에만 행동을 노출
      if (combat?.turn !== 'player') return []
      return [
        { id: 'attack', label: '공격한다' },
        // 보스전 도망은 해소 없이 직전 노드로 후퇴 (RULES.md 9절 — 재진입 시 재발동)
        { id: 'flee', label: isBossFight ? '후퇴한다' : '도망친다' },
      ]
    case 'trap-choice':
      return [
        { id: 'trap-disarm', label: '해제를 시도한다' },
        { id: 'trap-pass', label: '조심히 지나간다' },
      ]
    case 'persuasion':
      return canLeave ? [{ id: 'leave', label: '물러선다' }] : []
    case 'explore':
    case 'description':
      return canMove && canAdvanceFloor(game)
        ? [{ id: 'next-floor', label: '다음 층으로 내려간다' }]
        : []
    case 'title':
    case 'loading':
    case 'ending':
      return []
  }
}

function freeActionPlaceholderOf(phase: GamePhase): string {
  switch (phase) {
    case 'combat':
      return '상대의 마음을 돌릴 말을 입력하세요…'
    case 'persuasion':
      return '교섭을 이어갈 말을 입력하세요…'
    case 'trap-choice':
      return '함정을 벗어날 꾀를 입력하세요…'
    case 'description':
      return '시도해 볼 행동을 입력하세요…'
    default:
      // 묘사 소진 직후 등 탐사 국면에서도 세션이 남아 활성일 수 있다 — 활성 여부는 셀렉터 몫
      return '이곳에서 시도해 볼 행동을 입력하세요…'
  }
}

/** 로그 문자열 → 엔트리. append-only 배열이라 index 기반 id가 안정적이다 */
function toLogEntry(line: string, index: number): LogEntryVM {
  return { id: `l${index}`, kind: logKindOf(line), text: line }
}

/**
 * 로그 줄의 표시 종류 휴리스틱 — 스토어 log는 문자열만 쌓으므로 표기 규칙에서 유추한다.
 * (스토어가 구조화 로그를 방출하게 되면 제거 대상 — FxEvent 협의와 함께, STATE ali-0803c)
 */
function logKindOf(line: string): LogEntryKind {
  if (line.startsWith('> ')) return 'event' // 플레이어 입력 에코
  if (line.startsWith('[init]')) return 'event'
  if (/^— .+ —$/.test(line)) return 'event' // 클리어/사망 배너
  if (line.startsWith('설득이 통했다') || line.startsWith('몬스터를 쓰러뜨렸다')) return 'check-success'
  if (line.startsWith('함정!')) return line.includes('피해') ? 'check-fail' : 'check-success'
  if (
    line.startsWith('전투 개시') ||
    line.startsWith('획득:') ||
    line.startsWith('주웠다:') ||
    line.startsWith('이동 불가') ||
    line.startsWith('회복 아이템') ||
    line.startsWith('저장 지점')
  ) {
    return 'event'
  }
  return 'narration'
}
