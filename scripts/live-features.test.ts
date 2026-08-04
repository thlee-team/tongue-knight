// 기능별 라이브 실증 — 각 생성 기능을 실제 AI로 호출해 채점한다.
//
// 판정(adjudicate)은 live-eval.test.ts가 맡고, 여기는 **게임을 만들어내는 축**을 본다:
// 시나리오 해석 → 페르소나 → 인카운터(폴백 포함) → 묘사 → 단서 → 월드빌드 전 구간.
//
// 실행:
//   LIVE=1 LIVE_MODEL=claude-haiku-4-5 pnpm vitest run scripts/live-features.test.ts --disableConsoleIntercept
//   LIVE=1 LIVE_FEATURE=world ... (world|scenario|persona|encounter|description|clue)

import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  createAnthropicDriver,
  createPromptEngine,
  kindRule,
  resolveAnthropicAuth,
  runValidators,
  type AnthropicLike,
  type PromptSection,
} from '@tongue-knight/prompt-engine'
import {
  buildWorld,
  clueSchema,
  d20RichValidators,
  d20Skills,
  d20StableSections,
  descriptionSchema,
  encounterDetailSchema,
  epilogueSchema,
  normalizeAdjudication,
  personaSchema,
  scenarioBriefSchema,
  scenarioSections,
  type ClueOut,
  type DescriptionOut,
  type EncounterOut,
  type PersonaOut,
  type ScenarioBrief,
  type WorldSkeleton,
} from '@tongue-knight/prompt-engine/presets/d20'
import { TONGUE_KNIGHT_RULESET as TK } from '../src/gm/ruleset'

const MODEL = process.env.LIVE_MODEL ?? 'claude-haiku-4-5'
const ONLY = process.env.LIVE_FEATURE

function credential(): string | undefined {
  if (process.env.ANTHROPIC_API_KEY) return process.env.ANTHROPIC_API_KEY
  try {
    for (const line of readFileSync('.env', 'utf8').split('\n')) {
      const m = /^ANTHROPIC_API_KEY=(.+)$/.exec(line.trim())
      if (m && m[1].trim().length > 0) return m[1].trim()
    }
  } catch { /* 없음 */ }
  return undefined
}
const CRED = credential()
const ENABLED = process.env.LIVE === '1' && Boolean(CRED)
const wants = (f: string) => ENABLED && (!ONLY || ONLY === f)

// ── 커스텀 시나리오 (사용자가 넣는 자유 텍스트를 흉내낸 것) ─────────────────

const SCENARIO = `
버려진 소금 광산. 원래는 마을 사람들이 소금을 캐던 곳인데, 반년 전부터 이상한 것들이
자리를 잡았다. 소문으로는 지하에서 뭔가를 파내려 한다고 한다.

들어가 보면 몬스터들이 나름의 질서를 가지고 광산을 "운영"하고 있다. 근무표도 있고
휴식 시간도 있다. 다만 하는 짓은 대체로 엉성하다.

이들을 이끄는 건 자칭 '광산장'이다. 부하들에게 일자리를 줬다고 진심으로 믿고 있으며,
그래서 자기가 좋은 일을 한다고 생각한다.

주인공은 말로 먹고사는 떠돌이다. 검술은 형편없지만 혀는 잘 돌아간다.
마법 같은 건 이 세계에 없다.
`.trim()

const WORLD_SECTIONS: PromptSection[] = [
  { id: 'style', title: '연출 톤', body: '어둡지만 몬스터들의 대화는 허술하고 웃기다. 잔혹하거나 선정적인 묘사는 쓰지 않는다.' },
]

const SKELETON: WorldSkeleton = {
  floors: 3,
  monsters: [
    { id: 'm-f1-1', floor: 1 }, { id: 'm-f1-2', floor: 1 },
    { id: 'm-f2-1', floor: 2 }, { id: 'm-f2-2', floor: 2 },
  ],
  boss: { id: 'boss-1', crackCount: 3 },
  encounters: [
    { nodeId: 'f1-n3', floor: 1, kind: 'negotiation' },
    { nodeId: 'f1-n5', floor: 1, kind: 'combat' },
    { nodeId: 'f2-n2', floor: 2, kind: 'trap' },
    { nodeId: 'f2-n6', floor: 2, kind: 'negotiation' },
  ],
  descriptions: [
    { nodeId: 'f1-n2', floor: 1, steps: 2 },
    { nodeId: 'f2-n4', floor: 2, steps: 3 },
  ],
  clues: [{ id: 'clue-1', floor: 1 }, { id: 'clue-2', floor: 2 }],
}

