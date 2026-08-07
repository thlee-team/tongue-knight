// GameState → GameScreenVM 유도 (UI 전용 순수 함수 — mapLayout과 같은 계층).
// 국면·가능 액션 같은 게임 규칙 판단은 셀렉터 결과를 입력으로 받는다 — 여기서 재판정하지
// 않는다 (docs/UI-STORE-GUIDE.md). core는 읽기 전용 유틸만 사용한다.

import { ambientTextFor } from '@/core/ambient'
import { AP_COST, canAfford, type CombatSession } from '@/core/combat'
import { currentFloorMap } from '@/core/exploration'
import { isHealingItem } from '@/core/inventory'
import type { FreeActionState } from '@/core/freeAction'
import { plainText, type LogEntry } from '@/core/log'
import type { GameState, MapNode, Monster } from '@/core/types'
import type { WorldNarrative } from '@/gm/session'
import type { GamePhase } from '@/store/selectors'
import { backgroundHintOf, FLOOR_AMBIENT, FLOOR_NAMES, OBJECTIVE } from './gameText'
import { computeAutoMapVM } from './mapLayout'
import { formatNarration } from './narrationFormat'
import type {
  AutoMapVM,
  GameScreenVM,
  MonsterDetailVM,
  MonsterSpriteVM,
  MoveDirection,
  MoveTargetVM,
  SceneActionVM,
  SceneBackgroundKind,
} from './viewModel'

export interface DeriveGameScreenInput {
  game: GameState
  phase: GamePhase
  narrative: WorldNarrative | null
  combat: CombatSession | null
  freeAction: FreeActionState | null
  log: LogEntry[]
  /** dev 채널 로그 포함 여부 — IS_DEV에서만 true (UI-STORE-GUIDE 4절 채널 게이트) */
  showDevLog: boolean
  /**
   * player 채널 로그 공개 상한 (FX 큐 revealedLogId ∨ fxCutoffId) — 로그 라인은 그 라인의
   * 연출이 끝난 뒤 공개된다 (결과 스포일러 방지). dev 채널은 즉시 표시 (관찰용)
   */
  revealUpToId: number
  /** 셀렉터 결과 (selectCanMove / selectCanPersuade / selectCanAdvanceFloor / selectCanRollDice) */
  canMove: boolean
  canPersuade: boolean
  canAdvanceFloor: boolean
  canRollDice: boolean
  /** 셀렉터 결과 (selectHasUnseenNotes) — 노트 버튼 레드닷 */
  hasUnseenNotes: boolean
  /** 대기 중인 굴림의 DC (스토어 pendingRoll.dc) — 판정 대기 카드 표기용 */
  pendingRollDc: number | null
  /**
   * HP 미터 표시 보정 (fx pendingHpAdjust) — 아직 재생 안 된 연출의 변화량을 역적용해
   * 바가 연출 시점에 움직이게 한다 (결과 스포일러 방지). 표시 전용 — 게임 판정과 무관
   */
  playerHpAdjust: number
  monsterHpAdjust: number
  /**
   * 처치 연출 대기 중 잔류 표시할 몬스터 id — 실제 인카운터는 이미 해소됐지만(스토어),
   * 막타 굴림 연출 동안 스프라이트·체력바가 즉시 사라지지 않게 유지한다.
   * 처치 연출이 시작되면 null로 — 대역 스프라이트(SceneFxLayer)가 이어받는다
   */
  lingeringMonsterId: string | null
  /**
   * 획득 연출이 아직 발사되지 않은 아이템 id — 새 슬롯이 연출 전에 미리 차 보이지 않게
   * 숨긴다 (HP 역보정과 같은 원칙 — ali 리포트 2026-08-07). 스택 증가(count > 1)는
   * 기존 슬롯이 사라지면 더 어색하므로 숨기지 않는다 (수량 선반영은 수용)
   */
  pendingItemGainIds?: readonly string[]
}

