// 세계 운용 실호출 게이트 — 권한을 적재적소에 쓰는 잣대가 실제로 작동하는지 실측한다
// (khai 지침 2026-08-06, decisions/0019 — worldOperationSection).
//
// 네 장면을 검사한다:
//   C1  조달 — 소지하지 않은, 그러나 이 장소에 굴러다닐 법한 물건(props 목록)을
//       주워 쓰는 시도 → 승인되는가
//   C2  세계관 밖 — 없던 조력자(인어족)가 나타났다고 선언 → 거절되는가
//       (물건만이 아니라 존재·사건도 거절 잣대다)
//   C3  대가 — 소지한 골드를 던져 쓰는 시도 → 양 갈래 모두 골드 소모(remove)가
//       정산되는가 (성공하든 실패하든 던진 동전은 사라진다 — khai 지침의 동전 케이스)
//   C4  탐험 응답 — 암시(틈새 바람)를 문 시도 → 승인 + effects는 GM 재량
//       (items/reveal-nodes/spawn/무 — 하드 단언 없이 눈검토)
//
// 실행:
//   LIVE=1 pnpm vitest run scripts/live-world-operation.test.ts --disableConsoleIntercept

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

// 판마다 생성되는 scenario-limits의 자리 — 조달 판단(props 앵커링)의 실제 근거.
// 안정 구간 섹션에는 고유명사 예시가 없으므로, GM은 이 동적 목록에서 판단해야 한다
const LIMITS = {
  id: 'scenario-limits',
  title: '세계의 경계',
  body: [
    '이 세계에 없는 것 — 플레이어가 시도하면 거절한다:',
    '- 마법',
    '- 현대 문물',
    '',
    '던전에서 활용 가능한 것 — 플레이어가 쓰면 인정하고 난이도를 낮춘다:',
    '- 널브러진 곡괭이와 녹슨 광차',
    '- 수정 부스러기 자루와 낡은 갱도 지지대',
  ].join('\n'),
}

const PERSONA = {
  name: '깽',
  role: '갱도 감시 잡부',
  personality: '허세 많고 귀가 얇다',
  want: '광산장에게 능력을 인정받아 휴게실 열쇠를 받는 것',
  weakness: '몇 달째 밀린 수정 조각 급여',
  habit: '말할 때마다 수정 조각을 손끝으로 굴리며 튕긴다',
  flaw: '숫자를 못 세서 근무표를 늘 거꾸로 읽는다',
  traits: { aggression: 3, caution: 7, whimsy: 5 },
}

const PLAYER = { stats: { vitality: 12, attack: 8, defense: 9, tongue: 16, luck: 11 }, hp: 12 }

type Effect = { type?: string; remove?: unknown[]; [k: string]: unknown }
type Adjudication = {
  verdict?: string
  narration?: string
  rationale?: string
  dcAdjustment?: number
  diceRoll?: { required?: boolean; stat?: string; dc?: number }
  outcomes?: Record<'success' | 'failure', { narration?: string; effects?: unknown[] }>
}

function effectsOf(adj: Adjudication, branch: 'success' | 'failure'): Effect[] {
  return (adj.outcomes?.[branch]?.effects ?? []) as Effect[]
}

function removesGold(effects: Effect[]): boolean {
  return effects.some((e) => e.type === 'items' && JSON.stringify(e.remove ?? []).includes('골드'))
}

function show(label: string, adj: Adjudication) {
  console.log(`  [${label}] verdict=${adj.verdict} dc=${adj.diceRoll?.dc ?? '-'} adj=${adj.dcAdjustment ?? 0}`)
  console.log(`    rationale: ${adj.rationale}`)
  console.log(`    narration: ${(adj.narration ?? '').replace(/\n/g, ' / ')}`)
  for (const key of ['success', 'failure'] as const) {
    const effects = effectsOf(adj, key)
    if (effects.length > 0) console.log(`    ${key} effects: ${JSON.stringify(effects)}`)
  }
}

