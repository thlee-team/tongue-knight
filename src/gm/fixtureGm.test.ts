// fixtureGm 게이트 — 캡처 콘텐츠 오버레이가 mock의 판정 규칙·계약을 깨지 않는지.
// 검증 축: ① 입력 독립 콘텐츠(세계 생성물·에필로그·DC)만 오버레이 ② 턴 서술은 mock 유지
// (캡처 문장엔 캡처 당시 입력이 박혀 있다 — decisions/0013) ③ 빈 팩 = mock과 동일
// ④ 판정 규칙(승인/거절·보스 DC 하한) 보존 ⑤ 지시 입력 정산 보존 ⑥ 결정성

import { describe, expect, it } from 'vitest'
import { createFixtureGm } from './fixtureGm'
import { buildGenerateWorldRequest, createMockGm, MOCK_APPROVE_MIN_LENGTH, MOCK_BOSS_DC } from './mockGm'
import { MOCK_CONTENT } from './fixtures/mockContent'
import { sanitizeResponse, type MockContentPack } from './fixtureContent'
import { PROLOGUE } from './prologue'
import { derivePersuasionTurn, rollPersuasionDice, runEpilogue, startNewGame, submitPersuasion } from './session'
import { createFreeActionStateFor } from '@/core/freeAction'
import { moveToNode } from '@/core/exploration'
import { initializeGame } from '@/core/initializeGame'
import { isValidDc } from '@/core/dice'
import { createSeededRng } from '@/core/rng'
import type { GameState } from '@/core/types'

function newGame(seed = 42): GameState {
  return initializeGame({ rng: createSeededRng(seed), log: () => {} })
}

function baseContext() {
  const state = newGame()
  return {
    turnId: 'turn-1',
    player: { stats: state.player.stats, hp: state.player.hp, inventory: state.player.inventory },
    node: { id: 'f1-n1', floor: 1, kind: 'combat' as const },
    monster: { id: 'm1', stats: state.player.stats, persona: null },
    discoveredNodeIds: state.discoveredNodeIds,
    resolvedNodeIds: state.resolvedNodeIds,
    history: [] as string[],
  }
}

const persona = (name: string) => ({
  name,
  role: '역할',
  personality: '성격',
  want: '욕구',
  weakness: '약점',
  habit: '버릇',
  flaw: '결함',
})

const PACK: MockContentPack = {
  meta: { model: 'test-model', capturedAt: '2026-08-05', scenario: '시나리오' },
  personas: [persona('캡처 페르소나 A'), persona('캡처 페르소나 B')],
  bossPersona: persona('캡처 보스'),
  encounterIntros: {
    combat: ['캡처 전투 인트로'],
    trap: ['캡처 함정 인트로'],
  },
  encounterFallbacks: {
    combat: [{ verdict: 'approve', narration: '캡처 전투 폴백', diceRoll: { required: true, stat: 'tongue', dc: 13 } }],
  },
  bossIntro: '캡처 보스 인트로',
  bossFallback: { verdict: 'approve', narration: '캡처 보스 폴백', diceRoll: { required: true, stat: 'tongue', dc: 19 } },
  descriptionChains: [['캡처 묘사 1'], ['캡처 묘사 1', '캡처 묘사 2'], ['캡처 묘사 1', '캡처 묘사 2', '캡처 묘사 3']],
  clueTexts: ['캡처 단서 하나', '캡처 단서 둘'],
  prologues: [{ title: '캡처 프롤로그', paragraphs: ['첫 문단'], objective: '캡처 목표' }],
  judgeTurns: [
    { turnType: 'free-action', solo: false, verdict: 'approve', narration: '캡처 승인 서술', dc: 14, userInput: 'a' },
    { turnType: 'free-action', solo: false, verdict: 'reject', narration: '캡처 거절 서술', userInput: 'b' },
  ],
  epilogues: [
    { endingType: 'clear', cause: 'boss-persuaded', epilogue: '캡처 클리어 에필로그' },
    { endingType: 'gameover', cause: 'player-death', epilogue: '캡처 사망 에필로그' },
  ],
}