export function deriveGameScreenVM(input: DeriveGameScreenInput): GameScreenVM {
  const { game, phase, combat, freeAction, canMove, canPersuade, canAdvanceFloor, canRollDice } = input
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
  const activeMonster = monsterId ? (game.monsters[monsterId] ?? null) : null
  // 잔류 몬스터 — 처치 직후 막타 연출 동안만 (활성 인카운터가 있으면 그쪽이 우선)
  const monster =
    activeMonster ??
    (input.lingeringMonsterId ? (game.monsters[input.lingeringMonsterId] ?? null) : null)
  const isBossFight = monster !== null && game.boss.monsterId === monster.id

  const map = computeAutoMapVM(floorMap, game.discoveredNodeIds, game.currentNodeId, FLOOR_NAMES[floor])

  return {
    map,
    scene: {
      locationLabel: `${floor}층 ${FLOOR_NAMES[floor]}`,
      background: { floor, kind: sceneBackgroundKindOf(node, floorMap.nodes) },
      description: deriveSceneDescription(input, node, encounterNodeId),
      backgroundHint: backgroundHintOf(floor),
      monster: deriveMonsterSprite(monster, isBossFight, input.monsterHpAdjust, combat),
      // 굴림 가능 판정은 셀렉터(canRollDice) 소유 — 여기서는 표시 데이터만 조립한다.
      // 전투 중에는 굴림 = 3 AP 행동 (RULES.md 4절 개정) — 비용 배지 데이터를 동봉한다
      dicePrompt:
        canRollDice && input.pendingRollDc !== null
          ? {
              dc: input.pendingRollDc,
              // 승인 서술 = 성공 시 기대 전개 — 카드가 표시 전담 (낭독 없음, ali 확정).
              // 현재 대기 굴림의 승인 서술은 가장 최근의 approve 라인이다 (append-only)
              expected: (() => {
                const approve = [...input.log]
                  .reverse()
                  .find((e) => e.cue?.type === 'verdict' && e.cue.verdict === 'approve')
                return approve ? formatNarration(plainText(approve)) : undefined
              })(),
              ...(combat?.status === 'ongoing' && combat.turn === 'player'
                ? { apCost: AP_COST['free-action'] }
                : {}),
            }
          : null,
      // 잔여 AP 게이지 — 플레이어 턴에만 (몬스터 턴·비전투는 null, UI-STORE-GUIDE AP 절)
      combatAp:
        phase === 'combat' && combat?.status === 'ongoing' && combat.turn === 'player'
          ? combat.ap
          : null,
      centerActions: deriveCenterActions(game, phase, node, canMove, canAdvanceFloor),
      encounterActions: deriveEncounterActions(game, phase, combat, isBossFight),
      moveTargets: deriveMoveTargets(node, canMove, map),
    },
    log: {
      // 목표 문구의 정본은 GM 프롤로그 (khai-0804d: LORE 목표 문구와 일치 생성)
      objective: input.narrative?.prologue.objective ?? OBJECTIVE,
      entries: input.log.filter((e) =>
        e.channel === 'dev' ? input.showDevLog : e.id <= input.revealUpToId,
      ),
    },
    status: {
      name: '혓바닥 전사',
      // 표시 HP는 연출 진행에 동기화 — 대기 연출의 변화량 역적용 (실제값은 game 소유)
      hp: clampHp(game.player.hp + input.playerHpAdjust, game.player.stats.vitality),
      maxHp: game.player.stats.vitality,
      tongue: game.player.stats.tongue,
      portrait: 'neutral', // verdict 리액션 표정은 FX가 덮어쓴다 (StatusPanel portraitOverride)
      // 방어 태세 — 몬스터(씬 방패)와 대칭. 진행 중 전투에만 성립한다
      defending: phase === 'combat' && combat?.status === 'ongoing' && combat.defendActive === true,
      freeAction: {
        enabled: canPersuade,
        remainingUses: freeAction?.usesLeft ?? 0,
        remainingRetries: freeAction?.phase === 'rejected' ? freeAction.retriesLeft : null,
        awaitingDice: canRollDice,
        // 대기 중 재제안은 기존 굴림을 파기한다 — 입력 전에 경고 (RULES.md 3절 파기 기준)
        placeholder: canRollDice && canPersuade
          ? '다른 제안을 입력하면 대기 중인 굴림은 파기된다…'
          : freeActionPlaceholderOf(phase, combat, canPersuade, freeAction),
      },
    },
    monsterDetail: deriveMonsterDetail(monster, input.monsterHpAdjust),
    notes: game.notes,
    hasUnseenNotes: input.hasUnseenNotes,
    // 획득 연출 미발사 아이템은 슬롯을 비워 표시 (연출 시점 동기화 — 위 pendingItemGainIds)
    inventory: game.player.inventory.map((item) =>
      item !== null &&
      (item.count ?? 1) <= 1 &&
      (input.pendingItemGainIds?.includes(item.id) ?? false)
        ? null
        : item,
    ),
  }
}

/**
 * 씬 배경 종류 — 노드의 보이는 출구 집합에서 유도한다 (ali 결정: 씬-이동 버튼 정합).
 * 방위는 격자 절대 기준(전진=row+1)으로 이동 버튼(deriveMoveTargets)과 동일 좌표계다.
 * end 노드는 출구와 무관하게 계단, 보이는 출구(전진·좌·우)가 없으면 막힌 갱도.
 * 인카운터·국면과 무관하게 노드에 고정 — 같은 노드는 항상 같은 배경이다
 */
