// 대량 실증 하네스 — mock 기반, 결정론적.
//
// vitest 스위트는 회귀 게이트라 케이스 수를 묶어두었다. 이 스크립트는 그 범위를
// 수천 배로 늘려 룰마스터 검증기와 엔진이 대량 입력에서도 흔들리지 않는지 확인한다.
// 실패 시드는 그대로 재현 가능한 버그 리포트다.
//
// 평소에는 skip된다 (회귀 게이트는 vitest 스위트가 맡는다).
// 실행: STRESS=1 pnpm vitest run scripts/stress-eval.test.ts
//       STRESS=1 SCALE=10 pnpm vitest run scripts/stress-eval.test.ts

import { describe, expect, it } from 'vitest'
import { createMockDriver, createPromptEngine, runValidators } from '@tongue-knight/prompt-engine'
import { adjudicationSchema, d20GmValidators, d20StableSections } from '@tongue-knight/prompt-engine/presets/d20'
import { createSeededRng, randomInt, type Rng } from '../src/core/rng'
import { TONGUE_KNIGHT_RULESET as TK } from '../src/gm/ruleset'

const SCALE = Number(process.env.SCALE ?? '1')
const VALIDATORS = d20GmValidators(TK)
const SCHEMA = adjudicationSchema(TK)
const CTX = { sessionId: 'stress', turnId: 't' }

const NARRATIONS = [
  '코볼트가 곡괭이를 고쳐 쥔다. 갱도의 먼지가 가라앉는다.',
  '녹슨 광차가 삐걱인다. 그 아래에서 무언가 움직인 기척이 난다.',
  '몬스터가 당신의 말을 곱씹는다. 표정이 미묘하게 흔들린다.',
  '벽 틈으로 찬 바람이 새어 나온다. 저 너머에 공간이 있는 듯하다.',
  '고블린이 팔짱을 낀 채 당신을 위아래로 훑어본다.',
  '광부의 낡은 헬멧이 바닥에 굴러다닌다. 불빛은 꺼져 있다.',
]
const ABILITIES = TK.abilities.map((a) => a.key)

interface Report {
  name: string
  cases: number
  failures: { seed: number; detail: string }[]
  elapsedMs: number
}

function report(r: Report): boolean {
  const ok = r.failures.length === 0
  const mark = ok ? '✓' : '✗'
  console.log(`${mark} ${r.name}: ${r.cases}케이스 / 실패 ${r.failures.length} / ${r.elapsedMs}ms`)
  for (const f of r.failures.slice(0, 5)) console.log(`    seed=${f.seed} ${f.detail}`)
  if (r.failures.length > 5) console.log(`    … 외 ${r.failures.length - 5}건`)
  return ok
}

// ── 1. 유효 응답 대량 — 오탐이 하나도 없어야 한다 ───────────────────────────

function validResponses(count: number): Report {
  const t0 = Date.now()
  const failures: Report['failures'] = []
  for (let seed = 0; seed < count; seed++) {
    const rng: Rng = createSeededRng(seed)
    const kind = seed % 3
    const value =
      kind === 0
        ? { verdict: 'reject', narration: NARRATIONS[randomInt(rng, 0, NARRATIONS.length - 1)] }
        : {
            verdict: 'approve',
            narration: NARRATIONS[randomInt(rng, 0, NARRATIONS.length - 1)],
            diceRoll: {
              required: true,
              stat: ABILITIES[randomInt(rng, 0, ABILITIES.length - 1)],
              dc: randomInt(rng, TK.dc.min, TK.dc.max),
            },
            ...(kind === 2
              ? {
                  stateChanges: {
                    [TK.stateChange.numericKeys[randomInt(rng, 0, TK.stateChange.numericKeys.length - 1)]]:
                      randomInt(rng, -TK.stateChange.clamp, TK.stateChange.clamp),
                  },
                }
              : {}),
          }
    const v = runValidators(value, VALIDATORS, CTX)
    if (v.length > 0) failures.push({ seed, detail: `오탐 ${v.map((x) => x.code).join(',')} — ${JSON.stringify(value)}` })
  }
  return { name: '유효 응답 (오탐 0이어야 함)', cases: count, failures, elapsedMs: Date.now() - t0 }
}

