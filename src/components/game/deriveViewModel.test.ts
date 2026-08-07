// deriveViewModel 게이트 테스트 — 실제 절차 생성 상태(시드 주입)에서 뷰모델을 유도해
// RULES.md의 화면 규칙과 대조한다 (스펙 게이트 방식 — decisions/0004)

import { describe, expect, it } from 'vitest'
import type { CombatSession } from '@/core/combat'
import { canAdvanceFloor, currentFloorMap } from '@/core/exploration'
import type { LogEntry } from '@/core/log'
import { initializeGame } from '@/core/initializeGame'
import { generateFloorMap } from '@/core/mapGenerator'
import { createSeededRng } from '@/core/rng'
import type { GameState } from '@/core/types'
import {
  deriveGameScreenVM,
  deriveMoveTargets,
  sceneBackgroundKindOf,
  type DeriveGameScreenInput,
} from './deriveViewModel'
import { FLOOR_AMBIENT } from '@/store/arrivalText'
import { computeAutoMapVM } from './mapLayout'

const SEEDS = Array.from({ length: 20 }, (_, i) => i * 7 + 1)

function makeState(seed: number): GameState {
  return initializeGame({ rng: createSeededRng(seed), log: () => {} })
}

function baseInput(game: GameState): DeriveGameScreenInput {
  return {
    game,
    phase: 'explore',
    narrative: null,
    combat: null,
    freeAction: null,
    log: [],
    showDevLog: false,
    revealUpToId: Number.MAX_SAFE_INTEGER, // 공개 게이트는 전용 테스트에서만 제한한다
    playerHpAdjust: 0,
    monsterHpAdjust: 0,
    lingeringMonsterId: null,
    canMove: true,
    canPersuade: false,
    canAdvanceFloor: false,
    canRollDice: false,
    hasUnseenNotes: false,
    pendingRollDc: null,
  }
}

// 전투 픽스처는 세션을 직접 합성한다 — 뷰모델은 진행 중 combat 세션을 노드 콘텐츠보다
// 우선하므로 배치 결과와 무관하게 검증 가능 (전투 인카운터가 없는 시드도 존재한다).
// 어떤 인카운터가 몇 개 배치되는가는 contentPlacement 게이트 테스트의 몫

