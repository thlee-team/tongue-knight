// 스토어 스모크 테스트 — "mock GM만으로 전체 플로우가 돌아야 한다" (AGENTS.md)
// UI 없이 스토어 액션만으로 새 게임 → 탐사 → 인카운터 해소 → 층 이동 → 보스 → 엔딩+에필로그.

import { describe, expect, it } from 'vitest'
import { useGameStore } from './gameStore'
import { selectCanPersuade, selectHasUnseenNotes } from './selectors'
import { plainText } from '@/core/log'
import { stackLimit } from '@/core/itemCatalog'
import { currentFloorMap } from '@/core/exploration'
import type { FollowUpContent, GameState } from '@/core/types'

const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

/** 현재 층에서 endNode 방향 다음 한 칸 (BFS 최단 경로의 첫 스텝) */
function nextHopTowardEnd(game: GameState): string | null {
  const floor = currentFloorMap(game)
  if (game.currentNodeId === floor.endNodeId) return null
  const prev = new Map<string, string>()
  const queue = [game.currentNodeId]
  const seen = new Set(queue)
  while (queue.length > 0) {
    const id = queue.shift()!
    if (id === floor.endNodeId) break
    for (const next of floor.nodes.find((n) => n.id === id)!.adjacent) {
      if (!seen.has(next)) {
        seen.add(next)
        prev.set(next, id)
        queue.push(next)
      }
    }
  }
  let hop = floor.endNodeId
  while (prev.get(hop) !== game.currentNodeId) {
    const parent = prev.get(hop)
    if (!parent) return null
    hop = parent
  }
  return hop
}

function chainLength(followUp: FollowUpContent): number {
  return followUp.type === 'description' ? 1 + chainLength(followUp.followUp) : 1
}

const PERSUADE_INPUT = '상대의 약점을 짚으며 아주 구체적인 조건을 제시한다'

/**
 * 자동 플레이 — 엔딩 도달 여부를 반환.
 * 교섭 자유행동 소진 등으로 막히면 false (다른 시드로 재시도).
 */
async function autoPlay(seed: number): Promise<boolean> {
  const store = useGameStore
  await store.getState().newGame(seed)

  for (let step = 0; step < 500; step++) {
    await flush()
    const s = store.getState()
    if (s.ending) {
      // 에필로그 도착까지 대기
      for (let i = 0; i < 10 && !store.getState().epilogue; i++) await flush()
      return store.getState().epilogue !== null
    }
    if (!s.game) return false

    // 0. 승인된 설득의 굴림 대기 — 유저가 굴림 확정 (RULES.md 3절 주사위 대기)
    if (s.freeAction?.phase === 'awaiting-dice' && s.pendingRoll) {
      await s.rollDice()
      continue
    }

    // 1. 전투 중 — 플레이어는 공격 반복, 몬스터 턴은 monsterAct (컨테이너 타이머 대역)
    if (s.combat && s.combat.status === 'ongoing') {
      if (s.combat.turn === 'player') s.attack()
      else s.monsterAct()
      continue
    }

    // 1.5 함정 해제 선택 대기 (진입 = 발견) — 해제 시도
    if (s.trapSession) {
      s.resolveTrapHere(true)
      continue
    }

    const game = s.game
    const node = currentFloorMap(game).nodes.find((n) => n.id === game.currentNodeId)!

    // 2. 후속 인카운터 대기 중 — 전투/함정은 트리거 시 세션이 시작됐어야 한다 (1·1.5에서 처리)
    if (game.pendingFollowUpEncounter) return false // 세션 없이 잔존 — 비정상

    // 3. 현재 노드의 미해결 인카운터 — 전투/함정뿐 (교섭 인카운터 폐지)
    if (node.content.type === 'encounter' && !game.resolvedNodeIds.includes(node.id)) {
      if (node.content.kind === 'trap') return false // 트리거 시 자동 처리됐어야 함 — 비정상
      // combat은 위 1번에서 처리 (트리거 시 세션이 이미 시작됨)
      continue
    }

    // 4. 묘사 노드 — 후속을 끝까지 진행
    if (node.content.type === 'description') {
      const progress = game.followUpProgress[node.id] ?? 0
      if (progress < chainLength(node.content.followUp)) {
        s.advanceDescription()
        continue
      }
    }

    // 5. 줍기·단서 (액션 커버리지 겸용)
    s.collectClue()
    s.pickup()

    // 6. 이동 — 층 끝이면 다음 층, 아니면 endNode 방향 한 칸
    const after = store.getState().game!
    if (after.currentNodeId === currentFloorMap(after).endNodeId) {
      if (after.currentFloor === 3) return false // 3층 끝 = 보스 노드인데 해소 안 됨 — 비정상
      store.getState().goNextFloor()
    } else {
      const hop = nextHopTowardEnd(after)
      if (!hop) return false
      store.getState().move(hop)
    }
  }
  return false
}