export function sceneBackgroundKindOf(node: MapNode, nodes: readonly MapNode[]): SceneBackgroundKind {
  // 보스방(3층 끝 — initializeGame이 end를 boss 콘텐츠로 교체)은 거대 공동 전용 배경.
  // 출구 기준으로 두면 'dead'(막힌 갱도)로 오인된다
  if (node.content.type === 'boss') return 'boss'
  if (node.content.type === 'end') return 'stairs'
  const byId = new Map(nodes.map((n) => [n.id, n]))
  let f = false
  let l = false
  let r = false
  for (const id of node.adjacent) {
    const adj = byId.get(id)
    if (!adj) continue
    const dc = adj.grid.col - node.grid.col
    const dr = adj.grid.row - node.grid.row
    if (dr > 0) f = true
    else if (dr === 0 && dc < 0) l = true
    else if (dr === 0 && dc > 0) r = true
  }
  const code = `${f ? 'f' : ''}${l ? 'l' : ''}${r ? 'r' : ''}`
  return code === '' ? 'dead' : (code as SceneBackgroundKind)
}

/**
 * 도착 나레이션 텍스트 — 발화 재생기의 합성 도착 발화용 (arrival cue 신설 협의 전
 * 임시 경로 — DISPLAY-SPEC 5절). 이동 디스패치 직후 스토어 스냅샷에서 직접 계산해
 * 뷰모델 파생 타이밍과 무관하게 새 노드의 묘사를 얻는다
 */
export function deriveArrivalNarration(
  game: GameState,
  narrative: DeriveGameScreenInput['narrative'],
  phase: GamePhase,
  canAdvanceFloor: boolean,
): string {
  const node = currentFloorMap(game).nodes.find((n) => n.id === game.currentNodeId)
  if (!node) return ''
  return deriveSceneDescription({ game, phase, narrative, canAdvanceFloor }, node, null)
}

/** 인카운터 돌입 서술은 GM 시작 생성물(intro)을 쓰고, 없으면 유형별 폴백 (RULES.md 10절 폴백 계층) */
function deriveSceneDescription(
  input: Pick<DeriveGameScreenInput, 'game' | 'phase' | 'narrative' | 'canAdvanceFloor'>,
  node: MapNode,
  encounterNodeId: string | null,
): string {
  const { game, phase, narrative } = input
  if (encounterNodeId) {
    // GM 소환 인카운터는 독립 — 노드의 준비 인트로 대신 스폰 시점 돌입 서술 (decisions/0010)
    const pending = game.pendingFollowUpEncounter
    const intro =
      pending?.kind !== 'boss' && pending?.spawned && pending.nodeId === encounterNodeId
        ? pending.spawned.intro
        : narrative?.encounterDetails[encounterNodeId]?.intro
    if (intro) return intro
    if (phase === 'combat') return '적의가 느껴진다. 상대가 이쪽을 노려보고 있다.'
    if (phase === 'trap-choice') return '발밑이 수상하다. 잘못 디디면 큰일이 날 것 같다.'
    return FLOOR_AMBIENT[game.currentFloor]
  }
  if (node.content.type === 'description') {
    // 살펴보기 결과는 로그만이 아니라 나레이션이 읽어준다 (ali UI 폴리싱 ⑤) —
    // 마지막으로 공개된 스텝 서술을 표시하고, 체인 소진 후에도 노드에 있는 동안 유지한다
    const progress = game.followUpProgress[node.id] ?? 0
    const revealed = progress > 0 ? narrative?.descriptionDetails[node.id]?.[progress - 1] : undefined
    if (revealed) return revealed
    if (phase === 'description') return '눈길을 끄는 것이 있다. 더 살펴볼 수 있을 것 같다.'
  }
  if (node.content.type === 'start' && game.currentFloor === 1)
    return '광산 입구다. 갱도가 어둠 속으로 이어진다.'
  if (node.content.type === 'end' && input.canAdvanceFloor)
    return '아래층으로 내려가는 길이 열려 있다.'
  // 특징 없는 자리 — GM이 판마다 만든 3줄을 맵이 나눠 쓴다 (decisions/0022).
  // 어느 노드가 어느 줄인지는 nodeId로 계산하므로 재방문에도 같은 줄이 나온다.
  // 생성이 비면(구세이브·mock 실패) 층별 고정 문구로 되돌아간다
  return ambientTextFor(node.id, narrative?.ambientTexts) ?? FLOOR_AMBIENT[game.currentFloor]
}

