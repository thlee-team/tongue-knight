// 실호출 캡처 — 실제 Claude 응답을 목업 픽스처로 변환해 저장한다.
//
// live-playthrough와 같은 경로(GM 엔진 경유)로 한 판을 돌리되, GmClient를 기록
// 래퍼로 감싸 모든 요청·응답 페어를 남긴다. 종료 후 두 파일을 쓴다:
//   - src/gm/fixtures/live-capture.json  원본 페어 (품질 검토·문서화 근거)
//   - src/gm/fixtures/mockContent.ts     증류된 콘텐츠 팩 (fixtureGm이 재생)
//
// 실행:
//   LIVE=1 pnpm vitest run scripts/capture-mock-fixtures.test.ts --disableConsoleIntercept
//   LIVE_MODEL=claude-sonnet-5 (기본 — 실서비스 구성과 동일, .env.example)
//   LIVE_TURNS=8  자유행동 시도 횟수

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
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
import { distillCapture, type CaptureLog } from '@/gm/fixtureContent'
import type { GmClient } from '@/gm/types'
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

const MODEL = process.env.LIVE_MODEL ?? 'claude-sonnet-5'
const TURNS = Number(process.env.LIVE_TURNS ?? 8)
const SEED = 2026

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

// 승인·거절 샘플이 골고루 남도록 구체적 시도와 빈약한 입력을 섞는다
const ATTEMPTS = [
  '근무표를 가리키며 지금은 휴식 시간 아니냐고 따진다',
  '소금통을 굴려 시선을 돌리고 그 틈에 말을 붙인다',
  '안녕',
  '광산장에게 보고할 게 있다며 통행을 요구한다',
  '기름등을 들어 얼굴을 비추며 아는 사이인 척한다',
  '음',
  '장부의 숫자가 맞지 않는다고 짚어준다',
  '허리에 찬 낡은 검을 툭툭 치며 괜히 겁을 줘본다',
]

function report(title: string, lines: string[]) {
  console.log(`\n──── ${title} ────`)
  for (const l of lines) console.log(`  ${l}`)
}

/** 모든 요청·응답 페어를 log에 남기는 GmClient 래퍼 */
function recordingGm(inner: GmClient, log: CaptureLog): GmClient {
  return {
    async generateWorld(request) {
      const response = await inner.generateWorld(request)
      log.generateWorld.push(structuredClone({ request, response }))
      return response
    },
    async turn(request) {
      const response = await inner.turn(request)
      log.turns.push(structuredClone({ request, response }))
      return response
    },
    async epilogue(request) {
      const response = await inner.epilogue(request)
      log.epilogues.push(structuredClone({ request, response }))
      return response
    },
  }
}