const EMPTY_PACK: MockContentPack = {
  meta: { model: 'test-model', capturedAt: '2026-08-05', scenario: '시나리오' },
  personas: [],
  bossPersona: null,
  encounterIntros: {},
  encounterFallbacks: {},
  bossIntro: null,
  bossFallback: null,
  descriptionChains: [],
  clueTexts: [],
  prologues: [],
  judgeTurns: [],
  epilogues: [],
}

// 캡처 폴백 정제 게이트 (Codex 리뷰 P1 PR #44) — 실캡처 narration에 effect JSON이
// 박혀 들어온 사례를 잠근다. 정제 없이 재생하면 원시 JSON이 화면 서술로 노출되고
// 함정 폴백의 피해 정산이 사라진다
describe('sanitizeResponse — 캡처 폴백 정제', () => {
  it('narration에 박힌 effect JSON을 걷어내고 정산형은 갈래 effects로 보존한다', () => {
    const safe = sanitizeResponse({
      verdict: 'approve',
      narration: '함정이 있다.',
      diceRoll: { required: true, stat: 'luck', dc: 15 },
      outcomes: {
        success: { narration: '무사히 지나간다.' },
        failure: { narration: '발밑이 꺼진다.\n[[EFFECTS]][{"type":"stats","changes":{"hp":-3}}]' },
      },
    })
    expect(safe.outcomes!.failure.narration).toBe('발밑이 꺼진다.')
    expect(safe.outcomes!.failure.effects).toEqual([{ type: 'stats', changes: { hp: -3 } }])
    expect(safe.outcomes!.success).toEqual({ narration: '무사히 지나간다.' })
  })

  it('id 참조 effects는 여전히 버린다 — 캡처 시드의 맵에만 유효하다', () => {
    const safe = sanitizeResponse({
      verdict: 'approve',
      narration: '상황.',
      outcomes: {
        success: {
          narration: '통한다.',
          effects: [
            { type: 'stats', changes: { hp: -1 } },
            { type: 'stun-monster', monsterId: 'm-f1-2', turns: 1 },
          ],
        },
        failure: { narration: '막힌다.' },
      },
    })
    expect(safe.outcomes!.success.effects).toEqual([{ type: 'stats', changes: { hp: -1 } }])
  })
})

