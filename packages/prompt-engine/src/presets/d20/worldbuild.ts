// 월드빌드 — 커스텀 시나리오 텍스트 + core가 만든 뼈대 → 게임 한 판을 채우는 서사 데이터.
//
// 절차 생성(맵 그래프·노드 수·몬스터 스탯·균열 개수)은 core가 이미 했다. 여기서는 그 위에
// 이야기를 입힌다. 생성물끼리 같은 세계관을 공유해야 하므로 **시나리오 해석을 먼저 하고,
// 그 결과를 안정 구간에 넣은 세션에서 나머지를 병렬로 만든다.**
//
// 노드가 20~30개라 순차로 하면 몇 분이 걸린다. 배치 병렬이 실제로 값을 하는 유일한 지점.

import type { PromptEngine, PromptSession } from '../../engine'
import type { DriverUsage } from '../../provider/driver'
import type { PromptSection } from '../../prompt/layers'
import type { Validator, Violation } from '../../validate/types'
import { runValidators } from '../../validate/types'
import type { D20Ruleset } from './ruleset'
import { d20StableSections, scenarioSections } from './prompt'
import {
  clueSchema,
  descriptionSchema,
  encounterDetailSchema,
  normalizeAdjudication,
  personaSchema,
  scenarioBriefSchema,
} from './schemas'
import {
  completeCoverage,
  countSentences,
  d20RichValidators,
  diceRollWithinRuleset,
  verdictRollConsistency,
} from './validators'

// ── 입력: core가 주는 뼈대 ──────────────────────────────────────────────────

export interface WorldSkeleton {
  floors: number
  monsters: { id: string; floor: number; role?: string }[]
  boss: { id: string; crackCount: number }
  encounters: { nodeId: string; floor: number; kind: string }[]
  descriptions: { nodeId: string; floor: number; steps: number }[]
  clues: { id: string; floor: number }[]
}

// ── 출력 ────────────────────────────────────────────────────────────────────

export interface ScenarioBrief {
  title: string
  /** 프롤로그 화면 본문 문단 (ali-0803d) */
  prologue: string[]
  premise?: string
  tone?: string
  goal: string
  factions?: { name: string; want: string }[]
  floors: { floor: number; theme: string; mood: string; monsterTrend: string }[]
  boss: { name: string; role: string; belief: string; cracks: { id: string; label: string; hint: string }[] }
  forbidden: string[]
  props: string[]
}

export interface PersonaOut {
  monsterId: string
  name: string
  role: string
  personality: string
  want: string
  weakness: string
  quirk: string
  flaw: string
  talkable: boolean
}

export interface EncounterOut {
  nodeId: string
  intro: string
  hotspots: string[]
  choices: string[]
  leverage: string[]
  fallback: Record<string, unknown>
}

export interface DescriptionOut {
  nodeId: string
  steps: string[]
}

export interface ClueOut {
  clueId: string
  crackId: string
  text: string
}

export interface WorldBuildResult {
  brief: ScenarioBrief | null
  personas: PersonaOut[]
  encounters: EncounterOut[]
  descriptions: DescriptionOut[]
  clues: ClueOut[]
  /** 정합성 문제 — 코드로 검사한 것. 비어 있어야 정상 */
  issues: Violation[]
  stats: {
    calls: number
    elapsedMs: number
    inputTokens: number
    outputTokens: number
    cacheReadTokens: number
    fallbacks: number
  }
}

export interface WorldBuildOptions {
  engine: PromptEngine
  ruleset: D20Ruleset
  /** 사용자가 넣은 자유 형식 시나리오 */
  scenario: string
  skeleton: WorldSkeleton
  /** 세계관 등 항상 붙일 공통 섹션 */
  extraStable?: PromptSection[]
  /** 한 배치에 묶을 항목 수 — 크면 호출이 줄고 응답이 길어진다 */
  chunkSize?: number
  onProgress?: (stage: string, detail: string) => void
}

const CHUNK = 2

function chunk<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size))
  return out
}


