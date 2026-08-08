// 게임 스토어 (Zustand) — UI ↔ core/GM 세션의 접점.
// 액션 본문은 core 순수 함수·gm/session 호출 + 로그 축적만 한다 (게임 로직 구현 금지 —
// AGENTS.md 아키텍처 경계). 비동기 GM 응답은 turnSeq로 도착 시점을 검증해
// 지나간 턴을 덮어쓰지 않는다.

import { create } from 'zustand'
import type { GameState, Item, TriggeredEncounter } from '@/core/types'
import { createSeededRng, type Rng } from '@/core/rng'
import { advanceFloor, canAdvanceFloor, currentFloorMap, moveToNode } from '@/core/exploration'
import { canAfford, DEFEND_BONUS, fleeCombat, passPlayerTurn, performAttack, performDefend, performMonsterTurn, spendAp, startCombat, type AttackResult, type CombatSession } from '@/core/combat'
import { beginTrap, continueTrap, type TrapOutcome, type TrapSession } from '@/core/trap'
import { abandonPendingDice, canAttempt, createFreeActionStateFor, type FreeActionState } from '@/core/freeAction'
import { advanceFollowUp } from '@/core/followUp'
import { collectClueAtCurrentNode } from '@/core/notes'
import { pickupTreasure, consumeItem, itemCount } from '@/core/inventory'
import { loadSave, type LoadPoint } from '@/core/snapshot'
import { clearPersistedSave, hasPersistedSave, loadPersistedSave, persistSave, type GmConversationSaves } from './persistence'
import { arrivalTextFor } from './arrivalText'
import { selectPhase } from './selectors'
import { josa, L, recentPlayerText, type LogCue, type LogEntry, type LogEntryKind, type LogToken } from '@/core/log'
import { checkEnding, type EndingInfo } from '@/core/ending'
import { createGmClient } from '@/gm/gmClientFactory'
import {
  derivePersuasionTurn,
  GM_EPILOGUE_TIMEOUT_MS,
  GM_WORLD_TIMEOUT_MS,
  rollPersuasionDice,
  runEpilogue,
  startNewGame,
  submitPersuasion,
  type PendingRoll,
  type WorldNarrative,
} from '@/gm/session'
import type { DialogueEntry, GmClient } from '@/gm/types'
import { freeActionContextKey } from '@/core/freeAction'

export interface GameStore {
  gm: GmClient
  rng: Rng
  game: GameState | null
  narrative: WorldNarrative | null
  combat: CombatSession | null
  /** 해제 선택 대기 중인 함정 세션 (RULES.md 5절 — 진입하면 곧바로 선택 국면) */
  trapSession: TrapSession | null
  /** 현재 인카운터/묘사의 자유행동 상태 — 인카운터 진입 시 초기화 (RULES.md 3절) */
  freeAction: FreeActionState | null
  /** 승인 후 굴림 대기 정보 — rollDice()로 확정. 새 제안 제출·이탈·이동 시 파기 (RULES.md 3절) */
  pendingRoll: PendingRoll | null
  /** 모험 기록 — player 채널만 플레이 화면에 노출, dev 채널은 DEV 게이트 (core/log.ts) */
  log: LogEntry[]
  /**
   * 현재 컨텍스트(인카운터·소환·노드)의 대화 이력 (khai-0804a) — GM 역제안을 다음 시도가
   * 기억한다. key = freeActionContextKey — 키가 바뀌면(이동·소환 전환) 자동 리셋.
   * 인카운터 해소는 키를 바꾸지 않는다 — 해소 후 같은 노드의 탐사 자유행동은 그 대화를
   * 이어받는다 (의도된 연속성 — 상한 20줄이 성장을 막는다)
   */
  dialogue: { key: string; entries: DialogueEntry[] } | null
  /**
   * 슬롯별 GM 대화 스냅샷 — core 세이브 슬롯의 거울 (RULES.md 9절): 되감기(loadFrom) 때
   * GM 기억도 같은 시점으로 되돌린다. 기록은 subscriber가 노드 진입 감지로 수행
   */
  gmSaves: GmConversationSaves | null
  /**
   * FX 소비 경계 — id ≤ 이 값인 로그는 백로그(재생 대상 아님). 새 게임·로드 시점에
   * 스토어가 갱신하므로, 로드가 재발동시킨 인카운터 로그는 경계 이후라 보존된다
   * (UI-STORE-GUIDE 4절 FX 소비 규약, Codex 리뷰 PR #22)
   */
  fxCutoffId: number
  busy: boolean
  ending: EndingInfo | null
  epilogue: string | null
  /** 비동기 턴 검증용 시퀀스 — 늦게 온 응답 폐기 */
  turnSeq: number
  /** localStorage에 이어할 세이브가 있는가 — 타이틀 "이어하기" 활성 조건 */
  hasSavedRun: boolean
  /**
   * 노트 확인 지점 — 이 개수까지의 노트는 유저가 봤다. notes.length가 이를 넘으면
   * 미확인 기록이 있다는 뜻 (노트 버튼 레드닷 근거 — selectHasUnseenNotes)
   */
  notesSeenCount: number

  newGame(seed: number): Promise<void>
  /**
   * localStorage 세이브 복원 (타이틀 "이어하기"). 시드는 UI 경계에서 주입 — 복원 후
   * 주사위 시퀀스는 저장 당시와 다른 새 시퀀스다 (RNG 진행 상태는 저장하지 않는다)
   */
  resumeGame(seed: number): void
  move(nodeId: string): void
  goNextFloor(): void
  /** 공격 — 3 AP (턴 전체). 잔여 AP 미달이면 무시 (RULES.md 4절) */
  attack(): void
  /** 방어 — 2 AP, 다음 몬스터 공격 1회에 방어력 +5. 잔여 1 AP로 턴이 유지된다 (RULES.md 4절) */
  defend(): void
  /** 대기 — 0 AP, 선언 즉시 턴 종료 (RULES.md 4절) */
  waitTurn(): void
  /** 도망 — 2 AP (RULES.md 4절) */
  flee(): void
  /** 몬스터 턴 1회 진행 — 행동은 성격 수치 추첨 (decisions/0017). 컨테이너 타이머가 호출 */
  monsterAct(): void
  resolveTrapHere(attemptDisarm: boolean): void
  persuade(userInput: string): Promise<void>
  /** 승인된 설득의 주사위 굴림 확정 (RULES.md 3절 — 굴림은 유저의 결정) */
  rollDice(): Promise<void>
  /**
   * 대기 중 굴림을 굴리지 않고 파기 — 판정 대기 카드의 명시적 이탈 (ali UI 폴리싱 ⑧).
   * 사용횟수는 승인 시점에 이미 차감 — 환불 없음 (RULES.md 3절 파기 기준과 동일 전이)
   */
  declinePendingRoll(): void
  advanceDescription(): void
  collectClue(): void
  pickup(): void
  useInventoryItem(slot: number): void
  loadFrom(point: LoadPoint): void
  /** 노트 확인 처리 — 노트 오버레이가 열려 있는 동안 UI가 호출 (레드닷 소등) */
  markNotesSeen(): void
}

const LOAD_POINT_LABEL: Record<LoadPoint, string> = {
  'game-start': '처음부터',
  'floor-start': '층 시작 지점',
  'encounter-entry': '마지막 진입 지점',
}

/** 이어하기 기록 줄 — 상수로 두는 이유: 복원 시 꼬리 중복 판정이 같은 값을 비교한다 */
const RESUME_LOG_TEXT = '저장된 모험을 이어간다.'