describe('deriveViewModel — 탐사 국면', () => {
  it.each(SEEDS)('시드 %i: 오토맵은 발견·인접 노드만, 이동 버튼은 인접 노드 전부 (RULES.md 8절)', (seed) => {
    const game = makeState(seed)
    const vm = deriveGameScreenVM(baseInput(game))
    const floorMap = currentFloorMap(game)
    const node = floorMap.nodes.find((n) => n.id === game.currentNodeId)!

    // 전장의 안개 — 발견 노드와 그 인접(frontier) 밖의 노드는 뷰모델에 존재하지 않는다
    const discovered = new Set(game.discoveredNodeIds)
    const allowed = new Set(discovered)
    for (const id of discovered) {
      for (const adj of floorMap.nodes.find((n) => n.id === id)?.adjacent ?? []) allowed.add(adj)
    }
    for (const mapNode of vm.map.nodes) expect(allowed.has(mapNode.id)).toBe(true)

    // 이동 버튼 = 현재 노드의 인접 노드 전부, 방위는 격자 좌표에서 유도된다.
    // 시작 노드의 허용 축은 상/좌/우 — 아래(down)는 없다 (decisions/0007)
    expect(vm.scene.moveTargets.map((t) => t.nodeId).sort()).toEqual([...node.adjacent].sort())
    for (const target of vm.scene.moveTargets) {
      expect(['up', 'left', 'right']).toContain(target.direction)
      // 방문 여부는 오토맵 visibility에서 유도 — 시작 시점 인접은 전부 미탐색(frontier)
      expect(target.visited).toBe(false)
    }

    // 시작 시점 — 몬스터 없음, 자유행동 비활성
    expect(vm.scene.monster).toBeNull()
    expect(vm.monsterDetail).toBeNull()
    expect(vm.status.freeAction.enabled).toBe(false)
  })

  it('이동 방위는 축당 최대 1개, 시작은 아래·끝은 위 방위가 없다 (decisions/0007 — 시드 fan-out)', () => {
    // 격자 생성 제약이 UI까지 관통하는지의 게이트 — 같은 방위 버튼 2개(예: 전진×2)는
    // 구조적으로 불가능해야 한다 (Codex 리뷰 PR #23 P2는 생성 규칙 강화로 해소)
    for (let seed = 1; seed <= 300; seed++) {
      for (const floor of [1, 2] as const) {
        const { map } = generateFloorMap(createSeededRng(seed), floor)
        const vm = computeAutoMapVM(map, map.nodes.map((n) => n.id), map.startNodeId, '테스트')
        for (const node of map.nodes) {
          const directions = deriveMoveTargets(node, true, vm).map((t) => t.direction)
          expect(new Set(directions).size, `seed=${seed} floor=${floor} node=${node.id}`).toBe(directions.length)
          if (node.id === map.startNodeId) expect(directions, `seed=${seed}`).not.toContain('down')
          if (node.id === map.endNodeId) expect(directions, `seed=${seed}`).not.toContain('up')
        }
      }
    }
  })

  it.each(SEEDS)('시드 %i: 3층 보스방 배경은 boss (dead 오인 방지 — LORE 3절 거대 공동)', (seed) => {
    const game = makeState(seed)
    const floor3 = game.map[2]
    const bossNode = floor3.nodes.find((n) => n.content.type === 'boss')!
    expect(sceneBackgroundKindOf(bossNode, floor3.nodes)).toBe('boss')
    // 3층 시작은 위로 보스방 하나 — 'f' (3층 필요 배경은 f·boss 2종뿐)
    const startNode = floor3.nodes.find((n) => n.id === floor3.startNodeId)!
    expect(sceneBackgroundKindOf(startNode, floor3.nodes)).toBe('f')
  })

  it('씬 배경 종류 = 보이는 출구 집합 (막힘=출구 없음, end=계단 — 시드 fan-out)', () => {
    // 배경이 이동 버튼 방위와 정합해야 한다는 결정(ali)의 게이트 — 오라클은 이동 버튼 유도
    // (deriveMoveTargets)와의 대조: 배경 코드의 f/l/r는 이동 방위 up/left/right와 일치해야 한다
    for (let seed = 1; seed <= 300; seed++) {
      for (const floor of [1, 2, 3] as const) {
        const { map } = generateFloorMap(createSeededRng(seed), floor)
        const vm = computeAutoMapVM(map, map.nodes.map((n) => n.id), map.startNodeId, '테스트')
        for (const node of map.nodes) {
          const kind = sceneBackgroundKindOf(node, map.nodes)
          const label = `seed=${seed} floor=${floor} node=${node.id}`
          if (node.content.type === 'end') {
            expect(kind, label).toBe('stairs')
            continue
          }
          const directions = new Set(deriveMoveTargets(node, true, vm).map((t) => t.direction))
          const expected =
            `${directions.has('up') ? 'f' : ''}${directions.has('left') ? 'l' : ''}${directions.has('right') ? 'r' : ''}` ||
            'dead'
          expect(kind, label).toBe(expected)
        }
      }
    }
  })

  it.each(SEEDS)('시드 %i: 다음 층 이동 선택지는 셀렉터 입력(canAdvanceFloor)과 일치 (RULES.md 8절)', (seed) => {
    const game = makeState(seed)
    const atEnd = structuredClone(game)
    atEnd.currentNodeId = currentFloorMap(atEnd).endNodeId
    atEnd.discoveredNodeIds = [...atEnd.discoveredNodeIds, atEnd.currentNodeId] // 이동=발견
    // 판정은 셀렉터 몫 — 뷰모델은 입력값을 그대로 표시로 매핑해야 한다 (core 함수는 테스트 오라클)
    const can = canAdvanceFloor(atEnd)
    const vm = deriveGameScreenVM({ ...baseInput(atEnd), game: atEnd, canAdvanceFloor: can })
    // 층 이동은 씬 중앙의 강조(strong) 액션 — 행동 실행과 같은 위계 (UI 폴리싱 결정)
    expect(vm.scene.centerActions.some((a) => a.id === 'next-floor' && a.strong === true)).toBe(can)
  })
})

