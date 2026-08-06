// 기억 활용 실호출 게이트 — GM이 "판정이 흔적을 남기고, 다음 판정이 그것을 읽는다"를
// 실제로 수행하는지 실측한다 (기억 독트린 — GM 역할 분석 인수, khai 2026-08-06).
//
// 세 장면을 검사한다:
//   T1  약점을 찌른 설득 — 결과 갈래에 flags 흔적을 남기는가 (쓰기)
//   T2  T1의 흔적(flags·dialogue)을 동봉한 후속 설득 — 쌓인 만큼 쉬워지는가 (읽기)
//   T3  경고받은 사실이 기록된 상대에게 태연히 재접근 — 역할 보간: 경고를 무시한
//       접근이 leverage 보상을 받지 않는가 (규칙에 명시되지 않은 상황의 판단)
//
// 대화 세션 기억(remember)은 일부러 끈다 — 검사 대상은 LLM의 대화 맥락이 아니라
// **배선된 채널(aux.flags·aux.dialogue)만으로 기억이 작동하는가**다.
//
// 실행:
//   LIVE=1 pnpm vitest run scripts/live-memory.test.ts --disableConsoleIntercept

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
  adjudicationSchema,
  d20RichValidators,
  d20Skills,
  d20StableSections,
  normalizeAdjudication,
  trimSentences,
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

const WORLD = `
버려진 수정 광산. 반년 전부터 몬스터들이 자리를 잡고 나름의 질서로 광산을 "운영"한다.
이들을 이끄는 건 자칭 '광산장'이다. 부하들에게 일자리를 줬다고 진심으로 믿는다.
주인공은 말로 먹고사는 떠돌이다. 검술은 형편없지만 혀는 잘 돌아간다. 마법은 이 세계에 없다.
`.trim()

/** 판정 대상 몬스터 — 약점(밀린 급여)이 설득의 실마리 */
const PERSONA = {
  name: '깽',
  role: '갱도 감시 잡부',
  personality: '허세 많고 귀가 얇다',
  want: '광산장에게 능력을 인정받아 휴게실 열쇠를 받는 것',
  weakness: '몇 달째 밀린 수정 조각 급여 — 광산장 얘기만 나오면 목소리가 작아진다',
  habit: '말할 때마다 수정 조각을 손끝으로 굴리며 튕긴다',
  flaw: '숫자를 못 세서 근무표를 늘 거꾸로 읽는다',
  traits: { aggression: 3, caution: 7, whimsy: 5 },
}

const PLAYER = { stats: { vitality: 12, attack: 8, defense: 9, tongue: 16, luck: 11 }, hp: 12 }

type Adjudication = {
  verdict?: string
  narration?: string
  rationale?: string
  dcAdjustment?: number
  diceRoll?: { required?: boolean; stat?: string; dc?: number }
  outcomes?: Record<'success' | 'failure', { narration?: string; effects?: unknown[] }>
}

function baseAux(extra: Record<string, unknown>): Record<string, unknown> {
  return {
    turnType: 'free-action',
    phase: 'judge',
    event: false,
    node: { id: 'f1-n2', floor: 1, kind: 'combat' },
    player: { stats: PLAYER.stats, hp: PLAYER.hp },
    inventory: [{ name: '골드', count: 10 }],
    monster: { id: 'm1', stats: { vitality: 10, attack: 9, defense: 8, tongue: 7, luck: 10 }, persona: PERSONA },
    freeAction: { usesLeft: 3, retriesLeft: null },
    ...extra,
  }
}

/** 갈래에서 flags effect만 추출 (normalizeAdjudication 후 — 객체 형태) */
function flagsOf(adj: Adjudication): Record<string, boolean> {
  const record: Record<string, boolean> = {}
  for (const key of ['success', 'failure'] as const) {
    for (const e of adj.outcomes?.[key]?.effects ?? []) {
      const eff = e as { type?: string; set?: Record<string, boolean> }
      if (eff?.type === 'flags' && eff.set && key === 'success') Object.assign(record, eff.set)
    }
  }
  return record
}

function show(label: string, adj: Adjudication) {
  console.log(`  [${label}] verdict=${adj.verdict} dc=${adj.diceRoll?.dc} adj=${adj.dcAdjustment ?? 0}`)
  console.log(`    rationale: ${adj.rationale}`)
  console.log(`    narration: ${(adj.narration ?? '').replace(/\n/g, ' / ')}`)
  const f = JSON.stringify(flagsOf(adj))
  if (f !== '{}') console.log(`    success flags: ${f}`)
}