// ── 2. 위반 응답 대량 — 전부 잡혀야 한다 ────────────────────────────────────

type Mutator = { code: string; apply: (rng: Rng) => Record<string, unknown> }

const MUTATORS: Mutator[] = [
  {
    code: 'ROLE_APPROVE_NEEDS_ROLL',
    apply: (rng) => ({ verdict: 'approve', narration: NARRATIONS[randomInt(rng, 0, 5)] }),
  },
  {
    code: 'ROLE_REJECT_HAS_ROLL',
    apply: (rng) => ({
      verdict: 'reject',
      narration: NARRATIONS[randomInt(rng, 0, 5)],
      diceRoll: { required: true, stat: 'tongue', dc: randomInt(rng, 1, 30) },
    }),
  },
  {
    code: 'RULE_DC_OUT_OF_RANGE',
    apply: (rng) => ({
      verdict: 'approve',
      narration: NARRATIONS[randomInt(rng, 0, 5)],
      diceRoll: { required: true, stat: 'tongue', dc: randomInt(rng, 31, 200) },
    }),
  },
  {
    code: 'RULE_UNKNOWN_ABILITY',
    apply: (rng) => ({
      verdict: 'approve',
      narration: NARRATIONS[randomInt(rng, 0, 5)],
      diceRoll: {
        required: true,
        stat: ['str', 'dex', 'wis', 'cha', 'int', 'con'][randomInt(rng, 0, 5)],
        dc: randomInt(rng, 1, 30),
      },
    }),
  },
  {
    code: 'RULE_CLAMP_EXCEEDED',
    apply: (rng) => ({
      verdict: 'approve',
      narration: NARRATIONS[randomInt(rng, 0, 5)],
      diceRoll: { required: true, stat: 'tongue', dc: 12 },
      stateChanges: { hp: randomInt(rng, TK.stateChange.clamp + 1, 100) * (randomInt(rng, 0, 1) ? 1 : -1) },
    }),
  },
  {
    code: 'RULE_UNKNOWN_STATE_KEY',
    apply: (rng) => ({
      verdict: 'approve',
      narration: NARRATIONS[randomInt(rng, 0, 5)],
      diceRoll: { required: true, stat: 'tongue', dc: 12 },
      stateChanges: { [['gold', 'mana', 'xp', 'level'][randomInt(rng, 0, 3)]]: 1 },
    }),
  },
  {
    code: 'ROLE_RESOLVES_OUTCOME',
    apply: (rng) => ({
      verdict: 'approve',
      narration: ['설득에 성공했다.', '판정은 실패했습니다.', '공격이 명중했다.', '고블린이 쓰러진다.'][
        randomInt(rng, 0, 3)
      ],
      diceRoll: { required: true, stat: 'tongue', dc: 12 },
    }),
  },
  {
    code: 'RULE_FORBIDDEN_CONCEPT',
    apply: (rng) => ({
      verdict: 'reject',
      narration: `${TK.forbiddenConcepts[randomInt(rng, 0, TK.forbiddenConcepts.length - 1)]}이 적용된다.`,
    }),
  },
  {
    code: 'TONE_META',
    apply: (rng) => ({
      verdict: 'reject',
      narration: `${TK.metaTerms[randomInt(rng, 0, TK.metaTerms.length - 1)]} 안내가 표시된다.`,
    }),
  },
  {
    code: 'TONE_TOO_LONG',
    apply: (rng) =>
      ({
        verdict: 'reject',
        narration: Array.from({ length: randomInt(rng, TK.narration.maxSentences + 1, 12) }, (_, i) => `문장${i}이다.`).join(' '),
      }) as Record<string, unknown>,
  },
]

