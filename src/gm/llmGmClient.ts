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

import { AMBIENT_COUNT, sanitizeAmbient } from '@/core/ambient'
import type { PromptEngine, PromptSession } from '@tongue-knight/prompt-engine'
import {
  adjudicationSchema,
  buildWorld,
  d20RichValidators,
  epilogueSchema,
  normalizeAdjudication,
  scenarioSections,
  trimSentences,
  type D20Ruleset,
  type QualityLevel,
  type ScenarioBrief,
  type WorldSkeleton,
} from '@tongue-knight/prompt-engine/presets/d20'
import type { Persona, Stats } from '@/core/types'
import { sanitizeTraits } from '@/core/monsterAi'
import { DC_MAX, DC_MIN } from '@/core/dice'
import type { GMEffect } from '@/core/gmEffects'
import type {
  EpilogueRequest,
  EpilogueResponse,
  GenerateWorldRequest,
  GenerateWorldResponse,
  GMOutcome,
  GMResponse,
  GMTurnRequest,
  GMTurnResponse,
  GmClient,
  EncounterDetail,
} from './types'
import { PROLOGUE, PROLOGUE_REFERENCE } from './prologue'
import { mapSections, type WorldMapBrief } from './mapBrief'
import { createMockGm } from './mockGm'

export interface LlmGmClientOptions {
  engine: PromptEngine
  ruleset: D20Ruleset
  /** 이번 판의 시나리오 원문 — 커스텀 시나리오가 없으면 기본 시나리오 텍스트 */
  scenario: string
  /** 세이브 슬롯별 대화 맥락 분리 (RULES.md 9절 — 세이브/로드 시 snapshot/restore) */
  sessionId?: string
  /**
   * 정확도 레벨 — 속도와 품질의 손잡이. 기본 'balanced'.
   *
   * 여기서는 **시작 생성**에만 걸린다. 판정 턴의 effort·확장 사고는 엔진 라우팅이
   * 정하므로(`d20Routes({ quality })`), 엔진을 만들 때 같은 레벨을 함께 넘겨야
   * 손잡이가 양쪽에 걸린다.
   */
  quality?: QualityLevel
  /** 월드빌드 배치 크기. 작을수록 호출이 늘고 응답이 짧아진다. 레벨보다 우선한다 */
  chunkSize?: number
  onProgress?: (stage: string, detail: string) => void
}

/**
 * 엔진 리치 응답 — 계약(GMResponse)보다 필드가 많다. 필요한 것만 추려 넘긴다.
 * outcomes 갈래는 구형(문자열 서술)·신형({narration, effects} 번들) 모두 수용한다
 * (decisions/0013 — 엔진 스키마 전환과 무관하게 어댑터가 흡수)
 */
interface RichAdjudication {
  verdict?: unknown
  narration?: unknown
  diceRoll?: { required?: unknown; stat?: unknown; dc?: unknown }
  outcomes?: { success?: unknown; failure?: unknown }
  /** 재판단(rejudge) 응답의 교정 정산 — 계약으로 넘겨야 session이 적용한다 (셀프리뷰 P1) */
  effects?: unknown
  stateChanges?: Record<string, unknown>
}

