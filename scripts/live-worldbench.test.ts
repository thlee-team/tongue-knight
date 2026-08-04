// 시작 생성 속도 벤치 — 게임 시작까지 얼마나 걸리는가.
//
// 로딩 화면이 가려주긴 하지만 70초는 길다. 병목이 어디인지(해석 단일 호출 vs 생성 배치)
// 구성별로 재서 정한다.
//
// 실행:
//   LIVE=1 pnpm vitest run scripts/live-worldbench.test.ts --disableConsoleIntercept
//   LIVE=1 WB_MODEL=claude-sonnet-5 WB_ONLY=A,B ...

import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  createAnthropicDriver,
  createPromptEngine,
  kindRule,
  resolveAnthropicAuth,
  type AnthropicLike,
  type RouteRule,
} from '@tongue-knight/prompt-engine'
import { buildWorld, d20Skills, d20StableSections, type WorldSkeleton } from '@tongue-knight/prompt-engine/presets/d20'
import { TONGUE_KNIGHT_RULESET as TK } from '@/gm/ruleset'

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
const MODEL = process.env.WB_MODEL ?? 'claude-sonnet-5'
const ONLY = (process.env.WB_ONLY ?? '').split(',').filter(Boolean)

const SCENARIO = `
버려진 소금 광산. 반년 전부터 몬스터들이 자리를 잡고 나름의 질서로 광산을 "운영"한다.
근무표도 있고 휴식 시간도 있지만 하는 짓은 대체로 엉성하다.
이들을 이끄는 건 자칭 '광산장'이다. 부하들에게 일자리를 줬다고 진심으로 믿는다.
주인공은 말로 먹고사는 떠돌이다. 검술은 형편없지만 혀는 잘 돌아간다. 마법은 이 세계에 없다.
`.trim()

/** 실제 한 판 규모 (3층·몬스터 6·인카운터 8·묘사 9·단서 2) */
const SKELETON: WorldSkeleton = {
  floors: 3,
  monsters: [
    { id: 'm-f1-1', floor: 1 },
    { id: 'm-f1-2', floor: 1 },
    { id: 'm-f1-3', floor: 1 },
    { id: 'm-f2-1', floor: 2 },
    { id: 'm-f2-2', floor: 2 },
    { id: 'm-f2-3', floor: 2 },
  ],
  boss: { id: 'boss-1', crackCount: 3 },
  encounters: [
    { nodeId: 'f1-n2', floor: 1, kind: 'negotiation' },
    { nodeId: 'f1-n5', floor: 1, kind: 'combat' },
    { nodeId: 'f1-n8', floor: 1, kind: 'trap' },
    { nodeId: 'f1-n9', floor: 1, kind: 'negotiation' },
    { nodeId: 'f2-n1', floor: 2, kind: 'combat' },
    { nodeId: 'f2-n4', floor: 2, kind: 'trap' },
    { nodeId: 'f2-n6', floor: 2, kind: 'negotiation' },
    { nodeId: 'f3-n1', floor: 3, kind: 'boss' },
  ],
  descriptions: [
    { nodeId: 'f1-n1', floor: 1, steps: 2 },
    { nodeId: 'f1-n3', floor: 1, steps: 2 },
    { nodeId: 'f1-n6', floor: 1, steps: 3 },
    { nodeId: 'f2-n2', floor: 2, steps: 2 },
    { nodeId: 'f2-n5', floor: 2, steps: 3 },
  ],
  clues: [
    { id: 'clue-1', floor: 1 },
    { id: 'clue-2', floor: 2 },
  ],
}

interface Variant {
  id: string
  label: string
  thinking?: boolean
  effort?: string
  concurrency?: number
  chunkSize?: number
}

const VARIANTS: Variant[] = [
  { id: 'A', label: '기준 (사고O·effort medium·동시8·청크1)', concurrency: 8, chunkSize: 1 },
  { id: 'B', label: '사고OFF + effort low', thinking: false, effort: 'low', concurrency: 8, chunkSize: 1 },
  { id: 'C', label: '사고OFF + low + 동시 24', thinking: false, effort: 'low', concurrency: 24, chunkSize: 1 },
  { id: 'D', label: '사고OFF + low + 동시 24 + 청크 3', thinking: false, effort: 'low', concurrency: 24, chunkSize: 3 },
]

function routesFor(v: Variant): RouteRule[] {
  return [
    kindRule('craft', ['world', 'scenario'], {
      effort: v.effort ?? 'medium',
      thinking: v.thinking,
      maxTokens: 8000,
    }),
  ]
}

describe.runIf(ENABLED)('시작 생성 속도', () => {
  it(
    '구성별 소요·정합성',
    { timeout: 60 * 60 * 1000 },
    async () => {
      const { mode, clientOptions } = resolveAnthropicAuth(CRED!)
      const mod = (await import('@anthropic-ai/sdk')) as unknown as {
        default: new (o: Record<string, unknown>) => AnthropicLike
      }
      const client = new mod.default(clientOptions as unknown as Record<string, unknown>)

      console.log(`\n──── ${MODEL} ────`)
      for (const v of VARIANTS) {
        if (ONLY.length > 0 && !ONLY.includes(v.id)) continue
        const engine = createPromptEngine({
          driver: createAnthropicDriver({ client, model: MODEL, maxTokens: 8000, authMode: mode }),
          stable: [...d20StableSections(TK)],
          skills: d20Skills(TK),
          routes: routesFor(v),
          policy: { maxRetries: 1, concurrency: v.concurrency ?? 8 },
        })
        const marks: Record<string, number> = {}
        const started = Date.now()
        const result = await buildWorld({
          engine,
          ruleset: TK,
          scenario: SCENARIO,
          skeleton: SKELETON,
          chunkSize: v.chunkSize,
          onProgress: (stage) => {
            marks[stage] ??= Date.now() - started
          },
        })
        const total = Date.now() - started
        const missing =
          SKELETON.encounters.length - result.encounters.length + (SKELETON.monsters.length + 1 - result.personas.length)
        console.log(
          `  ${v.id} ${v.label}: ${total}ms (해석 ${marks.craft ?? '-'}ms) · 호출 ${result.stats.calls} · ` +
            `누락 ${missing} · 정합성 ${result.issues.length}`,
        )
      }
      expect(true).toBe(true)
    },
  )
})

describe.runIf(!ENABLED)('시작 생성 벤치 (건너뜀)', () => {
  it('LIVE=1 필요', () => expect(true).toBe(true))
})