describe('deriveViewModel — 전투 국면 (RULES.md 4절)', () => {
  function combatInput(seed: number): { input: DeriveGameScreenInput; monsterId: string } {
    const game = makeState(seed)
    // 보스가 아닌 일반 몬스터로 전투 세션 합성 (없으면 생성 자체가 스펙 위반)
    const monsterId = Object.keys(game.monsters).find((id) => id !== game.boss.monsterId)!
    expect(monsterId).toBeDefined()
    // 시작 지급에 회복 물약이 들어오면서(khai 2026-08-07) 기본 상태에도 사용 버튼이 뜬다.
    // 아래 시드 팬아웃은 **회복 아이템이 없을 때의** 행동 구성을 잠그는 자리라 비워 둔다
    // (보유 시 버튼이 붙는 것은 바로 다음 테스트가 잠근다)
    game.player.inventory = game.player.inventory.map((item) => (item?.type === 'usable' ? null : item))
    const combat: CombatSession = { nodeId: game.currentNodeId, monsterId, turn: 'player', ap: 3, status: 'ongoing' }
    return {
      input: { ...baseInput(game), phase: 'combat', combat, canMove: false, canPersuade: true },
      monsterId,
    }
  }

  it.each(SEEDS)('시드 %i: 인카운터 행동은 공격/도망 2종, 이동 버튼 없음', (seed) => {
    const { input } = combatInput(seed)
    const vm = deriveGameScreenVM(input)
    expect(vm.scene.encounterActions.map((a) => a.id)).toEqual(['attack', 'defend', 'flee', 'combat-wait'])
    expect(vm.scene.moveTargets).toEqual([])
    expect(vm.scene.monster?.monsterId).toBe(input.combat!.monsterId)
    // 몬스터 생명력은 공개 정보 (RULES.md 3절) — 체력바 표기용 hp/maxHp 동봉
    const monster = input.game.monsters[input.combat!.monsterId]
    expect(vm.scene.monster?.hp).toBe(monster.hp)
    expect(vm.scene.monster?.maxHp).toBe(monster.stats.vitality)
  })

  it('살펴보기 공개 범위 — 이름/성격/말버릇/생명력/공격력/방어력만, 말빨·운 비공개 (RULES.md 3절)', () => {
    const { input, monsterId } = combatInput(1)
    const monster = input.game.monsters[monsterId]
    monster.persona = {
      name: '허세왕 고블린',
      role: '길목 지킴이',
      personality: '허세가 심하다',
      want: '반짝이는 것',
      weakness: '칭찬',
      habit: '"흥!" 하고 콧방귀를 뀐다',
      flaw: '노래 실력 얘기에 약하다',
      traits: { aggression: 7, caution: 3, whimsy: 4 },
    }
    const vm = deriveGameScreenVM(input)
    expect(vm.monsterDetail).toEqual({
      name: '허세왕 고블린',
      personality: '허세가 심하다',
      habit: '"흥!" 하고 콧방귀를 뀐다',
      hp: monster.hp,
      attack: monster.stats.attack,
      defense: monster.stats.defense,
    }) // toEqual 완전 일치 — tongue/luck 등 여분 필드가 새면 실패한다
  })

  it('회복 아이템 보유 시 전투 행동에 사용 버튼이 추가된다 (인벤토리 동선 단축)', () => {
    const { input } = combatInput(1)
    input.game.player.inventory[0] = { id: 'i-potion', name: '회복 물약', type: 'usable', stackable: true, effect: 5 }
    const vm = deriveGameScreenVM(input)
    expect(vm.scene.encounterActions.map((a) => a.id)).toEqual(['attack', 'defend', 'flee', 'use-heal-item', 'combat-wait'])
  })

  it('능력치 상승 품목만 있으면 회복 사용 버튼이 뜨지 않는다 (RULES.md 7절 useKind)', () => {
    const { input } = combatInput(1)
    input.game.player.inventory[0] = {
      id: 'i-tongue-elixir',
      name: '말빨의 비약',
      type: 'usable',
      stackable: false,
      effect: 2,
      useKind: 'stat',
      useStat: 'tongue',
    }
    const vm = deriveGameScreenVM(input)
    expect(vm.scene.encounterActions.map((a) => a.id)).toEqual(['attack', 'defend', 'flee', 'combat-wait'])
    // 회복 물약이 함께 있으면 다시 노출된다 (비약이 앞 슬롯이어도 판정 기준은 회복 보유 여부)
    input.game.player.inventory[1] = { id: 'i-potion', name: '회복 물약', type: 'usable', stackable: true, effect: 5 }
    expect(deriveGameScreenVM(input).scene.encounterActions.map((a) => a.id)).toContain('use-heal-item')
  })

  it('몬스터 턴에는 인카운터 행동이 비워진다 (자동 진행은 컨테이너 소유)', () => {
    const { input } = combatInput(1)
    const vm = deriveGameScreenVM({ ...input, combat: { ...input.combat!, turn: 'monster' } })
    expect(vm.scene.encounterActions).toEqual([])
  })

  it('AP 표시 — 잔여 AP는 플레이어 턴에만, 행동에는 비용 배지 동봉 (RULES.md 4절 비용표)', () => {
    const { input } = combatInput(1)
    const vm = deriveGameScreenVM(input)
    expect(vm.scene.combatAp).toBe(3)
    // 대기는 마지막 + 0 AP 배지 생략 (ali 확정 2026-08-07)
    expect(vm.scene.encounterActions.map((a) => [a.id, a.cost])).toEqual([
      ['attack', 3],
      ['defend', 2],
      ['flee', 2],
      ['combat-wait', undefined],
    ])
    // 몬스터 턴·비전투에는 게이지 없음
    expect(deriveGameScreenVM({ ...input, combat: { ...input.combat!, turn: 'monster' } }).scene.combatAp).toBeNull()
    expect(deriveGameScreenVM({ ...baseInput(input.game), phase: 'explore' }).scene.combatAp).toBeNull()
    // 잔여 1 AP — 아이템(1)·대기(0)만 남는 예산이 게이지에 그대로 표시된다
    const lowAp = deriveGameScreenVM({ ...input, combat: { ...input.combat!, ap: 1 } })
    expect(lowAp.scene.combatAp).toBe(1)
    expect(lowAp.scene.encounterActions.map((a) => a.id)).toEqual(['combat-wait'])
    // 전투 중 대기 굴림 — 굴림 버튼에도 비용 배지 데이터 동봉 (RULES.md 4절 개정: 굴림 시점 차감)
    const withRoll = deriveGameScreenVM({ ...input, canRollDice: true, pendingRollDc: 12 })
    expect(withRoll.scene.dicePrompt).toEqual({ dc: 12, apCost: 3 })
  })

  it('전투 중 AP 부족으로 입력이 잠기면 사유 문구를 안내한다 (UI-STORE-GUIDE AP 절)', () => {
    const { input } = combatInput(1)
    const freeAction = { phase: 'idle' as const, usesLeft: 2, retriesLeft: null }
    // 잔여 2 AP < 설득 3 — 셀렉터가 canPersuade=false를 준 상황의 사유 표기
    const lowAp = deriveGameScreenVM({
      ...input,
      freeAction,
      canPersuade: false,
      combat: { ...input.combat!, ap: 2 },
    })
    expect(lowAp.status.freeAction.placeholder).toContain('행동력이 부족')
    // 몬스터 턴 사유
    const monsterTurn = deriveGameScreenVM({
      ...input,
      freeAction,
      canPersuade: false,
      combat: { ...input.combat!, turn: 'monster' },
    })
    expect(monsterTurn.status.freeAction.placeholder).toContain('상대의 턴')
    // 사용횟수 소진이 원인일 때는 기본 문구 유지 (잔여 횟수 표기가 이미 설명)
    const exhausted = deriveGameScreenVM({
      ...input,
      freeAction: { phase: 'idle' as const, usesLeft: 0, retriesLeft: null },
      canPersuade: false,
    })
    expect(exhausted.status.freeAction.placeholder).toBe('상대의 마음을 돌릴 말을 입력하세요…')
  })

  it('몬스터 태세·우물쭈물 표시 — 진행 중 전투의 그 몬스터에만 (decisions/0017)', () => {
    const { input, monsterId } = combatInput(1)
    const base = deriveGameScreenVM(input)
    expect(base.scene.monster).toMatchObject({ defending: false, fidgeting: false })
    // 플레이어 방어 태세는 상태(초상 로켓 방패) 쪽 — 몬스터 방패와 대칭 어휘
    expect(base.status.defending).toBe(false)
    expect(
      deriveGameScreenVM({ ...input, combat: { ...input.combat!, defendActive: true } }).status.defending,
    ).toBe(true)
    const flagged = deriveGameScreenVM({
      ...input,
      combat: { ...input.combat!, monsterDefendActive: true, monsterIdleStreak: 1 },
    })
    expect(flagged.scene.monster).toMatchObject({ defending: true, fidgeting: true })
    // 잔류 표시(전투 종료 후 막타 연출) 몬스터는 항상 false — 태세는 세션의 사실이다
    const game = structuredClone(input.game)
    game.monsters[monsterId].hp = 0
    const lingering = deriveGameScreenVM({
      ...baseInput(game),
      lingeringMonsterId: monsterId,
    })
    expect(lingering.scene.monster).toMatchObject({ defending: false, fidgeting: false })
  })

  it('HP 미터 표시 보정 — 대기 연출 변화량 역적용 + [0, 최대] 클램프 (스포일러 방지)', () => {
    const { input, monsterId } = combatInput(1)
    const monster = input.game.monsters[monsterId]
    input.game.player.hp = 10
    // 대기 피해 7 역적용 → 피격 전 수치 표시. 몬스터도 동일 (살펴보기와 정합)
    const vm = deriveGameScreenVM({ ...input, playerHpAdjust: 7, monsterHpAdjust: 5 })
    expect(vm.status.hp).toBe(Math.min(17, input.game.player.stats.vitality))
    expect(vm.scene.monster?.hp).toBe(Math.min(monster.hp + 5, monster.stats.vitality))
    expect(vm.monsterDetail?.hp).toBe(vm.scene.monster?.hp)
    // 오버킬 역적용은 실제 가능 범위로 클램프 — 최대치를 넘겨 표시하지 않는다
    const overkill = deriveGameScreenVM({ ...input, playerHpAdjust: 999 })
    expect(overkill.status.hp).toBe(input.game.player.stats.vitality)
  })

  it('잔류 몬스터(lingeringMonsterId) — 처치 연출 대기 동안 스프라이트·체력바 유지', () => {
    const game = makeState(1)
    const monsterId = Object.keys(game.monsters).find((id) => id !== game.boss.monsterId)!
    game.monsters[monsterId].hp = 0 // 처치됨 — 인카운터는 이미 해소된 상태를 가정
    const vm = deriveGameScreenVM({
      ...baseInput(game),
      lingeringMonsterId: monsterId,
      monsterHpAdjust: 6, // 막타 역적용 — 피격 전 수치로 표시
    })
    expect(vm.scene.monster?.monsterId).toBe(monsterId)
    expect(vm.scene.monster?.hp).toBe(6)
    expect(vm.scene.encounterActions).toEqual([]) // 인카운터는 끝났다 — 행동 없음
  })

  it('보스전에는 이탈(도망/후퇴) 버튼이 없다 (ali 확정 2026-08-07 — RULES.md 9절 개정 협의 중)', () => {
    const game = makeState(1)
    const bossId = game.boss.monsterId
    const bossNode = game.map[2].nodes.find((n) => n.content.type === 'boss')!
    const combat: CombatSession = { nodeId: bossNode.id, monsterId: bossId, turn: 'player', ap: 3, status: 'ongoing' }
    const vm = deriveGameScreenVM({ ...baseInput(game), phase: 'combat', combat, canMove: false })
    expect(vm.scene.encounterActions.find((a) => a.id === 'flee')).toBeUndefined()
  })
})