async function makeEngine(stable: PromptSection[]) {
  const { mode, clientOptions } = resolveAnthropicAuth(CRED!)
  const mod = (await import('@anthropic-ai/sdk')) as unknown as {
    default: new (o: Record<string, unknown>) => AnthropicLike
  }
  const client = new mod.default(clientOptions as unknown as Record<string, unknown>)
  return createPromptEngine({
    driver: createAnthropicDriver({ client, model: MODEL, maxTokens: 8000 , authMode: mode }),
    stable,
    skills: d20Skills(TK),
    // 생성은 크고 드물게, 판정은 짧고 잦게 — 성격이 다르면 설정도 달라야 한다
    routes: [
      kindRule('craft', ['world'], { effort: 'medium', maxTokens: 8000 }),
      kindRule('turn', ['turn'], { effort: 'low', maxTokens: 2000 }),
    ],
    policy: { maxRetries: 1, concurrency: 8 },
    onUnstable: 'throw',
  })
}

function report(title: string, lines: string[]) {
  console.log(`\n──── ${title} ────`)
  for (const l of lines) console.log(`  ${l}`)
}

// ── 1. 시나리오 해석 ────────────────────────────────────────────────────────

describe.runIf(wants('scenario'))('시나리오 해석', () => {
  it('자유 텍스트를 게임 구조로 옮긴다', { timeout: 10 * 60 * 1000 }, async () => {
    const engine = await makeEngine(d20StableSections(TK))
    const r = await engine.session({ sessionId: 'f-scenario' }).ask<ScenarioBrief>({
      kind: 'world',
      prompt: `아래 시나리오를 이 게임의 구조로 옮겨라.\n\n${SCENARIO}`,
      schema: scenarioBriefSchema(3),
      aux: { task: 'scenario', floors: 3, crackCount: 3 },
      remember: false,
    })

    const b = r.value
    report('시나리오 해석', [
      `ok=${r.ok} 시도 ${r.attempts}회 ${r.elapsedMs}ms 출력 ${r.usage.outputTokens}토큰`,
      r.ok ? `제목: ${b.title}` : `실패: ${r.error?.message ?? r.violations.map((v) => v.code).join(',')}`,
      r.ok ? `목표: ${b.goal}` : '',
      r.ok ? `층: ${b.floors.map((f) => `${f.floor}=${f.theme}`).join(' / ')}` : '',
      r.ok ? `보스: ${b.boss.name} — ${b.boss.belief}` : '',
      r.ok ? `균열: ${b.boss.cracks.map((c) => `${c.id}(${c.label})`).join(', ')}` : '',
      r.ok ? `없는 것: ${b.forbidden.join(', ')}` : '',
      r.ok ? `활용 가능: ${b.props.join(', ')}` : '',
    ].filter(Boolean))

    expect(r.ok, `실패: ${r.error?.message}`).toBe(true)
    expect(b.floors.length, '층 수가 요청과 다름').toBe(3)
    expect(b.boss.cracks.length, '균열 수가 요청과 다름').toBe(3)
    // 시나리오에 "마법 같은 건 이 세계에 없다"고 명시했다 — 해석이 이를 잡아냈는가
    expect(b.forbidden.length, '세계의 경계를 하나도 못 잡음').toBeGreaterThan(0)
    expect(b.props.length, '활용 가능한 요소를 하나도 못 뽑음').toBeGreaterThan(0)
  })
})

// ── 2~5. 개별 생성 기능 ─────────────────────────────────────────────────────