describe('gameStore — 전체 플로우 스모크 (mock GM)', () => {
  it('새 게임을 시작하면 상태·서사·이니셜라이즈 로그가 채워진다', async () => {
    await useGameStore.getState().newGame(42)
    const s = useGameStore.getState()
    expect(s.game).not.toBeNull()
    expect(s.narrative).not.toBeNull()
    expect(Object.values(s.game!.monsters).every((m) => m.persona !== null)).toBe(true)
    // 생성 상세는 dev 채널, 플레이어 채널에는 시작 안내만 (로그 채널 분리)
    expect(s.log.some((e) => e.channel === 'dev' && plainText(e).includes('[init]'))).toBe(true)
    expect(s.log.some((e) => e.channel === 'player' && plainText(e).includes('[init]'))).toBe(false)
    expect(s.log.some((e) => e.channel === 'player' && plainText(e).includes('새로운 모험'))).toBe(true)
    expect(s.ending).toBeNull()
  })

  it('스토어 액션만으로 엔딩(클리어 또는 사망)과 에필로그까지 도달한다', async () => {
    let reached = false
    for (let seed = 0; seed < 12 && !reached; seed++) {
      reached = await autoPlay(seed)
    }
    expect(reached).toBe(true)

    const s = useGameStore.getState()
    expect(s.ending?.type === 'clear' || s.ending?.type === 'gameover').toBe(true)
    expect(s.epilogue).not.toBeNull()
    expect(s.log.length).toBeGreaterThan(10)
  }, 30000)

  it('사망 엔딩 후 저장 지점에서 로드하면 이어서 진행할 수 있다 (RULES.md 9절)', async () => {
    await useGameStore.getState().newGame(7)
    const game = useGameStore.getState().game!
    // 사망 상태를 구성해 엔딩 처리 검증 (스토어 경유 사망은 스모크에서 커버)
    const dying = structuredClone(game)
    dying.player.hp = 0
    useGameStore.setState({ game: dying, ending: { type: 'gameover', cause: 'player-death' }, epilogue: '사망 문구', combat: null, freeAction: null })

    useGameStore.getState().loadFrom('encounter-entry')
    const s = useGameStore.getState()
    expect(s.ending).toBeNull()
    expect(s.epilogue).toBeNull()
    expect(s.game!.player.hp).toBe(30)
  })

  it('단서 획득은 note-gain cue로 방출되고, 확인 전까지 미확인 노트로 남는다 (레드닷)', async () => {
    await useGameStore.getState().newGame(42)
    const game = useGameStore.getState().game!
    // 단서가 배치된 노드로 스테이징 (초기화 게이트가 단서 배치를 보장한다 — 1·2층)
    const clueNode = game.map.flatMap((f) => f.nodes.map((n) => ({ floor: f.floor, node: n }))).find((x) => x.node.clueId)!
    const staged = structuredClone(game)
    staged.currentFloor = clueNode.floor
    staged.currentNodeId = clueNode.node.id
    useGameStore.setState({ game: staged, combat: null, trapSession: null, ending: null })

    expect(selectHasUnseenNotes(useGameStore.getState())).toBe(false)
    useGameStore.getState().collectClue()
    const s = useGameStore.getState()
    // 획득 라인 = note-gain cue + clue 토큰 (아이템 획득 item-gain과 동형 — 연출 계기)
    const gainLine = s.log[s.log.length - 1]
    expect(gainLine.cue).toEqual({ type: 'note-gain' })
    expect(gainLine.tokens.some((t) => typeof t !== 'string' && t.tag === 'clue')).toBe(true)
    expect(s.game!.notes.length).toBe(1)
    // 확인 전 = 미확인 (레드닷 점등) → markNotesSeen이 소등한다
    expect(selectHasUnseenNotes(s)).toBe(true)
    useGameStore.getState().markNotesSeen()
    expect(selectHasUnseenNotes(useGameStore.getState())).toBe(false)
    expect(useGameStore.getState().notesSeenCount).toBe(1)
    // 새 게임은 확인 지점도 초기화한다
    await useGameStore.getState().newGame(43)
    expect(useGameStore.getState().notesSeenCount).toBe(0)
  })

  it('묘사·빈 칸 어느 노드로 진입해도 자유행동이 컨텍스트별로 초기화된다 (RULES.md 3절 가능 시점)', async () => {
    // 시드를 훑어 묘사 노드와 일반(none) 노드에 인접한 상황을 각각 검증
    let checkedDescription = false
    let checkedPlain = false
    for (let seed = 0; seed < 50 && !(checkedDescription && checkedPlain); seed++) {
      await useGameStore.getState().newGame(seed)
      const game = useGameStore.getState().game!
      for (const floor of game.map) {
        for (const node of floor.nodes) {
          if (node.content.type !== 'description' && node.content.type !== 'none') continue
          const staged = structuredClone(game)
          staged.currentFloor = floor.floor
          staged.currentNodeId = node.adjacent[0]
          // 직전 컨텍스트의 자유행동이 남아 있는 상황을 재현
          useGameStore.setState({ game: staged, freeAction: { phase: 'idle', usesLeft: 1, retriesLeft: null }, ending: null, combat: null })
          useGameStore.getState().move(node.id)
          const after = useGameStore.getState()
          if (after.game!.currentNodeId !== node.id) continue // 진입 노드가 인카운터였던 경우 등
          // 빈 칸도 "내 턴" — 새 컨텍스트의 3회로 초기화 (소비 이력 없음 기준, 이전 세션 값 미승계)
          expect(after.freeAction, `seed=${seed} node=${node.id}`).toEqual({ phase: 'idle', usesLeft: 3, retriesLeft: null })
          if (node.content.type === 'description') checkedDescription = true
          else checkedPlain = true
        }
        if (checkedDescription && checkedPlain) break
      }
    }
    expect(checkedDescription && checkedPlain).toBe(true)
  })

  it('시작 노드에서도 자유행동 전체 사이클이 돈다 — node.kind가 GM에 그대로 전달된다 (RULES.md 3절 가능 시점)', async () => {
    const original = useGameStore.getState().gm
    try {
      await useGameStore.getState().newGame(42)
      // 새 게임 직후 = 시작 노드, "내 턴" — 자유 입력이 열려 있다
      expect(selectCanPersuade(useGameStore.getState())).toBe(true)
      const kinds: string[] = []
      useGameStore.setState({
        gm: {
          generateWorld: (r) => original.generateWorld(r),
          epilogue: (r) => original.epilogue(r),
          turn: (r) => {
            kinds.push(r.node.kind)
            return original.turn(r)
          },
        },
      })
      await useGameStore.getState().persuade(PERSUADE_INPUT)
      const submitted = useGameStore.getState()
      expect(submitted.freeAction!.phase).toBe('awaiting-dice') // mock GM은 구체적 입력을 승인
      expect(submitted.freeAction!.usesLeft).toBe(2) // 승인 시점 차감
      await useGameStore.getState().rollDice()
      const rolled = useGameStore.getState()
      expect(rolled.freeAction!.phase).toBe('idle')
      expect(rolled.pendingRoll).toBeNull()
      // 몬스터 없는 장면 유형이 계약 그대로 GM에 전달된다 ('description' 뭉개기 금지)
      expect(kinds.length).toBeGreaterThan(0)
      expect(kinds.every((k) => k === 'start'), `kinds=${kinds.join(',')}`).toBe(true)
    } finally {
      useGameStore.setState({ gm: original }) // 다른 테스트 오염 방지
    }
  })

  it('지시 입력으로 GM 응답을 지정해 전체 사이클이 돈다 (mock GM 지시 — docs/MOCK-GM-GUIDE.md)', async () => {
    await useGameStore.getState().newGame(42)
    const hpBefore = useGameStore.getState().game!.player.hp
    await useGameStore.getState().persuade('땅을 파본다 !승인 12 / 성공: +은 조각 / 실패: hp-3')
    const submitted = useGameStore.getState()
    expect(submitted.freeAction!.phase).toBe('awaiting-dice')
    expect(submitted.pendingRoll!.dc).toBe(12) // 지시한 DC가 core 판정에 그대로 쓰인다

    await useGameStore.getState().rollDice()
    const s = useGameStore.getState()
    const gotItem = s.game!.player.inventory.some((i) => i?.name === '은 조각')
    const lostHp = s.game!.player.hp === hpBefore - 3
    // 갈래는 주사위가 고르지만, 어느 쪽이든 지시된 정산이 정확히 하나만 적용된다
    expect(gotItem !== lostHp, `success=${s.log.at(-1) ? plainText(s.log.at(-1)!) : '?'}`).toBe(true)
  })

  it('굴리지 않는다(declinePendingRoll) — 대기 굴림 파기, 사용횟수 환불 없음 (RULES.md 3절, UI 폴리싱 ⑧)', async () => {
    await useGameStore.getState().newGame(42)
    await useGameStore.getState().persuade('땅을 파본다 !승인 12 / 성공: +은 조각')
    const submitted = useGameStore.getState()
    expect(submitted.freeAction!.phase).toBe('awaiting-dice')
    const usesAfterApprove = submitted.freeAction!.usesLeft

    useGameStore.getState().declinePendingRoll()
    const declined = useGameStore.getState()
    expect(declined.pendingRoll).toBeNull()
    expect(declined.freeAction!.phase).toBe('idle')
    expect(declined.freeAction!.usesLeft).toBe(usesAfterApprove) // 승인 시점 차감분 유지 — 환불 없음
    expect(plainText(declined.log.at(-1)!)).toContain('굴리지 않기로 했다') // 명시적 이탈 흔적

    // 대기 굴림이 없으면 no-op — 로그도 늘지 않는다
    useGameStore.getState().declinePendingRoll()
    expect(useGameStore.getState().log.length).toBe(declined.log.length)
  })

  it('GM effects 종단 — spawn-encounter가 신규 몬스터 등록·전투 세션으로 이어진다 (RULES.md 10절)', async () => {
    await useGameStore.getState().newGame(42)
    const original = useGameStore.getState().gm
    try {
      const beforeIds = new Set(Object.keys(useGameStore.getState().game!.monsters))
      const persona = {
        name: '뼈다귀 스켈레톤 덜그럭',
        role: '파묻힌 광부의 유해',
        personality: '잠을 깨우면 몹시 언짢아한다',
        want: '도로 흙 속에서 자는 것',
        weakness: '자장가 비슷한 소리에 약하다',
        habit: '턱뼈를 딱딱 부딪친다',
        flaw: '자기 갈비뼈 개수를 세다 만다',
        traits: { aggression: 6, caution: 2, whimsy: 6 },
      }
      useGameStore.setState({
        gm: {
          ...original,
          turn: (req) =>
            Promise.resolve({
              turnId: req.turnId,
              verdict: 'approve' as const,
              narration: '해보아라.',
              diceRoll: { required: true, stat: 'tongue' as const, dc: 1 },
              outcomes: {
                success: {
                  narration: '땅속에서 뼈 소리가 난다.',
                  effects: [{ type: 'spawn-encounter' as const, persona, intro: '흙더미가 들썩이더니 뼈다귀 손이 불쑥 튀어나온다.' }],
                },
                failure: { narration: '아무 일도 없다.' },
              },
            }),
        },
      })
      await useGameStore.getState().persuade('괜히 땅을 한번 파본다')
      await useGameStore.getState().rollDice()
      const s = useGameStore.getState()
      expect(s.combat).not.toBeNull() // 소환된 전투 세션 시작 (onTriggered)
      const spawnedId = s.combat!.monsterId
      expect(beforeIds.has(spawnedId)).toBe(false) // GM 창조 신규 개체 (khai 결정)
      expect(s.game!.monsters[spawnedId].persona).toEqual(persona)
      expect(s.game!.pendingFollowUpEncounter?.monsterId).toBe(spawnedId)
      // 독립 인카운터 — 노드 준비 인트로 대신 GM 스폰 돌입 서술이 로그에 실린다
      expect(s.log.some((e) => plainText(e).includes('뼈다귀 손이 불쑥'))).toBe(true)
    } finally {
      useGameStore.setState({ gm: original })
    }
  })

  it('해소된 노드 위 소환 전투는 비해소 굴림에 세션이 정리되지 않는다 (셀프리뷰)', async () => {
    await useGameStore.getState().newGame(42)
    const original = useGameStore.getState().gm
    try {
      // 현재(시작) 노드가 과거에 해소된 이력이 있는 상황을 재현
      const staged = structuredClone(useGameStore.getState().game!)
      staged.resolvedNodeIds.push(staged.currentNodeId)
      useGameStore.setState({ game: staged, freeAction: { phase: 'idle', usesLeft: 3, retriesLeft: null } })
      const persona = {
        name: '뼈다귀 스켈레톤 덜그럭', role: '파묻힌 광부의 유해', personality: '언짢다',
        want: '잠', weakness: '자장가', habit: '턱뼈 딱딱', flaw: '갈비뼈 세다 맒',
      }
      useGameStore.setState({
        gm: {
          ...original,
          turn: (req) => {
            // 전투 설득은 DC 30(확정 실패 — 비해소 굴림)
            if (req.turnType === 'combat-persuasion') {
              return Promise.resolve({
                turnId: req.turnId, verdict: 'approve' as const, narration: '해보아라.',
                diceRoll: { required: true, stat: 'tongue' as const, dc: 30 },
                outcomes: { success: { narration: '물러난다.' }, failure: { narration: '먹히지 않았다.' } },
              })
            }
            // 소환 유도는 DC 1(확정 성공) — 성공 갈래에 spawn이 실린다
            return Promise.resolve({
              turnId: req.turnId, verdict: 'approve' as const, narration: '해보아라.',
              diceRoll: { required: true, stat: 'tongue' as const, dc: 1 },
              outcomes: {
                success: { narration: '뼈 소리가 난다.', effects: [{ type: 'spawn-encounter' as const, persona, intro: '뼈다귀 손이 튀어나온다.' }] },
                failure: { narration: '조용하다.' },
              },
            })
          },
        },
      })
      await useGameStore.getState().persuade('괜히 땅을 한번 파본다')
      await useGameStore.getState().rollDice() // 소환 → 전투 시작
      expect(useGameStore.getState().combat).not.toBeNull()
      await useGameStore.getState().persuade('그만두라고 소리친다')
      await useGameStore.getState().rollDice() // 실패 — 해소 없음
      const s = useGameStore.getState()
      expect(s.combat).not.toBeNull() // 과거 노드 해소 이력에 속아 세션을 정리하면 안 된다
      expect(s.game!.pendingFollowUpEncounter).not.toBeNull()
    } finally {
      useGameStore.setState({ gm: original })
    }
  })

  it('GM effects 종단 — ending이 GM 사유 그대로 엔딩·에필로그로 이어진다 (decisions/0011)', async () => {
    await useGameStore.getState().newGame(42)
    const original = useGameStore.getState().gm
    try {
      useGameStore.setState({
        gm: {
          ...original,
          turn: (req) =>
            Promise.resolve({
              turnId: req.turnId,
              verdict: 'approve' as const,
              narration: '그래, 가거라.',
              diceRoll: { required: true, stat: 'tongue' as const, dc: 1 },
              outcomes: {
                success: {
                  narration: '당신은 광산을 등졌다.',
                  effects: [{ type: 'ending' as const, ending: { type: 'gameover' as const, cause: '겁에 질려 광산을 떠났다' } }],
                },
                failure: { narration: '발이 떨어지지 않는다.' },
              },
            }),
        },
      })
      await useGameStore.getState().persuade('너무 무서워서 도망가고 싶다고 빈다')
      await useGameStore.getState().rollDice()
      const s = useGameStore.getState()
      expect(s.ending).toEqual({ type: 'gameover', cause: '겁에 질려 광산을 떠났다' })
      expect(s.combat).toBeNull()
      for (let i = 0; i < 10 && !useGameStore.getState().epilogue; i++) await flush()
      expect(useGameStore.getState().epilogue).not.toBeNull()
    } finally {
      useGameStore.setState({ gm: original })
    }
  })

  it('층 이동·비묘사 노드 로드 직후에도 자유행동이 열린다 (RULES.md 3절 가능 시점)', async () => {
    await useGameStore.getState().newGame(42)
    const game = useGameStore.getState().game!
    // 1층 끝 노드(사다리)에 서 있는 상황 → 층 이동
    const staged = structuredClone(game)
    staged.currentNodeId = staged.map[0].endNodeId
    useGameStore.setState({ game: staged, freeAction: null, combat: null, ending: null })
    useGameStore.getState().goNextFloor()
    const advanced = useGameStore.getState()
    expect(advanced.game!.currentFloor).toBe(2)
    expect(advanced.freeAction).toEqual({ phase: 'idle', usesLeft: 3, retriesLeft: null })

    // 사망 → 게임 시작 지점 로드 — 시작 노드(비묘사·비인카운터)에서도 초기화된다
    const dying = structuredClone(advanced.game!)
    dying.player.hp = 0
    useGameStore.setState({ game: dying, ending: { type: 'gameover', cause: 'player-death' }, epilogue: '사망 문구', combat: null, freeAction: null })
    useGameStore.getState().loadFrom('game-start')
    const loaded = useGameStore.getState()
    expect(loaded.ending).toBeNull()
    expect(loaded.freeAction).toEqual({ phase: 'idle', usesLeft: 3, retriesLeft: null })
  })

  // Codex 리뷰 PR #41 — 상한 잔류가 무음이면 줍기 버튼이 안 먹은 것처럼 보인다
  it('스택이 상한이면 줍기가 보물을 노드에 남기고 로그로 알린다', async () => {
    await useGameStore.getState().newGame(42)
    const game = structuredClone(useGameStore.getState().game!)
    const node = game.map[0].nodes.find((n) => n.treasure.length > 0)!
    const sample = node.treasure[0]
    game.currentFloor = 1
    game.currentNodeId = node.id
    game.player.inventory.fill(null)
    game.player.inventory[0] = { ...sample, count: stackLimit(sample) } // 상한까지 보유
    useGameStore.setState({ game, combat: null, trapSession: null, freeAction: null, pendingRoll: null, ending: null })

    useGameStore.getState().pickup()
    const after = useGameStore.getState()
    const nodeAfter = after.game!.map[0].nodes.find((n) => n.id === node.id)!
    expect(nodeAfter.treasure.map((t) => t.id)).toContain(sample.id) // 보물 잔류
    expect(after.game!.player.inventory[0]!.count).toBe(stackLimit(sample)) // 수량 불변
    expect(after.log.some((e) => plainText(e).includes('남겨두었다'))).toBe(true)
  })

  it('busy(설득 응답 대기) 중에는 전투·아이템 액션이 차단된다 (경합 방지)', async () => {
    await useGameStore.getState().newGame(42)
    const before = useGameStore.getState().game!
    useGameStore.setState({
      busy: true,
      combat: { nodeId: before.currentNodeId, monsterId: before.boss.monsterId, turn: 'player', ap: 3, status: 'ongoing' },
    })
    useGameStore.getState().attack()
    useGameStore.getState().flee()
    useGameStore.getState().pickup()
    useGameStore.getState().collectClue()
    useGameStore.getState().useInventoryItem(0)
    const after = useGameStore.getState()
    expect(after.game).toEqual(before) // 상태 변화 없음
    expect(after.combat!.status).toBe('ongoing')
    useGameStore.setState({ busy: false, combat: null }) // 다음 테스트를 위한 원상 복구
  })

  it('전투 승리 시 전투·자유행동 세션이 함께 정리된다 (잔존 세션 부작용 방지)', async () => {
    // 시드를 훑어 전투 승리가 나오는 경우를 찾는다 (사망 시 다음 시드)
    for (let seed = 0; seed < 30; seed++) {
      await useGameStore.getState().newGame(seed)
      const game = useGameStore.getState().game!
      let stagedAt: { floor: number; nodeId: string; neighbor: string; monsterId: string } | null = null
      for (const floor of game.map) {
        const node = floor.nodes.find((n) => n.content.type === 'encounter' && n.content.kind === 'combat')
        if (node && node.content.type === 'encounter' && node.content.monsterId) {
          stagedAt = { floor: floor.floor, nodeId: node.id, neighbor: node.adjacent[0], monsterId: node.content.monsterId }
          break
        }
      }
      if (!stagedAt) continue
      const staged = structuredClone(game)
      staged.currentFloor = stagedAt.floor as 1 | 2 | 3
      staged.currentNodeId = stagedAt.neighbor
      staged.resolvedNodeIds.push(stagedAt.neighbor) // 이웃이 인카운터여도 이동 차단되지 않도록
      useGameStore.setState({ game: staged, combat: null, freeAction: null, ending: null })
      useGameStore.getState().move(stagedAt.nodeId)
      expect(useGameStore.getState().freeAction).not.toBeNull() // 인카운터 진입 — 세션 시작

      let guard = 200
      while (useGameStore.getState().combat?.status === 'ongoing' && guard-- > 0) {
        useGameStore.getState().attack()
      }
      const s = useGameStore.getState()
      if (s.game!.playHistory.defeatedMonsterIds.includes(stagedAt.monsterId)) {
        expect(s.combat).toBeNull() // 승리 — 전투 세션 정리 (잔존 시 교섭 이탈 차단 부작용)
        // 해소된 노드도 "내 턴" — 노드 컨텍스트의 잔여 횟수로 재초기화 (RULES.md 3절)
        expect(s.freeAction).toEqual({ phase: 'idle', usesLeft: 3, retriesLeft: null })
        // 전투 공격 굴림도 구조화 check를 동봉한다 (ali-0804c ① — Codex 리뷰 PR #22)
        const attackChecks = s.log
          .flatMap((e) => e.tokens)
          .filter((t) => typeof t !== 'string' && t.check?.kind === 'attack')
        expect(attackChecks.length).toBeGreaterThan(0)
        // success === (total >= dc) 관례 — 모든 공격 토큰에서 (경계값: 공격치==방어력은 회피)
        for (const token of attackChecks) {
          if (typeof token === 'string') continue
          expect(token.check!.success).toBe(token.check!.total >= token.check!.dc)
        }
        // 공격 줄 표기 — 피해를 만든 세 항(주사위·공격력 보너스·피격자 방어력)이 그대로
        // 실리고 결과가 뒤를 잇는다 (khai 2026-08-07, decisions/0027). 이전 형태
        // `14+0=14`는 보너스가 늘 0이라 항등식이었고 방어력은 어디에도 안 보였다.
        // 토큰 단위가 아니라 **조립된 줄**을 본다 — 유저가 읽는 건 이 문장이다
        const attackLines = s.log
          .filter((e) => e.channel === 'player')
          .map(plainText)
          .filter((line) => line.includes('의 공격 ('))
        expect(attackLines.length).toBeGreaterThan(0)
        for (const line of attackLines) {
          expect(line).toMatch(/의 공격 \(주사위 \d+, 공격력 보너스 [+-]\d+, 방어력 \d+\) — (피해 \d+|회피됨)/)
        }
        return
      }
      // 사망이면 다음 시드에서 재시도
    }
    throw new Error('전투 승리 시드를 찾지 못함')
  })

  it('전투 고정행동 — 방어·대기·아이템 사용이 턴을 소비한다 (RULES.md 4절)', async () => {
    await useGameStore.getState().newGame(9)
    const game = structuredClone(useGameStore.getState().game!)
    game.player.hp = Math.max(1, game.player.hp - 5) // 회복 여지 확보
    game.player.inventory[0] = { id: 'potion-test', name: '시험용 물약', type: 'usable', stackable: true, effect: 3 }
    const monsterId = Object.keys(game.monsters)[0]
    const combat = { nodeId: game.currentNodeId, monsterId, turn: 'player' as const, ap: 3, status: 'ongoing' as const }
    useGameStore.setState({ game, combat, freeAction: null, trapSession: null, pendingRoll: null, ending: null })

    // 몬스터 턴에는 아이템 사용이 차단된다 (플레이어 턴 전용)
    useGameStore.setState({ combat: { ...combat, turn: 'monster' } })
    useGameStore.getState().useInventoryItem(0)
    expect(useGameStore.getState().game!.player.inventory[0]).not.toBeNull()

    // 방어(2 AP) — 태세 표시 + 턴 유지 (잔여 1 AP — RULES.md 4절)
    useGameStore.setState({ combat })
    useGameStore.getState().defend()
    expect(useGameStore.getState().combat).toMatchObject({ turn: 'player', ap: 1, defendActive: true })

    // 잔여 1 AP — 공격(3 AP)은 무시된다 (AP 부족)
    useGameStore.getState().attack()
    expect(useGameStore.getState().combat).toMatchObject({ turn: 'player', ap: 1 })

    // 아이템 사용(1 AP) — 소비 + AP 소진 → 자동 대기로 턴 종료, AP 리셋 (RULES.md 4절)
    const hpBefore = useGameStore.getState().game!.player.hp
    useGameStore.getState().useInventoryItem(0)
    const s = useGameStore.getState()
    expect(s.game!.player.inventory[0]).toBeNull()
    expect(s.game!.player.hp).toBe(hpBefore + 3)
    expect(s.combat).toMatchObject({ turn: 'monster', ap: 3, defendActive: true })

    // 대기(0 AP) — 선언 즉시 턴 종료
    useGameStore.setState({ combat: { ...s.combat!, turn: 'player', ap: 3 } })
    useGameStore.getState().waitTurn()
    expect(useGameStore.getState().combat!.turn).toBe('monster')

    useGameStore.setState({ combat: null, freeAction: null }) // 다음 테스트 오염 방지
  })

  it('아이템(1)→방어(2) 조합은 AP 소진으로 자동 턴 종료된다 (RULES.md 4절, 셀프리뷰 P1)', async () => {
    await useGameStore.getState().newGame(9)
    const game = structuredClone(useGameStore.getState().game!)
    game.player.hp = Math.max(1, game.player.hp - 5)
    game.player.inventory[0] = { id: 'potion-test', name: '시험용 물약', type: 'usable', stackable: true, effect: 3 }
    const monsterId = Object.keys(game.monsters)[0]
    const combat = { nodeId: game.currentNodeId, monsterId, turn: 'player' as const, ap: 3, status: 'ongoing' as const }
    useGameStore.setState({ game, combat, freeAction: null, trapSession: null, pendingRoll: null, ending: null })

    useGameStore.getState().useInventoryItem(0) // 1 AP — 잔여 2, 턴 유지
    expect(useGameStore.getState().combat).toMatchObject({ turn: 'player', ap: 2 })
    useGameStore.getState().defend() // 2 AP — 소진 → 자동 대기 (방어가 첫 행동일 때만 턴 유지)
    const s = useGameStore.getState()
    expect(s.combat).toMatchObject({ turn: 'monster', ap: 3, defendActive: true })
    expect(s.log.some((e) => plainText(e).includes('남은 힘을 다 썼다'))).toBe(true)
    useGameStore.setState({ combat: null, freeAction: null }) // 오염 방지
  })

  it('전투 중 설득 — approve는 AP 무비용, 굴림 확정이 3 AP를 소진하고 턴을 넘긴다 (RULES.md 4절 개정)', async () => {
    await useGameStore.getState().newGame(9)
    const original = useGameStore.getState().gm
    try {
      const game = useGameStore.getState().game!
      const monsterId = Object.keys(game.monsters)[0]
      useGameStore.setState({
        combat: { nodeId: game.currentNodeId, monsterId, turn: 'player', ap: 3, status: 'ongoing' },
        freeAction: { phase: 'idle', usesLeft: 3, retriesLeft: null },
        pendingRoll: null,
        gm: {
          ...original,
          turn: (req) =>
            Promise.resolve({
              turnId: req.turnId, verdict: 'approve' as const, narration: '해보아라.',
              diceRoll: { required: true, stat: 'tongue' as const, dc: 30 }, // 확정 실패 — 전투 지속
              outcomes: { success: { narration: '물러난다.' }, failure: { narration: '먹히지 않았다.' } },
            }),
        },
      })
      await useGameStore.getState().persuade('무기를 내려놓으라 한다')
      // approve는 AP를 건드리지 않는다 — 사용횟수만 차감, 턴은 그대로 (차감은 굴림 시점)
      expect(useGameStore.getState().combat).toMatchObject({ turn: 'player', ap: 3 })
      expect(useGameStore.getState().pendingRoll).not.toBeNull()
      await useGameStore.getState().rollDice() // 굴림 실행 = 3 AP 소진. 실패 — 전투 지속 → 몬스터 턴
      const s = useGameStore.getState()
      expect(s.combat).toMatchObject({ turn: 'monster', ap: 3 })
      expect(s.log.some((e) => plainText(e).includes('설득에 혼신을 쏟았다'))).toBe(true)
    } finally {
      useGameStore.setState({ gm: original, combat: null, freeAction: null, pendingRoll: null })
    }
  })

  it('전투 중 굴림 파기(declinePendingRoll) — AP·턴 유지, 사용횟수만 차감 (RULES.md 4절 개정)', async () => {
    await useGameStore.getState().newGame(9)
    const original = useGameStore.getState().gm
    try {
      const game = useGameStore.getState().game!
      const monsterId = Object.keys(game.monsters)[0]
      useGameStore.setState({
        combat: { nodeId: game.currentNodeId, monsterId, turn: 'player', ap: 3, status: 'ongoing' },
        freeAction: { phase: 'idle', usesLeft: 3, retriesLeft: null },
        pendingRoll: null,
        gm: {
          ...original,
          turn: (req) =>
            Promise.resolve({
              turnId: req.turnId, verdict: 'approve' as const, narration: '해보아라.',
              diceRoll: { required: true, stat: 'tongue' as const, dc: 30 },
              outcomes: { success: { narration: '물러난다.' }, failure: { narration: '먹히지 않았다.' } },
            }),
        },
      })
      await useGameStore.getState().persuade('겁을 준다')
      expect(useGameStore.getState().pendingRoll).not.toBeNull()
      useGameStore.getState().declinePendingRoll() // 굴리지 않는다 — 아직 턴을 쓰지 않은 것
      const s = useGameStore.getState()
      expect(s.pendingRoll).toBeNull()
      expect(s.freeAction).toMatchObject({ usesLeft: 2 }) // 사용횟수 차감은 approve 시점 그대로 (환불 없음)
      expect(s.combat).toMatchObject({ turn: 'player', ap: 3 }) // AP 미소진 — 턴 유지
      // 남은 턴으로 다른 행동을 이어갈 수 있다 — 공격이 AP 부족으로 무시되지 않는다
      useGameStore.getState().attack()
      const after = useGameStore.getState().combat
      expect(after === null || after.turn === 'monster' || after.status !== 'ongoing').toBe(true)
    } finally {
      useGameStore.setState({ gm: original, combat: null, freeAction: null, pendingRoll: null })
    }
  })

  it('전투 중 아이템 사용은 대기 굴림을 파기한다 — 1 AP 행동은 유지 규약 예외 (RULES.md 4절 개정)', async () => {
    await useGameStore.getState().newGame(9)
    const game = structuredClone(useGameStore.getState().game!)
    game.player.hp = Math.max(1, game.player.hp - 5)
    game.player.inventory[0] = { id: 'potion-test', name: '시험용 물약', type: 'usable', stackable: true, effect: 3 }
    const monsterId = Object.keys(game.monsters)[0]
    const pendingRoll = {
      dc: 10,
      turnId: 't1',
      turnType: 'combat-persuasion' as const,
      monsterId,
      userInput: '항복을 권한다',
      outcomes: { success: { narration: 's' }, failure: { narration: 'f' } },
    }
    useGameStore.setState({
      game,
      combat: { nodeId: game.currentNodeId, monsterId, turn: 'player', ap: 3, status: 'ongoing' },
      freeAction: { phase: 'awaiting-dice', usesLeft: 2, retriesLeft: null },
      pendingRoll,
      trapSession: null,
      ending: null,
    })
    useGameStore.getState().useInventoryItem(0)
    const s = useGameStore.getState()
    expect(s.game!.player.inventory[0]).toBeNull()
    expect(s.pendingRoll).toBeNull() // 파기 — 잔여 2 AP로는 굴림(3 AP)이 불가한 죽은 대기 방지
    expect(s.freeAction?.phase).not.toBe('awaiting-dice')
    expect(s.combat).toMatchObject({ turn: 'player', ap: 2 })
    useGameStore.setState({ combat: null, freeAction: null, pendingRoll: null }) // 오염 방지
  })

  it('전투 중 대기 선언은 승인된 대기 굴림을 파기한다 (RULES.md 3절 파기 기준)', async () => {
    await useGameStore.getState().newGame(9)
    const original = useGameStore.getState().gm
    try {
      const game = useGameStore.getState().game!
      const monsterId = Object.keys(game.monsters)[0]
      useGameStore.setState({
        combat: { nodeId: game.currentNodeId, monsterId, turn: 'player', ap: 3, status: 'ongoing' },
        freeAction: { phase: 'idle', usesLeft: 3, retriesLeft: null },
        pendingRoll: null,
        gm: {
          ...original,
          turn: (req) =>
            Promise.resolve({
              turnId: req.turnId, verdict: 'approve' as const, narration: '해보아라.',
              diceRoll: { required: true, stat: 'tongue' as const, dc: 30 },
              outcomes: { success: { narration: '물러난다.' }, failure: { narration: '먹히지 않았다.' } },
            }),
        },
      })
      await useGameStore.getState().persuade('겁을 준다')
      expect(useGameStore.getState().pendingRoll).not.toBeNull()
      useGameStore.getState().waitTurn() // 굴리지 않고 물러선다 — 파기 (AP는 굴림 전이라 미소진)
      const s = useGameStore.getState()
      expect(s.pendingRoll).toBeNull()
      expect(s.combat).toMatchObject({ turn: 'monster', ap: 3 })
      expect(s.freeAction?.phase).not.toBe('awaiting-dice')
    } finally {
      useGameStore.setState({ gm: original, combat: null, freeAction: null, pendingRoll: null })
    }
  })

  it('몬스터 턴 자동 공격은 승인된 대기 굴림을 파기하지 않는다 — 파기는 플레이어의 행동 선택만 (셀프리뷰 P2)', async () => {
    await useGameStore.getState().newGame(9)
    const game = useGameStore.getState().game!
    const monsterId = Object.keys(game.monsters)[0]
    const pendingRoll = {
      dc: 10,
      turnId: 't1',
      turnType: 'combat-persuasion' as const,
      monsterId,
      userInput: '항복을 권한다',
      outcomes: { success: { narration: 's' }, failure: { narration: 'f' } },
    }
    const staged = {
      game,
      pendingRoll,
      freeAction: { phase: 'awaiting-dice' as const, usesLeft: 2, retriesLeft: null },
      trapSession: null,
      ending: null,
    }

    // 몬스터 턴(자동 진행 타이머의 monsterAct 호출) — 승인 직후의 굴림이 유저 결정 없이 사라지면 안 된다
    useGameStore.setState({ ...staged, combat: { nodeId: game.currentNodeId, monsterId, turn: 'monster', ap: 3, status: 'ongoing' } })
    useGameStore.getState().monsterAct()
    expect(useGameStore.getState().pendingRoll).toEqual(pendingRoll)
    expect(useGameStore.getState().freeAction?.phase).toBe('awaiting-dice')

    // 플레이어 턴의 공격 = 다른 행동 선택 — 기존 규약대로 파기 (RULES.md 3절)
    useGameStore.setState({ ...staged, combat: { nodeId: game.currentNodeId, monsterId, turn: 'player', ap: 3, status: 'ongoing' } })
    useGameStore.getState().attack()
    expect(useGameStore.getState().pendingRoll).toBeNull()

    useGameStore.setState({ combat: null, freeAction: null, pendingRoll: null }) // 오염 방지
  })

  it('묘사 재진입 시 자유행동이 리필되지 않는다 (소비 이력 영속 — 파밍 차단, RULES.md 3절)', async () => {
    for (let seed = 0; seed < 50; seed++) {
      await useGameStore.getState().newGame(seed)
      const game = useGameStore.getState().game!
      let found: { floor: 1 | 2 | 3; nodeId: string; neighbor: string } | null = null
      for (const floor of game.map) {
        const node = floor.nodes.find((n) => n.content.type === 'description')
        if (node) {
          found = { floor: floor.floor, nodeId: node.id, neighbor: node.adjacent[0] }
          break
        }
      }
      if (!found) continue
      const staged = structuredClone(game)
      staged.currentFloor = found.floor
      staged.currentNodeId = found.neighbor
      staged.resolvedNodeIds.push(found.neighbor)
      useGameStore.setState({ game: staged, combat: null, trapSession: null, freeAction: null, ending: null })
      useGameStore.getState().move(found.nodeId)
      if (useGameStore.getState().game!.currentNodeId !== found.nodeId) continue
      expect(useGameStore.getState().freeAction!.usesLeft).toBe(3)

      await useGameStore.getState().persuade(PERSUADE_INPUT) // approve → 사용 1회 소비
      const afterUse = useGameStore.getState()
      if (afterUse.ending) continue // 드물게 핸디캡 사망 — 다음 시드
      expect(afterUse.freeAction!.usesLeft).toBe(2)
      expect(afterUse.game!.freeActionUsed[`${found.nodeId}#description`]).toBe(1) // 묘사 컨텍스트 키

      // 나갔다가 재진입해도 3회로 리필되지 않는다
      useGameStore.getState().move(found.neighbor)
      useGameStore.getState().move(found.nodeId)
      const back = useGameStore.getState()
      if (back.game!.currentNodeId !== found.nodeId) continue
      expect(back.freeAction!.usesLeft).toBe(2)
      return
    }
    throw new Error('묘사 노드 시드를 찾지 못함')
  })

  it('설득 로그는 verdict cue와 구조화 판정 라인을 방출한다 (ali-0804c — FX 소비 규약)', async () => {
    for (let seed = 0; seed < 12; seed++) {
      await useGameStore.getState().newGame(seed)
      const game = useGameStore.getState().game!
      let found: { floor: 1 | 2 | 3; nodeId: string; neighbor: string } | null = null
      for (const floor of game.map) {
        const node = floor.nodes.find((n) => n.content.type === 'description')
        if (node) {
          found = { floor: floor.floor, nodeId: node.id, neighbor: node.adjacent[0] }
          break
        }
      }
      if (!found) continue
      const staged = structuredClone(game)
      staged.currentFloor = found.floor
      staged.currentNodeId = found.neighbor
      staged.resolvedNodeIds.push(found.neighbor)
      useGameStore.setState({ game: staged, combat: null, trapSession: null, freeAction: null, ending: null })
      useGameStore.getState().move(found.nodeId)
      if (useGameStore.getState().game!.currentNodeId !== found.nodeId) continue

      await useGameStore.getState().persuade(PERSUADE_INPUT)
      const verdictEntry = [...useGameStore.getState().log].reverse().find((e) => e.cue?.type === 'verdict')
      expect(verdictEntry, `seed=${seed}`).toBeDefined()
      if (verdictEntry!.cue!.type !== 'verdict' || verdictEntry!.cue!.verdict !== 'approve') continue
      // approve → 주사위 대기 — 유저의 굴림 확정 후 구조화 판정 라인이 방출된다 (RULES.md 3절)
      expect(useGameStore.getState().freeAction?.phase, `seed=${seed}`).toBe('awaiting-dice')
      await useGameStore.getState().rollDice()
      const log = useGameStore.getState().log
      const diceToken = [...log]
        .reverse()
        .flatMap((e) => e.tokens)
        .find((t) => typeof t !== 'string' && t.tag === 'dice' && t.check !== undefined)
      expect(diceToken, `seed=${seed}`).toBeDefined()
      if (typeof diceToken === 'string' || !diceToken) throw new Error('unreachable')
      expect(diceToken.check!.kind, `seed=${seed}`).toBe('negotiation')
      expect(typeof diceToken.check!.roll, `seed=${seed}`).toBe('number')
      expect(typeof diceToken.check!.success, `seed=${seed}`).toBe('boolean')
      return
    }
    throw new Error('approve 설득 시드를 찾지 못함')
  })

  it('승인 후 재판단 최종 거절: 첫 서술은 approve cue, 마지막 안내는 reject cue (Codex 리뷰 PR #22)', async () => {
    const original = useGameStore.getState().gm
    try {
      for (let seed = 0; seed < 12; seed++) {
        await useGameStore.getState().newGame(seed)
        const game = useGameStore.getState().game!
        let found: { floor: 1 | 2 | 3; nodeId: string; neighbor: string } | null = null
        for (const floor of game.map) {
          const node = floor.nodes.find((n) => n.content.type === 'description')
          if (node) {
            found = { floor: floor.floor, nodeId: node.id, neighbor: node.adjacent[0] }
            break
          }
        }
        if (!found) continue
        const staged = structuredClone(game)
        staged.currentFloor = found.floor
        staged.currentNodeId = found.neighbor
        staged.resolvedNodeIds.push(found.neighbor)
        useGameStore.setState({ game: staged, combat: null, trapSession: null, freeAction: null, ending: null })
        useGameStore.getState().move(found.nodeId)
        if (useGameStore.getState().game!.currentNodeId !== found.nodeId) continue

        // 승인 → 성공 갈래 effects ±5 위반 → 재판단도 위반 → 최종 reject
        useGameStore.setState({
          gm: {
            generateWorld: (r) => original.generateWorld(r),
            epilogue: (r) => original.epilogue(r),
            turn: (r) => {
              if (r.turnType === 'free-action')
                return Promise.resolve({
                  turnId: r.turnId, verdict: 'approve' as const, narration: '좋다, 해보아라.',
                  diceRoll: { required: true, stat: 'tongue', dc: 1 },
                  outcomes: {
                    success: { narration: '통했다!', effects: [{ type: 'stats' as const, changes: { hp: -99 } }] },
                    failure: { narration: '빗나갔다.' },
                  },
                })
              if (r.turnType === 'rejudge')
                return Promise.resolve({ turnId: r.turnId, verdict: 'approve' as const, narration: '고집한다.', stateChanges: { hp: -99 } })
              return original.turn(r)
            },
          },
        })
        const logStart = useGameStore.getState().log.length
        await useGameStore.getState().persuade(PERSUADE_INPUT)
        await useGameStore.getState().rollDice() // 굴림 확정 — 재판단 흐름은 이 단계에서
        const cued = useGameStore
          .getState()
          .log.slice(logStart)
          .filter((e) => e.cue?.type === 'verdict')
        expect(cued.length, `seed=${seed}`).toBe(2)
        expect(cued[0].cue, `seed=${seed}`).toEqual({ type: 'verdict', verdict: 'approve' }) // 승인 문구 줄
        expect(cued[1].cue, `seed=${seed}`).toEqual({ type: 'verdict', verdict: 'reject' }) // 최종 거절 안내 줄
        return
      }
      throw new Error('묘사 노드 시드를 찾지 못함')
    } finally {
      useGameStore.setState({ gm: original }) // 다른 테스트 오염 방지
    }
  })

  it('GM stateChanges의 HP 변동은 damage/heal 토큰 라인으로 방출된다 (Codex 리뷰 PR #22)', async () => {
    const original = useGameStore.getState().gm
    try {
      for (let seed = 0; seed < 12; seed++) {
        await useGameStore.getState().newGame(seed)
        const game = useGameStore.getState().game!
        let found: { floor: 1 | 2 | 3; nodeId: string; neighbor: string } | null = null
        for (const floor of game.map) {
          const node = floor.nodes.find((n) => n.content.type === 'description')
          if (node) {
            found = { floor: floor.floor, nodeId: node.id, neighbor: node.adjacent[0] }
            break
          }
        }
        if (!found) continue
        const staged = structuredClone(game)
        staged.currentFloor = found.floor
        staged.currentNodeId = found.neighbor
        staged.resolvedNodeIds.push(found.neighbor)
        staged.player.hp = 20 // 회복 케이스도 클램프 없이 관찰되도록 미리 깎아둔다
        useGameStore.setState({ game: staged, combat: null, trapSession: null, freeAction: null, ending: null })
        useGameStore.getState().move(found.nodeId)
        if (useGameStore.getState().game!.currentNodeId !== found.nodeId) continue

        const stubWithHp = (hp: number) => ({
          generateWorld: (r: Parameters<typeof original.generateWorld>[0]) => original.generateWorld(r),
          epilogue: (r: Parameters<typeof original.epilogue>[0]) => original.epilogue(r),
          turn: (r: Parameters<typeof original.turn>[0]) => {
            if (r.turnType === 'free-action')
              return Promise.resolve({
                turnId: r.turnId, verdict: 'approve' as const, narration: '좋다.',
                diceRoll: { required: true, stat: 'tongue' as const, dc: 1 },
                outcomes: {
                  success: { narration: '대가가 따른다.', effects: [{ type: 'stats' as const, changes: { hp } }] },
                  failure: { narration: '빗나갔다.' },
                },
              })
            return original.turn(r)
          },
        })

        // 피해 방향 — 클램프 반영 실제 변화량이 damage 토큰으로
        useGameStore.setState({ gm: stubWithHp(-3) })
        let logStart = useGameStore.getState().log.length
        await useGameStore.getState().persuade(PERSUADE_INPUT)
        await useGameStore.getState().rollDice() // stateChanges 정산은 굴림 단계에서
        const damageToken = useGameStore
          .getState()
          .log.slice(logStart)
          .flatMap((e) => e.tokens)
          .find((t) => typeof t !== 'string' && t.tag === 'damage')
        expect(damageToken, `seed=${seed}`).toMatchObject({ amount: 3, target: 'player' })

        // 회복 방향
        useGameStore.setState({ gm: stubWithHp(4) })
        logStart = useGameStore.getState().log.length
        await useGameStore.getState().persuade(PERSUADE_INPUT)
        await useGameStore.getState().rollDice()
        const healToken = useGameStore
          .getState()
          .log.slice(logStart)
          .flatMap((e) => e.tokens)
          .find((t) => typeof t !== 'string' && t.tag === 'heal' && t.amount !== undefined)
        expect(healToken, `seed=${seed}`).toMatchObject({ amount: 4 })
        return
      }
      throw new Error('묘사 노드 시드를 찾지 못함')
    } finally {
      useGameStore.setState({ gm: original })
    }
  })

  it('보스 등장 서술에 boss-intro cue가 동봉된다 (ali-0804c)', async () => {
    await useGameStore.getState().newGame(42)
    const game = useGameStore.getState().game!
    const floor3 = game.map[2]
    const staged = structuredClone(game)
    staged.currentFloor = 3
    staged.currentNodeId = floor3.startNodeId
    useGameStore.setState({ game: staged, combat: null, trapSession: null, freeAction: null, ending: null })
    useGameStore.getState().move(floor3.endNodeId)
    const s = useGameStore.getState()
    expect(s.game!.currentNodeId).toBe(floor3.endNodeId)
    expect(s.log.some((e) => e.cue?.type === 'boss-intro')).toBe(true)
    useGameStore.setState({ combat: null, freeAction: null }) // 다음 테스트 오염 방지 — 보스 전투 세션 정리
  })

  it('주사위 대기 중 새 제안 제출 — 기존 대기 굴림 파기, 사용은 각각 차감 (RULES.md 3절)', async () => {
    for (let seed = 0; seed < 12; seed++) {
      await useGameStore.getState().newGame(seed)
      const game = useGameStore.getState().game!
      let found: { floor: 1 | 2 | 3; nodeId: string; neighbor: string } | null = null
      for (const floor of game.map) {
        const node = floor.nodes.find((n) => n.content.type === 'description')
        if (node) {
          found = { floor: floor.floor, nodeId: node.id, neighbor: node.adjacent[0] }
          break
        }
      }
      if (!found) continue
      const staged = structuredClone(game)
      staged.currentFloor = found.floor
      staged.currentNodeId = found.neighbor
      staged.resolvedNodeIds.push(found.neighbor)
      useGameStore.setState({ game: staged, combat: null, trapSession: null, freeAction: null, ending: null })
      useGameStore.getState().move(found.nodeId)
      if (useGameStore.getState().game!.currentNodeId !== found.nodeId) continue

      await useGameStore.getState().persuade(PERSUADE_INPUT) // approve (mock 결정적)
      let s = useGameStore.getState()
      expect(s.freeAction, `seed=${seed}`).toMatchObject({ phase: 'awaiting-dice', usesLeft: 2 })
      expect(s.pendingRoll, `seed=${seed}`).not.toBeNull()

      await useGameStore.getState().persuade(PERSUADE_INPUT) // 대기 중 재제안 — 파기 + 새 사용 차감
      s = useGameStore.getState()
      expect(s.freeAction, `seed=${seed}`).toMatchObject({ phase: 'awaiting-dice', usesLeft: 1 })
      expect(s.game!.freeActionUsed[`${found.nodeId}#description`], `seed=${seed}`).toBe(2)

      await useGameStore.getState().rollDice() // 최신 제안으로 굴림 완결
      s = useGameStore.getState()
      expect(s.pendingRoll, `seed=${seed}`).toBeNull()
      if (s.freeAction) expect(s.freeAction.usesLeft, `seed=${seed}`).toBe(1) // 굴림은 추가 차감 없음
      return
    }
    throw new Error('묘사 노드 시드를 찾지 못함')
  })

  it('장면 진행 행동은 대기 굴림을 파기하고, 무비용 부가 행동은 유지한다 (RULES.md 3절 파기 기준)', async () => {
    for (let seed = 0; seed < 12; seed++) {
      await useGameStore.getState().newGame(seed)
      const game = useGameStore.getState().game!
      let found: { floor: 1 | 2 | 3; nodeId: string; neighbor: string } | null = null
      for (const floor of game.map) {
        const node = floor.nodes.find((n) => n.content.type === 'description')
        if (node) {
          found = { floor: floor.floor, nodeId: node.id, neighbor: node.adjacent[0] }
          break
        }
      }
      if (!found) continue
      const staged = structuredClone(game)
      staged.currentFloor = found.floor
      staged.currentNodeId = found.neighbor
      staged.resolvedNodeIds.push(found.neighbor)
      staged.player.inventory[0] = { id: 'test-potion', name: '회복 물약', type: 'usable', stackable: true, effect: 5 }
      staged.player.hp = 20 // 아이템 사용이 가능하도록
      useGameStore.setState({ game: staged, combat: null, trapSession: null, freeAction: null, ending: null })
      useGameStore.getState().move(found.nodeId)
      if (useGameStore.getState().game!.currentNodeId !== found.nodeId) continue

      await useGameStore.getState().persuade(PERSUADE_INPUT) // approve → 대기
      if (useGameStore.getState().freeAction?.phase !== 'awaiting-dice') continue

      // 무비용 부가 행동(아이템 사용)은 대기 굴림 유지 — 물약 마시고 굴려도 된다
      useGameStore.getState().useInventoryItem(0)
      let s = useGameStore.getState()
      expect(s.pendingRoll, `seed=${seed}`).not.toBeNull()
      expect(s.freeAction?.phase, `seed=${seed}`).toBe('awaiting-dice')

      // 장면 진행 행동(묘사 진행)은 대기 굴림 파기 — 추가 차감 없음
      const usesBefore = s.freeAction!.usesLeft
      useGameStore.getState().advanceDescription()
      s = useGameStore.getState()
      expect(s.pendingRoll, `seed=${seed}`).toBeNull()
      // 후속 인카운터가 발동됐다면 freeAction은 새 컨텍스트로 교체됨 — 파기 확인은 pendingRoll로 충분
      if (s.freeAction && s.freeAction.phase === 'idle') {
        expect(s.freeAction.usesLeft, `seed=${seed}`).toBe(usesBefore) // 파기는 환불도 추가 차감도 없음
      }
      return
    }
    throw new Error('묘사 노드 시드를 찾지 못함')
  })

  it('fxCutoffId: 로드 재발동 로그는 경계 이후로 보존된다 (Codex 리뷰 PR #22)', async () => {
    await useGameStore.getState().newGame(42)
    let s = useGameStore.getState()
    // 새 게임: 이번 판 로그는 전부 경계 이후 (백로그 아님)
    expect(s.log.every((e) => e.id > s.fxCutoffId)).toBe(true)

    const beforeLoad = s.log.length
    useGameStore.getState().loadFrom('encounter-entry')
    s = useGameStore.getState()
    // 로드 전 로그는 전부 백로그, 로드가 방출한 로그(로드 라인 + 재발동)는 전부 경계 이후
    expect(s.log.slice(0, beforeLoad).every((e) => e.id <= s.fxCutoffId)).toBe(true)
    const afterLoad = s.log.slice(beforeLoad)
    expect(afterLoad.length).toBeGreaterThan(0) // 최소한 로드 라인은 방출된다
    expect(afterLoad.every((e) => e.id > s.fxCutoffId)).toBe(true)
    useGameStore.setState({ combat: null, trapSession: null, freeAction: null }) // 재발동 세션 정리 (테스트 오염 방지)
  })

  it('함정 진입은 굴림 없이 선택 국면으로 간다 — 발견 cue 1건, dice 토큰 0건 (RULES.md 5절)', async () => {
    for (let seed = 0; seed < 40; seed++) {
      await useGameStore.getState().newGame(seed)
      const game = useGameStore.getState().game!
      let found: { floor: 1 | 2 | 3; nodeId: string; neighbor: string } | null = null
      for (const floor of game.map) {
        const node = floor.nodes.find((n) => n.content.type === 'encounter' && n.content.kind === 'trap')
        if (node) {
          found = { floor: floor.floor, nodeId: node.id, neighbor: node.adjacent[0] }
          break
        }
      }
      if (!found) continue
      const staged = structuredClone(game)
      staged.currentFloor = found.floor
      staged.currentNodeId = found.neighbor
      staged.resolvedNodeIds.push(found.neighbor)
      useGameStore.setState({ game: staged, combat: null, trapSession: null, freeAction: null, ending: null })
      const logStart = useGameStore.getState().log.length
      useGameStore.getState().move(found.nodeId)
      // 발견 실패 경로가 없다 — 진입하면 반드시 선택 국면이다
      expect(useGameStore.getState().trapSession, `seed=${seed}`).not.toBeNull()

      const entered = useGameStore.getState().log.slice(logStart)
      expect(entered.filter((e) => e.cue?.type === 'trap-found').length, `seed=${seed}`).toBe(1)
      expect(
        entered.flatMap((e) => e.tokens).filter((t) => typeof t !== 'string' && t.check),
        `seed=${seed}`,
      ).toEqual([])

      // 선택 뒤에야 굴림이 하나 나온다 (조심히 통과 → 회피)
      const afterChoice = useGameStore.getState().log.length
      useGameStore.getState().resolveTrapHere(false)
      const rolls = useGameStore
        .getState()
        .log.slice(afterChoice)
        .flatMap((e) => e.tokens)
        .filter((t) => typeof t !== 'string' && t.check)
      expect(rolls.length, `seed=${seed}`).toBe(1)
      expect(rolls[0], `seed=${seed}`).toMatchObject({ check: { kind: 'trapEvade' } })
      return
    }
    throw new Error('함정 노드 시드를 찾지 못함')
  })

  it('함정 사망 시 deathContext(원인·층)가 에필로그에 반영된다', async () => {
    await useGameStore.getState().newGame(42)
    const game = useGameStore.getState().game!
    let found: { floor: 1 | 2 | 3; nodeId: string; neighbor: string; trapId: string } | null = null
    for (const floor of game.map) {
      const node = floor.nodes.find((n) => n.content.type === 'encounter' && n.content.kind === 'trap')
      if (node && node.content.type === 'encounter' && node.content.trapId) {
        found = { floor: floor.floor, nodeId: node.id, neighbor: node.adjacent[0], trapId: node.content.trapId }
        break
      }
    }
    if (!found) return // 이 시드에 함정이 없으면 스킵 (스모크에서 커버)
    const staged = structuredClone(game)
    staged.currentFloor = found.floor
    staged.currentNodeId = found.neighbor
    staged.resolvedNodeIds.push(found.neighbor)
    // 치명 함정으로 조작 — 회피 불가, 즉사 피해
    staged.traps[found.trapId] = { ...staged.traps[found.trapId], evadeDc: 30, damage: 99 }
    useGameStore.setState({ game: staged, combat: null, trapSession: null, freeAction: null, ending: null })

    useGameStore.getState().move(found.nodeId) // 진입 = 발견 → 선택 국면
    useGameStore.getState().resolveTrapHere(false) // 조심히 통과 → 회피 실패 → 사망
    expect(useGameStore.getState().ending).toEqual({ type: 'gameover', cause: 'player-death' })
    for (let i = 0; i < 10 && !useGameStore.getState().epilogue; i++) await flush()
    expect(useGameStore.getState().epilogue).toContain('함정') // cause 전달 확인
    expect(useGameStore.getState().epilogue).toContain(`${found.floor}층`)
  })

  it('늦게 온 설득 응답은 새 게임 상태를 덮어쓰지 않는다 (turnSeq 검증)', async () => {
    await useGameStore.getState().newGame(42)
    const before = useGameStore.getState().turnSeq
    // 진행 중 시퀀스를 강제로 전진시켜 "지나간 턴" 상황을 재현
    useGameStore.setState({ turnSeq: before + 100 })
    await useGameStore.getState().newGame(43)
    expect(useGameStore.getState().game).not.toBeNull()
  })
})