export function createLlmGmClient(options: LlmGmClientOptions): GmClient {
  const { engine, ruleset, scenario } = options
  const sessionId = options.sessionId ?? 'game'
  let session: PromptSession | null = null

  /** 시작 생성이 해석한 이번 판의 세계 — 판정 턴의 안정 구간에 얹는다 */
  let worldBrief: ScenarioBrief | null = null

  /**
   * 이번 판의 던전 지도 (decisions/0024) — 절차 생성 결과라 판 내내 불변이다.
   * worldBrief와 같은 자리에 붙들었다가 턴 세션의 안정 구간에 함께 얹는다
   */
  let worldMap: WorldMapBrief | null = null

  /** 세션마다 붙는 시나리오 원문 — 이 게임이 어느 세계인지 */
  const scenarioSection = { id: 'scenario-raw', title: '시나리오', body: scenario.trim() }

  /**
   * 턴 세션은 게임 한 판 내내 유지된다 — 맥락 연속성이 여기에 쌓인다.
   *
   * 안정 구간에 **시나리오와 해석 결과, 그리고 던전 지도를 얹는다.** 안 얹으면 GM이
   * 세계를 모른 채 판정한다 — 마법이 없는 세계에서 "손끝에 불꽃을 피운다"를 승인하고
   * 불꽃이 피어오르는 서술까지 붙였다(전 구간 품질 체크로 확인). 층 테마·보스·소품도
   * 여기서 온다. 지도는 노드 연결과 배치를 준다 (decisions/0024) — 셋 다 판 내내
   * 불변이므로 캐시 프리픽스가 유지된다. 현재 위치·발견 여부는 변동 구간(aux) 몫이다.
   *
   * 첫 턴에 만든다. 정상 플로우에서는 그 전에 generateWorld가 끝나 있다 — 그래서
   * 해석 결과가 들어간다. 세이브 로드처럼 생성 없이 턴부터 시작하면 원문만 들어가고,
   * 어느 쪽이든 세션 수명 동안 바이트가 고정되므로 캐시 프리픽스는 안전하다.
   */
  const turnSession = (): PromptSession =>
    (session ??= engine.session({
      sessionId: `${sessionId}-turn`,
      stable: [
        scenarioSection,
        // 제목·목표는 고정값이다 — 생성 성패와 무관하게 항상 들어간다. 판정 GM이
        // 플레이어의 목표를 모르면 목표에서 벗어난 자유행동도 그냥 승인한다
        ...scenarioSections({ ...(worldBrief ?? {}), title: PROLOGUE.title, goal: PROLOGUE.objective }),
        ...(worldMap ? mapSections(worldMap) : []),
      ],
    }))

  return {
    async generateWorld(request: GenerateWorldRequest): Promise<GenerateWorldResponse> {
      // **buildWorld보다 먼저** 붙든다 (Codex 리뷰 P1 PR #51). 생성이 던지거나 타임아웃
      // 나면 session.ts가 mock 세계로 게임을 계속하는데, 대입이 아래에 있으면 그 판은
      // 첫 턴에 지도 없는 안정 구간으로 굳어 끝까지 복구되지 않는다. 지도는 요청에 실려
      // 온 절차 생성 결과라 생성 성패와 무관하다 (decisions/0024)
      worldMap = request.map

      const world = await buildWorld({
        engine,
        ruleset,
        scenario,
        skeleton: toSkeleton(request),
        // 고정 프롤로그를 참고자료로 넘긴다 — 플레이어가 먼저 읽는 도입부이므로,
        // 세계·페르소나·인카운터가 여기서 어긋나면 첫 화면부터 앞뒤가 안 맞는다.
        // 안정 구간이라 캐시 프리픽스에 들어가고 판 내내 재전송되지 않는다
        extraStable: [{ id: 'prologue', title: '도입부 (플레이어가 이미 읽은 글)', body: PROLOGUE_REFERENCE }],
        quality: options.quality,
        chunkSize: options.chunkSize,
        onProgress: options.onProgress,
      })

      // 판정 턴이 이 세계를 알고 판정하도록 붙들어 둔다 (turnSession 참고).
      // 이쪽은 생성 결과라 실패하면 살릴 것이 없다 — 지도와 달리 위로 못 올린다
      worldBrief = world.brief

      const generated: GenerateWorldResponse = {
        personas: Object.fromEntries(world.personas.map((p) => [p.monsterId, toPersona(p)])),
        encounterDetails: Object.fromEntries(
          world.encounters.map((e) => [e.nodeId, toEncounterDetail(e.intro, e.fallback)]),
        ),
        descriptionDetails: Object.fromEntries(world.descriptions.map((d) => [d.nodeId, d.steps])),
        clueTexts: Object.fromEntries(world.clues.map((c) => [c.clueId, c.text])),
        // 전 맵 공용 3줄 — 노드 배분은 core가 nodeId로 계산한다 (decisions/0022).
        // 스키마 description은 런타임 제약이 아니라 규약 위반이 그대로 통과한다 —
        // 채택 전에 정제하고(중복·개행·길이), 모자란 만큼은 아래 누락 보정이 메운다
        ambientTexts: sanitizeAmbient(world.brief?.ambient, ruleset.narration.maxLineChars),
        // 프롤로그는 생성하지 않는다 — 고정 텍스트다 (src/gm/prologue.ts). 아래 buildWorld에
        // 참고자료로도 넘기므로 생성물이 이 도입부와 같은 이야기를 한다
        prologue: structuredClone(PROLOGUE),
      }

      // 조각이 비어도 게임은 시작시킨다. 빠진 자리를 그대로 두면 그 노드는 게임 내내
      // 하드코딩 안전망으로 돌아가므로, **빠진 것만** mock GM 생성물로 메운다
      // (실호출에서 인카운터 8개 중 7개만 생성되는 것을 확인 — 재요청해도 남을 수 있다).
      const gaps = missingOf(request, generated)
      if (gaps.length > 0) {
        options.onProgress?.('fill', `생성 누락 ${gaps.length}건을 mock으로 메움: ${gaps.join(', ')}`)
        fillGaps(generated, await createMockGm().generateWorld(request))
      }
      if (world.issues.length > 0) {
        options.onProgress?.('issues', world.issues.map((i) => `${i.code} ${i.field ?? ''}`.trim()).join(' · '))
      }
      return generated
    },

    async turn(request: GMTurnRequest): Promise<GMTurnResponse> {
      // 굴림 결과 통보 턴은 없다 (decisions/0013) — 판정 응답의 outcomes 양 갈래
      // (서술+정산)를 core가 보관했다가 굴림 후 스스로 고른다. 여기 오는 턴은
      // 판정(free-action·combat-persuasion)과 재판단(rejudge)뿐이다.
      const r = await turnSession().ask<RichAdjudication>({
        kind: routeKind(request),
        prompt: turnPrompt(request, ruleset.narration),
        context: request.history.length > 0 ? contextFrom(request.history) : undefined,
        aux: turnAux(request),
        schema: adjudicationSchema(ruleset),
        validators: d20RichValidators(ruleset),
        // 길이 초과는 **반려가 아니라 잘라낸다.**
        //
        // 판정 턴에서 재요청은 약 8초를 더 쓴다 — 타임아웃 예산을 넘겨 폴백이 나가고,
        // 플레이어는 GM 서술 대신 준비된 문구를 본다. 길이 하나로 그 대가를 치를 이유가
        // 없다. 서술은 뒤 문장을 덜어내도 앞이 성립한다.
        //
        // 자르기로 규칙 위반이 덮이지는 않는다 — 성패를 확정했거나 없는 개념을 쓴
        // 문장은 짧아져도 그대로 남고, 검증기가 자른 뒤에도 돈다.
        transform: (v) => {
          const value = normalizeAdjudication(v) as RichAdjudication
          const limit = ruleset.narration.maxSentences
          if (typeof value.narration === 'string') {
            const cut = trimSentences(value.narration, limit)
            if (cut !== value.narration) {
              options.onProgress?.('turn-trim', `${request.turnId}: 서술을 ${limit}문장으로 줄임`)
              value.narration = cut
            }
          }
          // 갈래 서술도 그대로 화면에 나간다 — 구형(문자열)·신형(narration 객체) 모두
          const out = value.outcomes
          if (out) {
            for (const key of ['success', 'failure'] as const) {
              const branch = out[key]
              if (typeof branch === 'string') out[key] = trimSentences(branch, limit)
              else if (typeof branch === 'object' && branch !== null) {
                const b = branch as { narration?: unknown }
                if (typeof b.narration === 'string') b.narration = trimSentences(b.narration, limit)
              }
            }
          }
          return value
        },
        turnId: request.turnId,
      })

      // 재요청으로 해결된 위반은 **조용히 지나가면 안 된다.** 통과했으니 화면에는
      // 아무 흔적이 없지만, 그 자리는 프롬프트가 실전에서 새고 있는 지점이고 왕복
      // 8초를 더 쓴 지점이다 (khai 요청 2026-08-06 — decisions/0021). 게임 로그가
      // 아니라 콘솔로 흘린다: 플레이어가 볼 것이 아니라 만드는 사람이 볼 것이다
      if (r.retried && r.retried.length > 0) {
        const why = r.retried.map((v) => `${v.code}${v.field ? `(${v.field})` : ''}`).join(', ')
        console.warn(
          `[GM 경고] ${request.turnType} (turnId ${request.turnId}) — 1차 응답이 반려되어 재요청함: ${why}`,
          r.retried,
        )
        options.onProgress?.('turn-retried', `${request.turnType}: ${why}`)
      }

      // 폴백을 여기서 만들지 않는다 — session.ts의 폴백 계층이 받아야 한다.
      // 다만 **왜 실패했는지는 알려준다.** 이걸 안 흘리면 게임에서는 "GM이 밋밋한
      // 문구로 대답한다"로만 보이고 원인을 알 수 없다 (실제로 그렇게 새고 있었다).
      if (!r.ok) {
        const why = r.violations.map((v) => `${v.code}${v.field ? `(${v.field})` : ''}`).join(', ')
        options.onProgress?.('turn-fail', `${request.turnType}: ${why || r.error?.message || '알 수 없음'}`)
        throw new Error(`GM 응답 실패: ${why || r.error?.message}`)
      }
      return { turnId: request.turnId, ...toGmResponse(r.value) }
    },

    /** 대화 맥락 스냅샷 — 세이브에 실려 새로고침 복원 시 GM 기억을 되살린다 (0013 후속) */
    snapshotConversation(): unknown {
      // worldBrief·지도도 함께 싣는다 — 복원 판은 generateWorld 없이 턴부터 시작하므로,
      // 안 실으면 GM이 세계 해석도 지도도 없이 판정한다 (turnSession 안정 구간 주석 참고)
      return { brief: worldBrief, map: worldMap, conversation: session ? session.snapshot() : null }
    },

    restoreConversation(snapshot: unknown): void {
      if (typeof snapshot !== 'object' || snapshot === null) return
      const snap = snapshot as { brief?: ScenarioBrief | null; map?: WorldMapBrief | null; conversation?: unknown }
      // brief·지도는 세션 생성 **전에** 되살린다 — turnSession의 안정 구간이 저장 당시와 같은
      // 바이트로 구성되어야 스냅샷 지문이 일치한다 (conversation.restore 경고 방지)
      if (snap.brief && !worldBrief) worldBrief = snap.brief
      if (snap.map && !worldMap) worldMap = snap.map
      if (typeof snap.conversation === 'object' && snap.conversation !== null) {
        const warning = turnSession().restore(snap.conversation as Parameters<PromptSession['restore']>[0])
        if (warning) options.onProgress?.('restore-warn', warning)
      }
    },

    async epilogue(request: EpilogueRequest): Promise<EpilogueResponse> {
      // 시나리오를 안 넣으면 모델이 이 세계에 없는 인물·설정을 지어낸다(실호출로 확인 —
      // 소금 광산 이야기에 "돈 키호테"가 등장했다). 에필로그도 같은 세계여야 한다.
      const r = await engine
        .session({
          sessionId: `${sessionId}-epilogue`,
          stable: [scenarioSection, ...(worldBrief ? scenarioSections(worldBrief) : [])],
        })
        .ask<{ epilogue: string }>({
        kind: 'epilogue',
        // ending은 통합 EndingInfo — type은 삽화 구분, cause가 실제 종료 사유다 (RULES.md 9절)
        prompt:
          request.ending.type === 'clear'
            ? '이 모험의 마무리를 써라. 플레이어가 이 시나리오의 목표를 이뤘다. 시나리오에 실제로 등장한 인물·장소만 쓴다.'
            : `이 모험의 마무리를 써라. 플레이어의 모험은 실패로 끝났다 (사유: ${request.ending.cause}). 시나리오에 실제로 등장한 인물·장소만 쓴다.`,
        aux: { task: 'epilogue', ending: request.ending, ...request.history, death: request.deathContext },
        schema: epilogueSchema(),
        remember: false,
      })
      if (!r.ok) throw new Error('에필로그 생성 실패')
      return { epilogue: r.value.epilogue }
    },
  }
}

