// 실호출 풀 플레이 — 실제 Claude로 게임 한 판을 GM 엔진 경유로 돌린다.
//
// 오프라인 배선 검증은 src/gm/llmGmClient.test.ts가 한다. 여기서 보는 것은
// **실제 모델이 붙었을 때도 같은 경로가 끝까지 도는가**이다:
//   startNewGame → 이동/탐사 → 자유행동 승인 → 굴림 → 결과 → 에필로그
//
// 실행:
//   LIVE=1 pnpm vitest run scripts/live-playthrough.test.ts --disableConsoleIntercept
//   LIVE=1 LIVE_MODEL=claude-haiku-4-5 ... (기본값)
//   LIVE_TURNS=5  자유행동 시도 횟수

import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  createAnthropicDriver,
  createPromptEngine,
  kindRule,
  resolveAnthropicAuth,
  type AnthropicLike,
} from '@tongue-knight/prompt-engine'
import { d20Skills, d20StableSections } from '@tongue-knight/prompt-engine/presets/d20'
import { createLlmGmClient } from '@/gm/llmGmClient'
import { TONGUE_KNIGHT_RULESET as TK } from '@/gm/ruleset'
import { FALLBACK_EXPLORE_NARRATION } from '@/gm/fallbackContent'
import {
  derivePersuasionTurn,
  rollPersuasionDice,
  runEpilogue,
  startNewGame,
  submitPersuasion,
} from '@/gm/session'
import { createFreeActionStateFor } from '@/core/freeAction'
import { moveToNode } from '@/core/exploration'
import { createSeededRng } from '@/core/rng'
import type { GameState } from '@/core/types'

const MODEL = process.env.LIVE_MODEL ?? 'claude-haiku-4-5'
const TURNS = Number(process.env.LIVE_TURNS ?? 3)

function credential(): string | undefined {
  if (process.env.ANTHROPIC_API_KEY) return process.env.ANTHROPIC_API_KEY
  try {
    for (const line of readFileSync('.env', 'utf8').split('\n')) {
      const m = /^ANTHROPIC_API_KEY=(.+)$/.exec(line.trim())
      if (m && m[1].trim().length > 0) return m[1].trim()
    }
  } catch {
    /* .env 없음 */
  }
  return undefined
}
const CRED = credential()
const ENABLED = process.env.LIVE === '1' && Boolean(CRED)

const SCENARIO = `
버려진 소금 광산. 반년 전부터 몬스터들이 자리를 잡고 나름의 질서로 광산을 "운영"한다.
근무표도 있고 휴식 시간도 있지만 하는 짓은 대체로 엉성하다.
이들을 이끄는 건 자칭 '광산장'이다. 부하들에게 일자리를 줬다고 진심으로 믿는다.
주인공은 말로 먹고사는 떠돌이다. 검술은 형편없지만 혀는 잘 돌아간다. 마법은 이 세계에 없다.
`.trim()

const ATTEMPTS = [
  '근무표를 가리키며 지금은 휴식 시간 아니냐고 따진다',
  '소금통을 굴려 시선을 돌리고 그 틈에 말을 붙인다',
  '광산장에게 보고할 게 있다며 통행을 요구한다',
  '기름등을 들어 얼굴을 비추며 아는 사이인 척한다',
  '장부의 숫자가 맞지 않는다고 짚어준다',
]

function report(title: string, lines: string[]) {
  console.log(`\n──── ${title} ────`)
  for (const l of lines) console.log(`  ${l}`)
}

async function makeGm(onProgress?: (s: string, d: string) => void) {
  const { mode, clientOptions } = resolveAnthropicAuth(CRED!)
  const mod = (await import('@anthropic-ai/sdk')) as unknown as {
    default: new (o: Record<string, unknown>) => AnthropicLike
  }
  const client = new mod.default(clientOptions as unknown as Record<string, unknown>)
  const engine = createPromptEngine({
    driver: createAnthropicDriver({ client, model: MODEL, maxTokens: 8000 , authMode: mode }),
    stable: [...d20StableSections(TK)],
    skills: d20Skills(TK),
    routes: [
      kindRule('craft', ['world', 'epilogue'], { effort: 'medium', maxTokens: 8000 }),
      kindRule('turn', ['turn', 'negotiation', 'combat', 'boss'], { effort: 'low', maxTokens: 2000 }),
    ],
    policy: { maxRetries: 1, concurrency: 8 },
    onUnstable: 'throw',
  })
  return createLlmGmClient({ engine, ruleset: TK, scenario: SCENARIO, chunkSize: 1, onProgress })
}

