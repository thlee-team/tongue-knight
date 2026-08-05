// 픽스처 재생 GM — 실호출 캡처 콘텐츠 팩(MockContentPack)을 재생하는 GmClient.
//
// 동작 원리: 하드코딩 mock GM 위에 캡처 콘텐츠를 **덮어쓰는 오버레이**다.
//   - 판정 규칙(승인/거절 기준·DC·지시 입력·재판단)은 mock GM 그대로 — 결정성 유지
//   - 서술·페르소나·인트로·프롤로그·에필로그 문구만 캡처 풀에서 결정적 해시로 뽑는다
//   - 풀이 빈 항목은 mock 응답이 그대로 남는다 (부분 캡처에도 안전)
// 캡처의 id 참조(effects 등)는 증류 단계에서 이미 제거됐다 (fixtureContent.ts).

import type { EncounterKind } from '@/core/types'
import { createMockGm, MOCK_BOSS_DC } from './mockGm'
import { parseMockDirective } from './mockDirective'
import type { DiceResultSample, JudgeSample, MockContentPack } from './fixtureContent'
import type {
  EpilogueRequest,
  GenerateWorldRequest,
  GMTurnRequest,
  GmClient,
} from './types'

/** FNV-1a 32비트 — 같은 키는 항상 같은 샘플 (렌더·재호출 안정) */
function fnv1a(text: string): number {
  let hash = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return hash >>> 0
}

function hashPick<T>(items: T[], key: string): T | undefined {
  if (items.length === 0) return undefined
  return items[fnv1a(key) % items.length]
}

export function createFixtureGm(pack: MockContentPack): GmClient {
  const mock = createMockGm()
  // mock의 지시 정산(!승인 → 다음 dice-result에 stateChanges)을 미러링 — 지시가 걸린
  // 굴림 결과는 오버레이 없이 mock 응답을 그대로 통과시켜 정산을 보존한다
  let directivePending = false

  return {
    async generateWorld(request: GenerateWorldRequest) {
      const base = await mock.generateWorld(request)

      for (const monster of request.monsters) {
        const persona = hashPick(pack.personas, monster.id)
        if (persona) base.personas[monster.id] = structuredClone(persona)
      }
      if (pack.bossPersona) base.personas[request.boss.monsterId] = structuredClone(pack.bossPersona)

      const kindByNode = new Map<string, EncounterKind>()
      for (const encounter of request.encounters) kindByNode.set(encounter.nodeId, encounter.kind)
      for (const [nodeId, detail] of Object.entries(base.encounterDetails)) {
        if (nodeId === request.boss.nodeId) {
          if (pack.bossIntro) detail.intro = pack.bossIntro
          if (pack.bossFallback) detail.fallback = structuredClone(pack.bossFallback)
          continue
        }
        const kind = kindByNode.get(nodeId)
        if (!kind) continue
        const intro = hashPick(pack.encounterIntros[kind] ?? [], nodeId)
        if (intro) detail.intro = intro
        const fallback = hashPick(pack.encounterFallbacks[kind] ?? [], nodeId)
        if (fallback) detail.fallback = structuredClone(fallback)
      }

      for (const [nodeId, steps] of Object.entries(base.descriptionDetails)) {
        // 체인 길이가 같은 캡처만 재생 대상 — 길이가 어긋나면 core 검증에 걸린다
        const matching = pack.descriptionChains.filter((chain) => chain.length === steps.length)
        const chain = hashPick(matching, nodeId)
        if (chain) base.descriptionDetails[nodeId] = [...chain]
      }

      const clueIds = Object.keys(base.clueTexts)
      for (const [i, clueId] of clueIds.entries()) {
        // 단서는 노트에 나란히 쌓인다 — 해시 대신 순번 순환으로 같은 판 내 중복을 피한다
        if (pack.clueTexts.length > 0) base.clueTexts[clueId] = pack.clueTexts[i % pack.clueTexts.length]
      }

      const prologue = hashPick(pack.prologues, request.boss.monsterId)
      if (prologue) base.prologue = structuredClone(prologue)

      return base
    },

    async turn(request: GMTurnRequest) {
      const base = await mock.turn(request)

      // 지시 입력(!승인/!거절)·재판단은 테스트 장치 — mock 응답 그대로
      if (request.turnType === 'rejudge') return base
      if (request.turnType !== 'dice-result') {
        const directive = parseMockDirective(request.userInput)
        if (directive) {
          directivePending = directive.verdict === 'approve'
          return base
        }
        directivePending = false // 평문 입력 — mock과 동일하게 직전 지시를 정리
      }

      const solo = !request.monster

      if (request.turnType === 'dice-result') {
        if (directivePending) {
          directivePending = false // 지시 정산이 실린 응답 — 덮지 않는다
          return base
        }
        const sample = pickDiceResult(pack.diceResults, request.diceResult.success, solo, request.turnId)
        if (!sample) return base
        return {
          turnId: base.turnId,
          verdict: base.verdict,
          narration: sample.narration,
          ...(sample.hpDelta !== undefined ? { stateChanges: { hp: sample.hpDelta } } : {}),
        }
      }

      // 판정 턴: 승인/거절은 mock 규칙이 정하고, 문구·DC만 같은 상황의 캡처에서 가져온다
      const sample = pickJudge(pack.judgeTurns, request.turnType, base.verdict === 'approve', solo, request.turnId)
      if (!sample) return base
      const response = { ...base, narration: sample.narration }
      if (response.diceRoll && sample.dc !== undefined) {
        // 캡처 DC를 쓰되 보스 난이도는 지키고, 유효성은 mock과 같은 기준으로 남긴다
        response.diceRoll = { ...response.diceRoll, dc: request.node.kind === 'boss' ? Math.max(sample.dc, MOCK_BOSS_DC) : sample.dc }
      }
      return response
    },

    epilogue(request: EpilogueRequest) {
      const exact = pack.epilogues.filter(
        (e) => e.endingType === request.ending.type && e.cause === request.ending.cause,
      )
      const sameType = pack.epilogues.filter((e) => e.endingType === request.ending.type)
      const sample = hashPick(exact.length > 0 ? exact : sameType, request.ending.cause)
      if (sample) return Promise.resolve({ epilogue: sample.epilogue })
      return mock.epilogue(request)
    },
  }
}

/** 같은 turnType > 같은 verdict·solo 순으로 좁혀 뽑는다 — 부족하면 조건을 하나씩 푼다 */
function pickJudge(
  samples: JudgeSample[],
  turnType: JudgeSample['turnType'],
  approve: boolean,
  solo: boolean,
  key: string,
): JudgeSample | undefined {
  const verdict = approve ? 'approve' : 'reject'
  const tiers = [
    samples.filter((s) => s.turnType === turnType && s.verdict === verdict && s.solo === solo),
    samples.filter((s) => s.verdict === verdict && s.solo === solo),
    samples.filter((s) => s.verdict === verdict),
  ]
  for (const tier of tiers) {
    const picked = hashPick(tier, key)
    if (picked) return picked
  }
  return undefined
}

function pickDiceResult(
  samples: DiceResultSample[],
  success: boolean,
  solo: boolean,
  key: string,
): DiceResultSample | undefined {
  const tiers = [
    samples.filter((s) => s.success === success && s.solo === solo),
    samples.filter((s) => s.success === success),
  ]
  for (const tier of tiers) {
    const picked = hashPick(tier, key)
    if (picked) return picked
  }
  return undefined
}