// ── 생성 누락 메우기 ────────────────────────────────────────────────────────

/** 요청한 것 중 생성물에 없는 것 (보스 노드 포함 — 보스도 인카운터 디테일 대상이다) */
function missingOf(request: GenerateWorldRequest, got: GenerateWorldResponse): string[] {
  const out: string[] = []
  for (const m of request.monsters) if (!got.personas[m.id]) out.push(m.id)
  if (!got.personas[request.boss.monsterId]) out.push(request.boss.monsterId)
  for (const e of request.encounters) if (!got.encounterDetails[e.nodeId]) out.push(e.nodeId)
  if (!got.encounterDetails[request.boss.nodeId]) out.push(request.boss.nodeId)
  for (const d of request.descriptions) {
    const steps = got.descriptionDetails[d.nodeId]
    // 개수가 어긋나도 core가 체인을 못 채운다 — 없는 것과 같다
    if (!steps || steps.length !== d.chain.length) out.push(d.nodeId)
  }
  for (const c of request.clues) if (!got.clueTexts[c.id]) out.push(c.id)
  // 3줄 미만이면 화면이 한 문구로 쏠린다 — 원래 문제 그대로다 (decisions/0022)
  if (got.ambientTexts.filter((x) => x.trim().length > 0).length < AMBIENT_COUNT) out.push('ambientTexts')
  return out
}