describe('fixtureGm — 시작 생성 오버레이', () => {
  it('시드 10개: 페르소나·인트로·묘사·단서·프롤로그가 캡처 풀에서 채워지고 계약을 지킨다', async () => {
    const gm = createFixtureGm(PACK)
    const poolNames = PACK.personas.map((p) => p.name)
    for (let seed = 0; seed < 10; seed++) {
      const ctx = `seed=${seed}`
      const request = buildGenerateWorldRequest(newGame(seed))
      const response = await gm.generateWorld(request)

      for (const monster of request.monsters) {
        expect(poolNames, `${ctx} ${monster.id}`).toContain(response.personas[monster.id].name)
      }
      expect(response.personas[request.boss.monsterId].name, ctx).toBe('캡처 보스')

      for (const encounter of request.encounters) {
        const detail = response.encounterDetails[encounter.nodeId]
        expect(detail.intro, `${ctx} ${encounter.nodeId}`).toBe(`캡처 ${{ combat: '전투', trap: '함정' }[encounter.kind]} 인트로`)
        // 폴백은 항상 주사위 경로 유지 (RULES.md 10절)
        expect(detail.fallback.verdict, ctx).toBe('approve')
        expect(detail.fallback.diceRoll?.required, ctx).toBe(true)
        expect(isValidDc(detail.fallback.diceRoll!.dc), ctx).toBe(true)
      }

      const bossDetail = response.encounterDetails[request.boss.nodeId]
      expect(bossDetail.intro, ctx).toBe('캡처 보스 인트로')
      expect(bossDetail.fallback.narration, ctx).toBe('캡처 보스 폴백')

      // 묘사 체인 길이 보존 (core 검증 대상)
      for (const description of request.descriptions) {
        expect(response.descriptionDetails[description.nodeId], `${ctx} ${description.nodeId}`).toHaveLength(
          description.chain.length,
        )
      }

      for (const clue of request.clues) {
        expect(PACK.clueTexts, `${ctx} ${clue.id}`).toContain(response.clueTexts[clue.id])
      }
      // 프롤로그는 캡처를 재생하지 않는다 — 고정 텍스트가 단일 출처다 (src/gm/prologue.ts,
      // khai 2026-08-08). 팩에 캡처 프롤로그가 남아 있어도 화면 도입부는 흔들리지 않아야 한다
      expect(response.prologue.title, ctx).toBe(PROLOGUE.title)
    }
  })

  it('길이가 맞는 캡처 체인이 없어도 mock 폴백 문구가 노출되지 않는다 (긴 체인 절단)', async () => {
    // 캡처 판 시드에 따라 특정 길이가 통째로 빌 수 있다 — 실제 발생 사례: 길이 2 공백으로
    // mock 폴백("갱도의 공기가 바뀐다…")이 같은 문장으로 반복 노출 (ali 리포트 2026-08-07 실플레이 2R)
    const gapPack: MockContentPack = {
      ...PACK,
      descriptionChains: [['캡처 묘사 1'], ['체인 A', '체인 B', '체인 C']],
    }
    const captured = new Set(gapPack.descriptionChains.flat())
    const gm = createFixtureGm(gapPack)
    for (let seed = 0; seed < 10; seed++) {
      const ctx = `seed=${seed}`
      const request = buildGenerateWorldRequest(newGame(seed))
      const response = await gm.generateWorld(request)
      for (const description of request.descriptions) {
        const steps = response.descriptionDetails[description.nodeId]
        // 길이 보존은 core 검증 계약 그대로, 문구는 전부 캡처 산출물이어야 한다
        expect(steps, `${ctx} ${description.nodeId}`).toHaveLength(description.chain.length)
        for (const step of steps) expect(captured.has(step), `${ctx} ${description.nodeId}: ${step}`).toBe(true)
      }
    }
  })

  it('짧은 체인뿐이면 스텝 풀에서 채운다 — 같은 문장 연속 반복 없음', async () => {
    const shortPack: MockContentPack = {
      ...PACK,
      descriptionChains: [['외길 묘사 A'], ['외길 묘사 B']],
    }
    const captured = new Set(shortPack.descriptionChains.flat())
    const gm = createFixtureGm(shortPack)
    for (let seed = 0; seed < 10; seed++) {
      const ctx = `seed=${seed}`
      const request = buildGenerateWorldRequest(newGame(seed))
      const response = await gm.generateWorld(request)
      for (const description of request.descriptions) {
        const steps = response.descriptionDetails[description.nodeId]
        expect(steps, `${ctx} ${description.nodeId}`).toHaveLength(description.chain.length)
        for (const [i, step] of steps.entries()) {
          expect(captured.has(step), `${ctx} ${description.nodeId}`).toBe(true)
          if (i > 0) expect(step, `${ctx} ${description.nodeId} 연속 중복`).not.toBe(steps[i - 1])
        }
      }
    }
  })

  it('빈 팩이면 mock GM 응답과 동일 (부분 캡처 안전망)', async () => {
    const request = buildGenerateWorldRequest(newGame(7))
    expect(await createFixtureGm(EMPTY_PACK).generateWorld(request)).toEqual(
      await createMockGm().generateWorld(request),
    )
  })

  it('같은 요청이면 같은 응답 (결정적)', async () => {
    const gm = createFixtureGm(PACK)
    const request = buildGenerateWorldRequest(newGame(7))
    expect(await gm.generateWorld(request)).toEqual(await gm.generateWorld(request))
  })
})