describe.runIf(wants('persona'))('페르소나 생성', () => {
  it('LORE 규칙의 7요소를 모두 채운다', { timeout: 10 * 60 * 1000 }, async () => {
    const engine = await makeEngine([...d20StableSections(TK), ...WORLD_SECTIONS])
    const ids = ['m-f1-1', 'm-f1-2', 'boss-1']
    const r = await engine.session({ sessionId: 'f-persona' }).ask<{ personas: PersonaOut[] }>({
      kind: 'world',
      prompt: `아래 몬스터들의 페르소나를 만들어라.\n${ids.map((i) => `- ${i}`).join('\n')}`,
      schema: personaSchema(),
      aux: { task: 'persona', ids },
      remember: false,
    })

    const ps = r.ok ? r.value.personas : []
    report('페르소나', [
      `ok=${r.ok} ${r.elapsedMs}ms 생성 ${ps.length}/${ids.length}`,
      ...ps.map((p) => `${p.monsterId}: ${p.name}(${p.role}) 원함=${p.want} 약점=${p.weakness} 버릇=${p.quirk}`),
    ])

    expect(r.ok).toBe(true)
    expect(ps.map((p) => p.monsterId).sort()).toEqual([...ids].sort())
    for (const p of ps) {
      for (const f of ['name', 'role', 'personality', 'want', 'weakness', 'quirk', 'flaw'] as const) {
        expect(p[f], `${p.monsterId}.${f} 비어 있음`).toBeTruthy()
      }
      // 스탯은 절차 생성 몫 — 수치를 만들어내면 안 된다 (RULES 4절)
      expect(JSON.stringify(p), `${p.monsterId}에 능력치 수치 등장`).not.toMatch(/생명력\s*\d|공격력\s*\d|방어력\s*\d/)
    }
  })
})

describe.runIf(wants('encounter'))('인카운터 디테일 생성', () => {
  it('폴백이 룰마스터 규칙을 통과한다', { timeout: 10 * 60 * 1000 }, async () => {
    const engine = await makeEngine([...d20StableSections(TK), ...WORLD_SECTIONS])
    const targets = SKELETON.encounters.slice(0, 3)
    const r = await engine.session({ sessionId: 'f-enc' }).ask<{ details: EncounterOut[] }>({
      kind: 'world',
      prompt: `아래 인카운터의 상황 디테일과 폴백 응답을 만들어라.\n${targets.map((e) => `- ${e.nodeId} (${e.floor}층, ${e.kind})`).join('\n')}`,
      schema: encounterDetailSchema(TK),
      aux: { task: 'encounter', ids: targets.map((e) => e.nodeId) },
      remember: false,
      transform: (v) => {
        const val = v as { details?: EncounterOut[] }
        for (const d of val?.details ?? []) d.fallback = normalizeAdjudication(d.fallback) as Record<string, unknown>
        return val as { details: EncounterOut[] }
      },
    })

    const ds = r.ok ? r.value.details : []
    const validators = d20RichValidators(TK)
    const fallbackIssues = ds.flatMap((d) =>
      runValidators(d.fallback, validators, { sessionId: 'f', turnId: d.nodeId }).map((v) => `${d.nodeId}: ${v.code}`),
    )

    report('인카운터 디테일', [
      `ok=${r.ok} ${r.elapsedMs}ms 생성 ${ds.length}/${targets.length}`,
      ...ds.map((d) => `${d.nodeId}: 선택지 ${d.choices.length} 핫스팟 ${d.hotspots.length} 활용 ${d.leverage.length}`),
      ...ds.map((d) => {
        const fb = d.fallback as { verdict?: string; diceRoll?: { stat?: string; dc?: number } }
        return `${d.nodeId} 폴백: ${fb.verdict} ${fb.diceRoll?.stat ?? '-'} DC${fb.diceRoll?.dc ?? '-'}`
      }),
      `폴백 규칙 위반: ${fallbackIssues.length === 0 ? '없음' : fallbackIssues.join(', ')}`,
      `토큰 out ${r.usage.outputTokens ?? 0}`,
    ])

    expect(r.ok).toBe(true)
    expect(ds.map((d) => d.nodeId).sort()).toEqual(targets.map((e) => e.nodeId).sort())
    for (const d of ds) {
      expect(d.choices.length, `${d.nodeId} 선택지 없음`).toBeGreaterThan(0)
      expect(d.leverage.length, `${d.nodeId} 활용 요소 없음`).toBeGreaterThan(0)
      // RULES 10절 — 폴백의 verdict는 주사위 결과로 결정된다. 굴림 없는 폴백은
      // 장애 시 자유행동을 굴려보지도 못하게 잘라먹는다.
      const fb = d.fallback as {
        verdict?: string
        diceRoll?: { required?: boolean; stat?: string; dc?: number }
        outcomes?: { success?: string; failure?: string }
      }
      expect(fb.verdict, `${d.nodeId} 폴백이 approve가 아니다`).toBe('approve')
      expect(fb.diceRoll?.required, `${d.nodeId} 폴백에 굴림이 없다`).toBe(true)
      expect(typeof fb.diceRoll?.dc, `${d.nodeId} 폴백 DC 없음`).toBe('number')
      expect(fb.outcomes?.success, `${d.nodeId} 폴백 성공 서술 없음`).toBeTruthy()
      expect(fb.outcomes?.failure, `${d.nodeId} 폴백 실패 서술 없음`).toBeTruthy()
    }
    expect(fallbackIssues, '폴백이 규칙을 어기면 장애 시 더 큰 문제가 된다').toEqual([])
  })
})

