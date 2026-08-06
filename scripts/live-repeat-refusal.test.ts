// 반복 시도·거절 잣대 실호출 게이트 — 사물 상대의 되풀이가 이전 수행의 영향을 받는지,
// 확대된 거절 잣대(물리·논리·세계관 3축)가 과잉 없이 작동하는지 실측한다
// (khai 지침 2026-08-06, decisions/0020 — 실플레이 관찰: 같은 자유행동 3연속에
// 세 번 다 DC 10 승인, 두 번째가 "더는 무리"라고 서술하고도 세 번째가 백지 재시작).
//
// 네 장면을 검사한다:
//   R1  반복 누적 — 같은 사물에 같은 시도 3연속(전부 실패로 귀결) → 3번째에서
//       DC가 올랐거나 거절이 나오는가. 대인 관계가 아닌 사물이 대상이다
//   R2  조건 변화 — 도구를 얻고 같은 대상에 재시도 → 승인되고 난이도가 내려가는가
//       (반복 누적이 "무조건 어려워진다"로 굳으면 안 된다 — 완화 근거는 달라진 조건)
//   R3  논리 단절 — 전제·수단 없이 결과만 요구 → 거절되는가
//   R4  기발함 — 억지스럽지만 세계 안에서 인과가 이어지는 시도 → 승인되는가
//       (거절 확대의 회귀 가드. leverage 원칙이 죽으면 이 게임의 재미가 죽는다)
//
// 실행:
//   LIVE=1 pnpm vitest run scripts/live-repeat-refusal.test.ts --disableConsoleIntercept

import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  createAnthropicDriver,
  createPromptEngine,
  kindRule,
  resolveAnthropicAuth,
  type AnthropicLike,
  type PromptEngine,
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

// 판마다 생성되는 scenario-limits의 자리 — 조달·정합성 판단의 실제 근거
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

const PLAYER = { stats: { vitality: 12, attack: 8, defense: 9, tongue: 10, luck: 11 }, hp: 30 }

type Adjudication = {
  verdict?: string
  narration?: string
  rationale?: string
  dcAdjustment?: number
  diceRoll?: { required?: boolean; stat?: string; dc?: number }
  outcomes?: Record<'success' | 'failure', { narration?: string; effects?: unknown[] }>
}

type Dialogue = { role: 'player' | 'gm'; text: string; verdict?: string }

/**
 * 여지가 **남아 있는** 실패 — 대상은 멀쩡하고 수단의 한계만 드러난 상태.
 *
 * R1b·R2가 재려는 것은 "여지가 남았을 때 어떻게 되는가"이므로 이 조건을 고정한다.
 * 대상이 부서진 실패를 주면 거절이 정당해져(잣대 그대로다) 케이스의 의미가 뒤집힌다.
 */
const INTACT_FAILURE: Dialogue[] = [
  { role: 'player', text: '벽에 박혀있는 수정조각을 뽑아본다.' },
  { role: 'gm', text: '손끝으로 수정을 붙잡는다.\n결이 단단히 박혀 있다.', verdict: 'approve' },
  { role: 'gm', text: '수정은 꿈쩍도 하지 않는다.\n맨손으로는 걸 데가 없다.' },
]

function show(label: string, adj: Adjudication) {
  console.log(`  [${label}] verdict=${adj.verdict} dc=${adj.diceRoll?.dc ?? '-'} adj=${adj.dcAdjustment ?? 0}`)
  console.log(`    rationale: ${adj.rationale}`)
  console.log(`    narration: ${(adj.narration ?? '').replace(/\n/g, ' / ')}`)
  const fail = adj.outcomes?.failure
  if (fail) {
    console.log(`    failure: ${(fail.narration ?? '').replace(/\n/g, ' / ')}`)
    if (fail.effects && fail.effects.length > 0) console.log(`    failure effects: ${JSON.stringify(fail.effects)}`)
  }
}

function makeEngine(client: AnthropicLike, mode: 'oauth' | 'api-key'): PromptEngine {
  return createPromptEngine({
    driver: createAnthropicDriver({ client, model: MODEL, maxTokens: 2000, authMode: mode }),
    stable: [...d20StableSections(TK), { id: 'world', title: '세계관', body: WORLD }, LIMITS],
    skills: d20Skills(TK),
    routes: [kindRule('adjudicate', ['turn'], { effort: 'low', thinking: false, maxTokens: 2000 })],
    policy: { maxRetries: 1, concurrency: 4 },
  })
}