describe('deriveViewModel — 함정·교섭 국면', () => {
  it('함정 선택지는 해제 시도/조심히 지나가기 2종 (RULES.md 5절 — 진입 즉시 선택)', () => {
    const game = makeState(1)
    const vm = deriveGameScreenVM({ ...baseInput(game), phase: 'trap-choice', canMove: false })
    expect(vm.scene.encounterActions.map((a) => a.id)).toEqual(['trap-disarm', 'trap-pass'])
  })

  it('주사위 대기(awaitingDice)는 셀렉터 입력(canRollDice)을 그대로 매핑 — 굴림 확정은 유저의 결정 (RULES.md 3절)', () => {
    const game = makeState(1)
    // 대기 중 + 재제안 가능: 굴림 버튼 노출 + 파기 경고 플레이스홀더 (RULES.md 3절 파기 기준)
    const awaiting = deriveGameScreenVM({
      ...baseInput(game),
      phase: 'explore',
      canMove: false,
      canPersuade: true,
      canRollDice: true,
      pendingRollDc: 12,
    })
    expect(awaiting.status.freeAction.awaitingDice).toBe(true)
    expect(awaiting.status.freeAction.placeholder).toContain('파기')
    // 판정 대기 카드 — 씬 중앙에 DC와 굴림 버튼 노출 (승인 후 굴림/재제안 선택 명시)
    expect(awaiting.scene.dicePrompt).toEqual({ dc: 12 })
    // 사용횟수 소진 후에도 대기 굴림은 유효 — 입력 비활성과 독립 (승인 시점 차감 규칙)
    const exhausted = deriveGameScreenVM({
      ...baseInput(game),
      phase: 'explore',
      canMove: false,
      canPersuade: false,
      canRollDice: true,
    })
    expect(exhausted.status.freeAction.awaitingDice).toBe(true)
    expect(exhausted.status.freeAction.enabled).toBe(false)
    // 대기 없음: 버튼·카드 미노출, 플레이스홀더는 국면 기본값
    const idle = deriveGameScreenVM({ ...baseInput(game), phase: 'explore', canMove: false, canPersuade: true })
    expect(idle.status.freeAction.awaitingDice).toBe(false)
    expect(idle.status.freeAction.placeholder).not.toContain('파기')
    expect(idle.scene.dicePrompt).toBeNull()
  })
})