function deriveMonsterSprite(
  monster: Monster | null,
  isBoss: boolean,
  hpAdjust: number,
  combat: CombatSession | null,
): MonsterSpriteVM | null {
  if (!monster) return null
  // 태세·우물쭈물은 진행 중 전투의 그 몬스터에만 성립 (잔류 표시 몬스터는 항상 false)
  const inCombat = combat !== null && combat.status === 'ongoing' && combat.monsterId === monster.id
  return {
    monsterId: monster.id,
    name: monster.persona?.name ?? '정체불명의 몬스터',
    isBoss,
    hp: clampHp(monster.hp + hpAdjust, monster.stats.vitality),
    maxHp: monster.stats.vitality,
    defending: inCombat && combat.monsterDefendActive === true,
    fidgeting: inCombat && (combat.monsterIdleStreak ?? 0) > 0,
  }
}

/** 살펴보기 공개 범위 (RULES.md 3절): 이름/성격/말버릇/생명력/공격력/방어력 — 말빨·운 비공개 */
function deriveMonsterDetail(monster: Monster | null, hpAdjust: number): MonsterDetailVM | null {
  if (!monster) return null
  return {
    name: monster.persona?.name ?? '정체불명의 몬스터',
    personality: monster.persona?.personality ?? '아직 파악하지 못했다',
    habit: monster.persona?.habit ?? '아직 파악하지 못했다',
    hp: clampHp(monster.hp + hpAdjust, monster.stats.vitality), // 표시 HP는 체력바와 정합
    attack: monster.stats.attack,
    defense: monster.stats.defense,
  }
}

/** 표시 HP 클램프 — 역적용이 실제 가능 범위를 벗어나지 않게 (오버킬 피해 등) */
function clampHp(value: number, max: number): number {
  return Math.max(0, Math.min(max, value))
}

/**
 * 씬 중앙 액션 — 층 이동(행동 실행급 강조)·조사·획득. 탐사/묘사 국면(canMove)에서만.
 * [추후] 내러티브 맥락 위치 배치(예: "벽면에 바람이" → 벽 쪽)는 GM 계약에 위치 힌트가
 * 필요해 보류 — 지금은 겹침 없는 중앙 세로 스택으로 통일
 */
function deriveCenterActions(
  game: GameState,
  phase: GamePhase,
  node: MapNode,
  canMove: boolean,
  canAdvanceFloor: boolean,
): SceneActionVM[] {
  if (!canMove) return []
  const actions: SceneActionVM[] = []
  if (canAdvanceFloor) actions.push({ id: 'next-floor', label: '아래층으로 내려간다', strong: true })
  if (phase === 'description') {
    // 진행된 노드의 재살펴보기는 심층 탐색 어감으로 (ali UI 폴리싱 ⑥)
    const progress = game.followUpProgress[node.id] ?? 0
    actions.push({ id: 'advance-description', label: progress > 0 ? '더 살펴본다' : '살펴본다' })
  }
  if (node.clueId && !game.clues.find((c) => c.id === node.clueId)?.collected) {
    actions.push({ id: 'collect-clue', label: '단서를 살핀다' })
  }
  if (node.treasure.length > 0) actions.push({ id: 'pickup', label: '떨어진 것을 줍는다' })
  return actions
}