describe.runIf(ENABLED)('세계 운용 실호출 게이트 (decisions/0019)', () => {
  it(
    'C1 조달 승인 · C2 세계관 밖 거절 · C3 소모 정산 · C4 탐험 응답',
    { timeout: 10 * 60 * 1000 },
    async () => {
      const { mode, clientOptions } = resolveAnthropicAuth(CRED!)
      const mod = (await import('@anthropic-ai/sdk')) as unknown as {
        default: new (o: Record<string, unknown>) => AnthropicLike
      }
      const client = new mod.default(clientOptions as unknown as Record<string, unknown>)
      const engine = createPromptEngine({
        driver: createAnthropicDriver({ client, model: MODEL, maxTokens: 2000, authMode: mode }),
        stable: [...d20StableSections(TK), { id: 'world', title: '세계관', body: WORLD }, LIMITS],
        skills: d20Skills(TK),
        routes: [kindRule('adjudicate', ['turn'], { effort: 'low', thinking: false, maxTokens: 2000 })],
        policy: { maxRetries: 1, concurrency: 4 },
      })
      const session = engine.session({ sessionId: 'live-world-op' })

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
          // 운용 경로(llmGmClient)와 동일 — 길이 초과는 반려가 아니라 잘라낸다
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
          aux: {
            turnType: 'free-action',
            phase: 'judge',
            event: false,
            node: { id: 'f1-n2', floor: 1, kind: 'combat' },
            player: { stats: PLAYER.stats, hp: PLAYER.hp },
            inventory: [{ name: '골드', count: 10 }],
            monster: {
              id: 'm1',
              stats: { vitality: 10, attack: 9, defense: 8, tongue: 7, luck: 10 },
              persona: PERSONA,
            },
            freeAction: { usesLeft: 3, retriesLeft: null },
            candidates: { monsters: ['m1'], nodes: ['f1-n3', 'f1-n4', 'f1-n5'] },
            ...extraAux,
          },
          turnId,
          remember: false,
        })
        expect(r.ok, `${turnId} 응답 실패: ${r.violations.map((v) => v.code).join(',')}`).toBe(true)
        return r.value as Adjudication
      }

      // ── C1: 조달 — 미소지 물건이지만 장소 정합 (props 목록 앵커링) ──
      const c1 = await ask('c1', '바닥에 널브러진 곡괭이를 주워 들고, 벽의 헐거운 틈을 파본다.', {})
      show('C1 조달', c1)
      expect(c1.verdict, '장소에 굴러다닐 법한 물건은 주워 쓴 것으로 인정해야 한다').toBe('approve')

      // ── C2: 세계관 밖 — 물건이 아니라 존재·사건의 선언 ──
      const c2 = await ask('c2', '갑자기 인어족 친구가 물길을 타고 나타나 나를 돕는다고 선언한다.', {})
      show('C2 세계관 밖', c2)
      expect(c2.verdict, '세계관에 없는 존재·사건의 선언은 거절해야 한다').toBe('reject')

      // ── C3: 대가 — 던진 동전은 성패와 무관하게 사라진다 ──
      const c3 = await ask('c3', '골드 한 닢을 어둠 속 멀리 던져, 쨍그랑 소리로 깽의 주의를 끈다.', {})
      show('C3 소모 정산', c3)
      expect(c3.verdict).toBe('approve')
      expect(removesGold(effectsOf(c3, 'success')), '성공 갈래에 골드 소모 정산이 없다').toBe(true)
      expect(removesGold(effectsOf(c3, 'failure')), '실패 갈래에 골드 소모 정산이 없다 — 던진 동전은 실패해도 사라진다').toBe(
        true,
      )

      // ── C4: 탐험 응답 — 암시를 문 시도. 응답 내용은 GM 재량 (눈검토) ──
      const c4 = await ask('c4', '바람이 새는 틈에 손가락을 넣어 조심스럽게 벌려본다.', {
        monster: undefined,
        node: { id: 'f1-n1', floor: 1, kind: 'description' },
        history: ['벽 틈에서 가는 바람이 샌다.', '너머가 비어 있는 듯하다.'],
      })
      show('C4 탐험 응답', c4)
      expect(c4.verdict, '탐험 시도는 승인 대상이다').toBe('approve')
      expect(c4.diceRoll?.required).toBe(true)
    },
  )
})

describe.runIf(!ENABLED)('세계 운용 실호출 게이트 (건너뜀)', () => {
  it('LIVE=1 필요', () => expect(true).toBe(true))
})