/**
 * 요청한 id만, 하나씩 남긴다.
 *
 * 모델이 같은 항목을 두 벌 담는 일이 잦다(실호출: 인카운터 9건 중 5건). 중복은 버리면
 * 그만인데 검증기로 반려하면 재요청 한 번을 쓰고, 그래도 반복되면 **그 노드를 통째로
 * 잃는다** — 게임에 빈 자리가 남는 쪽이 훨씬 나쁘다. 그래서 검증 전에 정리한다.
 * 지어낸 id는 여기서 걸러지고, 그래도 남는 누락은 completeCoverage가 잡는다.
 */
function keepRequested<T>(items: T[] | undefined, idKey: keyof T, wanted: readonly string[]): T[] {
  if (!Array.isArray(items)) return []
  const want = new Set(wanted)
  const seen = new Set<string>()
  const out: T[] = []
  for (const item of items) {
    const id = item?.[idKey]
    if (typeof id !== 'string' || !want.has(id) || seen.has(id)) continue
    seen.add(id)
    out.push(item)
  }
  return out
}

/**
 * 생성된 폴백이 주사위 경로를 탈 수 있는가 (RULES 10절 — "verdict는 주사위 결과로 결정").
 * 폴백은 LLM이 죽었을 때 대신 나가는 응답이므로, 여기서 굴림을 빠뜨리면 장애 시점에
 * 플레이어의 자유행동이 굴려보지도 못하고 잘린다. 판정 응답과 같은 잣대로 본다.
 */
function fallbackIsRollable(ruleset: D20Ruleset): Validator<unknown> {
  const checks = [verdictRollConsistency(), diceRollWithinRuleset(ruleset)]
  return {
    name: 'fallbackIsRollable',
    check(value) {
      const details = (value as { details?: EncounterOut[] })?.details ?? []
      return details.flatMap((d) => {
        const fb = d.fallback ?? {}
        const found = checks
          .flatMap((c) => c.check(fb, { sessionId: '', turnId: '' }))
          .map((v) => ({ ...v, field: `${d.nodeId}.fallback.${v.field ?? ''}` }))
        const outcomes = (fb as { outcomes?: { success?: unknown; failure?: unknown } }).outcomes
        // 빈 문자열도 없는 것과 같다 — 굴림 결과에 보여줄 말이 없다
        const filled = (v: unknown) => typeof v === 'string' && v.trim().length > 0
        if (!filled(outcomes?.success) || !filled(outcomes?.failure)) {
          found.push({
            code: 'WB_FALLBACK_NO_OUTCOMES',
            field: `${d.nodeId}.fallback.outcomes`,
            detail: '성공·실패 서술이 없어 주사위 결과를 서술할 수 없다',
            fix: `${d.nodeId}의 fallback.outcomes에 success와 failure 서술을 모두 넣어라.`,
          })
        }
        return found
      })
    },
  }
}

/**
 * 시나리오 → 게임 한 판.
 *
 * 1단계(해석)는 순차, 2단계(생성)는 배치 병렬. 어느 단계가 실패해도 나머지는 계속 진행하고
 * 마지막에 정합성 문제로 보고한다 — 한 조각이 비었다고 게임 전체를 못 만들면 안 된다.
 */