describe('fixtureGm — GM 턴', () => {
  it('구체적 입력은 approve — 서술은 mock(입력 중립), DC만 캡처 샘플', async () => {
    const request = {
      ...baseContext(),
      turnType: 'free-action' as const,
      userInput: '횃불을 흔들며 큰 그림자를 만들어 위협한다',
    }
    const response = await createFixtureGm(PACK).turn(request)
    const mockResponse = await createMockGm().turn(request)
    expect(response.verdict).toBe('approve')
    // 턴 서술은 캡처를 재생하지 않는다 — 캡처 문장엔 캡처 당시 입력이 박혀 있다 (decisions/0014)
    expect(response.narration).toBe(mockResponse.narration)
    expect(response.diceRoll).toMatchObject({ required: true, stat: 'tongue', dc: 14 })
  })

  it('빈약한 입력은 reject — mock 판정 규칙·문구 보존', async () => {
    const short = 'ㅋㅋ'
    expect(short.length).toBeLessThan(MOCK_APPROVE_MIN_LENGTH)
    const request = { ...baseContext(), turnType: 'free-action' as const, userInput: short }
    expect(await createFixtureGm(PACK).turn(request)).toEqual(await createMockGm().turn(request))
  })

  it('보스 노드에서는 캡처 DC가 보스 난이도 밑으로 내려가지 않는다 (RULES.md 9절)', async () => {
    const gm = createFixtureGm(PACK)
    const response = await gm.turn({
      ...baseContext(),
      node: { id: 'f3-boss', floor: 3, kind: 'boss' as const },
      turnType: 'combat-persuasion',
      userInput: '광산 운영이 훌륭하다고 치켜세우며 협상을 청한다',
    })
    expect(response.verdict).toBe('approve')
    expect(response.diceRoll!.dc).toBeGreaterThanOrEqual(MOCK_BOSS_DC)
  })

  it('outcomes 갈래 번들은 mock 그대로 통과한다 — 갈래 서술·정산은 오버레이 대상이 아니다', async () => {
    const request = {
      ...baseContext(),
      turnType: 'free-action' as const,
      userInput: '횃불을 흔들며 큰 그림자를 만들어 위협한다',
    }
    const response = await createFixtureGm(PACK).turn(request)
    const mockResponse = await createMockGm().turn(request)
    expect(response.outcomes).toEqual(mockResponse.outcomes)
    expect(response.outcomes?.success.narration.trim().length).toBeGreaterThan(0)
    expect(response.outcomes?.failure.narration.trim().length).toBeGreaterThan(0)
  })

  it('지시 입력(!승인)은 오버레이 없이 보존된다 — 지시 갈래 정산이 outcomes에 실린다', async () => {
    const request = {
      ...baseContext(),
      turnType: 'free-action' as const,
      userInput: '땅을 파본다 !승인 14 / 실패: hp-4 / 멘트: 흙이 반짝인다',
    }
    const response = await createFixtureGm(PACK).turn(request)
    expect(response.narration).toBe('흙이 반짝인다') // 캡처 서술이 아니라 지시 멘트
    expect(response.diceRoll!.dc).toBe(14) // 캡처 DC(judgeTurns)가 아니라 지시 DC
    // 지시의 실패 갈래 정산은 승인 응답의 outcomes 번들에 그대로 (mock 무상태화 계약)
    expect(response).toEqual(await createMockGm().turn(request))
  })

  it('빈 팩이면 mock 턴 응답과 동일', async () => {
    const request = {
      ...baseContext(),
      turnType: 'free-action' as const,
      userInput: '횃불을 흔들며 큰 그림자를 만들어 위협한다',
    }
    expect(await createFixtureGm(EMPTY_PACK).turn(request)).toEqual(await createMockGm().turn(request))
  })
})

describe('fixtureGm — 에필로그', () => {
  const state = newGame()

  it('type·cause 일치 샘플을 우선하고, 없으면 같은 type으로 폴백', async () => {
    const gm = createFixtureGm(PACK)
    const exact = await gm.epilogue({ ending: { type: 'clear', cause: 'boss-persuaded' }, history: state.playHistory })
    expect(exact.epilogue).toBe('캡처 클리어 에필로그')

    // boss-defeated 샘플은 없다 — 같은 type(clear)에서 폴백
    const sameType = await gm.epilogue({ ending: { type: 'clear', cause: 'boss-defeated' }, history: state.playHistory })
    expect(sameType.epilogue).toBe('캡처 클리어 에필로그')

    const death = await gm.epilogue({
      ending: { type: 'gameover', cause: 'player-death' },
      history: state.playHistory,
      deathContext: { floor: 1, nodeId: 'f1-n1', cause: '함정' },
    })
    expect(death.epilogue).toBe('캡처 사망 에필로그')
  })

  it('빈 팩이면 mock 에필로그와 동일', async () => {
    const request = { ending: { type: 'clear' as const, cause: 'boss-persuaded' }, history: state.playHistory }
    expect(await createFixtureGm(EMPTY_PACK).epilogue(request)).toEqual(await createMockGm().epilogue(request))
  })
})