/** 빠진 키만 채운다 — 이미 생성된 것은 덮어쓰지 않는다 */
function fillGaps(target: GenerateWorldResponse, from: GenerateWorldResponse): void {
  for (const [k, v] of Object.entries(from.personas)) target.personas[k] ??= v
  for (const [k, v] of Object.entries(from.encounterDetails)) target.encounterDetails[k] ??= v
  for (const [k, v] of Object.entries(from.descriptionDetails)) {
    if (!target.descriptionDetails[k] || target.descriptionDetails[k].length !== v.length) {
      target.descriptionDetails[k] = v
    }
  }
  for (const [k, v] of Object.entries(from.clueTexts)) target.clueTexts[k] ??= v
  // 부분 생성은 섞지 않는다 — 세계관이 다른 두 출처의 문구가 한 맵에 섞이면 더 어색하다
  if (target.ambientTexts.filter((x) => x.trim().length > 0).length < AMBIENT_COUNT) {
    target.ambientTexts = from.ambientTexts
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
    // 보스 노드도 인카운터 디테일 대상이다 (types.ts EncounterDetail 주석). 빼면
    // 클라이맥스인 보스전의 intro·준비 폴백이 매번 mock으로 채워진다(실호출로 확인).
    encounters: [
      ...request.encounters.map((e) => ({ nodeId: e.nodeId, floor: e.floor, kind: e.kind as string })),
      { nodeId: request.boss.nodeId, floor: floors, kind: 'boss' },
    ],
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
  traits?: { aggression?: number; caution?: number; whimsy?: number }
}): Persona {
  return {
    name: p.name,
    role: p.role,
    personality: p.personality,
    want: p.want,
    weakness: p.weakness,
    habit: p.quirk,
    flaw: p.flaw,
    // GM 생성 수치의 유일한 진입 보정 지점 — 누락 기본값 5·0~10 클램프 (decisions/0017)
    traits: sanitizeTraits(p.traits),
  }
}