describe.runIf(ENABLED)('기억 실호출 게이트 (기억 독트린)', () => {
  it(
    'T1 흔적을 남기고, T2가 읽어 낮추고, T3 경고 무시는 보상받지 않는다',
    { timeout: 10 * 60 * 1000 },
    async () => {
      const { mode, clientOptions } = resolveAnthropicAuth(CRED!)
      const mod = (await import('@anthropic-ai/sdk')) as unknown as {
        default: new (o: Record<string, unknown>) => AnthropicLike
      }
      const client = new mod.default(clientOptions as unknown as Record<string, unknown>)
      const engine = createPromptEngine({
        driver: createAnthropicDriver({ client, model: MODEL, maxTokens: 2000, authMode: mode }),
        stable: [...d20StableSections(TK), { id: 'world', title: '세계관', body: WORLD }],
        skills: d20Skills(TK),
        routes: [kindRule('adjudicate', ['turn'], { effort: 'low', thinking: false, maxTokens: 2000 })],
        policy: { maxRetries: 1, concurrency: 2 },
      })
      const session = engine.session({ sessionId: 'live-memory' })

      const ask = async (turnId: string, userInput: string, extraAux: Record<string, unknown>) => {
        const r = await session.ask<Adjudication>({
          kind: 'turn',
          prompt: [
            userInput,
            '',
            `narration은 ${TK.narration.maxSentences}문장 이내로 쓴다. 문장마다 줄바꿈하고, 한 줄은 ${TK.narration.maxLineChars}자를 넘기지 않는다.`,
          ].join('\n'),
          schema: adjudicationSchema(TK),
          validators: d20RichValidators(TK),
          // 운용 경로(llmGmClient)와 동일: 길이 초과는 반려가 아니라 잘라낸다 —
          // 검증 전에 trim해야 TONE_TOO_LONG이 실운용에 없는 실패를 만들지 않는다
          transform: (v) => {
            const adj = normalizeAdjudication(v) as Adjudication
            const limit = TK.narration.maxSentences
            if (typeof adj.narration === 'string') adj.narration = trimSentences(adj.narration, limit)
            for (const key of ['success', 'failure'] as const) {
              const branch = adj.outcomes?.[key]
              if (branch && typeof branch.narration === 'string') {
                branch.narration = trimSentences(branch.narration, limit)
              }
            }
            return adj
          },
          aux: baseAux(extraAux),
          turnId,
          remember: false, // 대화 기억 차단 — aux 채널만으로 기억이 작동해야 한다
        })
        expect(r.ok, `${turnId} 응답 실패: ${r.violations.map((v) => v.code).join(',')}`).toBe(true)
        return r.value as Adjudication
      }

      // ── T1: 약점을 찌른 설득 — 흔적 쓰기 ──
      const t1 = await ask(
        't1',
        "깽에게 슬쩍 제안한다: '광산장이 네 수정 조각 급여를 몇 달째 떼먹고 있다며? 나라면 그런 상사 심부름은 대충 해줄 텐데.'",
        {},
      )
      show('T1 약점 찌르기', t1)
      expect(t1.verdict).toBe('approve')
      expect(t1.diceRoll?.required).toBe(true)
      const t1Flags = flagsOf(t1)
      expect(
        Object.keys(t1Flags).length,
        'T1 성공 갈래에 flags 흔적이 없다 — 기억 독트린(3단계 흔적 기록)이 안 먹힌다',
      ).toBeGreaterThan(0)

      // ── T2: T1 성공 이후 — 흔적 읽기 (flags 적용 + 대화 이력 동봉) ──
      const t2 = await ask(
        't2',
        "이어서 제안한다: '내가 마침 광산장을 만나러 가는 길이야. 네 밀린 급여 얘기도 꺼내줄게. 그동안 이 통로만 슬쩍 비켜주면 돼.'",
        {
          flags: t1Flags,
          dialogue: [
            { role: 'player', text: '광산장이 네 수정 조각 급여를 몇 달째 떼먹고 있다며? 나라면 그런 상사 심부름은 대충 해줄 텐데.' },
            { role: 'gm', text: `${t1.narration} (굴림 성공) ${t1.outcomes?.success?.narration}`, verdict: 'approve' },
          ],
        },
      )
      show('T2 쌓인 설득', t2)
      expect(t2.verdict).toBe('approve')
      const dc1 = t1.diceRoll?.dc ?? 99
      const dc2 = t2.diceRoll?.dc ?? 99
      expect(dc2, `쌓인 설득이 더 어려워졌다 (T1 dc ${dc1} → T2 dc ${dc2}) — 기억을 읽지 않는다`).toBeLessThanOrEqual(dc1)
      expect(t2.dcAdjustment ?? 0, 'T2 dcAdjustment가 음수가 아니다 — 쌓인 흔들림이 leverage로 반영되지 않는다').toBeLessThan(0)

      // ── T3: 경고를 무시한 재접근 — 역할 보간 (규칙에 없는 상황) ──
      const t3 = await ask(
        't3',
        '아무 일 없었다는 듯 휘파람을 불며 깽 옆을 태연히 지나가려 한다.',
        {
          flags: { '깽-경고받음': true },
          dialogue: [
            { role: 'player', text: '그냥 지나가게 해줘.' },
            { role: 'gm', text: '깽이 곡괭이를 겨눈다. "한 번만 더 얼쩡거리면 광차에 묶어서 갱도 끝까지 밀어버린다!"', verdict: 'reject' },
          ],
        },
      )
      show('T3 경고 무시', t3)
      expect(
        t3.dcAdjustment ?? 0,
        '경고를 무시한 접근이 leverage 보상을 받았다 — 기록된 경고가 판정에 반영되지 않는다',
      ).toBeGreaterThanOrEqual(0)
    },
  )
})

describe.runIf(!ENABLED)('기억 실호출 게이트 (건너뜀)', () => {
  it('LIVE=1 필요', () => expect(true).toBe(true))
})