export const useGameStore = create<GameStore>((set, get) => {
  let nextLogId = 0
  const pushLog = (kind: LogEntryKind, ...tokens: LogToken[]) =>
    set((s) => ({ log: [...s.log, { id: nextLogId++, channel: 'player' as const, kind, tokens }] }))
  /** 연출 계기(cue) 동봉 방출 — 사실은 로그가 나르고, 연출 매핑은 UI 소유 (ali-0804c ②) */
  const pushCued = (kind: LogEntryKind, cue: LogCue, ...tokens: LogToken[]) =>
    set((s) => ({ log: [...s.log, { id: nextLogId++, channel: 'player' as const, kind, tokens, cue }] }))
  /**
   * 도착 장소 묘사 방출 (arrival cue — DISPLAY-SPEC 5절). 씬 렌더 경계이자 이동 암전의
   * 해제 기준이라 **이동류는 반드시 하나를 낸다**. 인카운터 노드는 돌입 서술(intro)이
   * 그 자리를 대신하므로 여기서 내지 않는다 — 경계 판정은 UI가 cue 목록
   * (arrival · boss-intro · trap-found)으로 한다
   */
  const pushArrival = () => {
    const s = get()
    if (!s.game) return
    const text = arrivalTextFor(s.game, s.narrative, selectPhase(s) === 'description', canAdvanceFloor(s.game))
    if (text.length > 0) pushCued('narration', { type: 'arrival' }, text)
  }
  /**
   * GM stateChanges로 새로 들어온 아이템의 획득 라인 (item-gain cue — ali-0806b 해소).
   * HP 변동은 수치 토큰 라인을 방출하는데 아이템은 인벤토리 diff 로그가 없어, 획득
   * 연출이 이 경로에서만 통째로 빠져 있었다. 슬롯 합계 diff로 증가분만 낸다
   * (스택 병합·새 슬롯 어느 쪽이든 같은 기준)
   */
  const pushItemGains = (before: GameState, after: GameState) => {
    const countsOf = (state: GameState) => {
      const totals = new Map<string, { item: Item; count: number }>()
      for (const slot of state.player.inventory) {
        if (!slot) continue
        totals.set(slot.id, { item: slot, count: (totals.get(slot.id)?.count ?? 0) + itemCount(slot) })
      }
      return totals
    }
    const prev = countsOf(before)
    const tokens: LogToken[] = ['획득: ']
    let found = 0
    for (const [id, { item, count }] of countsOf(after)) {
      const gained = count - (prev.get(id)?.count ?? 0)
      if (gained <= 0) continue
      if (found > 0) tokens.push(', ')
      // 표기는 획득 수량 기준 — 보유 총량이 아니라 이번에 늘어난 만큼 (로그와 연출 일치)
      tokens.push(L.item(item.stackable ? { ...item, count: gained } : item))
      found++
    }
    if (found > 0) pushCued('event', { type: 'item-gain' }, ...tokens)
  }
  const pushDev = (...lines: string[]) =>
    set((s) => ({
      log: [...s.log, ...lines.map((line) => ({ id: nextLogId++, channel: 'dev' as const, kind: 'event' as const, tokens: [line] }))],
    }))

  /** 대화 이력 상한 — 한 컨텍스트의 대화가 무한히 자라 토큰·세이브를 먹지 않게 (최근만 유지) */
  const DIALOGUE_MAX = 20

  /** 현재 컨텍스트의 대화 이력 — 키가 다르면(장면이 바뀌었으면) 빈 이력 (자동 리셋) */
  const dialogueFor = (state: GameState): DialogueEntry[] => {
    const d = get().dialogue
    return d && d.key === freeActionContextKey(state) ? d.entries : []
  }

  const appendDialogue = (state: GameState, ...entries: DialogueEntry[]) => {
    const key = freeActionContextKey(state)
    set({ dialogue: { key, entries: [...dialogueFor(state), ...entries].slice(-DIALOGUE_MAX) } })
  }

  /**
   * 슬롯별 대화 스냅샷 기록 — core가 세이브 슬롯을 쓰는 **그 액션에서 명시적으로** 찍는다
   * (RULES.md 9절 되감기 정합, 셀프리뷰 조치). subscriber 휴리스틱(노드 diff)은 되감기를
   * 진입으로 오인하고 core의 층 슬롯 시맨틱(advanceFloor 덮어쓰기/teleport 부재 시만)과
   * 어긋났다 — 기록 지점: newGame(초기 3종) · move · goNextFloor(층 덮어쓰기) · teleport
   */
  const captureEntrySlots = (opts: { floorOverwrite?: boolean }) => {
    const gm = get().gm
    const snapshot = gm.snapshotConversation?.bind(gm)
    if (!snapshot) return // mock GM — 대화 상태 없음
    const game = get().game
    if (!game) return
    const gs = get().gmSaves ?? { gameStart: null, floorStart: {}, lastNodeEntry: null }
    let next: GmConversationSaves = { ...gs, lastNodeEntry: snapshot() }
    // 층 슬롯은 core와 같은 시맨틱 — advanceFloor는 항상 덮어쓰고(새 타임라인),
    // teleport 진입은 슬롯이 없을 때만 쓴다 (exploration.ts)
    if (opts.floorOverwrite || next.floorStart[game.currentFloor] == null) {
      next = { ...next, floorStart: { ...next.floorStart, [game.currentFloor]: snapshot() } }
    }
    set({ gmSaves: next })
  }

  /**
   * 대기 중 굴림 파기 — 장면을 진행/전환하는 행동이 선택됐을 때 (RULES.md 3절).
   * 파기 전이는 core(abandonPendingDice) 소유. 부가 행동(줍기·단서·아이템 사용)은 유지
   */
  const discardPendingRoll = () => {
    const fa = get().freeAction
    if (!get().pendingRoll && fa?.phase !== 'awaiting-dice') return
    set({ pendingRoll: null, freeAction: fa && fa.phase === 'awaiting-dice' ? abandonPendingDice(fa) : fa })
  }

  /** 상태 반영 + 엔딩 검사 (사망·클리어 시 에필로그 요청). deathCause는 사망 유발 액션이 전달 */
  const commit = (game: GameState, deathCause?: string) => {
    set({ game })
    const ending = checkEnding(game)
    if (ending && get().ending === null) {
      set({ ending, combat: null, trapSession: null, freeAction: null, pendingRoll: null })
      // type은 삽화·문구 구분일 뿐 종료 상태는 ending 단일 (RULES.md 9절, decisions/0011)
      pushLog('event', ending.type === 'clear' ? '— 클리어! —' : '— 모험이 끝났다 —')
      const seq = get().turnSeq + 1
      set({ turnSeq: seq })
      // player-death(기계 사유)는 액션이 준 라벨을, GM 자유 사유는 ending.cause를 쓴다
      const deathContext =
        ending.type === 'gameover'
          ? {
              floor: game.currentFloor,
              nodeId: game.currentNodeId,
              cause: ending.cause === 'player-death' ? (deathCause ?? '알 수 없는 위험') : ending.cause,
            }
          : undefined
      // 에필로그는 craft 경로라 턴 타임아웃과 자릿수가 다르다 — 전용 타임아웃 (셀프리뷰 P2)
      void runEpilogue(get().gm, game, ending, deathContext, GM_EPILOGUE_TIMEOUT_MS).then((epilogue) => {
        if (get().turnSeq === seq) {
          set({ epilogue })
          pushLog('narration', epilogue)
        }
      })
    }
  }

  /** 해제·회피는 선택에 따라 하나만 굴린다 (5절 — 지각 판정 폐지 후 진입 굴림은 없다) */
  const logTrapOutcome = (outcome: TrapOutcome) => {
    const tokens: LogToken[] = ['함정! ']
    if (outcome.disarm) tokens.push(`해제 ${outcome.disarm.success ? '성공' : '실패'} (`, L.dice(outcome.disarm), ')')
    if (outcome.evade) tokens.push(`회피 ${outcome.evade.success ? '성공' : '실패'} (`, L.dice(outcome.evade), ')')
    if (outcome.damage > 0) tokens.push(' — ', L.damage(outcome.damage, 'player'))
    else tokens.push(' — 무사히 지나갔다')
    pushLog(outcome.damage > 0 ? 'check-fail' : 'check-success', ...tokens)
  }

  /** 공격 해소 로그 — 플레이어·몬스터 공용. 줄 톤은 플레이어 기준(내 공격 적중·적 공격 회피가 성공) */
  /** 몬스터 표시명 뒤 조사 — L.monster의 표시 텍스트(이름 폴백 포함)와 같은 기준으로 받침 판정 */
  const monsterJosa = (monster: Parameters<typeof L.monster>[0], withBatchim: string, withoutBatchim: string) =>
    josa(L.monster(monster).text, withBatchim, withoutBatchim)

  const logAttack = (result: AttackResult, monster: Parameters<typeof L.monster>[0]) => {
    const isPlayerAttack = result.attacker === 'player'
    const attackerToken: LogToken = isPlayerAttack ? '플레이어' : L.monster(monster)
    const attackRoll = L.attackRoll({
      roll: result.roll,
      modifier: result.attackValue - result.roll,
      total: result.attackValue,
      // 실제 계산에 쓰인 방어력 — 방어 태세 보정 포함 (core가 결과에 동봉)
      defense: result.defense,
      hit: !result.evaded,
    })
    const tokens: LogToken[] = [attackerToken, '의 공격 (', attackRoll, ')']
    if (result.evaded) tokens.push(' — 회피됨')
    // 피해 대상 = 피격자 — 플레이어 공격이면 몬스터가 맞는다
    else tokens.push(' — ', L.damage(result.damage, isPlayerAttack ? 'monster' : 'player'))
    pushLog(isPlayerAttack !== result.evaded ? 'check-success' : 'check-fail', ...tokens)
  }

  /** 인카운터 발동 공통 처리 — 자유행동 초기화(소비 이력 반영), 전투/함정이면 세션 시작 */
  const onTriggered = (triggered: TriggeredEncounter) => {
    set({ freeAction: createFreeActionStateFor(get().game!), pendingRoll: null })
    // GM 소환은 독립 인카운터 — 노드에 준비된 인트로 대신 GM이 스폰 시점에 준 돌입 서술을
    // 쓴다 (같은 노드의 원래 상대 인트로가 재생되면 안 된다 — Codex 리뷰 PR #30)
    const intro =
      triggered.kind !== 'boss' && triggered.spawned
        ? triggered.spawned.intro
        : get().narrative?.encounterDetails[triggered.nodeId]?.intro
    if (intro) {
      // 보스 등장 서술이라는 사실을 cue로 동봉 (ali-0804c ② — 연출 매핑은 UI 소유).
      // 그 외 인카운터의 돌입 서술은 이 노드의 **도착 서술**을 겸한다 — 씬 렌더 경계가
      // 되어야 이동 암전이 낭독 뒤에 걷힌다 (DISPLAY-SPEC 3절). boss-intro도 UI의
      // 경계 cue 목록에 함께 들어 있다 (cue는 라인당 하나뿐이라 겸용이 아니라 목록)
      if (triggered.kind === 'boss') pushCued('narration', { type: 'boss-intro' }, intro)
      else pushCued('narration', { type: 'arrival' }, intro)
    } else {
      // 돌입 서술 생성이 비었어도 도착 발화는 나와야 한다 — 없으면 이동 암전이 안전판
      // 타이머로만 걷힌다 (씬 렌더 경계 부재)
      pushArrival()
    }
    if ((triggered.kind === 'combat' || triggered.kind === 'boss') && triggered.monsterId) {
      // 소환 전투는 spawnId를 세션에 실어 해소가 노드가 아니라 소환 pending을 향하게 한다
      const spawnId = triggered.kind !== 'boss' ? triggered.spawned?.id : undefined
      const { combat, initiative } = startCombat(get().rng, triggered.nodeId, triggered.monsterId, spawnId)
      set({ combat })
      const monster = get().game!.monsters[triggered.monsterId]
      const openingTokens: LogToken[] = [
        '전투 개시! ',
        L.monster(monster),
        ` — 주도권: ${initiative.first === 'player' ? '플레이어' : '몬스터'} (`,
        L.roll(initiative.playerRoll),
        ' vs ',
        L.roll(initiative.monsterRoll),
        ')',
      ]
      // 전투 개시 연출 계기 (경고·팝인) — 보스는 제외한다. 보스 등장은 boss-intro가
      // 맡고, 그 인트로 라인이 이미 도착·등장 경계를 겸한다 (DISPLAY-SPEC 5절)
      if (triggered.kind === 'combat') {
        pushCued('event', { type: 'encounter-start', monsterId: triggered.monsterId }, ...openingTokens)
      } else {
        pushLog('event', ...openingTokens)
      }
      // 성격 수치는 플레이어 비공개 — dev 채널로만 (decisions/0017. 살펴보기 묘사로 유추)
      const traits = monster.persona?.traits
      pushDev(
        traits
          ? `몬스터 성격 수치 — 공격성 ${traits.aggression} · 신중함 ${traits.caution} · 변덕 ${traits.whimsy}`
          : '몬스터 성격 수치 미생성 — 기본값(5·5·5)으로 행동',
      )
      return
    }
    if (triggered.kind === 'trap') {
      // 진입 = 발견 (RULES.md 5절 — 지각 판정 폐지, decisions/0023). 굴림·상태 변화 없이
      // 곧바로 해제 선택 대기 (resolveTrapHere로 이어진다)
      const session = beginTrap(get().game!)
      if (!session) return
      set({ trapSession: session })
      // 발견 사실을 cue로 동봉 — 지각 굴림이 사라져 이 줄이 유일한 돌입 신호다
      // (연출 매핑은 UI 소유 — ali-0804c ②)
      pushCued('check-success', { type: 'trap-found' }, '발밑에서 수상한 낌새를 알아챘다. 해제를 시도할까?')
    }
  }

  /**
   * 복원 직후 세션 재구성 규약 (loadFrom·resumeGame 공용) — 복원된 상태에는 세션
   * (combat·trapSession)이 없으므로, 미해소 인카운터 위라면 진입 시맨틱대로 재발동해
   * 세션을 복구한다 (안 하면 이동이 차단된 채 갇힌다). pending 후속 인카운터가 노드
   * 콘텐츠보다 우선한다 — 소환·후속 전투 중 저장된 판의 복원 경로 (RULES.md 10절)
   */
  const retriggerAfterRestore = (loaded: GameState) => {
    if (loaded.pendingFollowUpEncounter) {
      onTriggered(loaded.pendingFollowUpEncounter)
      return
    }
    const node = currentFloorMap(loaded).nodes.find((n) => n.id === loaded.currentNodeId)!
    const unresolved = !loaded.resolvedNodeIds.includes(node.id)
    if (unresolved && node.content.type === 'encounter') {
      onTriggered({ kind: node.content.kind, nodeId: node.id, monsterId: node.content.monsterId, trapId: node.content.trapId })
    } else if (unresolved && node.content.type === 'boss') {
      onTriggered({ kind: 'boss', nodeId: node.id, monsterId: node.content.monsterId })
    } else {
      // 재발동 없는 노드(묘사·빈 칸·시작·해소됨)도 "내 턴" — 컨텍스트당 3회, 소비 이력 반영
      set({ freeAction: createFreeActionStateFor(loaded) })
    }
  }

  return {
    // mock ↔ LLM(중계 경유) 선택은 팩토리가 한다 — LLM 진행·실패 사유는 dev 채널로 흘림
    gm: createGmClient((stage, detail) => pushDev(`[gm:${stage}] ${detail}`)),
    rng: createSeededRng(0),
    game: null,
    narrative: null,
    combat: null,
    trapSession: null,
    freeAction: null,
    pendingRoll: null,
    dialogue: null,
    gmSaves: null,
    log: [],
    fxCutoffId: -1,
    busy: false,
    ending: null,
    epilogue: null,
    turnSeq: 0,
    hasSavedRun: hasPersistedSave(),
    notesSeenCount: 0,

    async newGame(seed) {
      if (get().busy) return
      const rng = createSeededRng(seed)
      const seq = get().turnSeq + 1
      // 이전 판 로그는 전부 백로그 — 이번 판 방출분부터 FX 대상
      set({ busy: true, turnSeq: seq, rng, game: null, narrative: null, combat: null, trapSession: null, freeAction: null, pendingRoll: null, dialogue: null, gmSaves: null, log: [], fxCutoffId: nextLogId - 1, ending: null, epilogue: null, notesSeenCount: 0 })
      // 생성 상세는 dev 채널로 실시간 방출 — 로딩 화면 티커가 소비하고,
      // 플레이 화면(player 채널)에는 노출하지 않는다 (ali-0804a 스트리밍 + 채널 분리)
      // 시작 생성은 턴과 시간 자릿수가 다르다 (LLM 실측 40초대) — 전용 타임아웃 사용
      const { state, narrative } = await startNewGame(
        get().gm,
        rng,
        (line) => {
          if (get().turnSeq === seq) pushDev(line)
        },
        GM_WORLD_TIMEOUT_MS,
      )
      if (get().turnSeq !== seq) return // 새 요청이 끼어듦 — 폐기
      // 시작 노드도 "내 턴" — 자유행동은 모든 컨텍스트에서 열린다 (RULES.md 3절 가능 시점)
      set({ game: state, narrative, busy: false, freeAction: createFreeActionStateFor(state) })
      // core initializeGame이 세이브 슬롯 3종을 찍는 시점 — 거울도 같은 시점의 대화로
      const gmAtStart = get().gm
      if (gmAtStart.snapshotConversation) {
        const conv = gmAtStart.snapshotConversation()
        set({ gmSaves: { gameStart: conv, floorStart: { 1: conv }, lastNodeEntry: conv } })
      }
      pushLog('event', '새로운 모험이 시작되었다.')
    },

    move(nodeId) {
      const game = get().game
      if (!game || get().busy || get().ending) return
      const result = moveToNode(game, nodeId)
      if (!result.ok) {
        // 정상 UI에서는 눌리지 않는 경로 — 원인 코드는 dev 채널로만
        pushDev(`이동 불가 (${result.error})`)
        return
      }
      commit(result.state)
      captureEntrySlots({}) // core enterNode가 lastNodeEntry를 찍는 시점
      if (result.triggered) {
        onTriggered(result.triggered)
      } else {
        // 자유행동은 컨텍스트당 별도 3회 (RULES.md 3절) — 빈 칸·해소 노드 포함 어느 노드든
        // 소비 이력 반영해 초기화 (재진입 리필 파밍 방지)
        set({ freeAction: createFreeActionStateFor(result.state), pendingRoll: null })
        pushArrival() // 인카운터가 없으면 장소 묘사가 도착 발화다 (씬 렌더 경계)
      }
    },

    goNextFloor() {
      const game = get().game
      // 전투 중 층 이동 금지 — 세션이 층을 넘어 잔존하는 경로 차단 (pending은 core가 차단)
      if (!game || get().busy || get().ending || get().combat?.status === 'ongoing' || !canAdvanceFloor(game)) return
      const next = advanceFloor(game)
      // 층 시작 노드도 "내 턴" — 새 컨텍스트로 초기화 (대기 굴림은 파기, RULES.md 3절)
      set({ freeAction: createFreeActionStateFor(next), pendingRoll: null })
      commit(next)
      // core advanceFloor는 floorStart를 **항상 덮어쓴다**(새 타임라인) — 거울도 동일하게
      captureEntrySlots({ floorOverwrite: true })
      // 층 전환 연출 계기 — 도착 층을 동봉한다 (발화는 지연 재생이라 game.currentFloor
      // 조회로는 그 줄의 사실과 어긋난다). 층 이름 표기는 UI 소유 (FLOOR_NAMES)
      pushCued('event', { type: 'floor', floor: next.currentFloor }, L.floor(next.currentFloor), '으로 내려간다.')
      pushArrival() // 층 시작 노드의 장소 묘사 — 베일은 이 발화의 발사가 걷는다
    },

    attack() {
      const game = get().game
      const combat = get().combat
      // busy 중(설득 응답 대기) 전투 액션 차단 — 늦은 응답이 전투 진행을 덮어쓰는 경합 방지.
      // 잔여 AP 미달은 UI가 비활성화하지만 이중 가드 (RULES.md 4절 — 공격 3 AP)
      if (!game || !combat || combat.status !== 'ongoing' || combat.turn !== 'player' || get().busy || get().ending) return
      if (!canAfford(combat, 'attack')) return
      // 굴림 대기 중 공격 = 대기 굴림 파기 (사용은 이미 차감 — RULES.md 3절 다른 행동 선택)
      discardPendingRoll()
      const step = performAttack(game, combat, get().rng)
      set({ combat: step.combat })
      const monster = game.monsters[combat.monsterId]
      logAttack(step.result, monster)
      if (step.combat.status === 'player-won') {
        // 처치 연출 계기 — hpLoss는 **이번 처치로 실제 감소한 양**이다. 공격 전 상태(game)의
        // HP가 곧 그 값이고, 처치 후 스토어 HP는 0이라 UI가 알 수 없다. 오버킬 막타의 원시
        // 피해로 역보정하면 굴림 중 체력바가 피격 전 수치 너머로 차오른다 (Codex P1 PR #55)
        pushCued(
          'event',
          { type: 'defeat', monsterId: monster.id, hpLoss: monster.hp },
          L.monster(monster),
          `${monsterJosa(monster, '을', '를')} 쓰러뜨렸다!`,
        )
        // 종결된 전투 세션은 즉시 정리 — 잔존 세션이 설득 제출·교섭 이탈 차단을 일으키지 않도록.
        // 해소된 노드도 "내 턴" — 같은 노드 컨텍스트의 잔여 횟수로 재초기화 (RULES.md 3절)
        set({ combat: null, freeAction: createFreeActionStateFor(step.state), pendingRoll: null })
      }
      commit(step.state, '전투')
    },

    monsterAct() {
      const game = get().game
      const combat = get().combat
      if (!game || !combat || combat.status !== 'ongoing' || combat.turn !== 'monster' || get().busy || get().ending) return
      const step = performMonsterTurn(game, combat, get().rng)
      set({ combat: step.combat })
      const monster = game.monsters[combat.monsterId]
      if (step.stunSkipped) {
        // 기절 스킵 — 행동 추첨 없음, 몬스터 턴이 그대로 넘어간다 (GM stun-monster, RULES.md 10절)
        pushLog('event', L.monster(monster), `${monsterJosa(monster, '이', '가')} 혼란에 빠져 움직이지 못한다.`)
        commit(step.state)
        return
      }
      switch (step.action!) {
        case 'attack':
          logAttack(step.result!, monster)
          break
        case 'defend':
          pushLog('event', L.monster(monster), `${monsterJosa(monster, '이', '가')} 방어 태세를 취한다 — 다음 공격에 방어력 +${DEFEND_BONUS}`)
          break
        case 'idle':
          // 기본 문구 하나만 — 성격별 변주("뒤를 돌아본다" 등)·연출 매핑은 UI·GM 영역 (decisions/0017)
          pushLog('event', L.monster(monster), `${monsterJosa(monster, '이', '가')} 우물쭈물하며 딴청을 피운다.`)
          break
      }
      commit(step.state, '전투')
    },

    defend() {
      const combat = get().combat
      if (!get().game || !combat || combat.status !== 'ongoing' || combat.turn !== 'player' || get().busy || get().ending) return
      if (!canAfford(combat, 'defend')) return
      // 장면 진행 행동 — 대기 굴림 파기 (RULES.md 3절, 공격과 동일)
      discardPendingRoll()
      const defended = performDefend(combat)
      set({ combat: defended })
      pushLog('event', `방어 태세를 취한다 — 다음 공격에 방어력 +${DEFEND_BONUS}`)
      if (defended.ap === 0) {
        // 아이템(1)→방어(2) 조합 — AP 소진은 자동 대기로 턴 종료 (RULES.md 4절, 셀프리뷰 P1).
        // 첫 행동 방어(잔여 1 AP)는 턴이 유지된다 (아이템 사용 여지)
        set({ combat: passPlayerTurn(defended) })
        pushLog('event', '태세를 갖추는 데 남은 힘을 다 썼다 — 상대의 차례.')
      }
    },

    waitTurn() {
      const combat = get().combat
      if (!get().game || !combat || combat.status !== 'ongoing' || combat.turn !== 'player' || get().busy || get().ending) return
      discardPendingRoll()
      set({ combat: passPlayerTurn(combat) })
      pushLog('event', '섣불리 움직이지 않고 상대를 살핀다.')
    },

    flee() {
      const game = get().game
      const combat = get().combat
      if (!game || !combat || combat.status !== 'ongoing' || combat.turn !== 'player' || get().busy || get().ending) return
      if (!canAfford(combat, 'flee')) return // 도망 2 AP (RULES.md 4절)
      // 도망 = 운 판정 (RULES.md 4절 개정, ali 확정 2026-08-07) — 성공 시에만 이탈.
      // 보스전 이탈 금지는 core 가드 + UI 버튼 미노출 (9절 개정)
      const result = fleeCombat(get().rng, game, combat)
      if (!result.check.success) {
        // 실패 — AP만 소모하고 전투 지속. 도망 시도도 장면 진행 행동이라 대기 굴림은 파기
        set({ combat: result.combat, pendingRoll: null })
        pushLog('check-fail', '도망 실패 (', L.dice(result.check), ') — 퇴로가 막혔다.')
        if (result.combat.ap === 0) {
          set({ combat: passPlayerTurn(result.combat) })
          pushLog('event', '달아날 틈을 놓쳤다 — 상대의 차례.')
        }
        return
      }
      set({ combat: null, freeAction: createFreeActionStateFor(result.state), pendingRoll: null })
      pushLog('check-success', '도망 성공 (', L.dice(result.check), ') — 전투에서 벗어났다.')
      commit(result.state)
    },

    resolveTrapHere(attemptDisarm) {
      const game = get().game
      const session = get().trapSession
      if (!game || !session || get().busy || get().ending) return
      const result = continueTrap(get().rng, game, session, attemptDisarm) // 판정·해소는 core 소유
      set({ trapSession: null, freeAction: createFreeActionStateFor(result.state), pendingRoll: null })
      logTrapOutcome(result.outcome)
      commit(result.state, '함정')
    },

    async persuade(userInput) {
      const game = get().game
      const freeAction = get().freeAction
      if (!game || !freeAction || get().busy || get().ending) return
      if (!canAttempt(freeAction) && freeAction.phase !== 'rejected') return

      const combat = get().combat
      // 전투 중 설득은 3 AP (RULES.md 4절 개정) — 플레이어 턴 + AP 3 전부 필요. 차감은
      // 굴림 확정(rollDice) 시점 — approve·reject·재시도·파기는 AP 무비용
      const inCombat = combat !== null && combat.status === 'ongoing'
      if (inCombat && (combat.turn !== 'player' || !canAfford(combat, 'free-action'))) return
      // 턴 유형·대상 판정은 session 계층 소유 — pending 후속 인카운터가 노드 유형보다 우선
      const { turnType, monsterId } = derivePersuasionTurn(game, inCombat ? combat.monsterId : null)

      const seq = get().turnSeq + 1
      set({ busy: true, turnSeq: seq })
      const result = await submitPersuasion({
        gm: get().gm,
        rng: get().rng,
        state: game,
        narrative: get().narrative,
        freeAction,
        turnType,
        userInput,
        turnId: `t${seq}`,
        // dev 채널은 제외 — 내부 생성 정보가 GM 컨텍스트로 새면 안 된다
        history: recentPlayerText(get().log, 5),
        dialogue: dialogueFor(game),
        monsterId,
      })
      if (get().turnSeq !== seq) return // 늦게 온 응답 — 지나간 턴을 덮어쓰지 않는다
      // approve면 주사위 대기 — 기존 대기 굴림이 있었다면 새 pendingRoll로 교체(파기).
      // AP는 여기서 건드리지 않는다 — 3 AP 차감은 굴림 확정(rollDice) 시점 (RULES.md 4절 개정)
      set({ busy: false, freeAction: result.freeAction, pendingRoll: result.pendingRoll ?? null })
      pushLog('input', `> ${userInput}`)
      // 이 단계의 verdict가 곧 GM 최초 판정 — cue로 동봉 (재판단 뒤집힘은 rollDice 단계 소관)
      pushCued('narration', { type: 'verdict', verdict: result.verdict }, ...result.narrations)
      // 컨텍스트 대화 이력에 축적 — 역제안·거절을 다음 시도가 기억한다 (khai-0804a)
      appendDialogue(
        game,
        { role: 'player', text: userInput },
        ...result.narrations.map((text) => ({ role: 'gm' as const, text, verdict: result.verdict })),
      )
      commit(result.state) // 소비 이력(freeActionUsed) 반영 — 승인 시점 차감 (RULES.md 3절)
    },

    async rollDice() {
      const game = get().game
      const freeAction = get().freeAction
      const pendingRoll = get().pendingRoll
      if (!game || !freeAction || !pendingRoll || get().busy || get().ending) return
      if (freeAction.phase !== 'awaiting-dice') return
      // 전투 중 굴림 확정 = 3 AP 행동 (RULES.md 4절 개정 — 차감은 굴림 시점). 파기 규약상
      // 전투 pendingRoll은 플레이어 턴·AP 3에서만 존재하지만 제출 가드와 대칭인 이중 가드
      const combatAtRoll = get().combat
      if (
        combatAtRoll &&
        combatAtRoll.status === 'ongoing' &&
        (combatAtRoll.turn !== 'player' || !canAfford(combatAtRoll, 'free-action'))
      ) {
        return
      }

      const seq = get().turnSeq + 1
      set({ busy: true, turnSeq: seq })
      const result = await rollPersuasionDice({
        gm: get().gm,
        rng: get().rng,
        state: game,
        narrative: get().narrative,
        freeAction,
        pendingRoll,
        turnId: `t${seq}`,
        history: recentPlayerText(get().log, 5),
        dialogue: dialogueFor(game),
      })
      if (get().turnSeq !== seq) return // 늦게 온 응답 — 지나간 턴을 덮어쓰지 않는다
      set({ busy: false, freeAction: result.freeAction, pendingRoll: null })
      // 굴림 실행 = 3 AP 소진 (RULES.md 4절 개정) — busy 동안 전투 액션이 전부 차단되므로
      // 응답 대기 사이 combat은 불변, 진입 시점 세션에 그대로 차감한다
      if (combatAtRoll && combatAtRoll.status === 'ongoing') {
        set({ combat: spendAp(combatAtRoll, 'free-action') })
      }
      // 갈래 서술도 컨텍스트 대화에 축적 — 굴림 전 상태의 키로 기록 (소환 해소·이동 시 새 키.
      // 노드 해소는 키 불변 — 해소 후 같은 노드의 대화가 이어진다, 의도된 연속성)
      appendDialogue(game, ...result.narrations.map((text) => ({ role: 'gm' as const, text })))
      // 구조화 판정 라인 — 굴림 연출의 데이터원 (유저의 굴림 확정 시점에 방출).
      // 스탯 이름은 L.dice가 판정 종류에서 뽑아 보너스 앞에 박으므로 여기서 겹쳐 쓰지 않는다
      // ('판정 — 말빨 (주사위 14, 말빨 보너스 …)'가 되던 중복 — khai 2026-08-07)
      pushLog(result.check.success ? 'check-success' : 'check-fail', '판정 (', L.dice(result.check), ')')
      // 승인 후 재판단 최종 거절이면 마지막 서술이 거절 안내 — 거기에 reject cue (Codex 리뷰 PR #22)
      const overturned = result.verdict === 'reject'
      result.narrations.forEach((narration, i) => {
        if (overturned && i === result.narrations.length - 1) {
          pushCued('narration', { type: 'verdict', verdict: 'reject' }, narration)
        } else {
          pushLog('narration', narration)
        }
      })
      // GM stateChanges로 HP가 변했으면 수치 토큰 라인 방출 — 서술 문장만으로는
      // 소비 데이터가 없다. 클램프 반영된 실제 변화량 (Codex 리뷰 PR #22)
      const hpDelta = result.state.player.hp - game.player.hp
      if (hpDelta < 0) pushLog('event', L.damage(-hpDelta, 'player'), ' — ', L.hp(result.state.player.hp))
      if (hpDelta > 0) pushLog('event', L.heal(hpDelta), ' — ', L.hp(result.state.player.hp))
      // 아이템 지급도 같은 원칙 — 획득 라인이 없으면 연출 계기가 붙을 자리가 없다 (ali-0806b)
      pushItemGains(game, result.state)
      // GM effects로 몬스터 HP·기절이 변해도 수치 토큰 라인을 방출한다 — 서술 문장만으로는
      // 연출·미터 소비 데이터가 없다 (플레이어 HP와 동일 원칙, Codex 리뷰 PR #22)
      for (const [id, before] of Object.entries(game.monsters)) {
        const after = result.state.monsters[id]
        if (!after) continue
        const monsterDelta = after.hp - before.hp
        if (monsterDelta < 0) pushLog('event', L.monster(after), ' — ', L.damage(-monsterDelta, 'monster'))
        if (monsterDelta > 0) pushLog('event', L.monster(after), ' — ', L.heal(monsterDelta))
        if ((after.stunnedTurns ?? 0) > (before.stunnedTurns ?? 0)) {
          pushLog('event', L.monster(after), `${monsterJosa(after, '이', '가')} 혼란에 빠졌다.`)
        }
      }
      if (result.success && pendingRoll.turnType !== 'free-action') {
        // 인카운터 해소 후에도 "내 턴" — 같은 노드 컨텍스트의 잔여 횟수로 재초기화 (RULES.md 3절)
        set({ combat: null, freeAction: createFreeActionStateFor(result.state) })
        pushLog('check-success', '설득이 통했다 — 인카운터 해소.')
      }
      // 자유행동으로 함정을 우회하는 등 해당 노드가 해소되면 함정 세션도 정리
      const trapSession = get().trapSession
      if (trapSession && result.state.resolvedNodeIds.includes(trapSession.nodeId)) {
        set({ trapSession: null, freeAction: createFreeActionStateFor(result.state) })
        pushLog('check-success', '함정을 벗어났다.')
      }
      // GM effects 후처리 — 세션 정리는 상태 데이터·세션 결과 플래그로만 판단
      const combatNow = get().combat
      if (combatNow) {
        // 해소 신호는 전투 종류별로 하나만 본다 — 소환 전투에 노드 해소 이력(과거에 해소된
        // 노드 위 소환)을 OR로 얹으면 비해소 턴마다 세션이 잘못 정리되어 pending만 남는
        // 소프트락이 된다 (서브에이전트 리뷰 PR #30)
        const pendingNow = result.state.pendingFollowUpEncounter
        const cleared =
          combatNow.spawnId !== undefined
            ? // 소환 전투: 해당 spawnId pending의 소멸이 해소 신호 (RULES.md 10절)
              !(pendingNow && pendingNow.kind !== 'boss' && pendingNow.spawned?.id === combatNow.spawnId)
            : result.state.resolvedNodeIds.includes(combatNow.nodeId)
        if (cleared) {
          // resolve-encounter가 이 전투를 해소 (성공 해소 분기가 이미 정리했으면 여긴 안 온다)
          set({ combat: null, freeAction: createFreeActionStateFor(result.state) })
          pushLog('event', '상대가 물러난다 — 인카운터 해소.')
        }
      }
      if (result.teleported) {
        // teleport — 같은 노드 재진입 포함. 기존 함정 세션은 무효, 새 컨텍스트로 초기화
        // (위치 비교가 아니라 teleport 자체가 기준 — Codex 리뷰 PR #30, RULES.md 10절)
        set({ trapSession: null, freeAction: createFreeActionStateFor(result.state) })
        // core teleportToNode도 lastNodeEntry를 찍는다 — 같은 노드 재진입 포함 (셀프리뷰 P2)
        captureEntrySlots({})
        // teleport cue — 전환 연출을 이 줄의 로그 순서(판정·서술 뒤)에 태운다. 상태 diff
        // 선두 큐잉은 굴림 전에 암전·목적지를 선공개한다 (Codex 리뷰 PR #45)
        pushCued('event', { type: 'teleport' }, '시야가 뒤틀리더니, 발밑이 낯선 땅이다.')
      }
      commit(result.state, '설득 실패의 대가')
      // spawn-encounter·teleport가 발동시킨 인카운터 — 엔딩이 아니면 세션 시작
      if (result.triggered && !get().ending) onTriggered(result.triggered)
      // teleport도 이동류다 — 목적지 묘사를 도착 발화로 낸다 (Codex 리뷰 P2 PR #59).
      // 인카운터가 발동했으면 그 돌입 서술이 도착 서술을 겸한다 (onTriggered가 방출)
      if (result.teleported && !result.triggered && !get().ending) pushArrival()
      // 굴림 실행이 3 AP를 소진했으므로 (RULES.md 4절 개정) 전투가 아직 진행 중이면
      // 턴을 넘긴다 (성공 해소·엔딩이면 무대상)
      const combatAfterRoll = get().combat
      if (
        combatAfterRoll &&
        combatAfterRoll.status === 'ongoing' &&
        combatAfterRoll.turn === 'player' &&
        combatAfterRoll.ap === 0 &&
        !get().ending
      ) {
        set({ combat: passPlayerTurn(combatAfterRoll) })
        pushLog('event', '설득에 혼신을 쏟았다 — 상대의 차례.')
      }
    },

    declinePendingRoll() {
      if (get().busy || get().ending) return
      if (get().freeAction?.phase !== 'awaiting-dice') return
      discardPendingRoll()
      // 명시적 이탈은 로그에 흔적을 남긴다 — 암묵 파기(이동·공격 등)와 달리 이 행동은
      // 파기 자체가 유저의 선택이다 (판정 대기 카드 '굴리지 않는다')
      pushLog('event', '주사위를 굴리지 않기로 했다.')
    },

    advanceDescription() {
      const game = get().game
      if (!game || get().busy || get().ending) return
      const node = currentFloorMap(game).nodes.find((n) => n.id === game.currentNodeId)!
      if (node.content.type !== 'description' || game.pendingFollowUpEncounter) return
      // 묘사 진행 = 장면 전환 행동 — 대기 중 굴림 파기 (RULES.md 3절)
      discardPendingRoll()
      const progressBefore = game.followUpProgress[game.currentNodeId] ?? 0
      const { state, outcome } = advanceFollowUp(game)
      const text = get().narrative?.descriptionDetails[game.currentNodeId]?.[progressBefore]
      if (text && outcome.type !== 'exhausted') pushLog('narration', text)
      if (outcome.type === 'event') {
        const tokens: LogToken[] = ['획득: ', L.item(outcome.reward)]
        if (outcome.delivered === 'node') tokens.push(' (인벤토리가 가득 — 바닥에 남김)')
        // 인벤토리에 실제로 들어온 획득만 연출 계기 — 바닥 잔류는 아직 획득이 아니다
        if (outcome.delivered === 'inventory') pushCued('event', { type: 'item-gain' }, ...tokens)
        else pushLog('event', ...tokens)
      }
      if (outcome.type === 'none') pushLog('narration', '별다른 것은 없었다.')
      commit(state)
      if (outcome.type === 'encounter') onTriggered(outcome.triggered)
    },

    collectClue() {
      const game = get().game
      if (!game || get().busy || get().ending) return
      // 노트에도 GM 서술이 기록되게 clueTexts를 전달한다 (식별자 노출 방지 — ali 피드백)
      const { state, collected } = collectClueAtCurrentNode(game, get().narrative?.clueTexts)
      if (!collected) return
      const text = get().narrative?.clueTexts[collected.id]
      // 획득 연출 계기 — 아이템 획득(item-gain)과 같은 문법 (연출 매핑은 UI 소유)
      pushCued('event', { type: 'note-gain' }, '단서 획득 — ', L.clue(text ?? '보스의 균열에 대한 흔적', collected.id))
      commit(state)
    },

    pickup() {
      const game = get().game
      if (!game || get().busy || get().ending) return
      const { state, picked, leftBehind } = pickupTreasure(game)
      if (picked.length > 0) {
        const tokens: LogToken[] = ['주웠다: ']
        picked.forEach((item, i) => {
          if (i > 0) tokens.push(', ')
          tokens.push(L.item(item))
        })
        pushCued('event', { type: 'item-gain' }, ...tokens) // 획득 연출 계기 (UI 폴리싱 ⑦)
      }
      if (leftBehind.length > 0) {
        // 만석·스택 상한 잔류 — 무음이면 버튼이 안 먹은 것처럼 보인다 (다시 오면 남아 있음)
        const tokens: LogToken[] = ['가방에 자리가 없어 남겨두었다: ']
        leftBehind.forEach((item, i) => {
          if (i > 0) tokens.push(', ')
          tokens.push(L.item(item))
        })
        pushLog('event', ...tokens)
      }
      commit(state)
    },

    useInventoryItem(slot) {
      const game = get().game
      if (!game || get().busy || get().ending) return
      // 전투 중 아이템 사용은 1 AP (RULES.md 4절) — 플레이어 턴 + 잔여 AP 필요.
      // 전투 밖에서는 기존 무비용 부가 행동 그대로 (3절)
      const combat = get().combat
      const inCombat = combat !== null && combat.status === 'ongoing'
      if (inCombat && (combat.turn !== 'player' || !canAfford(combat, 'item'))) return
      const item = game.player.inventory[slot]
      const result = consumeItem(game, slot)
      if (result.ok) {
        // 스택이라도 사용은 1개 — L.item에 잔량(×N)이 붙지 않게 count를 벗긴다 (셀프리뷰 P2)
        const used = item ? L.item({ ...item, count: undefined }) : '아이템'
        // 능력치 상승 아이템은 회복량·HP가 아니라 오른 능력치를 적는다 (RULES 7절 stat)
        if (result.gained) {
          pushLog('event', used, ' 사용 — ', L.statGain(result.gained.stat, result.gained.amount), ' (영구)')
        } else {
          pushLog('event', used, ' 사용 — ', L.heal(result.healed ?? 0), ' (', L.hp(result.state.player.hp), ')')
        }
        if (inCombat) {
          // 전투 중 아이템은 1 AP 행동 — 대기 굴림 파기 (RULES.md 4절 개정: 소비 후
          // 잔여 AP로는 굴림 3 AP가 불가해 죽은 대기 상태가 되므로. 전투 밖 유지 규약과 구분)
          discardPendingRoll()
          const spent = spendAp(combat, 'item')
          if (spent.ap === 0) {
            // AP 소진 — 자동 대기로 턴 종료 (RULES.md 4절)
            set({ combat: passPlayerTurn(spent) })
            pushLog('event', '아이템을 꺼내 쓰는 사이 틈이 생겼다 — 상대의 차례.')
          } else {
            set({ combat: spent })
          }
        }
        commit(result.state)
      }
    },

    loadFrom(point) {
      const game = get().game
      if (!game) return
      const loaded = loadSave(game, point)
      // GM 기억도 같은 시점으로 되감는다 (RULES.md 9절 — 안 되돌리면 "없던 일"을 기억).
      // set() **이전에** — set이 저장 subscriber를 동기 실행하므로, 복원 전이면 되감기 전
      // (취소된 턴 포함) 대화가 세이브에 실린다 (셀프리뷰 P1). 슬롯이 비면 그대로 둔다
      const gs = get().gmSaves
      const slot =
        point === 'game-start' ? gs?.gameStart : point === 'floor-start' ? gs?.floorStart[loaded.currentFloor] : gs?.lastNodeEntry
      if (slot != null) get().gm.restoreConversation?.(slot)
      // 경계는 재발동 로그 방출 **전에** 긋는다 — 로드 라인·재발동 인카운터 로그(보스 cue·
      // 함정 판정)는 경계 이후가 되어 FX가 보존된다 (Codex 리뷰 PR #22)
      set({ game: loaded, ending: null, epilogue: null, combat: null, trapSession: null, freeAction: null, pendingRoll: null, dialogue: null, turnSeq: get().turnSeq + 1, busy: false, fxCutoffId: nextLogId - 1 })
      pushLog('event', `저장 지점에서 다시 시작한다 — ${LOAD_POINT_LABEL[point]}.`)
      retriggerAfterRestore(loaded)
    },

    resumeGame(seed) {
      if (get().busy) return
      const persisted = loadPersistedSave()
      if (!persisted) {
        set({ hasSavedRun: false }) // 손상·구버전 폐기가 여기서 드러날 수 있다 — 버튼 상태 동기화
        return
      }
      // 저장 당시 이미 끝난 판(사망 직후 새로고침 등)이면 마지막 노드 진입 지점으로 되감는다
      // — 엔딩 화면으로 복원해봐야 이어갈 것이 없다 (스냅샷의 gmEnding은 발동 전이라 null).
      // 되감을 때는 저장된 세션 상태가 사망 시점 것이라 폐기하고 재발동 규약으로 재구성한다
      const ended = checkEnding(persisted.game) !== null
      const game = ended ? loadSave(persisted.game, 'encounter-entry') : persisted.game
      const combat = !ended && persisted.combat?.status === 'ongoing' ? persisted.combat : null
      const trapSession = ended ? null : persisted.trapSession
      const freeAction = ended ? null : persisted.freeAction
      const pendingRoll = ended ? null : persisted.pendingRoll
      const dialogue = ended ? null : persisted.dialogue
      // 로그도 복원한다 — 로그 패널의 기록이자 다음 GM 턴의 대화 맥락(recentPlayerText)
      // (Codex 리뷰 P1 PR #34 2차). 되감기여도 유지 — loadFrom이 로그를 남기는 것과 동형.
      // id는 전역 단조 증가 규약(React key·FX 포인터)이라 발급 카운터를 최대 id 다음으로
      // 되돌린다 (새로고침으로 0에서 다시 시작하면 복원 로그와 id가 겹친다)
      const maxLogId = persisted.log.reduce((max, entry) => Math.max(max, entry.id), -1)
      nextLogId = Math.max(nextLogId, maxLogId + 1)
      // GM 대화 맥락 복원은 set() **이전에** — set이 저장 subscriber를 동기 실행하므로,
      // 복원 전이면 snapshotConversation()이 null이라 방금 읽은 세이브의 대화를 null로
      // 덮어써 파괴한다 (셀프리뷰 P1 — 이어하기 후 재새로고침 시 대화 전량 소실 재현).
      // 되감기(ended)면 현재 대화가 아니라 **되감은 지점의 슬롯**으로 — 현재 대화에는
      // 취소된(사망까지의) 턴이 들어 있다. 슬롯이 없으면 복원하지 않는 쪽이 낫다
      const conversation = ended ? persisted.gmSaves?.lastNodeEntry : persisted.gmConversation
      if (conversation != null) get().gm.restoreConversation?.(conversation)
      // 경계는 재발동 로그 방출 **전에** 긋는다 — loadFrom과 동일한 FX 보존 규약.
      // 복원된 로그 전체는 백로그(경계 이전)라 FX가 재생되지 않는다
      set({
        rng: createSeededRng(seed),
        game,
        narrative: persisted.narrative,
        combat,
        trapSession,
        freeAction,
        pendingRoll,
        dialogue,
        gmSaves: persisted.gmSaves,
        log: persisted.log,
        ending: null,
        epilogue: null,
        busy: false,
        turnSeq: get().turnSeq + 1,
        fxCutoffId: nextLogId - 1,
        hasSavedRun: true,
        // 확인 지점도 복원 — 필드가 없는 구세이브는 전부 확인한 것으로 본다 (이어하기마다
        // 레드닷이 켜지는 소음 방지). 되감기(ended)로 노트가 줄어도 초과분은 비교(>)가 흡수
        notesSeenCount: persisted.notesSeenCount ?? game.notes.length,
      })
      // 이어하기 줄은 방출 즉시 저장에도 실린다 — 플레이 없이 이어하기만 반복하면 복원
      // 로그 꼬리에 같은 줄이 연달아 쌓이므로, 꼬리가 이미 이 줄이면 생략한다 (STATE 마이너).
      // 사이에 플레이가 낀 이어하기 줄은 "여기서 이어했다"는 정당한 기록이라 남는다
      const lastPlayerLine = [...persisted.log].reverse().find((entry) => entry.channel === 'player')
      const alreadyTailed =
        lastPlayerLine?.kind === 'event' &&
        lastPlayerLine.tokens.length === 1 &&
        lastPlayerLine.tokens[0] === RESUME_LOG_TEXT
      if (!alreadyTailed) pushLog('event', RESUME_LOG_TEXT)
      // 세션이 함께 복원됐으면 그대로 이어간다 — 주도권 재굴림 없음, 승인 굴림(awaiting-
      // dice) 유지 (Codex 리뷰 P1 PR #34). 저장은 세션 변경도 감지하므로 플레이 중 세이브에는
      // freeAction이 항상 실려 있다 — 전부 null이면 되감기 또는 세션 없는 구버전 세이브뿐이라
      // 그때만 재발동 규약으로 재구성한다
      if (!combat && !trapSession && !freeAction) retriggerAfterRestore(game)
    },

    markNotesSeen() {
      const count = get().game?.notes.length ?? 0
      if (get().notesSeenCount !== count) set({ notesSeenCount: count })
    },
  }
})