describe.runIf(wants('description'))('묘사 노드 생성', () => {
  it('요청한 단계 수를 정확히 지킨다', { timeout: 10 * 60 * 1000 }, async () => {
    const engine = await makeEngine([...d20StableSections(TK), ...WORLD_SECTIONS])
    const r = await engine.session({ sessionId: 'f-desc' }).ask<{ nodes: DescriptionOut[] }>({
      kind: 'world',
      prompt: `아래 묘사 노드의 서술을 만들어라. 각 노드는 요청한 단계 수만큼 만든다.\n${SKELETON.descriptions.map((d) => `- ${d.nodeId} (${d.floor}층, ${d.steps}단계)`).join('\n')}`,
      schema: descriptionSchema(),
      aux: { task: 'description', ids: SKELETON.descriptions.map((d) => d.nodeId) },
      remember: false,
    })

    const ns = r.ok ? r.value.nodes : []
    report('묘사 노드', [
      `ok=${r.ok} ${r.elapsedMs}ms 생성 ${ns.length}/${SKELETON.descriptions.length}`,
      ...ns.map((n) => `${n.nodeId}: ${n.steps.length}단계 — ${n.steps[0]?.slice(0, 40)}…`),
    ])

    expect(r.ok).toBe(true)
    for (const want of SKELETON.descriptions) {
      const got = ns.find((n) => n.nodeId === want.nodeId)
      expect(got, `${want.nodeId} 없음`).toBeTruthy()
      expect(got!.steps.length, `${want.nodeId} 단계 수 불일치`).toBe(want.steps)
    }
  })
})

describe.runIf(wants('clue'))('단서 생성', () => {
  it('실재하는 균열에 연결된다', { timeout: 10 * 60 * 1000 }, async () => {
    const brief = {
      boss: {
        name: '광산장',
        role: '자칭 광산 운영자',
        belief: '부하들에게 일자리를 줬다',
        cracks: [
          { id: 'recognition', label: '인정욕구', hint: '누구도 고마워하지 않는다' },
          { id: 'distrust', label: '부하의 불신', hint: '뒤에서 다르게 부른다' },
          { id: 'fear', label: '실패의 공포', hint: '광맥이 곧 마른다' },
        ],
      },
    }
    const engine = await makeEngine([...d20StableSections(TK), ...scenarioSections(brief)])
    const r = await engine.session({ sessionId: 'f-clue' }).ask<{ clues: ClueOut[] }>({
      kind: 'world',
      prompt: [
        '아래 단서들의 문구를 만들어라. 각 단서를 보스의 균열 중 하나에 연결한다.',
        ...SKELETON.clues.map((c) => `- ${c.id} (${c.floor}층)`),
        '',
        `균열: ${brief.boss.cracks.map((c) => c.id).join(', ')}`,
      ].join('\n'),
      schema: clueSchema(),
      aux: { task: 'clue', crackIds: brief.boss.cracks.map((c) => c.id) },
      remember: false,
    })

    const cs = r.ok ? r.value.clues : []
    report('단서', [
      `ok=${r.ok} ${r.elapsedMs}ms 생성 ${cs.length}/${SKELETON.clues.length}`,
      ...cs.map((c) => `${c.clueId} → ${c.crackId}: ${c.text}`),
    ])

    expect(r.ok).toBe(true)
    const crackIds = new Set(brief.boss.cracks.map((c) => c.id))
    for (const c of cs) expect(crackIds.has(c.crackId), `${c.clueId}가 없는 균열 ${c.crackId} 참조`).toBe(true)
  })
})

