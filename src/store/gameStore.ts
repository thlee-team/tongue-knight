// 게임 스토어 (Zustand) — UI ↔ core/GM 세션의 접점.
// 액션 본문은 core 순수 함수·gm/session 호출 + 로그 축적만 한다 (게임 로직 구현 금지 —
// AGENTS.md 아키텍처 경계). 비동기 GM 응답은 turnSeq로 도착 시점을 검증해
// 지나간 턴을 덮어쓰지 않는다.

import { create } from 'zustand'
import type { GameState, TriggeredEncounter } from '@/core/types'
import { createSeededRng, type Rng } from '@/core/rng'
import {
  abandonNegotiation,
  advanceFloor,
  canAdvanceFloor,
  currentFloorMap,
  moveToNode,
} from '@/core/exploration'
import { fleeCombat, performAttack, startCombat, type CombatSession } from '@/core/combat'
import { beginTrap, continueTrap, type TrapOutcome, type TrapSession } from '@/core/trap'
import { canAttempt, createFreeActionStateFor, type FreeActionState } from '@/core/freeAction'
import { advanceFollowUp } from '@/core/followUp'
import { collectClueAtCurrentNode } from '@/core/notes'
import { pickupTreasure, consumeItem } from '@/core/inventory'
import { loadSave, type LoadPoint } from '@/core/snapshot'
import { checkEnding, type Ending } from '@/core/ending'
import { createMockGm } from '@/gm/mockGm'
import { derivePersuasionTurn, runEpilogue, runPersuasion, startNewGame, type WorldNarrative } from '@/gm/session'
import type { GmClient } from '@/gm/types'

export interface GameStore {
  gm: GmClient
  rng: Rng
  game: GameState | null
  narrative: WorldNarrative | null
  combat: CombatSession | null
  /** 지각 성공 후 해제 선택 대기 중인 함정 세션 (RULES.md 5절 — 선택은 지각 결과를 본 뒤) */
  trapSession: TrapSession | null
  /** 현재 인카운터/묘사의 자유행동 상태 — 인카운터 진입 시 초기화 (RULES.md 3절) */
  freeAction: FreeActionState | null
  log: string[]
  busy: boolean
  ending: Ending | null
  epilogue: string | null
  /** 비동기 턴 검증용 시퀀스 — 늦게 온 응답 폐기 */
  turnSeq: number

  newGame(seed: number): Promise<void>
  move(nodeId: string): void
  goNextFloor(): void
  attack(): void
  flee(): void
  resolveTrapHere(attemptDisarm: boolean): void
  persuade(userInput: string): Promise<void>
  /** 교섭에서 물러선다 — 결렬 종결(해소, 재발동 없음). 전투 이탈은 flee */
  leaveEncounter(): void
  advanceDescription(): void
  collectClue(): void
  pickup(): void
  useInventoryItem(slot: number): void
  loadFrom(point: LoadPoint): void
}

