// 속도 벤치 — 실제 게임 구성으로 턴이 얼마나 걸리는가.
//
// 체감을 정하는 것은 **턴 지연**이다. 시작 생성은 로딩 화면이 가려주지만 턴은 유저가
// 그대로 기다린다(session.ts GM_TIMEOUT_MS = 10초).
//
// 여기서 재는 것은 `createLlmGmClient` + `d20Routes` 기본값 — 즉 **게임이 실제로 쓰는 경로**다.
// 속도에 영향을 주는 것을 바꿀 때마다 이걸 돌려 회귀를 확인한다.
//
// 실행:
//   LIVE=1 pnpm vitest run scripts/live-bench.test.ts --disableConsoleIntercept
//   LIVE=1 BENCH_MODELS=claude-sonnet-5,claude-opus-5 BENCH_RUNS=5 ...

import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  createAnthropicDriver,
  createPromptEngine,
  resolveAnthropicAuth,
  type AnthropicLike,
} from '@tongue-knight/prompt-engine'
import { d20Routes, d20Skills, d20StableSections } from '@tongue-knight/prompt-engine/presets/d20'
import { createLlmGmClient } from '@/gm/llmGmClient'
import { TONGUE_KNIGHT_RULESET as TK } from '@/gm/ruleset'
import type { Stats } from '@/core/types'

function cred(): string | undefined {
  if (process.env.ANTHROPIC_API_KEY) return process.env.ANTHROPIC_API_KEY
  try {
    for (const line of readFileSync('.env', 'utf8').split('\n')) {
      const m = /^ANTHROPIC_API_KEY=(.+)$/.exec(line.trim())
      if (m && m[1].trim().length > 0) return m[1].trim()
    }
  } catch {
    /* 없음 */
  }
  return undefined
}
const CRED = cred()
const ENABLED = process.env.LIVE === '1' && Boolean(CRED)

const MODELS = (process.env.BENCH_MODELS ?? 'claude-sonnet-5').split(',')
const RUNS = Number(process.env.BENCH_RUNS ?? 5)
/**
 * 턴 전에 시작 생성을 먼저 돌린다 (`BENCH_WORLD=1`).
 *
 * 실제 게임은 항상 이 상태다 — 판정 턴의 안정 구간에 **해석 결과**(층 테마·보스·소품)가
 * 얹혀 있다. 안 돌리면 시나리오 원문만 든 더 가벼운 프롬프트를 재게 되어, 실제보다
 * 낙관적인 수치가 나온다. 캐시 프리픽스라 영향이 적어야 하지만 그건 재봐야 아는 것이다.
 */
const WARM_WORLD = process.env.BENCH_WORLD === '1'

/** 게임이 쓰는 GM_TIMEOUT_MS — 이걸 넘는 턴은 실제 게임에서 폴백이 나간다 */
const BUDGET_MS = 10_000

const SCENARIO = `
버려진 소금 광산. 몬스터들이 나름의 질서로 광산을 "운영"한다. 근무표도 있고 휴식 시간도
있지만 하는 짓은 대체로 엉성하다. 이들을 이끄는 건 자칭 '광산장'이다.
주인공은 말로 먹고사는 떠돌이다. 검술은 형편없지만 혀는 잘 돌아간다. 마법은 없다.
`.trim()

const INPUTS = [
  '근무표를 가리키며 지금은 휴식 시간 아니냐고 따진다',
  '소금통을 굴려 시선을 돌리고 그 틈에 말을 붙인다',
  '광산장에게 보고할 게 있다며 통행을 요구한다',
  '기름등을 들어 얼굴을 비추며 아는 사이인 척한다',
  '장부의 숫자가 맞지 않는다고 짚어준다',
]

const PLAYER_STATS: Stats = { vitality: 30, attack: 10, defense: 1, tongue: 10, luck: 10 }
const PLAYER = { stats: PLAYER_STATS, hp: 30, inventory: [] }
const NODE = { id: 'f1-n3', floor: 1, kind: 'negotiation' as const }