/** 인접 노드로 한 칸 — 이동 불가면 그대로 둔다 (미해소 인카운터 등) */
function stepForward(state: GameState): GameState {
  const node = state.map[state.currentFloor - 1].nodes.find((n) => n.id === state.currentNodeId)
  for (const next of node?.adjacent ?? []) {
    const moved = moveToNode(state, next)
    if (moved.ok) return moved.state
  }
  return state
}

describe.runIf(ENABLED)('실호출 풀 플레이', () => {
  it(
    '게임 한 판이 GM 엔진 경유로 끝까지 돈다',
    { timeout: 30 * 60 * 1000 },
    async () => {
      const stages: string[] = []
      const gm = await makeGm((stage, detail) => {
        stages.push(stage)
        console.log(`  [${stage}] ${detail}`)
      })
      const rng = createSeededRng(2026)

      // ── 1. 시작 생성 ──
      const t0 = Date.now()
      const { state: initial, narrative } = await startNewGame(gm, rng, undefined, 30 * 60 * 1000)
      const worldMs = Date.now() - t0

      const personaCount = Object.values(initial.monsters).filter((m) => m.persona).length
      const details = Object.values(narrative.encounterDetails)
      const rollable = details.filter((d) => d.verdict === undefined || d.fallback.diceRoll?.required === true)

      report('시작 생성', [
        `${worldMs}ms`,
        `페르소나 ${personaCount}/${Object.keys(initial.monsters).length}`,
        `인카운터 디테일 ${details.length} · 묘사 ${Object.keys(narrative.descriptionDetails).length} · 단서 ${Object.keys(narrative.clueTexts).length}`,
        `프롤로그: ${narrative.prologue.title} — ${narrative.prologue.paragraphs.length}문단`,
        `목표: ${narrative.prologue.objective}`,
        `굴림 가능한 폴백 ${rollable.length}/${details.length}`,
      ])

      // 인카운터 노드마다 디테일이 있어야 한다 — 빠지면 그 자리는 하드코딩 폴백으로 돈다
      const encounterNodes = initial.map
        .flatMap((f) => f.nodes)
        .filter((n) => n.content.type === 'encounter' || n.content.type === 'boss')
      const missing = encounterNodes.filter((n) => !narrative.encounterDetails[n.id]).map((n) => n.id)
      if (missing.length > 0) console.log(`  ⚠ 디테일 누락 ${missing.length}: ${missing.join(', ')}`)

      expect(personaCount, '페르소나가 하나도 안 붙었다').toBeGreaterThan(0)
      expect(missing, '인카운터 디테일이 빠졌다 — 그 노드는 하드코딩 폴백으로 돈다').toEqual([])
      expect(narrative.prologue.paragraphs.length, '프롤로그가 비었다 — 시작 화면이 빈다').toBeGreaterThan(0)
      for (const d of details) {
        // RULES.md 10절 — 준비 폴백은 주사위 경로를 타야 한다
        expect(d.fallback.verdict, '폴백이 reject로 굳었다').toBe('approve')
        expect(d.fallback.diceRoll?.required, '폴백에 굴림이 없다').toBe(true)
      }

      // ── 2. 플레이 — 자유행동 승인 → 굴림 → 결과 ──
      let state = initial
      let approved = 0
      let rejected = 0
      const turnLog: string[] = []
      const turnMs: number[] = []

      for (let i = 0; i < TURNS; i++) {
        const fa = createFreeActionStateFor(state)
        if (fa.usesLeft <= 0) break
        const { turnType, monsterId } = derivePersuasionTurn(state, null)
        const userInput = ATTEMPTS[i % ATTEMPTS.length]

        const turnStart = Date.now()
        const submitted = await submitPersuasion({
          gm,
          rng,
          state,
          narrative,
          freeAction: fa,
          turnType,
          monsterId,
          userInput,
          turnId: `live-t${i}`,
          history: turnLog.slice(-4),
          timeoutMs: 5 * 60 * 1000,
        })
        state = submitted.state
        turnMs.push(Date.now() - turnStart)
        turnLog.push(`${userInput} → ${submitted.verdict}`)

        if (submitted.verdict === 'reject' || !submitted.pendingRoll) {
          rejected++
          report(`턴 ${i + 1} (${turnType})`, [
            `"${userInput}"`,
            `거절 · ${Date.now() - turnStart}ms`,
            `서술: ${submitted.narrations.join(' / ')}`,
          ])
          continue
        }

        approved++
        const rolled = await rollPersuasionDice({
          gm,
          rng,
          state,
          narrative,
          freeAction: submitted.freeAction,
          pendingRoll: submitted.pendingRoll,
          turnId: `live-t${i}`,
          history: turnLog.slice(-4),
          timeoutMs: 5 * 60 * 1000,
        })
        state = rolled.state
        turnLog.push(rolled.success ? '성공' : '실패')

        report(`턴 ${i + 1} (${turnType})`, [
          `"${userInput}"`,
          `승인 · DC ${submitted.pendingRoll.dc} · ${Date.now() - turnStart}ms`,
          `굴림 d20 ${rolled.check.roll}+${rolled.check.modifier}=${rolled.check.total} → ${rolled.success ? '성공' : '실패'}`,
          ...rolled.narrations.map((n) => `서술: ${n}`),
        ])

        // 굴림 결과는 core가 정한다 — GM이 뒤집을 수 없어야 한다 (RULES.md 10절)
        expect(rolled.check.total).toBe(rolled.check.roll + rolled.check.modifier)
        expect(rolled.success).toBe(rolled.check.total >= submitted.pendingRoll.dc)
        expect(rolled.narrations.every((n) => n.trim().length > 0), '빈 서술이 나왔다').toBe(true)

        // **GM 서술이 실제로 도달했는가.** 이게 없어서 첫 실호출에서 결과 통보가 매번
        // 폴백으로 새는 것을 놓쳤다 — 테스트는 통과했는데 나오는 문구는 하드코딩이었다.
        for (const n of [...submitted.narrations, ...rolled.narrations]) {
          expect(n, `하드코딩 폴백 서술이 나왔다: "${n}"`).not.toMatch(/^주사위가 \d+\. 시도가 (통했다|빗나갔다)\.$/)
          expect(n, `탐사 폴백 서술이 나왔다: "${n}"`).not.toBe(FALLBACK_EXPLORE_NARRATION)
        }

        state = stepForward(state)
      }

      expect(approved + rejected, '자유행동이 한 번도 처리되지 않았다').toBeGreaterThan(0)

      // ── 3. 에필로그 ──
      const epilogue = await runEpilogue(gm, state, 'clear', undefined, 5 * 60 * 1000)
      report('에필로그', [epilogue])
      expect(epilogue.trim().length, '에필로그가 비었다').toBeGreaterThan(0)

      report('요약', [
        `모델 ${MODEL}`,
        `시작 생성 ${worldMs}ms · 자유행동 ${approved}승인 / ${rejected}거절`,
        `턴 소요: ${turnMs.map((m) => `${m}ms`).join(' · ')}`,
        // GM_TIMEOUT_MS는 10초다. 이걸 넘으면 실제 게임에서는 매번 폴백이 나간다.
        `10초(GM_TIMEOUT_MS) 초과한 턴: ${turnMs.filter((m) => m > 10_000).length}/${turnMs.length}`,
        `진행 단계: ${[...new Set(stages)].join(' → ')}`,
      ])
    },
  )
})

describe.runIf(!ENABLED)('실호출 풀 플레이 (건너뜀)', () => {
  it('실행 조건 안내', () => {
    console.log('LIVE=1 + .env ANTHROPIC_API_KEY 가 있어야 실행됩니다.')
    expect(true).toBe(true)
  })
})