export const useGameStore = create<GameStore>((set, get) => {
  const pushLog = (...lines: string[]) => set((s) => ({ log: [...s.log, ...lines] }))

  /** 상태 반영 + 엔딩 검사 (사망·클리어 시 에필로그 요청). deathCause는 사망 유발 액션이 전달 */
  const commit = (game: GameState, deathCause?: string) => {
    set({ game })
    const ending = checkEnding(game)
    if (ending && get().ending === null) {
      set({ ending, combat: null, trapSession: null, freeAction: null })
      pushLog(ending === 'clear' ? '— 클리어! —' : '— 사망 —')
      const seq = get().turnSeq + 1
      set({ turnSeq: seq })
      const deathContext =
        ending === 'death'
          ? { floor: game.currentFloor, nodeId: game.currentNodeId, cause: deathCause ?? '알 수 없는 위험' }
          : undefined
      void runEpilogue(get().gm, game, ending, deathContext).then((epilogue) => {
        if (get().turnSeq === seq) {
          set({ epilogue })
          pushLog(epilogue)
        }
      })
    }
  }

  const logTrapOutcome = (outcome: TrapOutcome) =>
    pushLog(
      `함정! 지각 ${outcome.perception.success ? '성공' : '실패'}` +
        (outcome.disarm ? ` → 해제 ${outcome.disarm.success ? '성공' : '실패'}` : '') +
        (outcome.evade ? ` → 회피 ${outcome.evade.success ? '성공' : '실패'}` : '') +
        (outcome.damage > 0 ? ` — 피해 ${outcome.damage}` : ' — 무사히 지나갔다'),
    )

  /** 인카운터 발동 공통 처리 — 자유행동 초기화(소비 이력 반영), 전투/함정이면 세션 시작 */
  const onTriggered = (triggered: TriggeredEncounter) => {
    set({ freeAction: createFreeActionStateFor(get().game!) })
    const intro = get().narrative?.encounterDetails[triggered.nodeId]?.intro
    if (intro) pushLog(intro)
    if ((triggered.kind === 'combat' || triggered.kind === 'boss') && triggered.monsterId) {
      const { combat, initiative } = startCombat(get().rng, triggered.nodeId, triggered.monsterId)
      set({ combat })
      pushLog(`전투 개시 — 선공: ${initiative.first === 'player' ? '플레이어' : '몬스터'} (${initiative.playerRoll} vs ${initiative.monsterRoll})`)
      return
    }
    if (triggered.kind === 'trap') {
      // 진입 시 지각 판정 자동 수행 (RULES.md 5절) — 실패면 회피·적용까지 자동,
      // 성공이면 해제 선택 대기 (resolveTrapHere로 이어진다)
      const begin = beginTrap(get().rng, get().game!)
      if (!begin.ok) return
      if (begin.session) {
        set({ trapSession: begin.session })
        pushLog(`수상한 낌새를 알아챘다 (지각 ${begin.session.perception.total}). 해제를 시도할까?`)
      } else {
        logTrapOutcome(begin.outcome!)
        set({ freeAction: null })
        commit(begin.state, '함정')
      }
    }
  }

  return {
    gm: createMockGm(),
    rng: createSeededRng(0),
    game: null,
    narrative: null,
    combat: null,
    trapSession: null,
    freeAction: null,
    log: [],
    busy: false,
    ending: null,
    epilogue: null,
    turnSeq: 0,

    async newGame(seed) {
      if (get().busy) return
      const rng = createSeededRng(seed)
      const seq = get().turnSeq + 1
      set({ busy: true, turnSeq: seq, rng, game: null, narrative: null, combat: null, trapSession: null, freeAction: null, log: [], ending: null, epilogue: null })
      const initLog: string[] = []
      // 생성 진행 라인을 log에 실시간 반영 — 로딩 화면 티커가 소비한다 (UI 표시용 스트리밍)
      const { state, narrative } = await startNewGame(get().gm, rng, (line) => {
        initLog.push(line)
        if (get().turnSeq === seq) set({ log: [...initLog] })
      })
      if (get().turnSeq !== seq) return // 새 요청이 끼어듦 — 폐기
      set({ game: state, narrative, busy: false, log: initLog })
    },

    move(nodeId) {
      const game = get().game
      if (!game || get().busy || get().ending) return
      const result = moveToNode(game, nodeId)
      if (!result.ok) {
        pushLog(`이동 불가 (${result.error})`)
        return
      }
      commit(result.state)
      if (result.triggered) {
        onTriggered(result.triggered)
      } else {
        // 자유행동은 인카운터/묘사당 별도 3회 (RULES.md 3절) — 묘사 진입 시 소비 이력 반영해
        // 초기화(재진입 리필 파밍 방지), 그 외 제거
        const node = currentFloorMap(result.state).nodes.find((n) => n.id === result.state.currentNodeId)!
        set({ freeAction: node.content.type === 'description' ? createFreeActionStateFor(result.state) : null })
      }
    },

    goNextFloor() {
      const game = get().game
      if (!game || get().busy || get().ending || !canAdvanceFloor(game)) return
      const next = advanceFloor(game)
      set({ freeAction: null }) // 층 시작 노드는 인카운터/묘사가 아니다
      commit(next)
      pushLog(`${next.currentFloor}층으로 내려간다.`)
    },

    attack() {
      const game = get().game
      const combat = get().combat
      // busy 중(설득 응답 대기) 전투 액션 차단 — 늦은 응답이 전투 진행을 덮어쓰는 경합 방지
      if (!game || !combat || combat.status !== 'ongoing' || get().busy || get().ending) return
      const step = performAttack(game, combat, get().rng)
      set({ combat: step.combat })
      const attacker = step.result.attacker === 'player' ? '플레이어' : '몬스터'
      pushLog(
        step.result.evaded
          ? `${attacker}의 공격 (${step.result.attackValue}) — 회피됨`
          : `${attacker}의 공격 (${step.result.attackValue}) — 피해 ${step.result.damage}`,
      )
      if (step.combat.status === 'player-won') {
        pushLog('몬스터를 쓰러뜨렸다!')
        // 종결된 전투 세션은 즉시 정리 — 잔존 세션이 설득 제출·교섭 이탈 차단을 일으키지 않도록
        set({ combat: null, freeAction: null })
      }
      commit(step.state, '전투')
    },

    flee() {
      const game = get().game
      const combat = get().combat
      if (!game || !combat || combat.status !== 'ongoing' || get().busy || get().ending) return
      const fled = fleeCombat(game, combat)
      set({ combat: null, freeAction: null })
      pushLog('전투에서 도망쳤다.')
      commit(fled.state)
    },

    resolveTrapHere(attemptDisarm) {
      const game = get().game
      const session = get().trapSession
      if (!game || !session || get().busy || get().ending) return
      const result = continueTrap(get().rng, game, session, attemptDisarm) // 판정·해소는 core 소유
      set({ trapSession: null, freeAction: null })
      logTrapOutcome(result.outcome)
      commit(result.state, '함정')
    },

    async persuade(userInput) {
      const game = get().game
      const freeAction = get().freeAction
      if (!game || !freeAction || get().busy || get().ending) return
      if (!canAttempt(freeAction) && freeAction.phase !== 'rejected') return

      const combat = get().combat
      // 턴 유형·대상 판정은 session 계층 소유 — pending 후속 인카운터가 노드 유형보다 우선
      const { turnType, monsterId } = derivePersuasionTurn(
        game,
        combat && combat.status === 'ongoing' ? combat.monsterId : null,
      )

      const seq = get().turnSeq + 1
      set({ busy: true, turnSeq: seq })
      const result = await runPersuasion({
        gm: get().gm,
        rng: get().rng,
        state: game,
        narrative: get().narrative,
        freeAction,
        turnType,
        userInput,
        turnId: `t${seq}`,
        history: get().log.slice(-5),
        monsterId,
      })
      if (get().turnSeq !== seq) return // 늦게 온 응답 — 지나간 턴을 덮어쓰지 않는다
      set({ busy: false, freeAction: result.freeAction })
      pushLog(`> ${userInput}`, ...result.narrations)
      if (result.success && turnType !== 'free-action') {
        set({ combat: null, freeAction: null })
        pushLog('설득이 통했다 — 인카운터 해소.')
      }
      // 자유행동으로 함정을 우회하는 등 해당 노드가 해소되면 함정 세션도 정리
      const trapSession = get().trapSession
      if (trapSession && result.state.resolvedNodeIds.includes(trapSession.nodeId)) {
        set({ trapSession: null, freeAction: null })
        pushLog('함정을 벗어났다.')
      }
      commit(result.state, '설득 실패의 대가')
    },

    leaveEncounter() {
      const game = get().game
      if (!game || get().busy || get().ending || get().combat?.status === 'ongoing') return
      const result = abandonNegotiation(game) // 이탈 가능 판정·해소는 core 소유
      if (!result.ok) return
      set({ freeAction: null })
      pushLog('말을 거두고 물러선다 — 교섭 결렬.')
      commit(result.state)
    },

    advanceDescription() {
      const game = get().game
      if (!game || get().busy || get().ending) return
      const node = currentFloorMap(game).nodes.find((n) => n.id === game.currentNodeId)!
      if (node.content.type !== 'description' || game.pendingFollowUpEncounter) return
      const progressBefore = game.followUpProgress[game.currentNodeId] ?? 0
      const { state, outcome } = advanceFollowUp(game)
      const text = get().narrative?.descriptionDetails[game.currentNodeId]?.[progressBefore]
      if (text && outcome.type !== 'exhausted') pushLog(text)
      if (outcome.type === 'event') pushLog(`획득: ${outcome.reward.name}${outcome.delivered === 'node' ? ' (인벤토리가 가득 — 바닥에 남김)' : ''}`)
      if (outcome.type === 'none') pushLog('별다른 것은 없었다.')
      commit(state)
      if (outcome.type === 'encounter') onTriggered(outcome.triggered)
    },

    collectClue() {
      const game = get().game
      if (!game || get().busy || get().ending) return
      const { state, collected } = collectClueAtCurrentNode(game)
      if (!collected) return
      const text = get().narrative?.clueTexts[collected.id]
      pushLog(text ?? `단서를 얻었다 (${collected.id})`)
      commit(state)
    },

    pickup() {
      const game = get().game
      if (!game || get().busy || get().ending) return
      const { state, picked } = pickupTreasure(game)
      if (picked.length > 0) pushLog(`주웠다: ${picked.map((i) => i.name).join(', ')}`)
      commit(state)
    },

    useInventoryItem(slot) {
      const game = get().game
      if (!game || get().busy || get().ending) return
      const result = consumeItem(game, slot)
      if (result.ok) {
        pushLog(`회복 아이템 사용 — HP ${result.state.player.hp}`)
        commit(result.state)
      }
    },

    loadFrom(point) {
      const game = get().game
      if (!game) return
      const loaded = loadSave(game, point)
      set({ game: loaded, ending: null, epilogue: null, combat: null, trapSession: null, freeAction: null, turnSeq: get().turnSeq + 1, busy: false })
      pushLog(`저장 지점에서 다시 시작한다 (${point}).`)
      // 진입 직전 스냅샷은 인카운터 발동 전 상태 — 미해결 노드 위에서는 이동이 차단되므로
      // 진입 시맨틱대로 재발동해 세션을 복구한다 (안 하면 로드 직후 갇힘)
      const node = currentFloorMap(loaded).nodes.find((n) => n.id === loaded.currentNodeId)!
      if (node.content.type === 'description') {
        set({ freeAction: createFreeActionStateFor(loaded) }) // 묘사당 3회, 소비 이력 반영
        return
      }
      if (loaded.resolvedNodeIds.includes(node.id)) return
      if (node.content.type === 'encounter') {
        onTriggered({ kind: node.content.kind, nodeId: node.id, monsterId: node.content.monsterId, trapId: node.content.trapId })
      } else if (node.content.type === 'boss') {
        onTriggered({ kind: 'boss', nodeId: node.id, monsterId: node.content.monsterId })
      }
    },
  }
})