describe('deriveViewModel — 묘사 진행 (살펴보기 ⑤·⑥)', () => {
  /** 묘사 노드에 서 있는 상태 픽스처 — 시드를 훑어 묘사 노드가 배치된 판을 찾는다 */
  function descriptionFixture() {
    for (const seed of SEEDS) {
      const game = makeState(seed)
      for (const floorMap of game.map) {
        const node = floorMap.nodes.find((n) => n.content.type === 'description')
        if (!node) continue
        const at = structuredClone(game)
        at.currentFloor = floorMap.floor
        at.currentNodeId = node.id
        at.discoveredNodeIds = [...at.discoveredNodeIds, node.id]
        return { game: at, nodeId: node.id }
      }
    }
    throw new Error('묘사 노드가 배치된 시드를 찾지 못했다')
  }

  function narrativeWith(descriptionDetails: Record<string, string[]>) {
    return {
      encounterDetails: {},
      descriptionDetails,
      clueTexts: {},
      ambientTexts: [],
      prologue: { title: '테스트', paragraphs: [], objective: '테스트 목표' },
    }
  }

  // 특징 없는 노드의 씬 묘사 (decisions/0022) — 이 자리는 원래 층당 고정 문구 하나여서
  // 빈 칸마다 같은 문장이 반복됐다 (khai 실플레이 지적 2026-08-06)
  it('빈 노드는 GM이 만든 3줄 중 하나를 쓰고, 재방문해도 같은 줄이 나온다', () => {
    const { game } = descriptionFixture()
    game.followUpProgress = {}
    const ambient = ['먼지 쌓인 갱도가 이어진다.', '눈에 걸리는 것이 없다.', '발소리만 낮게 울린다.']
    const narrative = { ...narrativeWith({}), ambientTexts: ambient }
    const at = (nodeId: string) => {
      const g = { ...game, currentNodeId: nodeId }
      return deriveGameScreenVM({ ...baseInput(g), phase: 'explore', narrative }).scene.description
    }
    const nodeIds = currentFloorMap(game).nodes.map((n) => n.id)
    for (const id of nodeIds) {
      const first = at(id)
      // 인카운터·시작·계단 노드는 자기 서술을 쓴다 — ambient가 나온 노드만 본다
      if (!ambient.includes(first)) continue
      expect(at(id), `${id} 재방문 시 다른 줄이 나오면 안 된다`).toBe(first)
    }
  })

  it('GM 생성이 비면 층별 고정 문구로 되돌아간다 — 구세이브·mock 실패 경로', () => {
    const { game } = descriptionFixture()
    game.followUpProgress = {}
    const vm = deriveGameScreenVM({
      ...baseInput(game),
      phase: 'explore',
      narrative: narrativeWith({}), // ambientTexts: []
    })
    expect(vm.scene.description).toBe(FLOOR_AMBIENT[game.currentFloor as 1 | 2 | 3])
  })

  it('살펴보기 전에는 유도 문구 + "살펴본다" 라벨', () => {
    const { game, nodeId } = descriptionFixture()
    const vm = deriveGameScreenVM({
      ...baseInput(game),
      phase: 'description',
      narrative: narrativeWith({ [nodeId]: ['첫 장면 서술.'] }),
    })
    expect(vm.scene.description).toContain('눈길을 끄는 것')
    expect(vm.scene.centerActions.find((a) => a.id === 'advance-description')?.label).toBe('살펴본다')
  })

  it('진행 후에는 마지막 공개 서술이 나레이션에 노출 + "더 살펴본다" 라벨 (심층 탐색)', () => {
    const { game, nodeId } = descriptionFixture()
    game.followUpProgress[nodeId] = 1
    const vm = deriveGameScreenVM({
      ...baseInput(game),
      phase: 'description',
      narrative: narrativeWith({ [nodeId]: ['첫 장면 서술.', '둘째 장면 서술.'] }),
    })
    expect(vm.scene.description).toBe('첫 장면 서술.')
    expect(vm.scene.centerActions.find((a) => a.id === 'advance-description')?.label).toBe('더 살펴본다')
  })

  it('체인 소진 후(explore 복귀)에도 노드에 있는 동안 마지막 서술이 유지된다', () => {
    const { game, nodeId } = descriptionFixture()
    game.followUpProgress[nodeId] = 2
    const vm = deriveGameScreenVM({
      ...baseInput(game),
      phase: 'explore',
      narrative: narrativeWith({ [nodeId]: ['첫 장면 서술.', '마지막 장면 서술.'] }),
    })
    expect(vm.scene.description).toBe('마지막 장면 서술.')
    expect(vm.scene.centerActions.some((a) => a.id === 'advance-description')).toBe(false)
  })

  it('서사 데이터가 없으면(폴백 세계) 유도 문구로 폴백한다', () => {
    const { game, nodeId } = descriptionFixture()
    game.followUpProgress[nodeId] = 1
    const vm = deriveGameScreenVM({ ...baseInput(game), phase: 'description', narrative: null })
    expect(vm.scene.description).toContain('눈길을 끄는 것')
  })
})

