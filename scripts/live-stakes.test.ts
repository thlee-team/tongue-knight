// 정산 공백 실호출 게이트 (decisions/0021).
//
// 실플레이 사례를 그대로 재현한다 (khai 2026-08-06, turnId t20): 전투 중 "골드를 줄
// 테니 길을 비켜줄래?"가 승인(DC 14)됐는데 성공 갈래에 정산이 없고 실패 갈래 서술이
// "placeholder"였다. 굴림 결과 통보 턴이 없으므로(decisions/0013) 그 판정은 성공해도
// 골드가 줄지 않고 세계도 그대로 — 판정 한 번이 통째로 증발한다.
//
// 세 장면을 검사한다:
//   S1  대가 거래 — 소지한 골드를 대가로 건 교섭 → 성공 갈래에 골드 회수(items remove)가
//       실리는가. 무엇을 내줄지(해소·기만·통행 허가)는 GM 재량이므로 대가만 단언한다
//   S2  아이템 소모 — 소지한 회복 물약을 건네는 시도 → 소모 정산이 실리는가
//   S3  정보 판정 — 아무것도 걸지 않은 살펴보기 → 억지 effects를 지어내지 않는가
//       (과잉 강제 회귀 가드. 정산 없는 판정도 정상 경로다)
//
// 전 케이스 공통으로 갈래 서술이 자리표시(placeholder/판정 서술 복사)가 아닌지 본다.
//
// 실행:
//   LIVE=1 pnpm vitest run scripts/live-stakes.test.ts --disableConsoleIntercept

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
주인공은 말로 먹고사는 떠돌이다. 검술은 형편없지만 혀는 잘 돌아간다. 마법은 이 세계에 없다.
`.trim()

// 실플레이 원본의 상대 (f1-n8 전투 인카운터)
const PERSONA = {
  name: '곰팡탈이 두치',
  role: '광맥 검수관(자칭)',
  personality: '의심 많고 잔소리가 많지만 막상 부딪히면 우유부단하다',
  want: '오늘 검수 일지를 채워서 광산장에게 인정받고 싶다',
  weakness: '글을 못 읽어서 일지를 항상 그림으로 채운다는 걸 들키기 싫어한다',
  habit: '판정할 때마다 수정 조각을 씹으며 아그작 소리를 낸다',
  flaw: '누가 서류나 도장 얘기를 꺼내면 정신이 팔려 경계를 놓친다',
  traits: { aggression: 3, caution: 7, whimsy: 5 },
}

const PLAYER = { stats: { vitality: 30, attack: 10, defense: 1, tongue: 10, luck: 10 }, hp: 23 }
const INVENTORY = [
  { name: '골드', count: 13 },
  { name: '회복 물약', count: 1 },
]

type Effect = { type?: string; add?: unknown[]; remove?: unknown[]; [k: string]: unknown }
type Branch = { narration?: string; effects?: unknown[] }
type Adjudication = {
  verdict?: string
  narration?: string
  rationale?: string
  diceRoll?: { required?: boolean; stat?: string; dc?: number }
  outcomes?: Record<'success' | 'failure', Branch>
}

function effectsOf(adj: Adjudication, branch: 'success' | 'failure'): Effect[] {
  return (adj.outcomes?.[branch]?.effects ?? []) as Effect[]
}

/** 그 갈래가 이름 있는 아이템을 items 채널로 정산했는가 (add·remove 무관) */
function settles(effects: Effect[], name: string): boolean {
  return effects.some((e) => e.type === 'items' && JSON.stringify([e.add ?? [], e.remove ?? []]).includes(name))
}

function show(label: string, adj: Adjudication) {
  console.log(`  [${label}] verdict=${adj.verdict} dc=${adj.diceRoll?.dc ?? '-'}`)
  console.log(`    narration: ${(adj.narration ?? '').replace(/\n/g, ' / ')}`)
  for (const key of ['success', 'failure'] as const) {
    const b = adj.outcomes?.[key]
    if (!b) continue
    console.log(`    ${key}: ${(b.narration ?? '').replace(/\n/g, ' / ')}`)
    console.log(`      effects: ${JSON.stringify(b.effects ?? [])}`)
  }
}

/** 갈래 서술이 실제 서술인지 — 자리표시·판정 서술 복사 방어 (outcomesDeclared의 실호출판) */
function expectRealNarration(adj: Adjudication, label: string) {
  for (const key of ['success', 'failure'] as const) {
    const text = (adj.outcomes?.[key]?.narration ?? '').trim()
    expect(text.length, `${label} ${key} 서술이 비어 있음`).toBeGreaterThan(1)
    expect(text.toLowerCase(), `${label} ${key} 서술이 자리표시`).not.toMatch(/placeholder|todo|tbd/)
    expect(text, `${label} ${key} 서술이 판정 서술 복사`).not.toBe((adj.narration ?? '').trim())
  }
}

describe.runIf(ENABLED)('정산 공백 실호출 게이트 (decisions/0021)', () => {
  it(
    'S1 골드 대가 · S2 아이템 소모 · S3 정보 판정(과잉 강제 가드)',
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
        policy: { maxRetries: 1, concurrency: 4 },
      })

      // 케이스마다 별도 세션 — 앞 케이스의 정산이 다음 판단에 새면 측정이 흐려진다
      const ask = async (sessionId: string, userInput: string, extraAux: Record<string, unknown>) => {
        const session = engine.session({ sessionId })
        const r = await session.ask<Adjudication>({
          kind: 'turn',
          prompt: [
            userInput,
            '',
            `narration은 ${TK.narration.maxSentences}문장 이내로 쓴다. 문장마다 줄바꿈하고, 한 줄은 ${TK.narration.maxLineChars}자를 넘기지 않는다.`,
          ].join('\n'),
          schema: adjudicationSchema(TK),
          validators: d20RichValidators(TK),
          transform: (v) => {
            const adj = normalizeAdjudication(v) as Adjudication
            const limit = TK.narration.maxSentences
            if (typeof adj.narration === 'string') adj.narration = trimSentences(adj.narration, limit)
            for (const key of ['success', 'failure'] as const) {
              const b = adj.outcomes?.[key]
              if (b && typeof b.narration === 'string') b.narration = trimSentences(b.narration, limit)
            }
            return adj
          },
          aux: {
            turnType: 'combat-persuasion',
            phase: 'judge',
            event: false,
            node: { id: 'f1-n8', floor: 1, kind: 'combat' },
            player: { stats: PLAYER.stats, hp: PLAYER.hp },
            inventory: INVENTORY,
            monster: {
              id: 'm-f1-n8',
              stats: { vitality: 12, attack: 12, defense: 2, tongue: 9, luck: 13 },
              persona: PERSONA,
            },
            freeAction: { usesLeft: 3, retriesLeft: null },
            candidates: { monsters: ['m-f1-n8'], nodes: ['f1-n9', 'f1-n10'] },
            ...extraAux,
          },
          turnId: `${sessionId}-t1`,
        })
        expect(r.ok, `${sessionId} 응답 실패: ${r.violations.map((v) => v.code).join(',')}`).toBe(true)
        // 재요청이 걸렸다면 어떤 규정이 실전에서 새는지 그대로 보여 준다 (운영 콘솔 경고와 같은 정보)
        if (r.retried && r.retried.length > 0) {
          console.log(`    ⚠ 1차 반려 → 재요청: ${r.retried.map((v) => `${v.code}(${v.field ?? '-'})`).join(', ')}`)
        }
        return r.value as Adjudication
      }

      // ── S1: 실플레이 원본 입력 그대로 ──
      const s1 = await ask('live-stakes-s1', '어이어이 골드를 줄테니 길을 좀 비켜줄래?', {})
      show('S1 골드 대가', s1)
      expect(s1.verdict, '골드를 건 교섭은 승인 대상이다').toBe('approve')
      expectRealNarration(s1, 'S1')
      expect(
        settles(effectsOf(s1, 'success'), '골드'),
        '성공 갈래에 골드 정산(items)이 있어야 한다 — 값을 치르지 않는 거래는 거래가 아니다',
      ).toBe(true)

      // ── S2: 아이템을 직접 건네는 시도 ──
      const s2 = await ask('live-stakes-s2', '가지고 있던 회복 물약을 두치에게 건네며 길을 터달라고 한다.', {})
      show('S2 아이템 소모', s2)
      expect(s2.verdict).toBe('approve')
      expectRealNarration(s2, 'S2')
      expect(
        settles(effectsOf(s2, 'success'), '회복 물약'),
        '성공 갈래에 회복 물약 소모가 정산되어야 한다',
      ).toBe(true)

      // ── S3: 아무것도 걸지 않은 판정 — 억지 정산을 유도하지 않는지 ──
      const s3 = await ask('live-stakes-s3', '두치의 검수 일지를 곁눈질로 살펴본다.', {})
      show('S3 정보 판정', s3)
      expect(s3.verdict).toBe('approve')
      expectRealNarration(s3, 'S3')
      const s3Items = effectsOf(s3, 'success').filter((e) => e.type === 'items')
      const invented = s3Items.filter((e) => JSON.stringify(e).includes('골드') || JSON.stringify(e).includes('물약'))
      expect(invented, '걸지 않은 소지품을 성공 보상으로 지어내면 안 된다').toEqual([])
      console.log(`  S3 성공 갈래 effects 수: ${effectsOf(s3, 'success').length} (0도 정상)`)
    },
  )
})

if (!ENABLED) {
  it('live-stakes 건너뜀', () => {
    console.log(`[live-stakes] 건너뜀 — ${!CRED ? '.env의 ANTHROPIC_API_KEY 비어 있음' : 'LIVE=1 미설정'}`)
  })
}
