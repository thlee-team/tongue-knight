// mock GM 데모 — 생성물을 눈으로 확인하는 용도.
// 실행: pnpm vitest run --disableConsoleIntercept -t 'mock GM 데모'

import { describe, expect, it } from 'vitest'
import { applyPersonas, buildGenerateWorldRequest, createMockGm } from './mockGm'
import { initializeGame } from '@/core/initializeGame'
import { performCheck } from '@/core/dice'
import { createSeededRng } from '@/core/rng'

describe('mock GM 데모 — 전체 플로우 출력', () => {
  it('월드 생성 → 자유행동 턴 → 주사위 → 에필로그', async () => {
    const log = (line: string) => console.log(line)
    const rng = createSeededRng(42)
    const gm = createMockGm()

    // 1. 이니셜라이즈 + 월드 생성
    let state = initializeGame({ rng, log: () => {} })
    const request = buildGenerateWorldRequest(state)
    const world = await gm.generateWorld(request)
    state = applyPersonas(state, world.personas)

    log('══ 1. 시작 생성 ══')
    log(`몬스터 ${request.monsters.length + 1}마리 페르소나 (보스 포함):`)
    for (const [id, p] of Object.entries(world.personas)) {
      log(`  [${id}] ${p.name} — ${p.role}`)
      log(`      성격: ${p.personality} / 원하는 것: ${p.want}`)
      log(`      약점: ${p.weakness} / 말버릇: ${p.habit} / 결함: ${p.flaw}`)
    }
    const [encounterNodeId, encounterDetail] = Object.entries(world.encounterDetails)[0]
    log(`인카운터 디테일 ${Object.keys(world.encounterDetails).length}건 — 예시 [${encounterNodeId}]:`)
    log(`  돌입: ${encounterDetail.intro}`)
    log(`  폴백: verdict=${encounterDetail.fallback.verdict}, DC ${encounterDetail.fallback.diceRoll?.dc}`)
    const [descriptionNodeId, steps] = Object.entries(world.descriptionDetails)[0]
    log(`묘사 서술 ${Object.keys(world.descriptionDetails).length}건 — 예시 [${descriptionNodeId}]:`)
    steps.forEach((s) => log(`  · ${s}`))
    for (const [clueId, text] of Object.entries(world.clueTexts)) log(`단서 [${clueId}]: ${text}`)

    // 2. 자유행동 턴 (reject → approve)
    log('')
    log('══ 2. 자유행동 턴 ══')
    const combatNode = request.encounters.find((e) => e.kind === 'combat')
    const monsterId = Object.keys(state.monsters).find((id) => id !== state.boss.monsterId)!
    const turnBase = {
      player: { stats: state.player.stats, hp: state.player.hp, inventory: state.player.inventory },
      node: { id: combatNode?.nodeId ?? 'f1-n1', floor: 1, kind: 'combat' as const },
      monster: { id: monsterId, stats: state.monsters[monsterId].stats, persona: state.monsters[monsterId].persona },
      freeAction: { usesLeft: 3, retriesLeft: null },
      discoveredNodeIds: state.discoveredNodeIds,
      resolvedNodeIds: state.resolvedNodeIds,
      history: [],
    }

    const rejected = await gm.turn({ ...turnBase, turnId: 't1', turnType: 'free-action', userInput: '비켜' })
    log(`유저: "비켜"`)
    log(`GM(${rejected.verdict}): ${rejected.narration}`)

    const approved = await gm.turn({
      ...turnBase,
      turnId: 't2',
      turnType: 'free-action',
      userInput: '네 대장이 네 몫의 반짝이 돌을 빼돌리고 있다고 속삭인다',
    })
    log(`유저: "네 대장이 네 몫의 반짝이 돌을 빼돌리고 있다고 속삭인다"`)
    log(`GM(${approved.verdict}): ${approved.narration}`)
    log(`  → diceRoll 요구: ${approved.diceRoll!.stat}, DC ${approved.diceRoll!.dc}`)

    // 3. core가 주사위를 굴려 갈래 선택 — GM 재호출 없음 (decisions/0013)
    log('')
    log('══ 3. 주사위 → 갈래 선택 (사전 확정 번들) ══')
    const check = performCheck(rng, 'negotiation', state.player.stats, approved.diceRoll!.dc)
    log(`core 굴림: d20=${check.roll} + 수정치 ${check.modifier} = ${check.total} vs DC ${check.dc} → ${check.success ? '성공' : '실패'}`)
    const outcome = check.success ? approved.outcomes!.success : approved.outcomes!.failure
    log(`GM(사전 확정 갈래): ${outcome.narration}`)
    if (outcome.effects) log(`  → effects: ${JSON.stringify(outcome.effects)}`)

    // 4. 에필로그
    log('')
    log('══ 4. 에필로그 ══')
    const clear = await gm.epilogue({
      ending: { type: 'clear', cause: 'boss-persuaded' },
      history: { ...state.playHistory, persuasionSuccess: 4, persuadedMonsterIds: [monsterId, state.boss.monsterId], defeatedMonsterIds: ['m-x'], reachedFloor: 3 },
    })
    log(`클리어: ${clear.epilogue}`)
    const death = await gm.epilogue({
      ending: { type: 'gameover', cause: 'player-death' },
      history: { ...state.playHistory, persuasionSuccess: 1 },
      deathContext: { floor: 2, nodeId: 'f2-n4', cause: '함정' },
    })
    log(`사망:   ${death.epilogue}`)

    expect(approved.verdict).toBe('approve')
  })
})