describe('deriveViewModel — 로그·핫스팟', () => {
  it('로그 채널 게이트 — dev 채널은 showDevLog에서만 포함 (UI-STORE-GUIDE 4절)', () => {
    const game = makeState(1)
    const log: LogEntry[] = [
      { id: 0, channel: 'dev', kind: 'event', tokens: ['[init] 1층 맵 생성'] },
      { id: 1, channel: 'player', kind: 'input', tokens: ['> 노래 실력을 칭찬한다'] },
      { id: 2, channel: 'player', kind: 'narration', tokens: ['GM의 서술 문장.'] },
    ]
    const playerOnly = deriveGameScreenVM({ ...baseInput(game), log })
    expect(playerOnly.log.entries.map((e) => e.id)).toEqual([1, 2])
    const withDev = deriveGameScreenVM({ ...baseInput(game), log, showDevLog: true })
    expect(withDev.log.entries.map((e) => e.id)).toEqual([0, 1, 2])
  })

  it('로그 공개 게이트 — player 라인은 revealUpToId 이하만, dev 라인은 즉시 (스포일러 방지)', () => {
    const game = makeState(1)
    const log: LogEntry[] = [
      { id: 0, channel: 'player', kind: 'narration', tokens: ['이미 공개된 서술.'] },
      { id: 1, channel: 'dev', kind: 'event', tokens: ['[dev] 내부 기록'] },
      { id: 2, channel: 'player', kind: 'check-fail', tokens: ['아직 연출 중인 판정 라인.'] },
    ]
    const gated = deriveGameScreenVM({ ...baseInput(game), log, showDevLog: true, revealUpToId: 0 })
    expect(gated.log.entries.map((e) => e.id)).toEqual([0, 1]) // 2는 연출 종료 대기
    const revealed = deriveGameScreenVM({ ...baseInput(game), log, showDevLog: true, revealUpToId: 2 })
    expect(revealed.log.entries.map((e) => e.id)).toEqual([0, 1, 2])
  })

  it.each(SEEDS)('시드 %i: 단서·보물 노드에서 핫스팟 노출 (RULES.md 7·9절)', (seed) => {
    const game = makeState(seed)
    const clueNode = game.map.flatMap((f) => f.nodes).find((n) => n.clueId)
    const treasureNode = game.map.flatMap((f) => f.nodes).find((n) => n.treasure.length > 0)
    expect(clueNode).toBeDefined() // 균열 단서는 1·2층에 사전 배치된다 (RULES.md 9절)
    expect(treasureNode).toBeDefined() // 보물은 시작 시 사전 배치된다 (RULES.md 7절)

    const atClue = structuredClone(game)
    atClue.currentFloor = game.map.find((f) => f.nodes.some((n) => n.id === clueNode!.id))!.floor
    atClue.currentNodeId = clueNode!.id
    atClue.discoveredNodeIds = [...atClue.discoveredNodeIds, clueNode!.id] // 이동=발견
    const vm = deriveGameScreenVM({ ...baseInput(atClue), game: atClue })
    expect(vm.scene.centerActions.some((a) => a.id === 'collect-clue')).toBe(true)
  })
})
