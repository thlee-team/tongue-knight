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
import type { Violation } from '../../validate/types'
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
import { d20RichValidators } from './validators'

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
  premise: string
  tone: string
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

const CHUNK = 4

function chunk<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size))
  return out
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

  // ── 1단계: 시나리오 해석 (순차 — 이후 전부가 이 결과 위에 선다) ──
  progress('scenario', '시나리오 해석 중')
  const briefSession = engine.session({
    sessionId: 'wb-scenario',
    stable: [...d20StableSections(ruleset), ...(options.extraStable ?? [])],
  })
  const briefRes = await briefSession.ask<ScenarioBrief>({
    kind: 'world',
    prompt: [
      '아래 시나리오를 이 게임의 구조로 옮겨라.',
      '',
      scenario.trim(),
    ].join('\n'),
    schema: scenarioBriefSchema(skeleton.floors),
    aux: { task: 'scenario', floors: skeleton.floors, crackCount: skeleton.boss.crackCount },
    remember: false,
  })
  track(briefRes)
  const brief = briefRes.ok ? briefRes.value : null
  progress('scenario', brief ? `해석 완료: ${brief.title}` : '해석 실패 — 폴백 없이 진행')

  // 해석 결과를 안정 구간에 얹은 세션 — 이후 생성물이 같은 세계를 공유하고 캐시도 먹는다
  const stable = [
    ...d20StableSections(ruleset),
    ...(options.extraStable ?? []),
    ...(brief ? scenarioSections(brief) : []),
  ]
  const craft = (id: string): PromptSession => engine.session({ sessionId: id, stable })

  // ── 2단계: 생성 (배치 병렬) ──
  const personas: PersonaOut[] = []
  const encounters: EncounterOut[] = []
  const descriptions: DescriptionOut[] = []
  const clues: ClueOut[] = []

  const monsterChunks = chunk([...skeleton.monsters, { id: skeleton.boss.id, floor: skeleton.floors }], chunkSize)
  const encounterChunks = chunk(skeleton.encounters, chunkSize)
  const descriptionChunks = chunk(skeleton.descriptions, chunkSize)

  progress('craft', `페르소나 ${skeleton.monsters.length + 1} · 인카운터 ${skeleton.encounters.length} · 묘사 ${skeleton.descriptions.length} · 단서 ${skeleton.clues.length}`)

  const session = craft('wb-craft')

  const personaResults = await session.batch<{ personas: PersonaOut[] }>(
    monsterChunks.map((group) => ({
      kind: 'world' as const,
      prompt: `아래 몬스터들의 페르소나를 만들어라.\n${group.map((m) => `- ${m.id} (${m.floor}층${m.id === skeleton.boss.id ? ', 보스' : ''})`).join('\n')}`,
      schema: personaSchema(),
      aux: { task: 'persona', ids: group.map((m) => m.id) },
      remember: false,
    })),
  )
  for (const r of personaResults) {
    track(r)
    if (r.ok && Array.isArray(r.value?.personas)) personas.push(...r.value.personas)
  }

  const encounterResults = await session.batch<{ details: EncounterOut[] }>(
    encounterChunks.map((group) => ({
      kind: 'world' as const,
      prompt: `아래 인카운터의 상황 디테일과 폴백 응답을 만들어라.\n${group.map((e) => `- ${e.nodeId} (${e.floor}층, ${e.kind})`).join('\n')}`,
      schema: encounterDetailSchema(ruleset),
      aux: { task: 'encounter', ids: group.map((e) => e.nodeId) },
      remember: false,
      transform: (v) => {
        const val = v as { details?: EncounterOut[] }
        if (Array.isArray(val?.details)) {
          for (const d of val.details) d.fallback = normalizeAdjudication(d.fallback) as Record<string, unknown>
        }
        return val as { details: EncounterOut[] }
      },
    })),
  )
  for (const r of encounterResults) {
    track(r)
    if (r.ok && Array.isArray(r.value?.details)) encounters.push(...r.value.details)
  }

  const descriptionResults = await session.batch<{ nodes: DescriptionOut[] }>(
    descriptionChunks.map((group) => ({
      kind: 'world' as const,
      prompt: `아래 묘사 노드의 서술을 만들어라. 각 노드는 요청한 단계 수만큼 만든다.\n${group.map((d) => `- ${d.nodeId} (${d.floor}층, ${d.steps}단계)`).join('\n')}`,
      schema: descriptionSchema(),
      aux: { task: 'description', ids: group.map((d) => d.nodeId) },
      remember: false,
    })),
  )
  for (const r of descriptionResults) {
    track(r)
    if (r.ok && Array.isArray(r.value?.nodes)) descriptions.push(...r.value.nodes)
  }

  if (skeleton.clues.length > 0 && brief) {
    const clueRes = await session.ask<{ clues: ClueOut[] }>({
      kind: 'world',
      prompt: [
        '아래 단서들의 문구를 만들어라. 각 단서를 보스의 균열 중 하나에 연결한다.',
        ...skeleton.clues.map((c) => `- ${c.id} (${c.floor}층)`),
        '',
        `균열: ${brief.boss.cracks.map((c) => c.id).join(', ')}`,
      ].join('\n'),
      schema: clueSchema(),
      aux: { task: 'clue', crackIds: brief.boss.cracks.map((c) => c.id) },
      remember: false,
    })
    track(clueRes)
    if (clueRes.ok && Array.isArray(clueRes.value?.clues)) clues.push(...clueRes.value.clues)
  }

  stats.elapsedMs = Date.now() - started
  const issues = checkWorldConsistency({ brief, personas, encounters, descriptions, clues }, skeleton, ruleset)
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
        issues.push({ code: 'WB_CLUE_ORPHAN', field: c.clueId, detail: `${c.clueId}가 없는 균열 ${c.crackId}를 가리킴` })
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