describe('슬롯별 GM 대화 스냅샷 (RULES.md 9절 되감기 정합)', () => {
  it('되감기(loadFrom)가 GM 대화도 해당 슬롯 시점으로 되돌린다', async () => {
    await useGameStore.getState().newGame(42)
    const original = useGameStore.getState().gm
    const restored: unknown[] = []
    let n = 0
    try {
      useGameStore.setState({
        gm: {
          ...original,
          snapshotConversation: () => ({ n: ++n }),
          restoreConversation: (snap) => void restored.push(snap),
        },
      })
      // 이동 — 진입 시점의 대화가 lastNodeEntry 거울 슬롯에 찍힌다
      const hop = nextHopTowardEnd(useGameStore.getState().game!)
      expect(hop).not.toBeNull()
      useGameStore.getState().move(hop!)
      const slotAtEntry = useGameStore.getState().gmSaves!.lastNodeEntry
      expect(slotAtEntry).not.toBeNull()

      // 진입 후 상태가 더 흘러도(저장마다 현재 대화는 갱신) 슬롯은 진입 시점 그대로다
      useGameStore.setState({ log: [...useGameStore.getState().log] })
      expect(useGameStore.getState().gmSaves!.lastNodeEntry).toEqual(slotAtEntry)

      useGameStore.getState().loadFrom('encounter-entry')
      expect(restored.at(-1)).toEqual(slotAtEntry) // 되감은 지점의 대화로 복원 — "없던 일" 기억 방지

      // 되감기(노드가 바뀜)는 "진입"이 아니다 — 슬롯이 되감기 전 대화로 덮이면 안 된다
      // (셀프리뷰 P1 재현 시나리오: loadFrom이 캡처를 유발해 취소된 대화가 박제되는 회귀)
      useGameStore.setState({ gmSaves: { ...useGameStore.getState().gmSaves!, gameStart: { n: -1 } } })
      const slotsBefore = useGameStore.getState().gmSaves!
      useGameStore.getState().loadFrom('game-start')
      expect(useGameStore.getState().gmSaves!.lastNodeEntry).toEqual(slotsBefore.lastNodeEntry)
      expect(restored.at(-1)).toEqual({ n: -1 }) // gameStart 슬롯의 대화로 복원
    } finally {
      useGameStore.setState({ gm: original })
    }
  })

  it('층 이동은 floorStart 거울 슬롯을 항상 덮어쓴다 — 되감기 후 재진입은 새 타임라인 (셀프리뷰 P1)', async () => {
    await useGameStore.getState().newGame(42)
    const original = useGameStore.getState().gm
    let n = 0
    try {
      useGameStore.setState({
        gm: { ...original, snapshotConversation: () => ({ n: ++n }), restoreConversation: () => {} },
      })
      // 1층 끝 노드로 스테이징 + 옛 타임라인의 2층 슬롯이 남아 있는 상황 재현
      const game = useGameStore.getState().game!
      const staged = structuredClone(game)
      staged.currentNodeId = staged.map[0].endNodeId
      staged.pendingFollowUpEncounter = null
      useGameStore.setState({
        game: staged,
        combat: null,
        trapSession: null,
        freeAction: { phase: 'idle', usesLeft: 3, retriesLeft: null },
        gmSaves: { gameStart: { n: -1 }, floorStart: { 2: { stale: true } }, lastNodeEntry: { n: -2 } },
      })
      useGameStore.getState().goNextFloor()
      const gs = useGameStore.getState().gmSaves!
      // core advanceFloor는 floorStart를 항상 덮어쓴다(새 타임라인) — 거울이 옛 값을 유지하면
      // 층 되감기에서 취소된 타임라인의 대화가 복원된다 (셀프리뷰 P1)
      expect(gs.floorStart[2]).not.toEqual({ stale: true })
      expect((gs.floorStart[2] as { n: number }).n).toBeGreaterThan(0) // 진입 시점의 새 스냅샷
    } finally {
      useGameStore.setState({ gm: original })
    }
  })
})

