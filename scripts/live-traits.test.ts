// 성격 수치(traits) 실호출 게이트 — GM이 페르소나마다 유효 범위(0~10 정수 3축)의
// 수치를 실제로 생성하는지, 성격 묘사와 함께 출력해 정합성을 눈으로 검토한다
// (decisions/0017 — 검증기 personaTraitsValid가 스키마의 minimum 공백을 메우는지 실측).
//
// 실행:
//   LIVE=1 pnpm vitest run scripts/live-traits.test.ts --disableConsoleIntercept

import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  createAnthropicDriver,
  createPromptEngine,
  kindRule,
  resolveAnthropicAuth,
  type AnthropicLike,
} from '@tongue-knight/prompt-engine'
import { buildWorld, d20Skills, d20StableSections, type WorldSkeleton } from '@tongue-knight/prompt-engine/presets/d20'
import { TONGUE_KNIGHT_RULESET as TK } from '@/gm/ruleset'
import { TRAIT_MAX, TRAIT_MIN } from '@/core/monsterAi'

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

const SCENARIO = `
버려진 수정 광산. 반년 전부터 몬스터들이 자리를 잡고 나름의 질서로 광산을 "운영"한다.
근무표도 있고 휴식 시간도 있지만 하는 짓은 대체로 엉성하다.
이들을 이끄는 건 자칭 '광산장'이다. 부하들에게 일자리를 줬다고 진심으로 믿는다.
주인공은 말로 먹고사는 떠돌이다. 검술은 형편없지만 혀는 잘 돌아간다. 마법은 이 세계에 없다.
`.trim()

/** 페르소나 검증에 필요한 최소 골격 — 비용 절약 (전체 판 규모는 live-worldbench) */
const SKELETON: WorldSkeleton = {
  floors: 3,
  monsters: [
    { id: 'm-f1-1', floor: 1 },
    { id: 'm-f1-2', floor: 1 },
    { id: 'm-f2-1', floor: 2 },
  ],
  boss: { id: 'boss-1', crackCount: 2 },
  encounters: [{ nodeId: 'f1-n2', floor: 1, kind: 'combat' }],
  descriptions: [{ nodeId: 'f1-n1', floor: 1, steps: 2 }],
  clues: [{ id: 'clue-1', floor: 1 }],
}

const TRAIT_KEYS = ['aggression', 'caution', 'whimsy'] as const

describe.runIf(ENABLED)('traits 실호출 게이트 (decisions/0017)', () => {
  it(
    '모든 페르소나에 0~10 정수 3축이 실린다',
    { timeout: 10 * 60 * 1000 },
    async () => {
      const { mode, clientOptions } = resolveAnthropicAuth(CRED!)
      const mod = (await import('@anthropic-ai/sdk')) as unknown as {
        default: new (o: Record<string, unknown>) => AnthropicLike
      }
      const client = new mod.default(clientOptions as unknown as Record<string, unknown>)
      const engine = createPromptEngine({
        driver: createAnthropicDriver({ client, model: MODEL, maxTokens: 8000, authMode: mode }),
        stable: [...d20StableSections(TK)],
        skills: d20Skills(TK),
        routes: [kindRule('craft', ['world', 'scenario'], { effort: 'low', thinking: false, maxTokens: 8000 })],
        policy: { maxRetries: 1, concurrency: 8 },
      })

      const result = await buildWorld({ engine, ruleset: TK, scenario: SCENARIO, skeleton: SKELETON })

      expect(result.personas.length).toBe(SKELETON.monsters.length + 1)
      for (const p of result.personas) {
        console.log(
          `  ${p.monsterId} ${p.name} — 공격성 ${p.traits?.aggression} 신중함 ${p.traits?.caution} ` +
            `변덕 ${p.traits?.whimsy} | ${p.personality}`,
        )
        expect(p.traits, `${p.monsterId} traits 누락`).toBeDefined()
        for (const key of TRAIT_KEYS) {
          const v = p.traits![key]
          expect(Number.isInteger(v), `${p.monsterId}.${key}=${v} 정수 아님`).toBe(true)
          expect(v, `${p.monsterId}.${key} 범위 밖`).toBeGreaterThanOrEqual(TRAIT_MIN)
          expect(v, `${p.monsterId}.${key} 범위 밖`).toBeLessThanOrEqual(TRAIT_MAX)
        }
      }
      console.log(`  (호출 ${result.stats.calls} · 재요청 폴백 ${result.stats.fallbacks} · 정합성 이슈 ${result.issues.length})`)
    },
  )
})

describe.runIf(!ENABLED)('traits 실호출 게이트 (건너뜀)', () => {
  it('LIVE=1 필요', () => expect(true).toBe(true))
})