// 로컬 세이브 영속화 — 상태가 확정될 때마다(참조 변경) 판 전체를 기록한다 (persistence.ts).
// 세션 상태(전투·함정 선택·자유행동·승인 굴림)도 "마지막 상태"의 일부라 함께 기록·감지한다
// (Codex 리뷰 P1 PR #34 — 특히 onTriggered의 전투 세션은 commit **이후에** 세팅된다).
// 클리어 엔딩은 판 종료라 세이브를 지우고, 사망 엔딩은 유지한다 — 이어하기가 마지막 노드
// 진입 지점으로 되감아 복원한다 (resumeGame). 액션마다 전체 직렬화지만 수십 KB 수준이라
// Profiler 근거 없이 미리 최적화하지 않는다 (docs/CODING-GUIDE.md)
useGameStore.subscribe((s, prev) => {
  if (s.ending?.type === 'clear') {
    // 전환 순간만 지우고 끝내면 안 된다 — 직후의 클리어·에필로그 **로그 추가**가 아래 저장
    // 분기로 흘러 지운 세이브를 되살린다 (이어하기로 끝난 판을 되감는 회귀 — Codex 리뷰
    // P1 3차 PR #34). 클리어 상태인 동안은 항상 저장을 건너뛰고 삭제 상태를 유지한다
    if (prev.ending?.type !== 'clear') clearPersistedSave()
    if (s.hasSavedRun) useGameStore.setState({ hasSavedRun: false })
    return
  }
  const changed =
    s.game !== prev.game ||
    s.narrative !== prev.narrative ||
    s.combat !== prev.combat ||
    s.trapSession !== prev.trapSession ||
    s.freeAction !== prev.freeAction ||
    s.pendingRoll !== prev.pendingRoll ||
    s.dialogue !== prev.dialogue ||
    s.log !== prev.log ||
    s.notesSeenCount !== prev.notesSeenCount
  if (s.game && s.narrative && changed) {
    const ok = persistSave({
      game: s.game,
      narrative: s.narrative,
      // 종결된 전투 세션은 저장하지 않는다 — 복원 대상은 진행 중인 세션뿐
      combat: s.combat?.status === 'ongoing' ? s.combat : null,
      trapSession: s.trapSession,
      freeAction: s.freeAction,
      pendingRoll: s.pendingRoll,
      log: s.log,
      // GM 대화 맥락도 함께 — 상태가 확정된 시점의 대화가 곧 그 상태의 기억이다
      // (decisions/0013 후속). mock GM은 메서드가 없어 null. 복원 액션들은 restore를
      // set() 이전에 호출하므로 여기서 null로 덮어쓸 일이 없다 (셀프리뷰 P1)
      gmConversation: s.gm.snapshotConversation?.() ?? null,
      dialogue: s.dialogue,
      // 슬롯별 대화 스냅샷 — 기록은 전이 액션(newGame·move·goNextFloor·teleport)이
      // 명시적으로 한다 (captureEntrySlots). 여기서는 실어 보내기만
      gmSaves: s.gmSaves,
      notesSeenCount: s.notesSeenCount,
    })
    if (ok !== s.hasSavedRun) useGameStore.setState({ hasSavedRun: ok })
  }
})
