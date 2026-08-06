// 서술 형식 실호출 게이트 — GM이 씬 묘사·인카운터 intro를 줄 규정(LORE 7절:
// 한 문장=한 줄, 줄당 30자, 최대 4줄·4문장)대로 실제로 생성하는지 실측한다.
//
// 잣대의 강도는 규정의 성격을 따른다:
// - 문장 수·줄 수: 하드 (trim·프롬프트가 보장해야 하는 상한)
// - 문장마다 줄바꿈: 하드 (안 지켜지면 프롬프트를 고쳐야 한다 — 이 게이트의 존재 이유)
// - 줄 길이: 30자는 유도 목표라 소프트 — 35자(나레이션 패널 소프트랩 실측 경계)부터 실패
//
// 실행:
//   LIVE=1 pnpm vitest run scripts/live-narration.test.ts --disableConsoleIntercept

import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  createAnthropicDriver,
  createPromptEngine,
  kindRule,
  resolveAnthropicAuth,
  type AnthropicLike,
} from '@tongue-knight/prompt-engine'
import {
  buildWorld,
  countSentences,
  d20Skills,
  d20StableSections,
  type WorldSkeleton,
} from '@tongue-knight/prompt-engine/presets/d20'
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

const SCENARIO = `
버려진 수정 광산. 반년 전부터 몬스터들이 자리를 잡고 나름의 질서로 광산을 "운영"한다.
근무표도 있고 휴식 시간도 있지만 하는 짓은 대체로 엉성하다.
이들을 이끄는 건 자칭 '광산장'이다. 부하들에게 일자리를 줬다고 진심으로 믿는다.
주인공은 말로 먹고사는 떠돌이다. 검술은 형편없지만 혀는 잘 돌아간다. 마법은 이 세계에 없다.
`.trim()

/** 묘사·intro 표본에 집중한 최소 골격 — 비용 절약 (전체 판 규모는 live-worldbench) */
const SKELETON: WorldSkeleton = {
  floors: 1,
  monsters: [{ id: 'm-f1-1', floor: 1 }],
  boss: { id: 'boss-1', crackCount: 2 },
  encounters: [
    { nodeId: 'f1-n2', floor: 1, kind: 'combat' },
    { nodeId: 'f1-n4', floor: 1, kind: 'trap' },
  ],
  descriptions: [
    { nodeId: 'f1-n1', floor: 1, steps: 2 },
    { nodeId: 'f1-n3', floor: 1, steps: 1 },
    { nodeId: 'f1-n5', floor: 1, steps: 2 },
  ],
  clues: [],
}

/** 소프트랩 실측 경계 — 이보다 길면 패널에서 줄이 접혀 줄 상한이 깨진다 */
const HARD_LINE_CHARS = 35

function checkBlock(label: string, text: string) {
  const lines = text.split('\n').map((l) => l.trim()).filter((l) => l.length > 0)
  const sentences = countSentences(text)
  console.log(`  ${label} — ${sentences}문장 ${lines.length}줄`)
  for (const line of lines) console.log(`    │ ${line}  (${line.length}자)`)

  expect(sentences, `${label}: 문장 상한 초과`).toBeLessThanOrEqual(TK.narration.maxSentencesEvent)
  expect(lines.length, `${label}: 줄 상한 초과`).toBeLessThanOrEqual(TK.narration.maxLines)
  if (sentences >= 2) {
    expect(text, `${label}: 여러 문장인데 줄바꿈이 없다 — 프롬프트가 안 먹힌다`).toContain('\n')
  }
  for (const line of lines) {
    expect(line.length, `${label}: 줄이 소프트랩 경계(${HARD_LINE_CHARS}자)를 넘는다 — "${line}"`).toBeLessThanOrEqual(
      HARD_LINE_CHARS,
    )
    if (line.length > TK.narration.maxLineChars) {
      console.log(`    ⚠ ${TK.narration.maxLineChars}자 초과 (${line.length}자) — 유도 목표 미달, 경계 안이라 통과`)
    }
  }
}

describe.runIf(ENABLED)('서술 형식 실호출 게이트 (LORE 7절 줄 규정)', () => {
  it(
    '씬 묘사·인카운터 intro가 한 문장=한 줄, 4줄·4문장 이내로 나온다',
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

      expect(result.descriptions.length).toBe(SKELETON.descriptions.length)
      expect(result.encounters.length).toBe(SKELETON.encounters.length)

      for (const d of result.descriptions) {
        d.steps.forEach((s, i) => checkBlock(`${d.nodeId}.steps[${i}]`, s))
      }
      for (const e of result.encounters) {
        checkBlock(`${e.nodeId}.intro`, e.intro)
      }
      console.log(
        `  (호출 ${result.stats.calls} · 재요청 폴백 ${result.stats.fallbacks} · 정합성 이슈 ${result.issues.length})`,
      )
    },
  )
})

describe.runIf(!ENABLED)('서술 형식 실호출 게이트 (건너뜀)', () => {
  it('LIVE=1 필요', () => expect(true).toBe(true))
})