export async function buildWorld(options: WorldBuildOptions): Promise<WorldBuildResult> {
  const { engine, ruleset, scenario, skeleton } = options
  const chunkSize = options.chunkSize ?? CHUNK
  const progress = options.onProgress ?? (() => {})
  const started = Date.now()

  const stats: WorldBuildResult['stats'] = {
    calls: 0, elapsedMs: 0, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, fallbacks: 0,
  }
  const track = (r: { attempts: number; ok: boolean; usage: DriverUsage }) => {
    stats.calls += r.attempts
    if (!r.ok) stats.fallbacks++
    stats.inputTokens += r.usage.inputTokens ?? 0
    stats.outputTokens += r.usage.outputTokens ?? 0
    stats.cacheReadTokens += r.usage.cacheReadTokens ?? 0
  }

  // ── 1단계: 시나리오 해석 ──
  //
  // 해석은 한 호출이고 20초쯤 걸린다(실측). 이걸 기다렸다가 나머지를 시작하면 그 20초가
  // 통째로 시작 시간에 더해진다. 그런데 **페르소나와 묘사는 해석이 필요 없다** —
  // 시나리오 원문과 뼈대만 있으면 만들 수 있다. 그래서 해석과 **동시에** 던진다.
  //
  // 인카운터·단서는 해석 결과를 쓴다(층 테마·보스 균열). 그건 해석을 기다린다.
  const baseStable = [
    ...d20StableSections(ruleset),
    ...(options.extraStable ?? []),
    // 원문을 그대로 넣는다 — 해석이 다시 쓰지 않아도 세계관이 전달된다
    { id: 'scenario-raw', title: '시나리오', body: scenario.trim() },
  ]
  const early = (id: string): PromptSession => engine.session({ sessionId: id, stable: baseStable })

  progress('scenario', '시나리오 해석 + 페르소나·묘사 생성 중')

  const personas: PersonaOut[] = []
  const encounters: EncounterOut[] = []
  const descriptions: DescriptionOut[] = []
  const clues: ClueOut[] = []

  const monsterChunks = chunk(
    [...skeleton.monsters, { id: skeleton.boss.id, floor: skeleton.floors }],
    chunkSize,
  )
  const encounterChunks = chunk(skeleton.encounters, chunkSize)
  const descriptionChunks = chunk(skeleton.descriptions, chunkSize)

  const briefSession = engine.session({
    sessionId: 'wb-scenario',
    stable: [...d20StableSections(ruleset), ...(options.extraStable ?? [])],
  })
  const earlySession = early('wb-early')

  const briefPromise = briefSession.ask<ScenarioBrief>({
    kind: 'world',
    prompt: ['아래 시나리오를 이 게임의 구조로 옮겨라.', '', scenario.trim()].join('\n'),
    schema: scenarioBriefSchema(skeleton.floors),
    aux: { task: 'scenario', floors: skeleton.floors, crackCount: skeleton.boss.crackCount },
    remember: false,
  })

  const personaPromise = earlySession.batch<{ personas: PersonaOut[] }>(
    monsterChunks.map((group) => ({
      kind: 'world' as const,
      prompt: [
        `아래 ${group.length}명의 페르소나를 만들어라. personas 배열은 정확히 ${group.length}개이고,`,
        'monsterId는 아래 목록의 값만 쓴다.',
        ...group.map((m) => `- ${m.id} (${m.floor}층${m.id === skeleton.boss.id ? ', 보스' : ''})`),
      ].join('\n'),
      schema: personaSchema(),
      aux: { task: 'persona', ids: group.map((m) => m.id) },
      validators: [completeCoverage('personas', 'monsterId')],
      remember: false,
      transform: (v) => ({
        personas: keepRequested((v as { personas?: PersonaOut[] }).personas, 'monsterId', group.map((m) => m.id)),
      }),
    })),
  )

  const descriptionPromise = earlySession.batch<{ nodes: DescriptionOut[] }>(
    descriptionChunks.map((group) => ({
      kind: 'world' as const,
      prompt: [
        `아래 ${group.length}개 묘사 노드의 서술을 만들어라. 각 노드는 요청한 단계 수만큼 만든다.`,
        `nodes 배열은 정확히 ${group.length}개이고, nodeId는 아래 목록의 값만 쓴다.`,
        ...group.map((d) => `- ${d.nodeId} (${d.floor}층, ${d.steps}단계)`),
      ].join('\n'),
      schema: descriptionSchema(),
      aux: { task: 'description', ids: group.map((d) => d.nodeId) },
      validators: [
        completeCoverage('nodes', 'nodeId'),
        {
          // 묘사 체인은 core가 만든 후속 구조와 길이가 정확히 맞아야 한다 (RULES 0절)
          name: 'descriptionStepCount',
          check: (v: unknown) => {
            const nodes = (v as { nodes?: DescriptionOut[] })?.nodes ?? []
            return nodes.flatMap((n) => {
              const want = group.find((g) => g.nodeId === n.nodeId)?.steps
              return want !== undefined && n.steps.length !== want
                ? [{
                    code: 'WB_STEP_COUNT',
                    field: n.nodeId,
                    detail: `${n.steps.length}단계 — 요청은 ${want}단계`,
                    fix: `${n.nodeId}은 정확히 ${want}단계로 만들어라. 더도 덜도 아니다.`,
                  }]
                : []
            })
          },
        },
      ],
      remember: false,
      transform: (v) => ({
        nodes: keepRequested((v as { nodes?: DescriptionOut[] }).nodes, 'nodeId', group.map((d) => d.nodeId)),
      }),
    })),
  )

  const briefRes = await briefPromise
  track(briefRes)
  const briefMs = Date.now() - started
  const brief = briefRes.ok ? briefRes.value : null
  progress('scenario', `${briefMs}ms · ` + (brief ? `해석 완료: ${brief.title}` : '해석 실패'))

  // 해석 결과를 안정 구간에 얹은 세션 — 이후 생성물이 같은 세계를 공유하고 캐시도 먹는다
  const stable = [...baseStable, ...(brief ? scenarioSections(brief) : [])]
  const craft = (id: string): PromptSession => engine.session({ sessionId: id, stable })

  // ── 2단계: 해석이 필요한 생성 (인카운터·단서) ──
  progress(
    'craft',
    `페르소나 ${skeleton.monsters.length + 1} · 인카운터 ${skeleton.encounters.length} · ` +
      `묘사 ${skeleton.descriptions.length} · 단서 ${skeleton.clues.length}`,
  )

  const session = craft('wb-craft')

  // 앞서 띄운 페르소나·묘사는 해석과 겹쳐 이미 진행 중이다. 여기서 함께 기다린다.
  const [personaResults, descriptionResults, encounterResults, clueResult] = await Promise.all([
    personaPromise,
    descriptionPromise,

    session.batch<{ details: EncounterOut[] }>(
      encounterChunks.map((group) => ({
        kind: 'world' as const,
        // "디테일과 폴백"이라고만 쓰면 모델이 둘을 별개 항목으로 보고 같은 노드를 두 벌
        // 만들거나 없는 노드를 지어낸다(실호출로 확인). 개수와 대상을 못 박는다.
        prompt: [
          `아래 ${group.length}개 인카운터의 상황 디테일을 만들어라. 폴백은 각 항목 안의 fallback 필드에 넣는다.`,
          `details 배열은 정확히 ${group.length}개이고, nodeId는 아래 목록의 값만 쓴다.`,
          ...group.map((e) => `- ${e.nodeId} (${e.floor}층, ${e.kind})`),
        ].join('\n'),
        schema: encounterDetailSchema(ruleset),
        aux: { task: 'encounter', ids: group.map((e) => e.nodeId) },
        // 폴백은 장애 시 실제로 게임에 나가는 텍스트다. 생성 시점에 규칙을 지키게 해야
        // 나중에 정합성 검사에서 걸려도 고칠 방법이 없다.
        validators: [
          completeCoverage('details', 'nodeId'),
          {
            name: 'fallbackNarrationLength',
            check: (v: unknown) => {
              const details = (v as { details?: EncounterOut[] })?.details ?? []
              return details.flatMap((d) => {
                const text = (d.fallback as { narration?: string } | undefined)?.narration ?? ''
                const n = countSentences(text)
                return n > ruleset.narration.maxSentences
                  ? [{
                      code: 'TONE_TOO_LONG',
                      field: `${d.nodeId}.fallback.narration`,
                      detail: `${n}문장 — 상한 ${ruleset.narration.maxSentences}문장`,
                      fix: `${d.nodeId}의 fallback.narration을 ${ruleset.narration.maxSentences}문장 이내로 줄여라.`,
                    }]
                  : []
              })
            },
          },
          // 폴백 자체를 판정 응답으로서 검증한다 — RULES 10절 "verdict는 주사위 결과로
          // 결정". 굴림 없는 폴백은 자유행동을 굴려보지도 못하게 막는다.
          fallbackIsRollable(ruleset),
        ],
        remember: false,
        transform: (v) => {
          const details = keepRequested((v as { details?: EncounterOut[] }).details, 'nodeId', group.map((e) => e.nodeId))
          for (const d of details) d.fallback = normalizeAdjudication(d.fallback) as Record<string, unknown>
          return { details }
        },
      })),
    ),
    skeleton.clues.length > 0 && brief
      ? session.ask<{ clues: ClueOut[] }>({
          kind: 'world',
          prompt: [
            '아래 단서들의 문구를 만들어라. 각 단서를 보스의 균열 중 하나에 연결한다.',
            ...skeleton.clues.map((c) => `- ${c.id} (${c.floor}층)`),
            '',
            `균열: ${brief.boss.cracks.map((c) => c.id).join(', ')}`,
          ].join('\n'),
          schema: clueSchema(),
          aux: {
            task: 'clue',
            ids: skeleton.clues.map((c) => c.id),
            crackIds: brief.boss.cracks.map((c) => c.id),
          },
          validators: [completeCoverage('clues', 'clueId')],
          remember: false,
          transform: (v) => ({
            clues: keepRequested((v as { clues?: ClueOut[] }).clues, 'clueId', skeleton.clues.map((c) => c.id)),
          }),
        })
      : null,
  ])

  // 실패한 조각은 조용히 사라진다 — 왜 실패했는지 흘려주지 않으면 "생성물이 비었다"만
  // 보이고 원인을 알 수 없다. 실호출에서 인카운터 절반이 이렇게 빠지고 있었다.
  const failures: string[] = []
  const collect = <T>(
    results: readonly { ok: boolean; attempts: number; usage: DriverUsage; violations: readonly Violation[]; error?: Error }[],
    label: string,
    take: (r: unknown) => T[] | undefined,
    into: T[],
  ) => {
    for (const r of results) {
      track(r)
      const got = r.ok ? take(r) : undefined
      if (got) into.push(...got)
      else {
        const why = r.violations.map((v) => v.code).join(',') || r.error?.message || '알 수 없음'
        failures.push(`${label}: ${why}`)
      }
    }
  }

  collect(personaResults, 'persona', (r) => (r as { value?: { personas?: PersonaOut[] } }).value?.personas, personas)
  collect(encounterResults, 'encounter', (r) => (r as { value?: { details?: EncounterOut[] } }).value?.details, encounters)
  collect(descriptionResults, 'description', (r) => (r as { value?: { nodes?: DescriptionOut[] } }).value?.nodes, descriptions)
  if (clueResult) collect([clueResult], 'clue', (r) => (r as { value?: { clues?: ClueOut[] } }).value?.clues, clues)
  if (failures.length > 0) progress('craft-fail', failures.join(' · '))

  progress('craft', `생성 ${Date.now() - started - briefMs}ms`)
  stats.elapsedMs = Date.now() - started
  const issues = checkWorldConsistency(
    { brief, personas, encounters, descriptions, clues },
    skeleton,
    ruleset,
  )
  progress('done', `완료 ${stats.elapsedMs}ms · 호출 ${stats.calls} · 정합성 문제 ${issues.length}`)

  return { brief, personas, encounters, descriptions, clues, issues, stats }
}