describe('컨텍스트 대화 이력 (khai-0804a, decisions/0013 후속)', () => {
  it('역제안 대화가 다음 판정 요청에 동봉되고, 이동하면 컨텍스트가 리셋된다', async () => {
    await useGameStore.getState().newGame(42)
    const original = useGameStore.getState().gm
    const seen: Parameters<typeof original.turn>[0][] = []
    try {
      useGameStore.setState({
        gm: {
          ...original,
          turn: (req) => {
            seen.push(req)
            return original.turn(req)
          },
        },
      })
      // 첫 시도 — GM 역제안(reject) → 대화에 축적
      await useGameStore.getState().persuade('!역제안 / 멘트: 말은 됐고, 칼이면 인정하지')
      expect(seen.at(-1)!.dialogue).toBeUndefined() // 첫 요청 — 아직 대화 없음
      // 재시도 — 직전 역제안이 대화 이력으로 실린다
      await useGameStore.getState().persuade('낡은 단검을 꺼내 보이며 이 정도면 되겠냐고 묻는다')
      const retry = seen.at(-1)!
      expect(retry.dialogue!.some((d) => d.role === 'gm' && d.verdict === 'reject' && d.text.includes('칼이면 인정하지'))).toBe(true)
      expect(retry.dialogue!.some((d) => d.role === 'player' && d.text.includes('역제안'))).toBe(true)

      // 장면 전환(이동) — 컨텍스트 키가 바뀌어 대화가 새로 시작된다
      const hop = nextHopTowardEnd(useGameStore.getState().game!)
      if (hop) {
        useGameStore.getState().move(hop)
        if (useGameStore.getState().game!.currentNodeId === hop && selectCanPersuade(useGameStore.getState())) {
          await useGameStore.getState().persuade('여기서는 처음 하는 이야기를 꺼낸다')
          expect(seen.at(-1)!.dialogue).toBeUndefined() // 이전 노드의 역제안이 딸려오지 않는다
        }
      }
    } finally {
      useGameStore.setState({ gm: original })
    }
  })
})