// ── 실제 캡처 팩으로 오프라인 완주 — 재캡처에도 안정적인 구조 검증만 ─────────
// (문구 기대 금지 — 캡처를 다시 뜨면 텍스트가 바뀐다. 계약·비어있지 않음만 본다)

describe.runIf(MOCK_CONTENT !== null)('fixtureGm — 실제 캡처 팩 오프라인 완주', () => {
  it('시드 5개: 시작 생성 → 자유행동 → 굴림 → 에필로그가 캡처 팩만으로 끝까지 돈다', async () => {
    for (const seed of [1, 42, 777, 2026, 31337]) {
      const ctx = `seed=${seed}`
      const gm = createFixtureGm(MOCK_CONTENT!)
      const rng = createSeededRng(seed)
      const { state: initial, narrative } = await startNewGame(gm, rng)

      // 모든 몬스터에 페르소나가 붙는다 (팩 풀 + 보스)
      expect(Object.values(initial.monsters).every((m) => m.persona !== null), ctx).toBe(true)
      // 인카운터 폴백은 전부 주사위 경로 (RULES.md 10절)
      for (const detail of Object.values(narrative.encounterDetails)) {
        expect(detail.fallback.diceRoll?.required, ctx).toBe(true)
        expect(isValidDc(detail.fallback.diceRoll!.dc), ctx).toBe(true)
      }

      let state = initial
      let processed = 0
      for (let i = 0; i < 4; i++) {
        const fa = createFreeActionStateFor(state)
        if (fa.usesLeft <= 0) break
        const { turnType, monsterId } = derivePersuasionTurn(state, null)
        const submitted = await submitPersuasion({
          gm,
          rng,
          state,
          narrative,
          freeAction: fa,
          turnType,
          monsterId,
          userInput: '근무표를 가리키며 지금은 휴식 시간 아니냐고 따진다',
          turnId: `fixture-t${i}`,
          history: [],
        })
        state = submitted.state
        processed++
        expect(submitted.narrations.every((n) => n.trim().length > 0), ctx).toBe(true)
        if (submitted.verdict !== 'approve' || !submitted.pendingRoll) continue
        // 새 계약: 굴림 대기에는 갈래 번들이 사전 확정돼 있어야 한다 (decisions/0013-outcome-bundle)
        expect(submitted.pendingRoll.outcomes.success.narration.trim().length, ctx).toBeGreaterThan(0)
        expect(submitted.pendingRoll.outcomes.failure.narration.trim().length, ctx).toBeGreaterThan(0)

        const rolled = await rollPersuasionDice({
          gm,
          rng,
          state,
          narrative,
          freeAction: submitted.freeAction,
          pendingRoll: submitted.pendingRoll,
          turnId: `fixture-t${i}`,
          history: [],
        })
        state = rolled.state
        expect(rolled.narrations.every((n) => n.trim().length > 0), ctx).toBe(true)
        expect(rolled.check.total, ctx).toBe(rolled.check.roll + rolled.check.modifier)

        // 한 칸 전진 — 다양한 노드 유형을 밟는다
        const node = state.map[state.currentFloor - 1].nodes.find((n) => n.id === state.currentNodeId)
        for (const next of node?.adjacent ?? []) {
          const moved = moveToNode(state, next)
          if (moved.ok) {
            state = moved.state
            break
          }
        }
      }
      expect(processed, ctx).toBeGreaterThan(0)

      const epilogue = await runEpilogue(gm, state, { type: 'clear', cause: 'boss-persuaded' })
      expect(epilogue.trim().length, ctx).toBeGreaterThan(0)
      const death = await runEpilogue(gm, state, { type: 'gameover', cause: 'player-death' }, { floor: 1, nodeId: 'n', cause: '함정' })
      expect(death.trim().length, ctx).toBeGreaterThan(0)
    }
  })
})