// ── 정합성 검사 — 코드로 한다. LLM에 다시 묻지 않는다 ──────────────────────

export function checkWorldConsistency(
  world: Pick<WorldBuildResult, 'brief' | 'personas' | 'encounters' | 'descriptions' | 'clues'>,
  skeleton: WorldSkeleton,
  ruleset: D20Ruleset,
): Violation[] {
  const issues: Violation[] = []
  const { brief, personas, encounters, descriptions, clues } = world

  if (!brief) {
    issues.push({ code: 'WB_NO_BRIEF', detail: '시나리오 해석에 실패해 세계 정의가 없다' })
  } else {
    if (brief.floors.length !== skeleton.floors) {
      issues.push({
        code: 'WB_FLOOR_COUNT',
        detail: `층 설계 ${brief.floors.length}개 — 뼈대는 ${skeleton.floors}층`,
      })
    }
    if (!Array.isArray(brief.prologue) || brief.prologue.length === 0) {
      issues.push({ code: 'WB_NO_PROLOGUE', detail: '프롤로그 문단이 비어 있다 — 시작 화면이 채워지지 않는다' })
    }
    if (brief.boss.cracks.length !== skeleton.boss.crackCount) {
      issues.push({
        code: 'WB_CRACK_COUNT',
        detail: `균열 ${brief.boss.cracks.length}개 — 뼈대는 ${skeleton.boss.crackCount}개`,
      })
    }
  }

  // 뼈대의 모든 대상에 생성물이 있는가
  const wantMonsters = [...skeleton.monsters.map((m) => m.id), skeleton.boss.id]
  const gotPersona = new Set(personas.map((p) => p.monsterId))
  for (const id of wantMonsters) {
    if (!gotPersona.has(id)) issues.push({ code: 'WB_MISSING_PERSONA', field: id, detail: `${id} 페르소나 없음` })
  }

  const gotEncounter = new Set(encounters.map((e) => e.nodeId))
  for (const e of skeleton.encounters) {
    if (!gotEncounter.has(e.nodeId)) {
      issues.push({ code: 'WB_MISSING_ENCOUNTER', field: e.nodeId, detail: `${e.nodeId} 디테일 없음` })
    }
  }

  const descById = new Map(descriptions.map((d) => [d.nodeId, d]))
  for (const d of skeleton.descriptions) {
    const got = descById.get(d.nodeId)
    if (!got) {
      issues.push({ code: 'WB_MISSING_DESCRIPTION', field: d.nodeId, detail: `${d.nodeId} 서술 없음` })
    } else if (got.steps.length !== d.steps) {
      issues.push({
        code: 'WB_STEP_COUNT',
        field: d.nodeId,
        detail: `${d.nodeId} 서술 ${got.steps.length}단계 — 요청은 ${d.steps}단계`,
      })
    }
  }

  // 폴백은 게임 중 실제로 쓰이는 응답이다. 규칙을 어기면 장애 시 더 큰 문제가 된다.
  const validators = d20RichValidators(ruleset)
  for (const e of encounters) {
    const v = runValidators(e.fallback, validators, { sessionId: 'wb', turnId: e.nodeId })
    for (const violation of v) {
      issues.push({ ...violation, field: `${e.nodeId}.fallback.${violation.field ?? ''}`.replace(/\.$/, '') })
    }
  }

  // 단서가 실재하는 균열에 붙었는가
  if (brief) {
    const crackIds = new Set(brief.boss.cracks.map((c) => c.id))
    for (const c of clues) {
      if (!crackIds.has(c.crackId)) {
        issues.push({
          code: 'WB_CLUE_ORPHAN',
          field: c.clueId,
          detail: `${c.clueId}가 없는 균열 ${c.crackId}를 가리킴`,
        })
      }
    }
    const gotClue = new Set(clues.map((c) => c.clueId))
    for (const c of skeleton.clues) {
      if (!gotClue.has(c.id)) issues.push({ code: 'WB_MISSING_CLUE', field: c.id, detail: `${c.id} 문구 없음` })
    }
  }

  // 세계에 없다고 선언한 것이 생성물에 섞이지 않았는가
  if (brief && brief.forbidden.length > 0) {
    const blob = JSON.stringify({ personas, encounters, descriptions, clues })
    for (const f of brief.forbidden) {
      if (f.length >= 2 && blob.includes(f)) {
        issues.push({ code: 'WB_FORBIDDEN_LEAK', detail: `세계에 없다고 한 "${f}"가 생성물에 등장` })
      }
    }
  }

  return issues
}