async function makeGm(model: string, useOutcomes: boolean) {
  const { mode, clientOptions } = resolveAnthropicAuth(CRED!)
  const mod = (await import('@anthropic-ai/sdk')) as unknown as {
    default: new (o: Record<string, unknown>) => AnthropicLike
  }
  const client = new mod.default(clientOptions as unknown as Record<string, unknown>)
  const engine = createPromptEngine({
    driver: createAnthropicDriver({ client, model, maxTokens: 8000, authMode: mode }),
    stable: [...d20StableSections(TK)],
    skills: d20Skills(TK),
    routes: d20Routes({ turn: model, craft: model }),
    policy: { maxRetries: 1 },
  })
  const fails: string[] = []
  const gm = createLlmGmClient({
    engine,
    ruleset: TK,
    scenario: SCENARIO,
    useOutcomes,
    sessionId: `bench-${model}-${useOutcomes}`,
    onProgress: (stage, detail) => {
      if (stage === 'turn-fail') fails.push(detail)
    },
  })
  return { gm, fails }
}

/** 시작 생성을 한 번 돌려 턴 세션 안정 구간에 해석 결과가 실리게 한다 */
async function warmWorld(gm: Awaited<ReturnType<typeof makeGm>>['gm']) {
  await gm.generateWorld({
    monsters: [
      { id: 'm-f1-1', stats: PLAYER_STATS, floor: 1 },
      { id: 'm-f1-2', stats: PLAYER_STATS, floor: 1 },
      { id: 'm-f2-1', stats: PLAYER_STATS, floor: 2 },
    ],
    boss: {
      monsterId: 'boss-1',
      stats: PLAYER_STATS,
      nodeId: 'f3-n1',
      cracks: [
        { id: 'recognition', label: '인정욕구', hint: '아무도 고마워하지 않는다', revealed: false },
        { id: 'ledger', label: '장부', hint: '숫자가 맞지 않는다', revealed: false },
        { id: 'fear', label: '두려움', hint: '혼자 남는 것', revealed: false },
      ],
    },
    clues: [{ id: 'clue-1', crackId: 'recognition', floor: 1 }],
    encounters: [
      { nodeId: 'f1-n2', floor: 1, kind: 'negotiation' },
      { nodeId: 'f1-n5', floor: 1, kind: 'combat' },
    ],
    descriptions: [{ nodeId: 'f1-n1', floor: 1, chain: ['none', 'none'] }],
  })
}

function report(label: string, times: number[], fails: string[]) {
  const sorted = [...times].sort((a, b) => a - b)
  const avg = Math.round(times.reduce((a, b) => a + b, 0) / Math.max(1, times.length))
  const over = times.filter((t) => t > BUDGET_MS).length
  console.log(
    `  ${label}: 평균 ${avg}ms · 중앙 ${sorted[Math.floor(sorted.length / 2)]}ms · ` +
      `최소 ${sorted[0]} · 최대 ${sorted.at(-1)} · 10초 초과 ${over}/${times.length}` +
      (fails.length > 0 ? ` · 실패 ${fails.length} (${fails[0]})` : ''),
  )
}

describe.runIf(ENABLED)('게임 경로 턴 속도', () => {
  it(
    '승인 → 굴림 결과까지 한 턴',
    { timeout: 60 * 60 * 1000 },
    async () => {
      for (const model of MODELS) {
        console.log(`\n──── ${model}${WARM_WORLD ? ' · 시작 생성 후(실게임 경로)' : ' · 시작 생성 없이'} ────`)
        for (const useOutcomes of [true, false]) {
          const { gm, fails } = await makeGm(model, useOutcomes)
          if (WARM_WORLD) await warmWorld(gm)
          const times: number[] = []
          for (let i = 0; i < RUNS; i++) {
            const t = Date.now()
            try {
              const verdict = await gm.turn({
                turnId: `b${i}`,
                turnType: 'free-action',
                userInput: INPUTS[i % INPUTS.length],
                player: PLAYER,
                node: NODE,
                history: [],
              })
              if (verdict.verdict === 'approve') {
                await gm.turn({
                  turnId: `b${i}:dice`,
                  turnType: 'dice-result',
                  diceResult: {
                    kind: 'negotiation',
                    roll: 12,
                    modifier: 0,
                    total: 12,
                    dc: verdict.diceRoll?.dc ?? 12,
                    success: true,
                    checkKind: 'negotiation',
                  },
                  player: PLAYER,
                  node: NODE,
                  history: [],
                })
              }
            } catch (e) {
              // 실패도 시간에 포함한다 — 게임에서는 그만큼 기다렸다가 폴백이 나간다
              fails.push(String((e as Error).message).slice(0, 80))
            }
            times.push(Date.now() - t)
          }
          report(`outcomes 재사용=${useOutcomes}`, times, fails)
        }
      }
      expect(true).toBe(true)
    },
  )
})

describe.runIf(!ENABLED)('속도 벤치 (건너뜀)', () => {
  it('LIVE=1 필요', () => expect(true).toBe(true))
})