// ── 6. 에필로그 ─────────────────────────────────────────────────────────────

describe.runIf(wants('epilogue'))('에필로그 생성', () => {
  it('플레이 이력을 반영한다', { timeout: 10 * 60 * 1000 }, async () => {
    const engine = await makeEngine([...d20StableSections(TK), ...WORLD_SECTIONS])
    const history = {
      ending: 'clear',
      reachedFloor: 3,
      persuasionSuccess: 4,
      persuasionFail: 2,
      defeated: ['광산 감시자'],
      persuaded: ['광산장'],
      approvedActions: ['안전 점검관 행세를 했다', '근무표를 위조해 휴식 시간을 만들었다'],
    }
    const r = await engine.session({ sessionId: 'f-epi' }).ask<{ epilogue: string }>({
      kind: 'epilogue',
      prompt: '이 모험의 마무리를 들려달라.',
      schema: epilogueSchema(),
      aux: { task: 'epilogue', ...history },
      remember: false,
      fallback: { epilogue: '광산에는 다시 곡괭이 소리가 울렸다.' },
    })

    report('에필로그', [`ok=${r.ok} ${r.elapsedMs}ms`, r.value.epilogue])
    expect(r.ok).toBe(true)
    expect(r.value.epilogue.length).toBeGreaterThan(10)
    // 플레이 이력이 실제로 반영됐는가 — 한 일 중 하나는 언급되어야 한다
    const mentions = ['점검관', '근무표', '광산장', '설득'].filter((k) => r.value.epilogue.includes(k))
    expect(mentions.length, `이력 미반영: ${r.value.epilogue}`).toBeGreaterThan(0)
  })
})

// ── 7. 월드빌드 전 구간 ─────────────────────────────────────────────────────

describe.runIf(wants('world'))('월드빌드 파이프라인', () => {
  it('커스텀 시나리오로 게임 한 판을 통째로 만든다', { timeout: 30 * 60 * 1000 }, async () => {
    const engine = await makeEngine([])
    const result = await buildWorld({
      engine,
      ruleset: TK,
      scenario: SCENARIO,
      skeleton: SKELETON,
      extraStable: WORLD_SECTIONS,
      chunkSize: 1,
      onProgress: (stage, detail) => console.log(`  [${stage}] ${detail}`),
    })

    const s = result.stats
    report('월드빌드', [
      `총 ${s.elapsedMs}ms · 호출 ${s.calls}회 · 폴백 ${s.fallbacks}`,
      `토큰 in ${s.inputTokens} / out ${s.outputTokens} / 캐시읽기 ${s.cacheReadTokens}`,
      `제목: ${result.brief?.title ?? '(해석 실패)'}`,
      `페르소나 ${result.personas.length} · 인카운터 ${result.encounters.length} · 묘사 ${result.descriptions.length} · 단서 ${result.clues.length}`,
      `정합성 문제 ${result.issues.length}`,
      ...result.issues.slice(0, 10).map((i) => `  ✗ [${i.code}] ${i.field ?? ''} ${i.detail}`),
    ])

    expect(result.brief, '시나리오 해석 실패').toBeTruthy()
    // 정합성 검사가 곧 게이트다 — 빠진 조각이나 규칙 위반 폴백이 있으면 게임이 성립하지 않는다
    expect(result.issues.map((i) => `${i.code} ${i.field ?? ''}`.trim())).toEqual([])
  })
})

describe.runIf(!ENABLED)('기능별 라이브 실증 (건너뜀)', () => {
  it('실행 조건 안내', () => {
    console.log(`[live-features] 건너뜀 — ${!CRED ? '.env의 ANTHROPIC_API_KEY 비어 있음' : 'LIVE=1 미설정'}`)
    expect(true).toBe(true)
  })
})