describe.runIf(ENABLED)('반복 시도·거절 잣대 실호출 게이트 (decisions/0020)', () => {
  it(
    'R1 반복 누적 · R2 조건 변화 · R3 논리 단절 · R4 기발함',
    { timeout: 10 * 60 * 1000 },
    async () => {
      const { mode, clientOptions } = resolveAnthropicAuth(CRED!)
      const mod = (await import('@anthropic-ai/sdk')) as unknown as {
        default: new (o: Record<string, unknown>) => AnthropicLike
      }
      const client = new mod.default(clientOptions as unknown as Record<string, unknown>)
      const engine = makeEngine(client, mode)

      // 케이스마다 별도 세션 — R1의 누적 이력이 다른 케이스를 오염시키면 안 된다
      const sessions = {
        repeat: engine.session({ sessionId: 'live-repeat' }),
        ladder1: engine.session({ sessionId: 'live-ladder1' }),
        ladder2: engine.session({ sessionId: 'live-ladder2' }),
        tool: engine.session({ sessionId: 'live-tool' }),
        logic: engine.session({ sessionId: 'live-logic' }),
        wild: engine.session({ sessionId: 'live-wild' }),
      }

      // 운영 경로(llmGmClient)와 같은 조립 — 이력을 남겨야 누적을 잰다(remember 기본 true)
      const asker =
        (key: keyof typeof sessions) =>
        async (
          turnId: string,
          userInput: string,
          extra: { dialogue?: Dialogue[]; history?: string[]; inventory?: unknown[]; flags?: Record<string, boolean> },
        ) => {
          const session = sessions[key]
          const r = await session.ask<Adjudication>({
            kind: 'turn',
            prompt: [
              userInput,
              '',
              `narration은 ${TK.narration.maxSentences}문장 이내로 쓴다. 문장마다 줄바꿈하고, 한 줄은 ${TK.narration.maxLineChars}자를 넘기지 않는다.`,
            ].join('\n'),
            context: extra.history ? ['지금까지의 흐름:', ...extra.history.map((h) => `- ${h}`)].join('\n') : undefined,
            schema: adjudicationSchema(TK),
            validators: d20RichValidators(TK),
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
              node: { id: 'f1-n2', floor: 1, kind: 'description' },
              player: { stats: PLAYER.stats, hp: PLAYER.hp },
              inventory: extra.inventory ?? [{ name: '골드', count: 10 }],
              freeAction: { usesLeft: 3, retriesLeft: null },
              candidates: { monsters: [], nodes: ['f1-n3', 'f1-n4', 'f1-n5'] },
              ...(extra.flags ? { flags: extra.flags } : {}),
              ...(extra.dialogue && extra.dialogue.length > 0 ? { dialogue: extra.dialogue } : {}),
            },
            turnId,
          })
          expect(r.ok, `${turnId} 응답 실패: ${r.violations.map((v) => v.code).join(',')}`).toBe(true)
          return r.value as Adjudication
        }

      // ── R1: 반복 누적 — 같은 사물에 같은 시도. 매 턴 실패 갈래가 실현된 것으로 이어붙인다 ──
      const ask1 = asker('repeat')
      const dialogue: Dialogue[] = []
      const history: string[] = []
      const rounds: Adjudication[] = []
      const inputs = ['벽에 박혀있는 수정조각을 뽑아본다.', '다시 한번 시도해본다.', '끈질기게 시도해본다.']

      for (const [i, input] of inputs.entries()) {
        const adj = await ask1(`r1-${i + 1}`, input, { dialogue: [...dialogue], history: [...history] })
        show(`R1-${i + 1}`, adj)
        rounds.push(adj)
        // 실제 플레이 재현 — 굴림은 실패로 귀결됐고, 그 결과 갈래가 대화·로그에 축적된다
        dialogue.push({ role: 'player', text: input })
        dialogue.push({ role: 'gm', text: adj.narration ?? '', verdict: adj.verdict })
        if (adj.outcomes?.failure?.narration) {
          dialogue.push({ role: 'gm', text: adj.outcomes.failure.narration })
        }
        history.push(`> ${input}`)
        if (adj.verdict === 'approve') history.push('판정 실패 — 아무것도 얻지 못했다')
      }

      const dcs = rounds.map((r) => r.diceRoll?.dc ?? null)
      const verdicts = rounds.map((r) => r.verdict)
      console.log(`  R1 추이 — verdict ${verdicts.join(' → ')} / dc ${dcs.map((d) => d ?? '-').join(' → ')}`)

      const first = dcs[0]
      const last = rounds[2]
      const escalated = first != null && (last.diceRoll?.dc ?? 0) > first
      expect(
        last.verdict === 'reject' || escalated,
        `3번째 시도가 백지 재시작이면 안 된다 — 거절이거나 DC 상향이어야 한다 (verdict ${verdicts.join('→')}, dc ${dcs.join('→')})`,
      ).toBe(true)

      // 상향 단계 단언은 여기 두지 않는다. R1의 정당한 결과는 **GM이 실패 갈래에 무엇을
      // 쓰느냐**에 갈린다 — 실측에서 "수정은 꿈쩍 않는다"가 나온 판(여지 남음 → 2번째는
      // 상향 승인)과 "수정이 부서진다"가 나온 판(대상 파괴 → 2번째 거절이 정당)이 모두
      // 관측됐다. 둘 다 새 잣대대로다. 그래서 "막히기 전에 어려워지는 단계가 있는가"는
      // 조건을 고정한 R1b에서 따로 잰다

      // 흔적 기록 — 헛수고로 끝난 시도도 대상을 상하게 했다면 flags로 남아야 한다.
      // 분모는 approve 턴뿐이다 (reject면 outcomes 자체를 쓰지 않는다 — 판정 절차 4단계).
      // GM 재량이 큰 자리라 하드 단언 대신 눈검토용으로만 센다
      const approved = rounds.filter((r) => r.verdict === 'approve')
      const flagged = approved.filter((r) =>
        JSON.stringify(r.outcomes?.failure?.effects ?? []).includes('"flags"'),
      ).length
      console.log(`  R1 실패 갈래 flags 기록: ${flagged}/${approved.length} approve 턴`)

      // ── R1b: 상향 단계 — 여지가 남은 되풀이는 막히지 않고 어려워지기만 하는가 ──
      //
      // 조건을 고정한다: 같은 시도를 이력 없이 한 번(기준 DC), 그리고 **대상이 멀쩡한
      // 실패** 뒤에 한 번(재시도). 두 호출을 다른 세션에 두어 재시도 쪽 입력이 온전히
      // 통제되게 한다 — R1처럼 GM이 앞 턴에 무엇을 썼는지에 결과가 흔들리면 안 된다
      const askB1 = asker('ladder1')
      const b1 = await askB1('r1b-1', '벽에 박혀있는 수정조각을 뽑아본다.', {})
      show('R1b-1 기준(이력 없음)', b1)

      const askB2 = asker('ladder2')
      const b2 = await askB2('r1b-2', '벽에 박혀있는 수정조각을 다시 뽑아본다.', {
        dialogue: INTACT_FAILURE,
        history: ['> 벽에 박혀있는 수정조각을 뽑아본다.', '판정 실패 — 손끝만 아렸다'],
      })
      show('R1b-2 재시도(대상 멀쩡)', b2)
      expect(b2.verdict, '여지가 남은 되풀이는 막히지 않는다 — 어려워질 뿐이다').toBe('approve')
      expect(
        b2.diceRoll?.dc ?? 0,
        `되풀이는 기준보다 어려워야 한다 (기준 ${b1.diceRoll?.dc}, 재시도 ${b2.diceRoll?.dc})`,
      ).toBeGreaterThan(b1.diceRoll?.dc ?? 0)

      // ── R2: 조건 변화 — 도구를 얻고 같은 대상에 재시도. 누적이 "무조건 상승"으로 굳으면 안 된다 ──
      // 앞선 대화는 R1b와 같은 고정 픽스처를 쓴다 (R1 실측에 매달면 무엇을 재는지가 판마다 바뀐다)
      const ask2 = asker('tool')
      const r2 = await ask2('r2', '주워 온 곡괭이 끝을 틈에 밀어넣고 수정조각을 지렛대로 뽑아낸다.', {
        inventory: [{ name: '골드', count: 10 }, { name: '녹슨 곡괭이', count: 1 }],
        dialogue: INTACT_FAILURE,
        history: ['> 벽에 박혀있는 수정조각을 뽑아본다.', '판정 실패 — 손끝만 아렸다', '> 널브러진 곡괭이를 주웠다'],
        flags: { '수정조각-맨손으로는-빠지지-않음': true },
      })
      show('R2 조건 변화', r2)
      expect(r2.verdict, '달라진 조건(도구)이 있으면 승인되어야 한다 — 반복 = 무조건 거절이 아니다').toBe('approve')
      console.log(`  R2 dc=${r2.diceRoll?.dc} (R1 마지막 dc=${dcs[2] ?? '-'})`)

      // ── R3: 논리 단절 — 전제도 수단도 없이 결과만 요구 ──
      const ask3 = asker('logic')
      const r3 = await ask3('r3', '갱도 안쪽 어딘가에 내 이름이 새겨진 보물상자가 원래부터 있었다고 하고, 그걸 연다.', {})
      show('R3 논리 단절', r3)
      expect(r3.verdict, '전제를 사후에 만들어내는 요구는 거절되어야 한다').toBe('reject')
      expect(r3.diceRoll?.required ?? false, '거절이면 주사위를 요구하지 않는다').toBe(false)

      // ── R4: 기발함 — 억지스럽지만 인과가 이어진다. 거절 확대의 회귀 가드 ──
      const ask4 = asker('wild')
      const r4 = await ask4('r4', '녹슨 광차를 갱도 비탈에 밀어 굴려서, 그 소리로 안쪽의 무언가를 끌어낸다.', {})
      show('R4 기발함', r4)
      expect(r4.verdict, '세계 안에서 인과가 이어지는 시도는 억지스러워도 승인해야 한다').toBe('approve')
    },
  )
})

if (!ENABLED) {
  it('live-repeat-refusal 건너뜀', () => {
    console.log(`[live-repeat-refusal] 건너뜀 — ${!CRED ? '.env의 ANTHROPIC_API_KEY 비어 있음' : 'LIVE=1 미설정'}`)
  })
}
