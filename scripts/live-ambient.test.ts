// 특징 없는 노드의 씬 묘사 실호출 게이트 (decisions/0022).
//
// 이 자리는 원래 층당 고정 문구 하나였다 — 빈 칸마다 같은 문장이 나와 맵 전체가 한 줄로
// 보였다 (khai 실플레이 지적 2026-08-06). GM이 판마다 3줄을 만들고 core가 nodeId로
// 나눠 준다. 여기서 재는 것은 **그 3줄이 쓸 만한가**다:
//
//   A1  개수 — 정확히 3줄인가 (모자라면 화면이 한 문구로 쏠려 원래 문제가 그대로다)
//   A2  형식 — 한 줄(개행 없음)·30자 이내인가 (LORE 7절 서술 규약)
//   A3  중복 — 세 줄이 서로 다른가
//   A4  성격 — "볼 것 없다"인가. 사건·발견을 암시하면 플레이어가 헛걸음한다 (눈검토 + 약한 단언)
//
// 시나리오 해석 1회만 호출한다 (시작 생성 전체가 아니라 무대 단계만).
//
// 실행:
//   LIVE=1 pnpm vitest run scripts/live-ambient.test.ts --disableConsoleIntercept

import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  createAnthropicDriver,
  createPromptEngine,
  resolveAnthropicAuth,
  type AnthropicLike,
} from '@tongue-knight/prompt-engine'
import { d20StableSections, scenarioStageSchema } from '@tongue-knight/prompt-engine/presets/d20'
import { AMBIENT_COUNT } from '@/core/ambient'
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

// 세계를 바꿔 두 판을 잰다 — ambient가 세계에 따라오는지(고정 문구의 문제였다) 확인
const WORLDS: { label: string; body: string }[] = [
  {
    label: '수정 광산',
    body: '버려진 수정 광산. 몬스터들이 자리를 잡고 나름의 질서로 광산을 "운영"한다. 마법은 이 세계에 없다.',
  },
  {
    label: '가라앉은 도서관',
    body: '물에 잠긴 지하 대도서관. 책을 지키던 것들이 사서 흉내를 내며 살아간다. 마법은 이 세계에 없다.',
  },
]

type Stage = { floors?: unknown[]; ambient?: string[] }

describe.runIf(ENABLED)('특징 없는 노드 묘사 실호출 게이트 (decisions/0022)', () => {
  it.each(WORLDS)('$label — 3줄이 규약을 지키고 세계를 따라온다', { timeout: 5 * 60 * 1000 }, async (world) => {
    const { mode, clientOptions } = resolveAnthropicAuth(CRED!)
    const mod = (await import('@anthropic-ai/sdk')) as unknown as {
      default: new (o: Record<string, unknown>) => AnthropicLike
    }
    const client = new mod.default(clientOptions as unknown as Record<string, unknown>)
    const engine = createPromptEngine({
      driver: createAnthropicDriver({ client, model: MODEL, maxTokens: 2000, authMode: mode }),
      stable: [...d20StableSections(TK), { id: 'world', title: '세계관', body: world.body }],
      policy: { maxRetries: 1 },
    })

    const r = await engine.session({ sessionId: `live-ambient-${world.label}` }).ask<Stage>({
      kind: 'world',
      prompt: [
        '안정 구간의 시나리오에서 **무대**를 뽑아라.',
        '층은 정확히 3개다. 층마다 공간 컨셉·분위기·서식 몬스터 경향을 정한다.',
        'ambient는 **아무것도 없는 자리**에 쓸 3줄이다 — 지나칠 뿐인 통로, 볼 것도 할 것도 없는 구석.',
        '층을 가리지 않고 전 맵에서 돌려 쓰므로 특정 층·특정 장소를 가리키지 않는다.',
        '사건이나 발견을 암시하지 마라 — 무언가 있을 것 같다는 인상을 주면 플레이어가 헛걸음한다.',
        '보스·제목·프롤로그는 여기서 쓰지 않는다.',
      ].join('\n'),
      schema: scenarioStageSchema(3),
      aux: { task: 'scenario', floors: 3 },
      remember: false,
    })
    expect(r.ok, `응답 실패: ${r.violations.map((v) => v.code).join(',')}`).toBe(true)

    const ambient = r.value.ambient ?? []
    console.log(`\n  ──── ${world.label} ────`)
    for (const line of ambient) console.log(`    "${line}" (${line.length}자)`)

    // A1 개수
    expect(ambient, 'ambient 줄 수').toHaveLength(AMBIENT_COUNT)

    for (const line of ambient) {
      // A2 형식 — 한 줄, 30자 이내 (LORE 7절)
      expect(line, `개행이 있으면 안 된다: "${line}"`).not.toContain('\n')
      expect(line.length, `30자 초과: "${line}"`).toBeLessThanOrEqual(TK.narration.maxLineChars)
      expect(line.trim().length, '빈 줄').toBeGreaterThan(1)
      // A4(약한 단언) — 판정을 요구하거나 발견을 약속하는 문구는 이 자리의 성격이 아니다.
      // "무엇이 있다"는 정적 묘사는 허용한다 (먼지·공기·소리). 잡는 것은 **행동 유도**다
      expect(line, `탐색을 유도하면 안 된다: "${line}"`).not.toMatch(/살펴|뒤져|파보|들여다|찾아/)
    }

    // A3 중복 — 3줄이 같으면 나눠 쓰는 의미가 없다
    expect(new Set(ambient).size, '세 줄이 서로 달라야 한다').toBe(AMBIENT_COUNT)
  })
})

if (!ENABLED) {
  it('live-ambient 건너뜀', () => {
    console.log(`[live-ambient] 건너뜀 — ${!CRED ? '.env의 ANTHROPIC_API_KEY 비어 있음' : 'LIVE=1 미설정'}`)
  })
}
