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
import { qualityProfile, type QualityLevel } from './quality'
import {
  clueSchema,
  descriptionSchema,
  encounterDetailSchema,
  normalizeAdjudication,
  personaSchema,
  scenarioBossSchema,
  scenarioCoreSchema,
  scenarioStageSchema,
} from './schemas'
import {
  completeCoverage,
  countSentences,
  d20RichValidators,
  diceRollWithinRuleset,
  LENGTH_REJECT_FACTOR,
  personaTraitsValid,
  trimSentences,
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

/** 해석 중 **무대** (`scenarioStageSchema`) — 인카운터·묘사가 기다린다 */
export interface ScenarioStage {
  floors: { floor: number; theme: string; mood: string; monsterTrend: string }[]
  forbidden: string[]
  props: string[]
  /** 특징 없는 노드의 씬 묘사 후보 — 전 맵 공용 3줄 (decisions/0022) */
  ambient: string[]
}

/** 해석 중 **보스** (`scenarioBossSchema`) — 단서가 균열에 걸리므로 단서가 기다린다 */
export interface ScenarioBoss {
  boss: { name: string; role: string; belief: string; cracks: { id: string; label: string; hint: string }[] }
}

/** 해석 중 생성물이 기다리는 전부 (`scenarioCoreSchema`) */
export interface ScenarioCore extends ScenarioStage, ScenarioBoss {}

export interface ScenarioBrief extends ScenarioCore {
  premise?: string
  tone?: string
  factions?: { name: string; want: string }[]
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
  /** 성격 수치 3축 0~10 정수 (decisions/0017) — 검증기 통과 후에도 게임 어댑터가 클램프 */
  traits?: { aggression?: number; caution?: number; whimsy?: number }
}

export interface EncounterOut {
  nodeId: string
  intro: string
  /** GM 계약이 아직 받지 않는 필드 — `richEncounters`를 켰을 때만 채워진다 */
  hotspots?: string[]
  choices?: string[]
  leverage?: string[]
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
  /** 정확도 레벨 — chunkSize의 바닥값을 정한다. 기본 'balanced' */
  quality?: QualityLevel
  /** 한 배치에 묶을 항목 수 — 크면 호출이 줄고 응답이 길어진다. 레벨보다 우선한다 */
  chunkSize?: number
  /** 해석을 무대·보스로 쪼갤 것인가. 지정하지 않으면 레벨이 정한다 */
  splitInterpretation?: boolean
  /**
   * 인카운터에 hotspots·choices·leverage까지 만들 것인가. 기본 false.
   * GM 계약(`EncounterDetail`)에 자리가 없어 지금은 버려진다 — 켜면 그만큼 느려진다.
   */
  richEncounters?: boolean
  onProgress?: (stage: string, detail: string) => void
}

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
 * 부분 해석을 온전한 모양으로 되돌린다.
 *
 * 해석은 무대·보스 두 조각으로 나뉘어 나가고 **한쪽만 실패할 수 있다.** 남은 조각만 든
 * 객체를 그대로 내보내면 소비자가 `brief.floors.length`에서 터진다 — 빠진 자리는 빈 값으로
 * 채워 "없음"을 표현한다. 어느 조각이 비었는지는 checkWorldConsistency가 따로 보고한다.
 */
function normalizeBrief(core: Partial<ScenarioCore> | null): ScenarioBrief | null {
  if (!core) return null
  return {
    floors: core.floors ?? [],
    boss: core.boss ?? { name: '', role: '', belief: '', cracks: [] },
    forbidden: core.forbidden ?? [],
    props: core.props ?? [],
    ambient: core.ambient ?? [],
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
  const profile = qualityProfile(options.quality)
  const chunkSize = options.chunkSize ?? profile.chunkSize
  const splitInterpretation = options.splitInterpretation ?? profile.splitInterpretation
  const richEncounters = options.richEncounters ?? false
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
  // 지연을 정하는 것은 호출 수가 아니라 **한 응답의 출력 토큰 수**다(실측 약 50 tok/s,
  // claude-sonnet-5). 그래서 "기다려야 하는 것"과 "기다릴 필요 없는 것"을 같은 응답에
  // 묶지 않는 것이 유일하게 효과가 큰 수단이다.
  //
  //   해석 stage (층·금지·소품) ─┬─▶ 인카운터·단서   ← 이것만 기다린다
  //   해석 boss  (보스·균열)     ─┘
  //   페르소나·묘사                      ← 원문만으로 만든다. 처음부터 같이 출발
  //
  // 제목·목표·프롤로그는 **아예 만들지 않는다** — 고정 텍스트이고 참고자료로 들어온다
  // (extraStable). 예전에는 이 셋이 해석 출력의 약 30%를 차지해 인카운터 출발을 늦췄다.
  // 무대·보스를 다시 나누는 것은 `quality`가 정한다
  // (`splitInterpretation` — 빠른 대신 층 테마와 보스가 서로를 못 본다).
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

  // **보스는 여기 없다.** 1단계는 해석 전에 출발하므로 확정된 보스 이름·믿음·균열을
  // 모른다 — 그대로 만들게 두면 brief.boss와 이름이 다른 보스가 두 명 생긴다
  // (실측: 곤작 대덕대덕 vs 고르독, 그린톤 vs 굴대). 보스는 2단계에서 만든다.
  const monsterChunks = chunk(skeleton.monsters, chunkSize)
  const encounterChunks = chunk(skeleton.encounters, chunkSize)
  const descriptionChunks = chunk(skeleton.descriptions, chunkSize)

  // 해석도 같은 안정 구간(원문 포함)을 쓴다 — 페르소나·묘사와 캐시 프리픽스를 공유한다.
  // 예전에는 별도 세션이라 프리픽스가 갈렸고, 원문을 프롬프트에 또 실어 토큰을 두 번 냈다.
  const earlySession = early('wb-early')

  const askStage = () =>
    earlySession.ask<ScenarioStage>({
      kind: 'world',
      prompt: [
        '안정 구간의 시나리오에서 **무대**를 뽑아라.',
        `층은 정확히 ${skeleton.floors}개다. 층마다 공간 컨셉·분위기·서식 몬스터 경향을 정한다.`,
        'ambient는 **아무것도 없는 자리**에 쓸 3줄이다 — 지나칠 뿐인 통로, 볼 것도 할 것도 없는 구석.',
        '층을 가리지 않고 전 맵에서 돌려 쓰므로 특정 층·특정 장소를 가리키지 않는다.',
        '사건이나 발견을 암시하지 마라 — 무언가 있을 것 같다는 인상을 주면 플레이어가 헛걸음한다.',
        '보스·제목·프롤로그는 여기서 쓰지 않는다.',
      ].join('\n'),
      schema: scenarioStageSchema(skeleton.floors),
      aux: { task: 'scenario', floors: skeleton.floors },
      remember: false,
    })

  const askBoss = () =>
    earlySession.ask<ScenarioBoss>({
      kind: 'world',
      prompt: [
        '안정 구간의 시나리오에서 **보스**를 뽑아라.',
        `균열은 정확히 ${skeleton.boss.crackCount}개다. 균열은 설득으로 파고들 틈이어야 한다.`,
        '층 구성·제목·프롤로그는 여기서 쓰지 않는다.',
      ].join('\n'),
      schema: scenarioBossSchema(),
      aux: { task: 'scenario-boss', crackCount: skeleton.boss.crackCount },
      remember: false,
    })

  const askCore = () =>
    earlySession.ask<ScenarioCore>({
      kind: 'world',
      prompt: [
        '안정 구간의 시나리오를 이 게임의 구조로 옮겨라.',
        `층은 정확히 ${skeleton.floors}개, 보스 균열은 ${skeleton.boss.crackCount}개다.`,
        '제목·목표·프롤로그는 여기서 쓰지 않는다. 구조만 낸다.',
      ].join('\n'),
      schema: scenarioCoreSchema(skeleton.floors),
      aux: { task: 'scenario', floors: skeleton.floors, crackCount: skeleton.boss.crackCount },
      remember: false,
    })

  // 나눠 던지면 각 응답이 짧아 생성이 훨씬 일찍 출발한다. 대신 층 테마와 보스가
  // 서로를 보지 못한다 — 그 응집이 필요한 레벨은 한 응답으로 받는다.
  const corePromise = splitInterpretation
    ? Promise.all([askStage(), askBoss()])
    : askCore().then((r) => [r] as const)

  const personaPromise = earlySession.batch<{ personas: PersonaOut[] }>(
    monsterChunks.map((group) => ({
      kind: 'world' as const,
      prompt: [
        `아래 ${group.length}명의 페르소나를 만들어라. personas 배열은 정확히 ${group.length}개이고,`,
        'monsterId는 아래 목록의 값만 쓴다.',
        'traits(성격 수치 0~10 정수 3축)는 성격 묘사와 정합해야 한다 — 겁 많은 개체가 공격성 9일 수 없다.',
        '수치는 전투 중 행동(공격/방어/딴짓)을 코드가 추첨하는 데 쓰이고 플레이어에게는 보이지 않는다 —',
        '플레이어는 성격 묘사로만 유추하므로, 묘사에 수치의 근거가 읽혀야 한다.',
        ...group.map((m) => `- ${m.id} (${m.floor}층${m.id === skeleton.boss.id ? ', 보스' : ''})`),
      ].join('\n'),
      schema: personaSchema(),
      aux: { task: 'persona', ids: group.map((m) => m.id) },
      validators: [completeCoverage('personas', 'monsterId'), personaTraitsValid()],
      remember: false,
      transform: (v) => ({
        personas: keepRequested((v as { personas?: PersonaOut[] }).personas, 'monsterId', group.map((m) => m.id)),
      }),
    })),
  )

  const descriptionPromise = earlySession.batch<{ nodes: DescriptionOut[] }>(
    descriptionChunks.map((group) => ({
      kind: 'world' as const,
      // 씬 묘사도 나레이션 패널에 그대로 나간다 — 상한 없이 두면 한 문단짜리 긴 서술이
      // 나온다(실플레이 확인). 인카운터 intro와 같은 교훈: 상한은 프롬프트에, 항목마다 적는다.
      prompt: [
        `아래 ${group.length}개 묘사 노드의 서술을 만들어라. 각 노드는 요청한 단계 수만큼 만든다.`,
        `nodes 배열은 정확히 ${group.length}개이고, nodeId는 아래 목록의 값만 쓴다.`,
        ...group.map(
          (d) =>
            `- ${d.nodeId} (${d.floor}층, ${d.steps}단계) — 각 단계 ${ruleset.narration.maxSentencesEvent}문장 이내`,
        ),
        '',
        `각 단계는 ${ruleset.narration.maxSentencesEvent}문장을 넘기지 마라.`,
        `문장이 끝날 때마다 줄바꿈해 **한 줄에 한 문장**씩 쓴다 — 한 단계 최대 ${ruleset.narration.maxLines}줄.`,
        `한 줄은 공백 포함 ${ruleset.narration.maxLineChars}자 이내다. 길어질 문장은 더 짧은 문장으로 나눈다.`,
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
        {
          // 안전망 — 평상시에는 transform이 이미 잘라내 여기까지 오지 않는다 (introLength와 동일)
          name: 'descriptionStepLength',
          check: (v: unknown) => {
            const nodes = (v as { nodes?: DescriptionOut[] })?.nodes ?? []
            return nodes.flatMap((n) =>
              (n.steps ?? []).flatMap((s, i) => {
                const count = countSentences(s)
                return count > ruleset.narration.maxSentencesEvent * LENGTH_REJECT_FACTOR
                  ? [{
                      code: 'WB_STEP_TOO_LONG',
                      field: `${n.nodeId}.steps[${i}]`,
                      detail: `${count}문장 — 상한 ${ruleset.narration.maxSentencesEvent}문장`,
                      fix: `${n.nodeId}의 ${i + 1}단계를 ${ruleset.narration.maxSentencesEvent}문장 이내로 줄여라.`,
                    }]
                  : []
              }),
            )
          },
        },
      ],
      remember: false,
      transform: (v) => {
        const nodes = keepRequested((v as { nodes?: DescriptionOut[] }).nodes, 'nodeId', group.map((d) => d.nodeId))
        for (const n of nodes) {
          // **단계 수가 넘치면 앞에서부터 요청한 만큼만 쓴다.** 문장 수와 같은 근거다 —
          // 묘사 체인은 앞에서부터 읽히므로 뒤를 덜어내도 앞이 성립한다.
          //
          // 반려하면 재요청 한 번이 시작 생성의 임계 경로에 얹히고, 그것도 실패하면
          // **그 노드를 통째로 잃어** 게임 내내 하드코딩 문구가 나간다. 실제로 haiku
          // 한 판에서 4개 노드가 이렇게 날아갔다 — 내용은 멀쩡했고 개수만 넘쳤다
          // (요청 1단계에 4단계 생성, 2026-08-08).
          //
          // 모자란 쪽은 잘라낼 수 없으니 그대로 반려한다 — 없는 단계를 지어낼 수는 없다.
          const want = group.find((g) => g.nodeId === n.nodeId)?.steps
          if (want !== undefined && Array.isArray(n.steps) && n.steps.length > want) {
            progress('craft-trim', `${n.nodeId}을 ${want}단계로 줄임 (${n.steps.length}단계 생성)`)
            n.steps = n.steps.slice(0, want)
          }
          // 길이 초과는 반려가 아니라 잘라낸다 — 인카운터 intro와 같은 근거 (아래 주석).
          // 장면 묘사는 뒤 문장을 덜어내도 앞이 성립한다. 자른 사실은 진행 채널로 알린다
          n.steps = (n.steps ?? []).map((s, i) => {
            const cut = trimSentences(s, ruleset.narration.maxSentencesEvent)
            if (cut !== s) {
              progress('craft-trim', `${n.nodeId}.steps[${i}]를 ${ruleset.narration.maxSentencesEvent}문장으로 줄임`)
            }
            return cut
          })
        }
        return { nodes }
      },
    })),
  )

  // 생성이 기다리는 것은 무대·보스뿐이다.
  const coreParts = await corePromise
  for (const r of coreParts) track(r)
  const briefMs = Date.now() - started
  // 한쪽만 실패해도 나머지로 계속한다 — 보스가 없으면 단서만 못 만들고 층은 산다
  const core = coreParts.reduce<Partial<ScenarioCore> | null>(
    (acc, r) => (r.ok ? { ...(acc ?? {}), ...(r.value as object) } : acc),
    null,
  )
  progress(
    'scenario',
    `${briefMs}ms · ` + (core?.boss ? `해석 완료: ${core.boss.name}` : core ? '해석 일부 실패' : '해석 실패'),
  )

  // 해석 결과를 안정 구간에 얹은 세션 — 이후 생성물이 같은 세계를 공유한다
  const stable = [...baseStable, ...(core ? scenarioSections(core) : [])]
  const craft = (id: string): PromptSession => engine.session({ sessionId: id, stable })

  // ── 2단계: 해석이 필요한 생성 (인카운터·단서) ──
  progress(
    'craft',
    `페르소나 ${skeleton.monsters.length + 1} · 인카운터 ${skeleton.encounters.length} · ` +
      `묘사 ${skeleton.descriptions.length} · 단서 ${skeleton.clues.length}`,
  )

  const session = craft('wb-craft')

  // 앞서 띄운 페르소나·묘사는 이미 진행 중이다. 여기서 함께 기다린다.
  /**
   * 보스 페르소나 — **해석 결과를 아는 세션에서** 만든다.
   *
   * 안정 구간에 이번 판의 보스(이름·역할·믿음·균열)가 들어 있으므로, 이름이 어긋나지
   * 않고 성격·약점도 그 균열과 같은 이야기를 한다. 1단계에서 만들면 둘 다 안 된다.
   */
  const bossPersonaPromise = core
    ? session.ask<{ personas: PersonaOut[] }>({
        kind: 'world' as const,
        prompt: [
          '안정 구간의 **보스**를 게임에 쓸 페르소나로 옮겨라. personas 배열은 정확히 1개다.',
          `monsterId는 "${skeleton.boss.id}"를 쓴다.`,
          '이름·역할·믿음은 안정 구간에 이미 정해져 있다 — **그대로 따르고 새로 짓지 마라.**',
          '나머지(원하는 것·약점·말버릇·결함)는 그 믿음과 균열에서 자연스럽게 이어지게 채운다.',
          'traits(성격 수치 0~10 정수 3축)는 성격 묘사와 정합해야 한다.',
        ].join('\n'),
        schema: personaSchema(),
        aux: { task: 'persona', ids: [skeleton.boss.id] },
        validators: [completeCoverage('personas', 'monsterId'), personaTraitsValid()],
        remember: false,
        transform: (v) => {
          const personas = keepRequested((v as { personas?: PersonaOut[] }).personas, 'monsterId', [skeleton.boss.id])
          // **이름은 해석 결과로 덮어쓴다.** 프롬프트로 "그대로 따르라"고만 하면 모델이
          // 번역·변형하거나 새로 지을 수 있고, 그러면 brief.boss와 personas[boss]가 다시
          // 서로 다른 보스를 가리킨다 (Codex 리뷰 P1). 이름은 해석이 이미 정한 값이라
          // 물어볼 것이 없다 — 검증으로 반려하면 재요청만 쓰고 결과는 같다.
          for (const p of personas) if (core?.boss?.name) p.name = core.boss.name
          return { personas }
        },
      })
    : null

  const [personaResults, descriptionResults, encounterResults, clueResult, bossPersonaResult] = await Promise.all([
    personaPromise,
    descriptionPromise,

    session.batch<{ details: EncounterOut[] }>(
      encounterChunks.map((group) => ({
        kind: 'world' as const,
        // "디테일과 폴백"이라고만 쓰면 모델이 둘을 별개 항목으로 보고 같은 노드를 두 벌
        // 만들거나 없는 노드를 지어낸다(실호출로 확인). 개수와 대상을 못 박는다.
        // 길이 제한은 **프롬프트에 적어야 지켜진다.** 스키마 description에만 두었더니
        // 1차 응답의 intro가 매번 상한을 넘겼다(전 구간 품질 체크 3라운드 전부).
        prompt: [
          `아래 ${group.length}개 인카운터의 상황 디테일을 만들어라. 폴백은 각 항목 안의 fallback 필드에 넣는다.`,
          `details 배열은 정확히 ${group.length}개이고, nodeId는 아래 목록의 값만 쓴다.`,
          // 상한을 목록 끝에 한 번만 적으면 안 지켜진다. 실측에서 **보스 노드**의 intro가
          // 8문장으로 나왔다(상한 5) — 클라이맥스라 모델이 더 쓰려 한다. 노드마다 붙인다.
          ...group.map(
            (e) =>
              `- ${e.nodeId} (${e.floor}층, ${e.kind}) — intro ${ruleset.narration.maxSentencesEvent}문장 이내`,
          ),
          '',
          `intro는 ${ruleset.narration.maxSentencesEvent}문장을 넘기지 마라.`,
          `마침표·물음표·느낌표로 끝나는 문장을 ${ruleset.narration.maxSentencesEvent}개까지만 쓴다는 뜻이다.`,
          `문장이 끝날 때마다 줄바꿈해 한 줄에 한 문장씩, 한 줄 ${ruleset.narration.maxLineChars}자 이내로 쓴다.`,
          `fallback.narration은 판정 응답의 상한을 따른다 — ${ruleset.narration.maxSentences}문장 이내.`,
        ].join('\n'),
        schema: encounterDetailSchema(ruleset, richEncounters),
        aux: { task: 'encounter', ids: group.map((e) => e.nodeId) },
        // 폴백은 장애 시 실제로 게임에 나가는 텍스트다. 생성 시점에 규칙을 지키게 해야
        // 나중에 정합성 검사에서 걸려도 고칠 방법이 없다.
        validators: [
          completeCoverage('details', 'nodeId'),
          // 안전망. 평상시에는 transform이 이미 잘라내 여기까지 오지 않는다 —
          // 자르기가 망가지면 긴 intro가 그대로 화면에 나가므로 잣대는 남겨 둔다.
          // 상한은 **사건 상한**(maxSentencesEvent)이다. 인카운터 돌입은 LORE 7절의
          // "새로운 장소·이벤트"에 해당한다 (평시 상한으로 재면 규칙대로 쓴 서술을
          // 반려한다 — 굴림 결과에서 똑같은 실수를 한 번 했다, decisions/0009).
          {
            name: 'introLength',
            check: (v: unknown) => {
              const details = (v as { details?: EncounterOut[] })?.details ?? []
              return details.flatMap((d) => {
                const n = countSentences(d.intro ?? '')
                // 반려는 심각한 초과만 — 조금 넘친 것은 transform이 잘라낸다
                return n > ruleset.narration.maxSentencesEvent * LENGTH_REJECT_FACTOR
                  ? [{
                      code: 'WB_INTRO_TOO_LONG',
                      field: `${d.nodeId}.intro`,
                      detail: `${n}문장 — 상한 ${ruleset.narration.maxSentencesEvent}문장`,
                      fix: `${d.nodeId}의 intro를 ${ruleset.narration.maxSentencesEvent}문장 이내로 줄여라.`,
                    }]
                  : []
              })
            },
          },
          {
            name: 'fallbackNarrationLength',
            check: (v: unknown) => {
              const details = (v as { details?: EncounterOut[] })?.details ?? []
              return details.flatMap((d) => {
                const text = (d.fallback as { narration?: string } | undefined)?.narration ?? ''
                const n = countSentences(text)
                return n > ruleset.narration.maxSentences * LENGTH_REJECT_FACTOR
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
          for (const d of details) {
            // 길이 초과는 **반려가 아니라 잘라낸다.**
            //
            // 프롬프트로는 여기까지가 한계였다 — 상한을 노드마다 붙이고 세어 보라고까지
            // 시켜도 6~7문장이 나온다(실측). 인카운터당 준수율이 약 75%라 4개 전부
            // 1차 통과할 확률은 3분의 1이다. 반려하면 재요청 한 번(약 13초)이 시작
            // 생성의 임계 경로에 그대로 얹히고, 재요청도 실패하면 **그 노드를 통째로 잃는다.**
            //
            // 잘라도 되는 것은 이게 **장면 묘사**이기 때문이다. 뒤 문장을 덜어내도 앞이
            // 성립한다. 규칙(폴백의 굴림 가능성·능력치 같은 것)은 잘라낼 수 없으니
            // 그쪽은 그대로 반려한다. 자른 사실은 진행 채널로 알린다 — 조용히 바꾸지 않는다.
            const cut = trimSentences(d.intro ?? '', ruleset.narration.maxSentencesEvent)
            if (cut !== d.intro) {
              progress('craft-trim', `${d.nodeId}.intro를 ${ruleset.narration.maxSentencesEvent}문장으로 줄임`)
              d.intro = cut
            }
            d.fallback = normalizeAdjudication(d.fallback) as Record<string, unknown>
            // 폴백 서술도 **장면 묘사다** — 위 근거가 그대로 적용된다. intro만 잘라내고
            // 여기를 반려로 두면, 잘라내면 그만인 한 문장 때문에 노드를 통째로 잃는다
            // (haiku 한 판에서 실제로 그랬다 — 5문장, 상한 4문장, 2026-08-08)
            const fb = d.fallback as { narration?: unknown }
            if (typeof fb.narration === 'string') {
              const cutFallback = trimSentences(fb.narration, ruleset.narration.maxSentences)
              if (cutFallback !== fb.narration) {
                progress('craft-trim', `${d.nodeId}.fallback.narration을 ${ruleset.narration.maxSentences}문장으로 줄임`)
                fb.narration = cutFallback
              }
            }
          }
          return { details }
        },
      })),
    ),
    skeleton.clues.length > 0 && core?.boss
      ? session.ask<{ clues: ClueOut[] }>({
          kind: 'world',
          prompt: [
            '아래 단서들의 문구를 만들어라. 각 단서를 보스의 균열 중 하나에 연결한다.',
            ...skeleton.clues.map((c) => `- ${c.id} (${c.floor}층)`),
            '',
            `균열: ${core.boss.cracks.map((c) => c.id).join(', ')}`,
          ].join('\n'),
          schema: clueSchema(),
          aux: {
            task: 'clue',
            ids: skeleton.clues.map((c) => c.id),
            crackIds: core.boss.cracks.map((c) => c.id),
          },
          validators: [completeCoverage('clues', 'clueId')],
          remember: false,
          transform: (v) => ({
            clues: keepRequested((v as { clues?: ClueOut[] }).clues, 'clueId', skeleton.clues.map((c) => c.id)),
          }),
        })
      : null,
    bossPersonaPromise,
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
        // 코드만 흘리면 '무엇을' 어겼는지는 알아도 '얼마나'를 모른다 — 1문장 초과와
        // 2배 초과는 고칠 방법이 다르다. 필드와 상세를 함께 흘린다
        const why =
          r.violations
            .map((v) => `${v.code}${v.field ? `(${v.field})` : ''}${v.detail ? ` ${v.detail}` : ''}`)
            .join(' · ') ||
          r.error?.message ||
          '알 수 없음'
        failures.push(`${label}: ${why}`)
      }
    }
  }

  // 제목·목표·프롤로그는 생성하지 않는다 — 고정 텍스트다 (src/gm/prologue.ts).
  // 해석 결과가 그대로 이번 판의 세계다
  const brief = normalizeBrief(core)

  collect(personaResults, 'persona', (r) => (r as { value?: { personas?: PersonaOut[] } }).value?.personas, personas)
  collect(encounterResults, 'encounter', (r) => (r as { value?: { details?: EncounterOut[] } }).value?.details, encounters)
  collect(descriptionResults, 'description', (r) => (r as { value?: { nodes?: DescriptionOut[] } }).value?.nodes, descriptions)
  if (clueResult) collect([clueResult], 'clue', (r) => (r as { value?: { clues?: ClueOut[] } }).value?.clues, clues)
  if (bossPersonaResult) {
    collect([bossPersonaResult], 'persona-boss', (r) => (r as { value?: { personas?: PersonaOut[] } }).value?.personas, personas)
  }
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