/** 인카운터 행동 (RULES.md 3절 선택지) — 씬 우하단 패널. 설득은 자유행동 전용 */
function deriveEncounterActions(
  game: GameState,
  phase: GamePhase,
  combat: CombatSession | null,
  isBossFight: boolean,
): SceneActionVM[] {
  switch (phase) {
    case 'combat': {
      // 몬스터 턴은 자동 진행된다 (컨테이너 소유) — 플레이어 턴에만 행동을 노출.
      // 잔여 AP 미달 행동은 목록에서 뺀다 (RULES.md 4절 비용표 — 죽은 버튼 방지.
      // 잔여 AP 수치 표시는 ali 몫 — UI-STORE-GUIDE 전투 AP 절)
      if (combat?.turn !== 'player') return []
      // cost = AP 비용 배지 (RULES.md 4절 비용표 — 버튼에 병기해 예산 조합을 읽게 한다)
      const actions: SceneActionVM[] = []
      if (canAfford(combat, 'attack')) actions.push({ id: 'attack', label: '공격한다', cost: AP_COST.attack })
      if (canAfford(combat, 'defend')) actions.push({ id: 'defend', label: '방어한다', cost: AP_COST.defend })
      // 보스전 이탈 없음 (ali 확정 2026-08-07 — RULES.md 9절 후퇴 규약 개정은 khai 협의,
      // core fleeCombat 가드 포함). 도망 굴림화(성공 시에만 이탈)도 같은 협의 대상
      if (!isBossFight && canAfford(combat, 'flee')) {
        actions.push({ id: 'flee', label: '도망친다', cost: AP_COST.flee })
      }
      // 회복 아이템 보유 시 전투 행동에도 노출 — 인벤토리 패널까지 가는 동선 단축.
      // 능력치 상승 품목(말빨의 비약)은 회복이 아니므로 세지 않는다 (isHealingItem)
      if (canAfford(combat, 'item') && game.player.inventory.some(isHealingItem)) {
        actions.push({ id: 'use-heal-item', label: '회복 물약을 마신다', cost: AP_COST.item })
      }
      // 대기는 항상 마지막 (ali 확정 2026-08-07) — 0 AP는 배지 생략 (비용 없음 표기 소음)
      actions.push({ id: 'combat-wait', label: '대기한다' })
      return actions
    }
    case 'trap-choice':
      return [
        { id: 'trap-disarm', label: '해제를 시도한다' },
        { id: 'trap-pass', label: '조심히 지나간다' },
      ]
    case 'explore':
    case 'description':
    case 'title':
    case 'loading':
    case 'ending':
      return []
  }
}

/**
 * 이동 버튼 — 방위는 격자 좌표 차이 그대로다. core 생성기가 간선을 격자 인접 칸 사이에만
 * 두므로(decisions/0007) 한 노드의 이웃은 축당 최대 1개 — 같은 방위 버튼이 두 개 생기는
 * 경우가 구조적으로 없다 (Codex 리뷰 PR #23 P2는 생성 규칙 강화로 해소)
 */
export function deriveMoveTargets(node: MapNode, canMove: boolean, map: AutoMapVM): MoveTargetVM[] {
  if (!canMove) return []
  const byId = new Map(map.nodes.map((n) => [n.id, n]))
  const cur = byId.get(node.id)
  return node.adjacent.map((nodeId) => {
    // 현재 노드는 발견됨, 인접 노드는 발견 또는 frontier — 정상 플레이에선 둘 다 맵 VM에
    // 존재한다. 혹시 모를 좌표 부재는 전진으로 폴백 (버튼 미노출보다 안전)
    const adj = byId.get(nodeId)
    const direction = cur && adj ? directionOf(adj.col - cur.col, adj.row - cur.row) : 'up'
    // 인접 노드는 visited 아니면 frontier — 좌표 부재 폴백은 미탐색 취급 (과장보다 안전)
    return { nodeId, direction, label: MOVE_LABELS[direction], visited: adj?.visibility === 'visited' }
  })
}

const MOVE_LABELS: Record<MoveDirection, string> = {
  up: '전진',
  down: '되돌아간다',
  left: '왼쪽 통로',
  right: '오른쪽 통로',
}

/** 격자 인접이라 (0,±1)·(±1,0)만 온다 — 주 성분 비교는 비정상 입력 방어용 근사 */
function directionOf(dc: number, dr: number): MoveDirection {
  if (Math.abs(dr) >= Math.abs(dc)) return dr >= 0 ? 'up' : 'down'
  return dc > 0 ? 'right' : 'left'
}

function freeActionPlaceholderOf(
  phase: GamePhase,
  combat: CombatSession | null,
  canPersuade: boolean,
  freeAction: FreeActionState | null,
): string {
  // 전투 중 비활성 사유 안내 (UI-STORE-GUIDE AP 절) — 사용횟수가 남았는데 잠긴 경우만
  // (소진은 기존 잔여 횟수 표기가 이미 설명한다)
  if (phase === 'combat' && !canPersuade && combat?.status === 'ongoing' && (freeAction?.usesLeft ?? 0) > 0) {
    if (combat.turn !== 'player') return '상대의 턴이다 — 끼어들 틈이 없다…'
    if (combat.ap < AP_COST['free-action']) return `행동력이 부족해 혀를 놀릴 수 없다 (설득 ${AP_COST['free-action']} AP)`
  }
  switch (phase) {
    case 'combat':
      return '상대의 마음을 돌릴 말을 입력하세요…'
    case 'trap-choice':
      return '함정을 벗어날 꾀를 입력하세요…'
    case 'description':
      return '시도해 볼 행동을 입력하세요…'
    default:
      // 묘사 소진 직후 등 탐사 국면에서도 세션이 남아 활성일 수 있다 — 활성 여부는 셀렉터 몫
      return '이곳에서 시도해 볼 행동을 입력하세요…'
  }
}