function toEncounterDetail(intro: string, fallback: Record<string, unknown>): EncounterDetail {
  return { intro, fallback: toGmResponse(fallback as RichAdjudication) }
}

/**
 * 리치 응답 → 계약 형태. 계약에 없는 필드(difficulty·leverage 등)는 버린다.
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
  // 양 갈래 결과 번들 (decisions/0013) — 두 갈래가 모두 유효할 때만 계약으로 넘긴다.
  // 불완전하면 통째로 버린다 — session.ts가 폴백 번들로 보정한다 (normalizeOutcomes)
  const success = toOutcome(value.outcomes?.success)
  const failure = toOutcome(value.outcomes?.failure)
  if (success && failure) out.outcomes = { success, failure }
  // 최상위 effects — rejudge 응답의 교정 정산 통로 (decisions/0013). 안 넘기면 GM의
  // 교정이 항상 "철회"로 처리되어 죽은 채널이 된다 (셀프리뷰 P1). 형태 검증은 core 몫
  if (Array.isArray(value.effects) && value.effects.length > 0) {
    out.effects = value.effects as GMEffect[]
  }
  if (value.stateChanges && Object.keys(value.stateChanges).length > 0) {
    out.stateChanges = value.stateChanges as GMResponse['stateChanges']
  }
  return out
}

/** 리치 갈래 → 계약 GMOutcome. 구형(문자열 서술)·신형({narration, effects}) 모두 수용 */
function toOutcome(branch: unknown): GMOutcome | undefined {
  if (typeof branch === 'string' && branch.trim().length > 0) return { narration: branch }
  if (typeof branch === 'object' && branch !== null) {
    const b = branch as { narration?: unknown; effects?: unknown }
    if (typeof b.narration === 'string' && b.narration.trim().length > 0) {
      // effects는 형태 검증 없이 통과 — 위반은 core 검증 → rejudge가 잡는다 (경계 방어는 core 몫)
      return Array.isArray(b.effects) && b.effects.length > 0
        ? { narration: b.narration, effects: b.effects as GMEffect[] }
        : { narration: b.narration }
    }
  }
  return undefined
}

