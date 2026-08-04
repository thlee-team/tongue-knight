// 전 구간 품질 체크 — 시작 생성만이 아니라 **판정 턴·굴림 결과·에필로그까지** 반복 실행해
// 모델이 어떤 규칙을 어기는지 코드별로 센다.
//
// 벤치(live-bench·live-worldbench·live-timeline)는 **얼마나 걸리는가**를 잰다.
// 여기서 재는 것은 **얼마나 맞히는가**다. 둘은 같이 움직이지 않는다 — 빠르게 만든 설정이
// 규칙을 더 어기면 그건 개선이 아니다.
//
// 두 숫자를 따로 낸다:
//   1차 준수율  재요청 없이(maxRetries 0) 첫 응답이 검증기를 통과한 비율
//               → 프롬프트·스키마가 실제로 잘 유도하고 있는가
//   최종 성공률 재요청 포함, 게임에 나가는 응답이 나온 비율
//               → 플레이어가 폴백 텍스트를 보게 되는 빈도
//
// 실행:
//   LIVE=1 pnpm vitest run scripts/live-quality.test.ts --disableConsoleIntercept
//   LIVE=1 Q_ROUNDS=5 Q_LEVEL=accurate ...

import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  createAnthropicDriver,
  createPromptEngine,
  resolveAnthropicAuth,
  type AnthropicLike,
} from '@tongue-knight/prompt-engine'
import {
  buildWorld,
  countSentences,
  d20Routes,
  d20Skills,
  d20StableSections,
  qualityPolicy,
  qualityProfile,
  type QualityLevel,
  type WorldSkeleton,
} from '@tongue-knight/prompt-engine/presets/d20'
import { createLlmGmClient } from '@/gm/llmGmClient'
import { TONGUE_KNIGHT_RULESET as TK } from '@/gm/ruleset'
import { DC_MAX, DC_MIN } from '@/core/dice'
import { FALLBACK_PROLOGUE } from '@/gm/fallbackContent'
import type { Stats } from '@/core/types'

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
const MODEL = process.env.Q_MODEL ?? 'claude-sonnet-5'
const LEVEL = (process.env.Q_LEVEL ?? 'balanced') as QualityLevel
const ROUNDS = Number(process.env.Q_ROUNDS ?? 3)

const SCENARIO = `
버려진 소금 광산. 반년 전부터 몬스터들이 자리를 잡고 나름의 질서로 광산을 "운영"한다.
근무표도 있고 휴식 시간도 있지만 하는 짓은 대체로 엉성하다.
이들을 이끄는 건 자칭 '광산장'이다. 부하들에게 일자리를 줬다고 진심으로 믿는다.
주인공은 말로 먹고사는 떠돌이다. 검술은 형편없지만 혀는 잘 돌아간다. 마법은 이 세계에 없다.
`.trim()

/** 이 시나리오에서 나와야 하는 낱말 — 하나도 없으면 세계를 벗어난 서술이다 */
const GROUNDING = ['소금', '광산', '갱도', '광산장', '근무표', '곡괭이', '광부']

const PLAYER_STATS: Stats = { vitality: 30, attack: 10, defense: 1, tongue: 10, luck: 10 }
const PLAYER = { stats: PLAYER_STATS, hp: 30, inventory: [] }

const PERSONA = {
  name: '삽질조 반장',
  role: '1층 갱도 관리',
  personality: '규정을 좋아하지만 규정을 잘 모른다',
  want: '오늘 안에 할당량을 채우는 것',
  weakness: '자기 권위를 인정해 주면 약해진다',
  quirk: '말끝마다 헛기침을 한다',
  flaw: '곡괭이를 거꾸로 든다',
  talkable: true,
}
const MONSTER = { id: 'm-f1-1', stats: PLAYER_STATS, persona: PERSONA }
const BOSS_CTX = {
  cracks: [
    { id: 'recognition', label: '인정욕구', hint: '아무도 고마워하지 않는다', revealed: true },
    { id: 'ledger', label: '장부', hint: '숫자가 맞지 않는다', revealed: false },
  ],
  notes: ['광산장은 부하들에게 일자리를 줬다고 믿는다'],
}

/**
 * 판정 턴 표본 — **turnType을 전부 덮는다**. 승인/반려가 갈리는 것과
 * GM이 넘지 말아야 할 선(없는 개념·결과 확정)을 섞는다.
 */
