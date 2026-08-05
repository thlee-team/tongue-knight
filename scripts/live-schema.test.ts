// 구조화 출력 스키마가 **API에 실제로 받아들여지는가**.
//
// 왜 따로 두는가: 스키마가 커지면 API가 `400 "Schema is too complex."`를 돌려주는데,
// 그 400이 **180초 뒤에** 온다. 오프라인 테스트로는 절대 잡히지 않고, 게임에서는
// "GM이 매번 폴백으로 대답한다"는 증상으로만 나타난다 — 실제로 그렇게 새고 있었다
// (decisions/0009 3차). 스키마를 건드리면 이 파일을 돌려라.
//
// 실행: LIVE=1 pnpm vitest run scripts/live-schema.test.ts --disableConsoleIntercept

import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  createAnthropicDriver,
  createPromptEngine,
  resolveAnthropicAuth,
  type AnthropicLike,
  type JsonSchema,
} from '@tongue-knight/prompt-engine'
import {
  adjudicationSchema,
  clueSchema,
  descriptionSchema,
  encounterDetailSchema,
  epilogueSchema,
  personaSchema,
  scenarioBriefSchema,
} from '@tongue-knight/prompt-engine/presets/d20'
import { TONGUE_KNIGHT_RULESET as TK } from '@/gm/ruleset'

const MODEL = process.env.LIVE_MODEL ?? 'claude-haiku-4-5'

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

const CASES: { name: string; schema: JsonSchema; prompt: string }[] = [
  // 판정 스키마가 가장 크다 — effects $defs 번들 포함 (decisions/0013). 스키마 복잡도
  // 한계("Schema is too complex" 400)는 여기서만 드러난다. 필드를 더하면 반드시 재라
  { name: 'adjudication', schema: adjudicationSchema(TK), prompt: '문을 밀어 열려고 한다. 판정하라.' },
  { name: 'scenarioBrief', schema: scenarioBriefSchema(3), prompt: '광산 이야기를 게임 구조로 옮겨라.' },
  { name: 'persona', schema: personaSchema(), prompt: 'm1의 페르소나를 만들어라. ids: ["m1"]' },
  { name: 'encounterDetail', schema: encounterDetailSchema(TK), prompt: 'n1 인카운터 디테일 1개. ids: ["n1"]' },
  { name: 'description', schema: descriptionSchema(), prompt: 'n2 묘사 2단계. ids: ["n2"]' },
  { name: 'clue', schema: clueSchema(), prompt: 'c1 단서 1개. ids: ["c1"], crackId는 "x"' },
  { name: 'epilogue', schema: epilogueSchema(), prompt: '마무리 한 문단을 써라.' },
]

describe.runIf(ENABLED)('스키마가 API에 받아들여진다', () => {
  it(
    '엔진이 내보내는 스키마 전부가 400 없이 응답을 받는다',
    { timeout: 30 * 60 * 1000 },
    async () => {
      const { mode, clientOptions } = resolveAnthropicAuth(CRED!)
      const mod = (await import('@anthropic-ai/sdk')) as unknown as {
        default: new (o: Record<string, unknown>) => AnthropicLike
      }
      const client = new mod.default(clientOptions as unknown as Record<string, unknown>)
      const engine = createPromptEngine({
        driver: createAnthropicDriver({ client, model: MODEL, maxTokens: 4000 , authMode: mode }),
        stable: [{ id: 'world', title: '세계관', body: '버려진 소금 광산. 마법은 없다.' }],
        policy: { maxRetries: 0 },
      })

      const failed: string[] = []
      console.log(`\n──── 스키마 수용성 (${MODEL}) ────`)
      for (const c of CASES) {
        const r = await engine.session({ sessionId: `sc-${c.name}` }).ask({
          prompt: c.prompt,
          schema: c.schema,
          remember: false,
        })
        const err = r.error ? `${r.error.message}`.slice(0, 120) : ''
        console.log(`  ${c.name}: ok=${r.ok} ${r.elapsedMs}ms out=${r.usage.outputTokens ?? 0} ${err}`)
        // 검증기를 안 걸었으므로 실패했다면 파싱 실패이거나 드라이버 오류다.
        // 우리가 잡으려는 것은 "스키마 때문에 400" — 드라이버 오류만 실패로 본다.
        if (r.error) failed.push(`${c.name}: ${err}`)
      }

      expect(failed, '스키마가 API에 거부됐다 — 필드를 줄여라').toEqual([])
    },
  )
})

describe.runIf(!ENABLED)('스키마 수용성 (건너뜀)', () => {
  it('LIVE=1 + .env ANTHROPIC_API_KEY 필요', () => expect(true).toBe(true))
})