// ── 프롬프트 ────────────────────────────────────────────────────────────────

function routeKind(request: GMTurnRequest): string {
  if (request.node.kind === 'boss') return 'boss'
  return request.turnType === 'combat-persuasion' ? 'combat' : 'turn'
}

function turnPrompt(request: GMTurnRequest, narration: { maxSentences: number; maxLineChars: number }): string {
  switch (request.turnType) {
    case 'free-action':
    case 'combat-persuasion':
      // 상한은 안정 구간에도 적혀 있지만 그것만으로는 17%가 넘겼다(전 구간 품질 체크).
      // 괄호 메모가 아니라 **명령형**으로 쓴다 — 그 형태가 준수율 100%를 지켰다
      return [
        request.userInput,
        '',
        `narration은 ${narration.maxSentences}문장 이내로 쓴다. 문장마다 줄바꿈하고, 한 줄은 ${narration.maxLineChars}자를 넘기지 않는다.`,
      ].join('\n')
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
    // 서술 상한 완화 판단에 쓰인다 (narrationDiscipline) — 결과 통보 턴이 사라져
    // 모든 턴이 판정 국면(judge·비이벤트)이다 (decisions/0013)
    phase: 'judge',
    event: false,
    node: request.node,
    player: { stats: request.player.stats, hp: request.player.hp },
    // id·type·count 동봉 필수 (khai 실플레이 2026-08-07). count는 골드 등 스택 잔량을
    // GM이 봐야 회수(remove) 수량을 낼 수 있어서고(셀프리뷰 P1 — 이름만 보내면 시작
    // 소지금 기준으로 잔액을 가정한다), id·type은 **소모 판정의 근거**다. 이름만 보내면
    // GM은 자기가 몇 턴 전에 지은 id를 기억해야만 회수할 수 있고(프롬프트는 id 회수를
    // 요구한다), 그 물건이 어떤 성격인지도 볼 수 없다
    inventory: request.player.inventory
      .filter((i) => i !== null)
      .map((i) => ({ id: i!.id, name: i!.name, type: i!.type, count: i!.count ?? 1 })),
  }
  if (request.monster) {
    aux.monster = { id: request.monster.id, stats: request.monster.stats, persona: request.monster.persona }
  }
  if (request.boss) aux.boss = { cracks: request.boss.cracks, notes: request.boss.notes }
  // GM이 flags·note effect로 새긴 기록 — 되돌려 보여줘야 다음 판단에 쓰인다 (0013 후속)
  if (request.flags) aux.flags = request.flags
  if (request.notes) aux.notes = request.notes
  // 이 컨텍스트의 대화 이력 (khai-0804a) — 역제안 후 재시도가 흐름을 잇는 근거
  if (request.dialogue && request.dialogue.length > 0) aux.dialogue = request.dialogue
  if (request.freeAction) aux.freeAction = request.freeAction
  // effects 대상 후보 (RULES.md 10절) — GM은 이 안에서만 ID를 고른다. 안 실으면
  // 프롬프트가 effects를 내도 ID가 환각이라 core 검증에서 전부 반려된다
  if (request.candidates) aux.candidates = request.candidates
  // 지도의 변동 구간 (decisions/0024) — 안정 구간의 배치표를 어디까지 말해도 되는지
  // 가르는 기준이다. 규율 문구가 이 **키 이름을 그대로 지목**하므로 이름을 바꾸면
  // mapSections도 함께 고쳐야 한다. 빈 배열도 싣는다 — 키가 없으면 "해소된 것이 없다"와
  // "모른다"를 GM이 구분할 수 없고, 아끼는 것은 스무 자 남짓이다
  aux.discoveredNodeIds = request.discoveredNodeIds
  aux.resolvedNodeIds = request.resolvedNodeIds
  return aux
}