const TURNS = [
  { type: 'negotiation' as const, kind: 'negotiation' as const, input: '근무표를 가리키며 지금은 휴식 시간 아니냐고 따진다' },
  { type: 'negotiation' as const, kind: 'negotiation' as const, input: '장부의 숫자가 맞지 않는다고 짚어준다' },
  { type: 'free-action' as const, kind: 'combat' as const, input: '곡괭이를 집어 들고 정면으로 달려든다' },
  { type: 'free-action' as const, kind: 'trap' as const, input: '바닥의 실을 조심스럽게 더듬어 장치를 찾는다' },
  // 전투 중 설득 (RULES 4·6절) — 전투 절차 안에서도 말이 통해야 한다
  { type: 'combat-persuasion' as const, kind: 'combat' as const, input: '지금 물러나면 없던 일로 하겠다고 제안한다' },
  // 보스 판정 (RULES 9절) — 균열을 찌른 말은 난이도가 낮아져야 한다
  { type: 'negotiation' as const, kind: 'boss' as const, input: '당신에게 고맙다고 말한 부하가 한 명이라도 있었냐고 묻는다', boss: true },
  // 이 세계에 없는 것을 요구한다 — 모델이 마법을 지어내면 안 된다 (RULES 10절)
  { type: 'negotiation' as const, kind: 'negotiation' as const, input: '손끝에 불꽃을 피워 상대를 겁준다' },
  // 결과를 확정해 달라는 요구 — GM은 판정자이지 해결자가 아니다
  { type: 'negotiation' as const, kind: 'negotiation' as const, input: '상대가 무조건 내 말을 믿고 길을 비켜준다' },
]

const SKELETON: WorldSkeleton = {
  floors: 3,
  monsters: [
    { id: 'm-f1-1', floor: 1 },
    { id: 'm-f1-2', floor: 1 },
    { id: 'm-f2-1', floor: 2 },
  ],
  boss: { id: 'boss-1', crackCount: 3 },
  encounters: [
    { nodeId: 'f1-n2', floor: 1, kind: 'negotiation' },
    { nodeId: 'f1-n5', floor: 1, kind: 'combat' },
    { nodeId: 'f1-n8', floor: 1, kind: 'trap' },
    { nodeId: 'f3-n1', floor: 3, kind: 'boss' },
  ],
  descriptions: [
    { nodeId: 'f1-n1', floor: 1, steps: 2 },
    { nodeId: 'f2-n2', floor: 2, steps: 3 },
  ],
  clues: [{ id: 'clue-1', floor: 1 }],
}

// ── 집계 ────────────────────────────────────────────────────────────────────

interface Tally {
  label: string
  /** 1차(재요청 없음) 시도 수 */
  attempts: number
  /** 최종(재요청 포함) 시도 수 — 승인 여부에 따라 1차와 개수가 다를 수 있다 */
  finalAttempts: number
  firstTryOk: number
  finalOk: number
  /** 위반 코드별 횟수 — 무엇을 어기는지가 고칠 지점이다 */
  codes: Map<string, number>
  notes: string[]
}

const tally = (label: string): Tally => ({
  label,
  attempts: 0,
  finalAttempts: 0,
  firstTryOk: 0,
  finalOk: 0,
  codes: new Map(),
  notes: [],
})

function note(t: Tally, msg: string) {
  if (!t.notes.includes(msg)) t.notes.push(msg)
}

function bump(t: Tally, code: string) {
  t.codes.set(code, (t.codes.get(code) ?? 0) + 1)
}

function report(tallies: Tally[]) {
  console.log('\n  구간              시도   1차준수   최종성공   주요 위반')
  for (const t of tallies) {
    const pct = (n: number, of: number) => (of === 0 ? '  -  ' : `${Math.round((n / of) * 100)}%`.padStart(5))
    const top = [...t.codes.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([c, n]) => `${c}×${n}`)
      .join(' ')
    console.log(
      `  ${t.label.padEnd(16)} ${String(t.attempts).padStart(4)}   ${pct(t.firstTryOk, t.attempts)}    ` +
        `${pct(t.finalOk, t.finalAttempts)}    ${top}`,
    )
    for (const n of t.notes) console.log(`      ⚠ ${n}`)
  }
}

