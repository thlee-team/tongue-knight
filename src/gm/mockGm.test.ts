import { describe, expect, it } from 'vitest'
import {
  MOCK_APPROVE_MIN_LENGTH,
  MOCK_BOSS_DC,
  MOCK_DEFAULT_DC,
  applyPersonas,
  buildGenerateWorldRequest,
  createMockGm,
} from './mockGm'
import { initializeGame } from '@/core/initializeGame'
import { isValidDc } from '@/core/dice'
import { createSeededRng } from '@/core/rng'
import type { GameState } from '@/core/types'

function newGame(seed = 42): GameState {
  return initializeGame({ rng: createSeededRng(seed), log: () => {} })
}

/** 턴 공통 컨텍스트 — turnType별 필수 payload는 호출부에서 채운다 (판별 유니온) */
function baseContext() {
  const state = newGame()
  return {
    turnId: 'turn-1',
    player: { stats: state.player.stats, hp: state.player.hp, inventory: state.player.inventory },
    node: { id: 'f1-n1', floor: 1, kind: 'combat' as const },
    discoveredNodeIds: state.discoveredNodeIds,
    resolvedNodeIds: state.resolvedNodeIds,
    history: [] as string[],
  }
}

describe('mock GM — 시작 생성 (시드 fan-out)', () => {
  it('시드 20개: 요청 뼈대의 모든 항목에 응답이 채워진다', async () => {
    const gm = createMockGm()
    for (let seed = 0; seed < 20; seed++) {
      const ctx = `seed=${seed}`
      const state = newGame(seed)
      const request = buildGenerateWorldRequest(state)
      const response = await gm.generateWorld(request)

      // 페르소나: 일반 몬스터 + 보스 전부 (LORE.md 4절 구조)
      for (const monster of request.monsters) {
        const persona = response.personas[monster.id]
        expect(persona, `${ctx} monster=${monster.id}`).toBeDefined()
        for (const field of ['name', 'role', 'personality', 'want', 'weakness', 'habit', 'flaw'] as const) {
          expect(persona[field].length, `${ctx} ${monster.id}.${field}`).toBeGreaterThan(0)
        }
      }
      expect(response.personas[request.boss.monsterId], ctx).toBeDefined()

      // 인카운터 디테일 + 폴백 (RULES.md 10절 — 인카운터 생성 시 fallback 동반)
      for (const encounter of request.encounters) {
        const detail = response.encounterDetails[encounter.nodeId]
        expect(detail, `${ctx} node=${encounter.nodeId}`).toBeDefined()
        expect(detail.intro.length, ctx).toBeGreaterThan(0)
        expect(detail.fallback.diceRoll, ctx).toBeDefined() // verdict는 주사위 결과로 결정
        expect(isValidDc(detail.fallback.diceRoll!.dc), ctx).toBe(true)
      }

      // 보스 노드 intro·준비 폴백 — 폴백에서도 보스 난이도 유지 (RULES.md 9절)
      const bossDetail = response.encounterDetails[request.boss.nodeId]
      expect(bossDetail, ctx).toBeDefined()
      expect(bossDetail.fallback.diceRoll?.dc, ctx).toBe(MOCK_BOSS_DC)

      // 묘사 서술: 체인 길이와 일치
      for (const description of request.descriptions) {
        expect(response.descriptionDetails[description.nodeId], `${ctx} node=${description.nodeId}`).toHaveLength(
          description.chain.length,
        )
        // 묘사 후속 인카운터도 intro·폴백이 준비되어야 한다 (RULES.md 10절)
        if (description.chain.includes('encounter')) {
          expect(request.encounters.some((e) => e.nodeId === description.nodeId), `${ctx} node=${description.nodeId}`).toBe(true)
          expect(response.encounterDetails[description.nodeId], `${ctx} node=${description.nodeId}`).toBeDefined()
        }
      }

      // 단서 문구
      for (const clue of request.clues) {
        expect(response.clueTexts[clue.id], `${ctx} clue=${clue.id}`).toContain(clue.crackId)
      }
    }
  })

  it('applyPersonas — 페르소나가 몬스터에 반영되고 누락분은 null 유지(폴백 대상)', async () => {
    const gm = createMockGm()
    const state = newGame()
    const response = await gm.generateWorld(buildGenerateWorldRequest(state))
    const applied = applyPersonas(state, response.personas)
    expect(Object.values(applied.monsters).every((m) => m.persona !== null)).toBe(true)
    expect(state.monsters[state.boss.monsterId].persona).toBeNull() // 원본 불변

    const partial = applyPersonas(state, {})
    expect(Object.values(partial.monsters).every((m) => m.persona === null)).toBe(true)
  })

  it('같은 요청이면 같은 응답 (결정적 — 시드 테스트 가능)', async () => {
    const gm = createMockGm()
    const request = buildGenerateWorldRequest(newGame(7))
    expect(await gm.generateWorld(request)).toEqual(await gm.generateWorld(request))
  })
})

