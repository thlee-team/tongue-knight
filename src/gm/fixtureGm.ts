// 픽스처 재생 GM — 실호출 캡처 콘텐츠 팩(MockContentPack)을 재생하는 GmClient.
//
// 동작 원리: 하드코딩 mock GM 위에 캡처 콘텐츠를 **덮어쓰는 오버레이**다.
//   - 판정 규칙(승인/거절 기준·outcomes 갈래 번들·지시 입력·재판단)은 mock GM 그대로 —
//     결정성 유지. outcomes 계약(decisions/0013-outcome-bundle)에서 갈래 서술·정산은
//     승인 응답에 사전 확정되고 굴림 후 GM 재호출이 없다 — 오버레이는 이를 건드리지 않는다
//   - **입력 독립 콘텐츠만 재생한다**: 페르소나·인카운터 인트로·폴백·묘사·단서·
//     프롤로그·에필로그 + 판정 DC. 턴 서술(판정·갈래)은 캡처 당시 유저 입력이
//     문장에 박혀 있어 재생하면 지금 입력과 어긋난다 — mock의 입력 중립 문구를 쓴다
//     (실플레이 리허설로 확인, decisions/0014)
//   - 풀이 빈 항목은 mock 응답이 그대로 남는다 (부분 캡처에도 안전)
// 캡처의 id 참조(effects 등)는 증류 단계에서 이미 제거됐다 (fixtureContent.ts).
// 대화 상태가 없으므로 snapshotConversation/restoreConversation은 생략 (GmClient 선택 계약)

import type { EncounterKind, Persona } from '@/core/types'
import { sanitizeTraits } from '@/core/monsterAi'
import { ALLOW_MOCK_GM_DIRECTIVES } from '@/lib/dev'
import { createMockGm, MOCK_BOSS_DC } from './mockGm'
import { parseMockDirective } from './mockDirective'
import type { CapturedPersona, JudgeSample, MockContentPack } from './fixtureContent'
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

/** 캡처 페르소나 → core Persona — traits 없는 구 캡처는 기본값으로 보정 (decisions/0017) */
function toPersona(captured: CapturedPersona): Persona {
  return { ...structuredClone(captured), traits: sanitizeTraits(captured.traits) }
}

export function createFixtureGm(pack: MockContentPack): GmClient {
  const mock = createMockGm()

  return {
    async generateWorld(request: GenerateWorldRequest) {
      const base = await mock.generateWorld(request)

      for (const monster of request.monsters) {
        const persona = hashPick(pack.personas, monster.id)
        if (persona) base.personas[monster.id] = toPersona(persona)
      }
      if (pack.bossPersona) base.personas[request.boss.monsterId] = toPersona(pack.bossPersona)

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
        // 체인 길이가 같은 캡처 우선 — 길이가 어긋나면 core 검증에 걸린다
        const matching = pack.descriptionChains.filter((chain) => chain.length === steps.length)
        const chain = hashPick(matching, nodeId)
        if (chain) {
          base.descriptionDetails[nodeId] = [...chain]
          continue
        }
        // 같은 길이가 없다 — 캡처 팩의 체인 길이 분포는 캡처 판의 시드에 달려 있어
        // 특정 길이가 통째로 빌 수 있다 (mock 폴백 문구가 같은 문장으로 반복 노출되던
        // 자리 — ali 리포트 2026-08-07 실플레이 2R). 긴 체인을 잘라 맞춘다: 앞 스텝들 +
        // 마지막 스텝 (마지막 스텝이 보상·조우 공개의 마무리라 흐름이 자연스럽다)
        const longer = hashPick(
          pack.descriptionChains.filter((c) => c.length > steps.length),
          nodeId,
        )
        if (longer) {
          base.descriptionDetails[nodeId] = [...longer.slice(0, steps.length - 1), longer[longer.length - 1]]
          continue
        }
        // 긴 체인도 없다 — 전체 스텝 풀에서 스텝별 해시로 채운다 (연속 중복만 회피)
        const pool = pack.descriptionChains.flat()
        if (pool.length > 0) {
          const picked: string[] = []
          for (let i = 0; i < steps.length; i++) {
            let idx = fnv1a(`${nodeId}:${i}`) % pool.length
            if (picked.length > 0 && pool[idx] === picked[picked.length - 1]) idx = (idx + 1) % pool.length
            picked.push(pool[idx])
          }
          base.descriptionDetails[nodeId] = picked
        }
      }

      const clueIds = Object.keys(base.clueTexts)
      for (const [i, clueId] of clueIds.entries()) {
        // 단서는 노트에 나란히 쌓인다 — 해시 대신 순번 순환으로 같은 판 내 중복을 피한다
        if (pack.clueTexts.length > 0) base.clueTexts[clueId] = pack.clueTexts[i % pack.clueTexts.length]
      }

      // 캡처 프롤로그는 **재생하지 않는다** — 프롤로그는 고정 텍스트이고 "mock·LLM 어느
      // 쪽으로 돌든 프롤로그 화면은 이 텍스트"가 규약이다 (src/gm/prologue.ts, khai 2026-08-08).
      // 팩의 prologues는 그 결정 이전 캡처의 잔재다. 재생하면 화면이 고정 도입부와 어긋나고,
      // 프롤로그를 생성 대기 중에 미리 띄우는 화면에서는 읽는 도중 글이 갈아끼워진다
      return base
    },

    async turn(request: GMTurnRequest) {
      const base = await mock.turn(request)

      // 턴 서술·outcomes 번들은 전부 mock 유지 (입력 중립) — 오버레이는 판정 DC 하나뿐.
      // 재판단은 그대로 통과 (교정 effects 포함 — mock이 소유)
      if (request.turnType === 'rejudge') return base
      // 지시 입력(!승인/!거절)은 테스터가 DC까지 지정한다 — 건드리지 않는다
      // (프로덕션에서는 mock이 지시를 해석하지 않으므로 여기도 같은 게이트 — PR #42 P1)
      if (ALLOW_MOCK_GM_DIRECTIVES && parseMockDirective(request.userInput)) return base

      if (!base.diceRoll) return base
      const sample = pickJudgeDc(pack.judgeTurns, request.turnType, !request.monster, request.turnId)
      if (sample?.dc === undefined) return base
      // 캡처 DC로 난이도에 변화를 준다 — 보스 난이도 하한은 지킨다 (RULES.md 9절)
      const dc = request.node.kind === 'boss' ? Math.max(sample.dc, MOCK_BOSS_DC) : sample.dc
      return { ...base, diceRoll: { ...base.diceRoll, dc } }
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

/** DC 샘플 선택: 같은 turnType·solo 승인 샘플 우선 — 부족하면 조건을 하나씩 푼다 */
function pickJudgeDc(
  samples: JudgeSample[],
  turnType: JudgeSample['turnType'],
  solo: boolean,
  key: string,
): JudgeSample | undefined {
  const approved = samples.filter((s) => s.verdict === 'approve' && s.dc !== undefined)
  const tiers = [
    approved.filter((s) => s.turnType === turnType && s.solo === solo),
    approved.filter((s) => s.solo === solo),
    approved,
  ]
  for (const tier of tiers) {
    const picked = hashPick(tier, key)
    if (picked) return picked
  }
  return undefined
}