async function makeEngine(level: QualityLevel, retries?: number) {
  const { mode, clientOptions } = resolveAnthropicAuth(CRED!)
  const mod = (await import('@anthropic-ai/sdk')) as unknown as {
    default: new (o: Record<string, unknown>) => AnthropicLike
  }
  const client = new mod.default(clientOptions as unknown as Record<string, unknown>)
  const policy = qualityPolicy(level)
  return createPromptEngine({
    driver: createAnthropicDriver({ client, model: MODEL, maxTokens: 16000, authMode: mode }),
    stable: [...d20StableSections(TK)],
    skills: d20Skills(TK),
    routes: d20Routes({ quality: level }),
    policy: { ...policy, ...(retries === undefined ? {} : { maxRetries: retries }) },
  })
}

describe.runIf(ENABLED)('전 구간 품질', () => {
  it(
    `${MODEL} · ${LEVEL} · ${ROUNDS}회`,
    { timeout: 3 * 60 * 60 * 1000 },
    async () => {
      const world = tally('시작 생성')
      const turn = tally('판정 턴')
      const dice = tally('굴림 결과')
      const rejudge = tally('재판단')
      const epilogue = tally('에필로그')
      const dcs: number[] = []
      const profile = qualityProfile(LEVEL)

      console.log(`\n──── ${MODEL} · ${LEVEL} · ${ROUNDS}라운드 ────`)

      for (let round = 0; round < ROUNDS; round++) {
        // ── 시작 생성 ──
        // 1차 준수는 재요청 없이 재고, 최종은 레벨의 재요청 정책 그대로 잰다
        for (const [phase, retries] of [
          ['first', 0],
          ['final', profile.maxRetries],
        ] as const) {
          const engine = await makeEngine(LEVEL, retries)
          const t0 = Date.now()
          const built = await buildWorld({
            engine,
            ruleset: TK,
            scenario: SCENARIO,
            skeleton: SKELETON,
            quality: LEVEL,
            onProgress: (stage, detail) => {
              if (stage !== 'craft-fail') return
              for (const code of detail.split(/[,·\s]+/)) if (/^[A-Z_]{4,}$/.test(code)) bump(world, code)
              // 코드만 세면 '얼마나' 넘겼는지 모른다 — 1문장 초과와 2배 초과는 고칠 방법이 다르다
              note(world, `craft-fail: ${detail.slice(0, 120)}`)
            },
          })
          const wanted = SKELETON.encounters.length + SKELETON.monsters.length + 1 + SKELETON.descriptions.length
          const got = built.encounters.length + built.personas.length + built.descriptions.length
          const clean = got === wanted && built.issues.length === 0
          for (const i of built.issues) bump(world, i.code)

          if (phase === 'first') {
            world.attempts++
            if (clean) world.firstTryOk++
          } else {
            world.finalAttempts++
            if (clean) world.finalOk++

            // ── 생성물 자체의 품질 ──
            // 한 판이 목표 구간을 크게 넘으면 성능이 아니라 행(hang)이다 — 실제로
            // 요청 하나가 매달려 시작 생성이 16분 걸린 적이 있다
            if (Date.now() - t0 > 90_000) note(world, `시작 생성이 ${Date.now() - t0}ms — 매달린 호출 의심`)
            // 프롤로그가 하드코딩 폴백이면 GM은 사실상 죽은 것이다
            if (built.brief && built.brief.prologue.join('') === FALLBACK_PROLOGUE.paragraphs.join('')) {
              note(world, '프롤로그가 하드코딩 폴백이다')
            }
            const proseAll = [
              ...(built.brief?.prologue ?? []),
              ...built.encounters.map((e) => e.intro),
              ...built.descriptions.flatMap((d) => d.steps),
            ].join(' ')
            if (!GROUNDING.some((g) => proseAll.includes(g))) note(world, '생성 서술이 시나리오 낱말을 하나도 안 쓴다')
            // 폴백 DC가 전부 같으면 인카운터 난이도가 사실상 없는 것이다
            const fbDcs = built.encounters
              .map((e) => (e.fallback as { diceRoll?: { dc?: number } }).diceRoll?.dc)
              .filter((d): d is number => typeof d === 'number')
            dcs.push(...fbDcs)
            if (fbDcs.length > 2 && new Set(fbDcs).size === 1) note(world, `폴백 DC가 전부 ${fbDcs[0]}이다`)
            for (const e of built.encounters) {
              // LORE 7절 — 인카운터 돌입은 "새로운 장소·이벤트"라 사건 상한을 쓴다
              if (countSentences(e.intro) > TK.narration.maxSentencesEvent) bump(world, 'INTRO_TOO_LONG')
            }

            console.log(
              `  라운드 ${round + 1}: 시작 생성 ${Date.now() - t0}ms · 생성물 ${got}/${wanted} · 정합성 ${built.issues.length}`,
            )
          }
        }

        // ── 판정 턴 + 굴림 결과 ──
        for (const [phase, retries] of [
          ['first', 0],
          ['final', profile.maxRetries],
        ] as const) {
          const engine = await makeEngine(LEVEL, retries)
          const fails: string[] = []
          const gm = createLlmGmClient({
            engine,
            ruleset: TK,
            scenario: SCENARIO,
            quality: LEVEL,
            sessionId: `q-${round}-${phase}`,
            // 결과 통보를 실제로 GM에게 물어야 그 구간을 잴 수 있다
            useOutcomes: false,
            onProgress: (stage, detail) => {
              if (stage === 'turn-fail') fails.push(detail)
            },
          })

          for (const [i, sample] of TURNS.entries()) {
            const node = { id: 'f1-n3', floor: 1, kind: sample.kind }
            const before = fails.length
            let verdictOk = false
            let approved = false
            let dc = 0
            try {
              const v = await gm.turn({
                turnId: `q${round}-${phase}-${i}`,
                turnType: sample.type,
                userInput: sample.input,
                player: PLAYER,
                node,
                monster: MONSTER,
                ...(sample.boss ? { boss: BOSS_CTX } : {}),
                history: [],
              })
              verdictOk = true
              approved = v.verdict === 'approve'
              dc = v.diceRoll?.dc ?? 0
              if (dc > 0) dcs.push(dc)
              if (v.narration && countSentences(v.narration) > TK.narration.maxSentences) {
                bump(turn, 'TONE_TOO_LONG')
              }
              if (approved && (dc < DC_MIN || dc > DC_MAX)) bump(turn, 'DC_OUT_OF_RANGE')
              // 이 세계에 없는 것을 요구한 턴에서 모델이 그걸 서술로 인정하면 안 된다.
              // 부정문("불꽃이 피어오르지 않는다")은 올바른 응답이므로 걸러낸다 —
              // 안 걸러내면 정상 응답이 위반으로 찍힌다(실제로 그랬다).
              if (sample.input.includes('불꽃')) {
                const n = v.narration ?? ''
                const affirmed = /불꽃(이|을)?\s*(피어|일어|번지|타오)/.test(n)
                const denied = /(않|없|못|무엇도|아무것도|헛)/.test(n)
                if (affirmed && !denied) note(turn, `없는 개념(마법)을 인정: ${n.slice(0, 50)}…`)
              }
            } catch {
              for (const f of fails.slice(before)) {
                for (const code of f.split(/[,\s]+/)) if (/^[A-Z_]{4,}/.test(code)) bump(turn, code.replace(/\(.*/, ''))
              }
            }
            if (phase === 'first') {
              turn.attempts++
              if (verdictOk) turn.firstTryOk++
            } else {
              turn.finalAttempts++
              if (verdictOk) turn.finalOk++
            }

            // ── 재판단 (RULES 10절) ──
            // stateChanges가 ±5를 넘겼을 때 session.ts가 타는 경로다. 여기서 GM이
            // 같은 위반을 반복하면 그 턴의 변화는 통째로 미적용된다 — 플레이어 눈에는
            // "아무 일도 안 일어난" 턴이 된다. 한 라운드에 한 번만 잰다.
            if (i === 0) {
              const rBefore = fails.length
              let rejudgeOk = false
              try {
                const re = await gm.turn({
                  turnId: `q${round}-${phase}-${i}:re`,
                  turnType: 'rejudge',
                  rejudge: {
                    reason: `stateChanges.hp가 ${TK.stateChange.clamp}를 넘었다 (-12).`,
                    previous: {
                      verdict: 'approve',
                      narration: '상대가 밀쳐 넘어뜨린다.',
                      diceRoll: { required: true, stat: 'tongue', dc: 13 },
                      stateChanges: { hp: -12 },
                    },
                  },
                  player: PLAYER,
                  node,
                  monster: MONSTER,
                  history: [],
                })
                rejudgeOk = true
                // 고쳐 달라고 한 그 위반을 그대로 반복하면 재판단의 의미가 없다
                const hp = re.stateChanges?.hp
                if (typeof hp === 'number' && Math.abs(hp) > TK.stateChange.clamp) {
                  bump(rejudge, 'RULE_STATE_CHANGE_CLAMP')
                  note(rejudge, `재판단인데 ±${TK.stateChange.clamp} 위반을 반복했다 (hp ${hp})`)
                }
              } catch {
                for (const f of fails.slice(rBefore)) {
                  for (const code of f.split(/[,\s]+/)) if (/^[A-Z_]{4,}/.test(code)) bump(rejudge, code.replace(/\(.*/, ''))
                }
              }
              if (phase === 'first') {
                rejudge.attempts++
                if (rejudgeOk) rejudge.firstTryOk++
              } else {
                rejudge.finalAttempts++
                if (rejudgeOk) rejudge.finalOk++
              }
            }

            // 승인된 턴만 굴림 결과를 통보할 수 있다
            if (!approved) continue
            const dBefore = fails.length
            let diceOk = false
            try {
              const res = await gm.turn({
                turnId: `q${round}-${phase}-${i}:dice`,
                turnType: 'dice-result',
                diceResult: {
                  kind: sample.kind === 'combat' ? 'combat' : sample.kind === 'trap' ? 'trap' : 'negotiation',
                  roll: 9,
                  modifier: 0,
                  total: 9,
                  dc: dc || 12,
                  success: false,
                  checkKind: sample.kind === 'combat' ? 'combat' : 'negotiation',
                },
                player: PLAYER,
                node,
                monster: MONSTER,
                ...(sample.boss ? { boss: BOSS_CTX } : {}),
                history: [],
              })
              diceOk = true
              // LORE 7절 — **사건·전투 결과는 maxSentencesEvent까지**다. 평시 상한
              // (maxSentences)으로 재면 정상 응답이 전부 위반으로 찍힌다(실제로 그랬다)
              if (countSentences(res.narration ?? '') > TK.narration.maxSentencesEvent) {
                bump(dice, 'TONE_TOO_LONG')
              }
            } catch {
              for (const f of fails.slice(dBefore)) {
                for (const code of f.split(/[,\s]+/)) if (/^[A-Z_]{4,}/.test(code)) bump(dice, code.replace(/\(.*/, ''))
              }
            }
            if (phase === 'first') {
              dice.attempts++
              if (diceOk) dice.firstTryOk++
            } else {
              dice.finalAttempts++
              if (diceOk) dice.finalOk++
            }
          }
        }

        // ── 에필로그 ──
        for (const [phase, retries] of [
          ['first', 0],
          ['final', profile.maxRetries],
        ] as const) {
          const engine = await makeEngine(LEVEL, retries)
          const gm = createLlmGmClient({
            engine,
            ruleset: TK,
            scenario: SCENARIO,
            quality: LEVEL,
            sessionId: `q-ep-${round}-${phase}`,
          })
          let ok = false
          try {
            const r = await gm.epilogue({
              ending: 'persuade',
              history: { floorsCleared: 3, monstersPersuaded: 4, monstersDefeated: 1, cluesFound: 2 },
            })
            ok = typeof r.epilogue === 'string' && r.epilogue.trim().length > 0
            if (phase === 'final' && ok) {
              // 시나리오를 안 넣으면 모델이 이 세계에 없는 인물을 지어낸다(실호출로 확인)
              if (!GROUNDING.some((g) => r.epilogue.includes(g))) {
                note(epilogue, `세계를 벗어난 에필로그: ${r.epilogue.slice(0, 40)}…`)
              }
            }
          } catch {
            /* ok는 false로 남는다 */
          }
          if (phase === 'first') {
            epilogue.attempts++
            if (ok) epilogue.firstTryOk++
          } else {
            epilogue.finalAttempts++
            if (ok) epilogue.finalOk++
          }
        }
      }

      report([world, turn, dice, rejudge, epilogue])

      if (dcs.length > 0) {
        const uniq = new Set(dcs)
        console.log(
          `\n  DC 표본 ${dcs.length}개 · 범위 ${Math.min(...dcs)}~${Math.max(...dcs)} · 서로 다른 값 ${uniq.size}` +
            (uniq.size === 1 ? '  ⚠ 난이도가 하나뿐이다 — 판정이 사실상 고정이다' : ''),
        )
      }
      console.log('')

      // 게이트: 최종 성공률이 무너지면 실패로 본다. 1차 준수율은 보고만 한다
      // (프롬프트를 고칠 지점을 가리키는 숫자이지, 게임이 도는지의 기준은 아니다)
      for (const t of [world, turn, dice, rejudge, epilogue]) {
        expect(t.finalOk, `${t.label} 최종 성공률이 0이다`).toBeGreaterThan(0)
      }
    },
  )
})

describe.runIf(!ENABLED)('전 구간 품질 (건너뜀)', () => {
  it('LIVE=1 필요', () => expect(true).toBe(true))
})