describe('mock GM — GM 턴', () => {
  const gm = createMockGm()

  it('구체적인 자유행동은 approve + diceRoll 필수 (RULES.md 3절)', async () => {
    const response = await gm.turn({
      ...baseContext(),
      turnType: 'free-action',
      userInput: '횃불을 흔들며 큰 그림자를 만들어 위협한다',
    })
    expect(response.turnId).toBe('turn-1')
    expect(response.verdict).toBe('approve')
    expect(response.diceRoll).toMatchObject({ required: true, stat: 'tongue', dc: MOCK_DEFAULT_DC })
    expect(isValidDc(response.diceRoll!.dc)).toBe(true)
  })

  it('빈약한 입력은 reject — 재시도 유도 서술', async () => {
    const short = 'ㅋㅋ'
    expect(short.length).toBeLessThan(MOCK_APPROVE_MIN_LENGTH)
    const response = await gm.turn({ ...baseContext(), turnType: 'free-action', userInput: short })
    expect(response.verdict).toBe('reject')
    expect(response.diceRoll).toBeUndefined()
    expect(response.narration.length).toBeGreaterThan(0)
  })

  it('보스전 설득은 더 어렵다 (RULES.md 9절)', async () => {
    const response = await gm.turn({
      ...baseContext(),
      turnType: 'free-action',
      node: { id: 'f3-n1', floor: 3, kind: 'boss' },
      userInput: '부하들이 뒤에서 뭐라 하는지 알려주며 흔든다',
    })
    expect(response.verdict).toBe('approve')
    expect(response.diceRoll!.dc).toBe(MOCK_BOSS_DC)
  })

  it('승인 응답에 갈래 번들이 실린다 — 실패 갈래에 핸디캡 effects (RULES.md 6절, decisions/0013)', async () => {
    const response = await gm.turn({
      ...baseContext(),
      turnType: 'free-action',
      userInput: '횃불을 흔들며 큰 그림자를 만들어 위협한다',
    })
    expect(response.outcomes).toBeDefined()
    expect(response.outcomes!.success.narration.length).toBeGreaterThan(0)
    expect(response.outcomes!.failure.narration.length).toBeGreaterThan(0)
    expect(response.outcomes!.success.effects).toBeUndefined() // 성공 기본 정산 없음
    expect(response.outcomes!.failure.effects).toEqual([{ type: 'stats', changes: { hp: -2 } }]) // ±5 준수 (10절)
  })

  it('재판단 요청: 문제가 된 stateChanges를 버리고 서술 유지 (RULES.md 10절)', async () => {
    const response = await gm.turn({
      ...baseContext(),
      turnType: 'rejudge',
      rejudge: {
        reason: 'stateChanges 미승인: hp=-10 (허용범위 ±5)',
        previous: { verdict: 'approve', narration: '바위가 무너진다.', stateChanges: { hp: -10 } },
      },
    })
    expect(response.verdict).toBe('approve')
    expect(response.narration).toBe('바위가 무너진다.')
    expect(response.stateChanges).toBeUndefined()
  })
})

