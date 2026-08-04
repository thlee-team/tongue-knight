// LLM GmClient — 프롬프트 엔진을 `GmClient` 계약에 맞춘 어댑터.
//
// 이 파일이 하는 일은 **번역뿐**이다:
//   GM 계약(src/gm/types.ts)  ⇄  프롬프트 엔진(packages/prompt-engine)
// 게임 규칙 판정·상태 전이는 core, 폴백·재판단 정책은 session.ts, 프롬프트 조립·검증·
// 재요청은 엔진이 한다. 여기서 규칙을 새로 만들지 않는다.
//
// 연동 스펙: docs/GM-ENGINE-INTEGRATION.md
//
// **실패하면 던진다.** session.ts의 폴백 계층(준비 폴백 → 하드코딩 안전망)이 받아야 하는데,
// 여기서 임의의 응답을 만들어 돌려주면 그 계층이 건너뛰어진다 (RULES.md 10절).

import type { PromptEngine, PromptSession } from '@tongue-knight/prompt-engine'
import {
  adjudicationSchema,
  buildWorld,
  d20RichValidators,
  epilogueSchema,
  normalizeAdjudication,
  type D20Ruleset,
  type WorldSkeleton,
} from '@tongue-knight/prompt-engine/presets/d20'
import type { Persona, Stats } from '@/core/types'
import { DC_MAX, DC_MIN } from '@/core/dice'
import type {
  EpilogueRequest,
  EpilogueResponse,
  GenerateWorldRequest,
  GenerateWorldResponse,
  GMResponse,
  GMTurnRequest,
  GMTurnResponse,
  GmClient,
  EncounterDetail,
} from './types'
import { FALLBACK_PROLOGUE } from './fallbackContent'

export interface LlmGmClientOptions {
  engine: PromptEngine
  ruleset: D20Ruleset
  /** 이번 판의 시나리오 원문 — 커스텀 시나리오가 없으면 기본 시나리오 텍스트 */
  scenario: string
  /** 세이브 슬롯별 대화 맥락 분리 (RULES.md 9절 — 세이브/로드 시 snapshot/restore) */
  sessionId?: string
  /** 월드빌드 배치 크기. 작을수록 호출이 늘고 응답이 짧아진다 */
  chunkSize?: number
  onProgress?: (stage: string, detail: string) => void
}

/** 엔진 리치 응답 — 계약(GMResponse)보다 필드가 많다. 필요한 것만 추려 넘긴다 */
interface RichAdjudication {
  verdict?: unknown
  narration?: unknown
  diceRoll?: { required?: unknown; stat?: unknown; dc?: unknown }
  outcomes?: { success?: unknown; failure?: unknown }
  stateChanges?: Record<string, unknown>
}

export function createLlmGmClient(options: LlmGmClientOptions): GmClient {
  const { engine, ruleset, scenario } = options
  const sessionId = options.sessionId ?? 'game'
  let session: PromptSession | null = null

  /** 턴 세션은 게임 한 판 내내 유지된다 — 맥락 연속성이 여기에 쌓인다 */
  const turnSession = (): PromptSession => (session ??= engine.session({ sessionId: `${sessionId}-turn` }))

  return {
    async generateWorld(request: GenerateWorldRequest): Promise<GenerateWorldResponse> {
      const world = await buildWorld({
        engine,
        ruleset,
        scenario,
        skeleton: toSkeleton(request),
        chunkSize: options.chunkSize,
        onProgress: options.onProgress,
      })

      // 조각이 비어도 게임은 시작시킨다 — 빠진 자리는 session.ts가 mock GM 생성물로 메운다
      return {
        personas: Object.fromEntries(world.personas.map((p) => [p.monsterId, toPersona(p)])),
        encounterDetails: Object.fromEntries(
          world.encounters.map((e) => [e.nodeId, toEncounterDetail(e.intro, e.fallback)]),
        ),
        descriptionDetails: Object.fromEntries(world.descriptions.map((d) => [d.nodeId, d.steps])),
        clueTexts: Object.fromEntries(world.clues.map((c) => [c.clueId, c.text])),
        prologue: world.brief
          ? {
              title: world.brief.title,
              paragraphs: world.brief.prologue,
              objective: world.brief.goal,
            }
          : structuredClone(FALLBACK_PROLOGUE),
      }
    },

    async turn(request: GMTurnRequest): Promise<GMTurnResponse> {
      const r = await turnSession().ask<RichAdjudication>({
        kind: routeKind(request),
        prompt: turnPrompt(request),
        context: request.history.length > 0 ? contextFrom(request.history) : undefined,
        aux: turnAux(request),
        schema: adjudicationSchema(ruleset),
        validators: d20RichValidators(ruleset),
        transform: (v) => normalizeAdjudication(v) as RichAdjudication,
        turnId: request.turnId,
      })

      // 폴백을 여기서 만들지 않는다 — session.ts의 폴백 계층이 받아야 한다
      if (!r.ok) throw new Error(`GM 응답 실패: ${r.violations.map((v) => v.code).join(', ') || r.error?.message}`)

      return { turnId: request.turnId, ...toGmResponse(r.value) }
    },

    async epilogue(request: EpilogueRequest): Promise<EpilogueResponse> {
      const r = await engine.session({ sessionId: `${sessionId}-epilogue` }).ask<{ epilogue: string }>({
        kind: 'epilogue',
        prompt:
          request.ending === 'clear'
            ? '이 모험의 마무리를 써라. 플레이어가 광산 문제를 해결했다.'
            : '이 모험의 마무리를 써라. 플레이어는 광산에서 쓰러졌다.',
        aux: { task: 'epilogue', ending: request.ending, ...request.history, death: request.deathContext },
        schema: epilogueSchema(),
        remember: false,
      })
      if (!r.ok) throw new Error('에필로그 생성 실패')
      return { epilogue: r.value.epilogue }
    },
  }
}