async function makeGm(onProgress?: (s: string, d: string) => void) {
  const { mode, clientOptions } = resolveAnthropicAuth(CRED!)
  const mod = (await import('@anthropic-ai/sdk')) as unknown as {
    default: new (o: Record<string, unknown>) => AnthropicLike
  }
  const client = new mod.default(clientOptions as unknown as Record<string, unknown>)
  const engine = createPromptEngine({
    driver: createAnthropicDriver({ client, model: MODEL, maxTokens: 8000, authMode: mode }),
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

describe.runIf(ENABLED)('실호출 캡처 → 목업 픽스처', () => {
  it(
    '한 판을 돌리며 요청·응답을 기록하고 픽스처 2종을 쓴다',
    { timeout: 30 * 60 * 1000 },
    async () => {
      const log: CaptureLog = {
        meta: { model: MODEL, capturedAt: new Date().toISOString(), scenario: SCENARIO, seed: SEED },
        generateWorld: [],
        turns: [],
        epilogues: [],
      }
      const gm = recordingGm(
        await makeGm((stage, detail) => console.log(`  [${stage}] ${detail}`)),
        log,
      )
      const rng = createSeededRng(SEED)

      // ── 1. 시작 생성 ──
      const t0 = Date.now()
      const { state: initial, narrative } = await startNewGame(gm, rng, undefined, 30 * 60 * 1000)
      report('시작 생성', [
        `${Date.now() - t0}ms`,
        `페르소나 ${Object.values(initial.monsters).filter((m) => m.persona).length}/${Object.keys(initial.monsters).length}`,
        `인카운터 디테일 ${Object.keys(narrative.encounterDetails).length}`,
      ])
      // 캡처 실패 감지 — 타임아웃 폴백(mock)이 기록되면 픽스처가 하드코딩으로 오염된다
      expect(log.generateWorld.length, '시작 생성이 폴백으로 샜다 — 캡처 무효').toBe(1)

      // ── 2. 플레이 — 자유행동 승인 → 굴림 → 결과 ──
      let state = initial
      const turnLog: string[] = []
      for (let i = 0; i < TURNS; i++) {
        const fa = createFreeActionStateFor(state)
        if (fa.usesLeft <= 0) {
          state = stepForward(state)
          continue
        }
        const { turnType, monsterId } = derivePersuasionTurn(state, null)
        const userInput = ATTEMPTS[i % ATTEMPTS.length]

        const submitted = await submitPersuasion({
          gm,
          rng,
          state,
          narrative,
          freeAction: fa,
          turnType,
          monsterId,
          userInput,
          turnId: `capture-t${i}`,
          history: turnLog.slice(-4),
          timeoutMs: 5 * 60 * 1000,
        })
        state = submitted.state
        turnLog.push(`${userInput} → ${submitted.verdict}`)

        if (submitted.verdict === 'reject' || !submitted.pendingRoll) {
          report(`턴 ${i + 1} (${turnType})`, [`"${userInput}"`, `거절: ${submitted.narrations.join(' / ')}`])
          continue
        }

        const rolled = await rollPersuasionDice({
          gm,
          rng,
          state,
          narrative,
          freeAction: submitted.freeAction,
          pendingRoll: submitted.pendingRoll,
          turnId: `capture-t${i}`,
          history: turnLog.slice(-4),
          timeoutMs: 5 * 60 * 1000,
        })
        state = rolled.state
        turnLog.push(rolled.success ? '성공' : '실패')
        report(`턴 ${i + 1} (${turnType})`, [
          `"${userInput}"`,
          `승인 DC ${submitted.pendingRoll.dc} → d20 ${rolled.check.roll}+${rolled.check.modifier}=${rolled.check.total} ${rolled.success ? '성공' : '실패'}`,
          ...rolled.narrations.map((n) => `서술: ${n}`),
        ])

        state = stepForward(state)
      }

      // ── 3. 에필로그 — 클리어·사망 두 사유 모두 캡처 ──
      const clear = await runEpilogue(gm, state, { type: 'clear', cause: 'boss-persuaded' }, undefined, 5 * 60 * 1000)
      report('에필로그 (clear)', [clear])
      const death = await runEpilogue(
        gm,
        state,
        { type: 'gameover', cause: 'player-death' },
        { floor: state.currentFloor, nodeId: state.currentNodeId, cause: '코볼트의 곡괭이' },
        5 * 60 * 1000,
      )
      report('에필로그 (death)', [death])

      // ── 4. 픽스처 쓰기 ──
      const pack = distillCapture(log)
      mkdirSync('src/gm/fixtures', { recursive: true })
      writeFileSync('src/gm/fixtures/live-capture.json', JSON.stringify(log, null, 2) + '\n', 'utf8')
      writeFileSync(
        'src/gm/fixtures/mockContent.ts',
        [
          '// 생성 파일 — scripts/capture-mock-fixtures.test.ts가 실호출 캡처를 증류해 덮어쓴다.',
          '// 손으로 고치지 말 것. 원본 페어는 src/gm/fixtures/live-capture.json.',
          `// 캡처: ${MODEL} · ${log.meta.capturedAt} · 시드 ${SEED}`,
          '',
          "import type { MockContentPack } from '../fixtureContent'",
          '',
          `export const MOCK_CONTENT: MockContentPack | null = ${JSON.stringify(pack, null, 2)}`,
          '',
        ].join('\n'),
        'utf8',
      )

      report('픽스처 요약', [
        `페르소나 ${pack.personas.length} (+보스 ${pack.bossPersona ? 1 : 0})`,
        `인카운터 인트로: ${Object.entries(pack.encounterIntros)
          .map(([k, v]) => `${k} ${v.length}`)
          .join(' · ')}`,
        `묘사 체인 ${pack.descriptionChains.length} · 단서 ${pack.clueTexts.length} · 프롤로그 ${pack.prologues.length}`,
        `판정 턴 ${pack.judgeTurns.length} (승인 ${pack.judgeTurns.filter((t) => t.verdict === 'approve').length}) · ` +
          `굴림 결과 ${pack.diceResults.length} (성공 ${pack.diceResults.filter((d) => d.success).length})`,
        `에필로그 ${pack.epilogues.length}`,
      ])

      // 재생에 필요한 최소 재료가 실제로 남았는지 — 비면 fixtureGm이 통째로 mock 폴백이 된다
      expect(pack.personas.length, '페르소나 풀이 비었다').toBeGreaterThan(0)
      expect(pack.prologues.length, '프롤로그가 없다').toBeGreaterThan(0)
      expect(pack.judgeTurns.length, '판정 턴 샘플이 없다').toBeGreaterThan(0)
      expect(pack.diceResults.length, '굴림 결과 샘플이 없다').toBeGreaterThan(0)
      expect(pack.epilogues.length, '에필로그 샘플이 없다').toBe(2)
    },
  )
})

describe.runIf(!ENABLED)('실호출 캡처 (건너뜀)', () => {
  it('실행 조건 안내', () => {
    console.log('LIVE=1 + .env ANTHROPIC_API_KEY 가 있어야 실행됩니다.')
    expect(true).toBe(true)
  })
})