describe('mock GM — 지시 입력 (docs/MOCK-GM-GUIDE.md)', () => {
  it('!승인: 지정 DC·멘트로 응답하고, 갈래 정산이 번들로 미리 확정된다 (decisions/0013)', async () => {
    const gm = createMockGm()
    const verdict = await gm.turn({
      ...baseContext(),
      turnType: 'free-action',
      userInput: '땅을 파본다 !승인 14 / 성공: +은 조각 / 실패: hp-3 / 멘트: 흙이 반짝인다',
    })
    expect(verdict.verdict).toBe('approve')
    expect(verdict.diceRoll!.dc).toBe(14)
    expect(verdict.narration).toBe('흙이 반짝인다')
    // 정산은 승인 응답의 번들에 실린다 — 굴림 결과 통보 턴은 없다
    expect(verdict.outcomes!.success.effects).toEqual([{ type: 'items', add: ['은 조각'] }])
    expect(verdict.outcomes!.failure.effects).toEqual([{ type: 'stats', changes: { hp: -3 } }])
  })

  it('엔딩 토큰: 갈래 effects에 ending 행위로 실린다 (엔딩 분기 테스트 장치)', async () => {
    const gm = createMockGm()
    const response = await gm.turn({
      ...baseContext(),
      turnType: 'free-action',
      userInput: '광산장과 담판을 짓는다 !승인 1 / 성공: 엔딩(클리어) / 실패: 엔딩(게임오버:추방당했다)',
    })
    expect(response.outcomes!.success.effects).toEqual([
      { type: 'ending', ending: { type: 'clear', cause: '지시 강제 클리어' } },
    ])
    expect(response.outcomes!.failure.effects).toEqual([
      { type: 'ending', ending: { type: 'gameover', cause: '추방당했다' } },
    ])
  })

  it('실패 갈래: 지시의 실패 정산이 기본 핸디캡(hp-2)을 대체하고, 구획 생략 시 정산 없음', async () => {
    const gm = createMockGm()
    const custom = await gm.turn({ ...baseContext(), turnType: 'free-action', userInput: '!승인 / 실패: hp-4' })
    expect(custom.outcomes!.failure.effects).toEqual([{ type: 'stats', changes: { hp: -4 } }])

    const omitted = await gm.turn({ ...baseContext(), turnType: 'free-action', userInput: '!승인 12' }) // 실패 구획 생략
    expect(omitted.outcomes!.failure.effects).toBeUndefined() // 기본 hp-2가 붙지 않는다 — 생략 = 서술만
  })

  it('!거절·!역제안: reject + 멘트, 주사위 없음', async () => {
    const gm = createMockGm()
    const reject = await gm.turn({ ...baseContext(), turnType: 'free-action', userInput: '!거절 / 멘트: 캉이 고개를 젓는다' })
    expect(reject.verdict).toBe('reject')
    expect(reject.diceRoll).toBeUndefined()
    expect(reject.narration).toBe('캉이 고개를 젓는다')

    const counter = await gm.turn({ ...baseContext(), turnType: 'combat-persuasion', userInput: '!역제안 / 멘트: 칼이면 인정하지' })
    expect(counter.verdict).toBe('reject')
    expect(counter.narration).toBe('칼이면 인정하지')
  })

  it('평문 재제안은 직전 지시의 정산을 상속하지 않는다 (무상태 — 응답마다 번들 독립)', async () => {
    const gm = createMockGm()
    await gm.turn({ ...baseContext(), turnType: 'free-action', userInput: '!승인 / 실패: -회복 물약' })
    // 굴리기 전 평문으로 재제안 — 새 응답의 번들은 지시와 무관해야 한다
    const plain = await gm.turn({ ...baseContext(), turnType: 'free-action', userInput: '횃불을 흔들며 큰 그림자를 만들어 위협한다' })
    expect(plain.outcomes!.failure.effects).toEqual([{ type: 'stats', changes: { hp: -2 } }]) // 기본 핸디캡 — 지시의 -회복 물약이 아님
  })

  it('해석 불가 토큰은 응답 문구에 경고로 붙는다 (테스터 오타 피드백)', async () => {
    const gm = createMockGm()
    const response = await gm.turn({ ...baseContext(), turnType: 'free-action', userInput: '!승인 / 성공: xp+3' })
    expect(response.narration).toContain('xp+3')
    expect(response.narration).toContain('지시 해석 불가')
  })
})

describe('mock GM — 에필로그', () => {
  const gm = createMockGm()
  const history = {
    persuasionSuccess: 3,
    persuasionFail: 1,
    approvedActions: ['그림자 위협'],
    reachedFloor: 2,
    defeatedMonsterIds: ['m-1'],
    persuadedMonsterIds: ['m-2', 'm-3'],
  }

  it('클리어: 플레이 이력이 반영된다', async () => {
    const response = await gm.epilogue({ ending: { type: 'clear', cause: 'boss-persuaded' }, history })
    expect(response.epilogue).toContain('2층')
    expect(response.epilogue).toContain('1') // 처치 수
    expect(response.epilogue).toContain('2') // 설득 수
  })

  it('사망: 코믹 톤 한 줄 + 사망 맥락 반영 (LORE.md 6절)', async () => {
    const response = await gm.epilogue({
      ending: { type: 'gameover', cause: 'player-death' },
      history,
      deathContext: { floor: 1, nodeId: 'f1-n3', cause: '함정' },
    })
    expect(response.epilogue).toContain('1층')
    expect(response.epilogue.length).toBeGreaterThan(0)
  })

  it('비사망 gameover: 사망 문구 대신 GM 사유가 반영된다 (decisions/0011, Codex 리뷰 PR #30)', async () => {
    const response = await gm.epilogue({
      ending: { type: 'gameover', cause: '겁에 질려 광산을 떠났다' },
      history,
    })
    expect(response.epilogue).toContain('겁에 질려 광산을 떠났다')
    expect(response.epilogue).not.toContain('혀를 깨물고')
    expect(response.epilogue).not.toContain('다음 생')
  })
})