// ── 번역 ────────────────────────────────────────────────────────────────────

function toSkeleton(request: GenerateWorldRequest): WorldSkeleton {
  const floors = Math.max(
    1,
    ...request.encounters.map((e) => e.floor),
    ...request.descriptions.map((d) => d.floor),
    ...request.monsters.map((m) => m.floor),
  )
  return {
    floors,
    monsters: request.monsters.map((m) => ({ id: m.id, floor: m.floor })),
    boss: { id: request.boss.monsterId, crackCount: request.boss.cracks.length },
    encounters: request.encounters.map((e) => ({ nodeId: e.nodeId, floor: e.floor, kind: e.kind })),
    descriptions: request.descriptions.map((d) => ({
      nodeId: d.nodeId,
      floor: d.floor,
      steps: d.chain.length,
    })),
    clues: request.clues.map((c) => ({ id: c.id, floor: c.floor })),
  }
}

/** 엔진은 quirk, 게임은 habit — 같은 것을 다르게 부른다 */
function toPersona(p: {
  name: string
  role: string
  personality: string
  want: string
  weakness: string
  quirk: string
  flaw: string
}): Persona {
  return {
    name: p.name,
    role: p.role,
    personality: p.personality,
    want: p.want,
    weakness: p.weakness,
    habit: p.quirk,
    flaw: p.flaw,
  }
}

function toEncounterDetail(intro: string, fallback: Record<string, unknown>): EncounterDetail {
  return { intro, fallback: toGmResponse(fallback as RichAdjudication) }
}

/**
 * 리치 응답 → 계약 형태. 계약에 없는 필드(outcomes·difficulty·leverage 등)는 버린다.
 * DC가 룰셋 범위를 벗어나면 diceRoll을 통째로 버린다 — session.ts가 폴백 DC로 보정한다.
 */
function toGmResponse(value: RichAdjudication): GMResponse {
  const out: GMResponse = {
    verdict: value.verdict === 'reject' ? 'reject' : 'approve',
    narration: typeof value.narration === 'string' ? value.narration : '',
  }
  const d = value.diceRoll
  if (d && typeof d.stat === 'string' && typeof d.dc === 'number' && d.dc >= DC_MIN && d.dc <= DC_MAX) {
    out.diceRoll = { required: d.required !== false, stat: d.stat as keyof Stats, dc: Math.round(d.dc) }
  }
  if (value.stateChanges && Object.keys(value.stateChanges).length > 0) {
    out.stateChanges = value.stateChanges as GMResponse['stateChanges']
  }
  return out
}

// ── 프롬프트 ────────────────────────────────────────────────────────────────

function routeKind(request: GMTurnRequest): string {
  if (request.node.kind === 'boss') return 'boss'
  switch (request.turnType) {
    case 'negotiation':
      return 'negotiation'
    case 'combat-persuasion':
      return 'combat'
    default:
      return 'turn'
  }
}

function turnPrompt(request: GMTurnRequest): string {
  switch (request.turnType) {
    case 'free-action':
    case 'negotiation':
    case 'combat-persuasion':
      return request.userInput
    case 'dice-result': {
      const { diceResult: r } = request
      return [
        `주사위 결과를 알린다: d20 ${r.roll} + 수정치 ${r.modifier} = ${r.total} (DC ${r.dc}).`,
        r.success ? '성공이다. 성공 서술을 써라.' : '실패다. 실패 서술을 써라.',
        '이번 턴은 결과를 확정해 서술한다. 새 판정을 요구하지 마라.',
      ].join('\n')
    }
    case 'rejudge':
      return [
        '직전 응답이 아래 이유로 승인되지 않았다. 그 부분만 고쳐 다시 판단하라.',
        request.rejudge.reason,
        '',
        `직전 응답: ${JSON.stringify(request.rejudge.previous)}`,
      ].join('\n')
  }
}

function contextFrom(history: string[]): string {
  return ['지금까지의 흐름:', ...history.slice(-6).map((h) => `- ${h}`)].join('\n')
}

function turnAux(request: GMTurnRequest): Record<string, unknown> {
  const aux: Record<string, unknown> = {
    turnType: request.turnType,
    // 서술 상한 완화 판단에 쓰인다 (narrationDiscipline)
    phase: request.turnType === 'dice-result' ? 'narrate' : 'judge',
    node: request.node,
    player: { stats: request.player.stats, hp: request.player.hp },
    inventory: request.player.inventory.filter(Boolean).map((i) => i?.name),
  }
  if (request.monster) {
    aux.monster = { id: request.monster.id, stats: request.monster.stats, persona: request.monster.persona }
  }
  if (request.boss) aux.boss = { cracks: request.boss.cracks, notes: request.boss.notes }
  if (request.freeAction) aux.freeAction = request.freeAction
  return aux
}