function violationResponses(perMutator: number): Report {
  const t0 = Date.now()
  const failures: Report['failures'] = []
  let cases = 0
  for (const m of MUTATORS) {
    for (let seed = 0; seed < perMutator; seed++) {
      cases++
      const value = m.apply(createSeededRng(seed * 7919 + m.code.length))
      const v = runValidators(value, VALIDATORS, CTX)
      if (!v.some((x) => x.code === m.code)) {
        failures.push({ seed, detail: `${m.code} 미검출 — ${JSON.stringify(value)}` })
      }
      if (v.some((x) => !x.fix)) failures.push({ seed, detail: `${m.code} 교정 지시 누락` })
    }
  }
  return { name: '위반 응답 (전부 검출되어야 함)', cases, failures, elapsedMs: Date.now() - t0 }
}

// ── 3. 엔진 왕복 대량 — 재요청·폴백 경로가 대량 입력에서 안정적인가 ─────────

async function engineRoundTrips(count: number): Promise<Report> {
  const t0 = Date.now()
  const failures: Report['failures'] = []
  const stable = d20StableSections(TK)

  for (let seed = 0; seed < count; seed++) {
    const rng = createSeededRng(seed)
    const mode = seed % 3 // 0: 정상, 1: 1회 위반 후 교정, 2: 계속 위반
    const driver = createMockDriver({
      script: {
        respond(req) {
          const isRetry = (req.messages.at(-1)?.content ?? '').includes('승인되지 않았다')
          const bad = { verdict: 'approve', narration: '당신은 성공했다!', diceRoll: { required: false, stat: 'str', dc: 99 } }
          const good = {
            verdict: 'approve',
            narration: NARRATIONS[randomInt(rng, 0, NARRATIONS.length - 1)],
            diceRoll: { required: true, stat: 'tongue', dc: randomInt(rng, 1, 30) },
          }
          if (mode === 0) return good
          if (mode === 1) return isRetry ? good : bad
          return bad
        },
      },
    })
    const engine = createPromptEngine({ driver, stable, policy: { now: () => 0 }, onUnstable: 'throw' })
    const session = engine.session({ sessionId: `stress-${seed}` })
    const fallback = { verdict: 'reject' as const, narration: '몬스터가 알아듣지 못한 표정을 짓는다.' }

    const r = await session.ask({
      prompt: '몬스터를 구슬린다',
      schema: SCHEMA,
      validators: VALIDATORS,
      aux: { phase: 'adjudicate' },
      fallback,
    })

    // 어떤 경로로 갔든 채택된 값은 반드시 룰을 지켜야 한다
    const adopted = runValidators(r.value, VALIDATORS, CTX)
    if (adopted.length > 0) {
      failures.push({ seed, detail: `채택된 응답이 규칙 위반: ${adopted.map((v) => v.code).join(',')}` })
    }
    if (mode === 0 && r.source !== 'llm') failures.push({ seed, detail: `정상인데 source=${r.source}` })
    if (mode === 1 && r.source !== 'llm-retried') failures.push({ seed, detail: `교정인데 source=${r.source}` })
    if (mode === 2 && r.source !== 'fallback') failures.push({ seed, detail: `계속위반인데 source=${r.source}` })

    // 시스템 프롬프트는 어떤 경우에도 바이트가 같아야 한다 (캐시 프리픽스)
    const systems = new Set(driver.calls.map((c) => c.system))
    if (systems.size > 1) failures.push({ seed, detail: `시스템 프롬프트가 ${systems.size}종` })
  }
  return { name: '엔진 왕복 (재요청·폴백·캐시 안정성)', cases: count, failures, elapsedMs: Date.now() - t0 }
}

// ── 실행 ────────────────────────────────────────────────────────────────────

describe.runIf(process.env.STRESS === '1')('대량 실증', () => {
  it(`유효 응답 ${2000 * SCALE}케이스 — 오탐 0`, () => {
    const r = validResponses(2000 * SCALE)
    report(r)
    expect(r.failures).toEqual([])
  })

  it(`위반 응답 ${200 * SCALE * MUTATORS.length}케이스 — 전부 검출`, () => {
    const r = violationResponses(200 * SCALE)
    report(r)
    expect(r.failures).toEqual([])
  })

  it(`엔진 왕복 ${600 * SCALE}케이스 — 재요청·폴백·캐시 안정성`, async () => {
    const r = await engineRoundTrips(600 * SCALE)
    report(r)
    expect(r.failures).toEqual([])
  })
})
