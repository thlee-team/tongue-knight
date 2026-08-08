// mock GM — LLM 연동 전까지 전체 플로우를 돌리는 대체 구현 (AGENTS.md 공통 규칙).
// RULES.md 10절의 "하드코딩 폴백 세트(최종 안전망)" 겸용.
// 결정적(입력이 같으면 응답이 같음) — 시드 테스트 가능.
// 서술 톤: LORE.md 7절 (2~3문장, 동화풍, 메타 발언 금지). mock 문구는 최소 수준.

import type { EndingInfo, GameState, Persona } from '@/core/types'
import { DC_MAX, DC_MIN } from '@/core/dice'
import { effectsFromStateChanges } from '@/core/gmEffects'
import type { StateChanges } from '@/core/stateChanges'
import { ALLOW_MOCK_GM_DIRECTIVES } from '@/lib/dev'
import { FALLBACK_AMBIENT } from './fallbackContent'
import { PROLOGUE } from './prologue'
import { buildMapBrief } from './mapBrief'
import { parseMockDirective, type MockDirective } from './mockDirective'
import type {
  EpilogueRequest,
  EpilogueResponse,
  GenerateWorldRequest,
  GenerateWorldResponse,
  GMOutcome,
  GMOutcomes,
  GMResponse,
  GMTurnRequest,
  GMTurnResponse,
  GmClient,
} from './types'

/** 자유행동 mock 승인 기준 — 이 길이 이상이면 "구체적인 시도"로 간주 */
export const MOCK_APPROVE_MIN_LENGTH = 10
export const MOCK_DEFAULT_DC = 12
export const MOCK_BOSS_DC = 18

// 페르소나 mock 템플릿 (LORE.md 4절 구조) — id 해시로 결정적 선택.
// traits는 성격 묘사와 정합하게 붙인다 (decisions/0017 — 폴백에서도 전투 AI가 개성을 낸다)
const PERSONA_POOL: Persona[] = [
  {
    name: '곡괭이 고블린 깽',
    role: '갱도 잡부',
    personality: '겁이 많지만 허세를 부린다',
    want: '반짝이는 돌멩이 수집',
    weakness: '어둠 속 큰 소리에 약하다',
    habit: '"내 돌이야!"를 입에 달고 산다',
    flaw: '곡괭이를 자꾸 거꾸로 든다',
    traits: { aggression: 3, caution: 7, whimsy: 5 },
  },
  {
    name: '버섯지기 포자',
    role: '버섯 농장 관리자',
    personality: '느긋하고 수다스럽다',
    want: '아무도 버섯을 밟지 않는 것',
    weakness: '칭찬에 금방 마음이 풀린다',
    habit: '말끝마다 "포옥-" 소리를 낸다',
    flaw: '자기 버섯 이름을 자꾸 까먹는다',
    traits: { aggression: 2, caution: 4, whimsy: 8 },
  },
  {
    name: '녹슨 투구 코볼트 캉',
    role: '자칭 경비대장',
    personality: '규칙에 집착하지만 물러터졌다',
    want: '대장에게 인정받는 것',
    weakness: '통행증이라는 단어에 약하다',
    habit: '툭하면 경례를 한다',
    flaw: '투구가 커서 앞이 잘 안 보인다',
    traits: { aggression: 4, caution: 8, whimsy: 3 },
  },
]

function hashPick<T>(items: T[], key: string): T {
  let hash = 0
  for (const ch of key) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0
  return items[hash % items.length]
}

const ENCOUNTER_INTRO: Record<string, string> = {
  combat: '갱도 그늘에서 몬스터가 불쑥 나타난다. 눈빛이 심상치 않다.',
  trap: '바닥의 돌 하나가 묘하게 들떠 있다. 어딘가 수상하다.',
}

function fallbackResponse(kind: string): GMResponse {
  // 폴백의 verdict는 주사위 결과로 결정된다 (RULES.md 10절) — approve + diceRoll 고정
  return {
    verdict: 'approve',
    narration: ENCOUNTER_INTRO[kind] ?? '앞이 잘 보이지 않지만, 무언가 있다.',
    diceRoll: { required: true, stat: 'tongue', dc: MOCK_DEFAULT_DC },
  }
}

export function createMockGm(): GmClient {
  // 무상태 — 지시의 갈래 정산은 승인 응답의 outcomes 번들에 그대로 실린다 (decisions/0013).
  // dice-result 턴이 사라지면서 "승인 지시를 기억했다가 결과 통보에서 소비"하는 상태도 제거됨
  return {
    generateWorld(request: GenerateWorldRequest): Promise<GenerateWorldResponse> {
      const personas: GenerateWorldResponse['personas'] = {}
      for (const monster of request.monsters) {
        personas[monster.id] = { ...hashPick(PERSONA_POOL, monster.id) }
      }
      personas[request.boss.monsterId] = {
        name: '코볼트 대장 그르목',
        role: '자칭 광산 주인',
        personality: '겉은 당당하지만 속은 균열투성이',
        want: '모두가 자신을 훌륭한 주인으로 인정하는 것',
        weakness: '인정욕구 — 부하들의 뒷말에 크게 흔들린다',
        habit: '"내 광산에서는!"으로 말을 시작한다',
        flaw: '장부를 읽을 줄 모르면서 읽는 척한다',
        traits: { aggression: 8, caution: 5, whimsy: 2 },
      }

      const encounterDetails: GenerateWorldResponse['encounterDetails'] = {}
      for (const encounter of request.encounters) {
        encounterDetails[encounter.nodeId] = {
          intro: ENCOUNTER_INTRO[encounter.kind],
          fallback: fallbackResponse(encounter.kind),
        }
      }
      // 보스 노드 intro·준비 폴백 — 폴백에서도 보스 설득 난이도 유지 (RULES.md 9절)
      encounterDetails[request.boss.nodeId] = {
        intro: '코볼트 대장 그르목이 장부를 덮고 일어선다. "내 광산에서는!" — 목소리가 갱도를 울린다.',
        fallback: {
          verdict: 'approve',
          narration: '그르목이 코웃음을 치면서도 귀는 이쪽을 향해 있다. 혀끝에 모든 것을 걸어보자.',
          diceRoll: { required: true, stat: 'tongue', dc: MOCK_BOSS_DC },
        },
      }

      const descriptionDetails: GenerateWorldResponse['descriptionDetails'] = {}
      for (const description of request.descriptions) {
        descriptionDetails[description.nodeId] = description.chain.map(
          (stepType, i) => `갱도의 공기가 바뀐다. (${description.nodeId} ${i + 1}번째 장면 — ${stepType})`,
        )
      }

      const clueTexts: GenerateWorldResponse['clueTexts'] = {}
      for (const clue of request.clues) {
        clueTexts[clue.id] = `부하 몬스터의 불평을 들었다 — 대장의 약점(${clue.crackId})과 닿아 있는 듯하다.`
      }

      // 프롤로그는 당분간 하드코딩 — 실제 GM은 이번 판 세계에 맞춰 생성한다 (ali-0803d)
      return Promise.resolve({
        personas,
        encounterDetails,
        descriptionDetails,
        clueTexts,
        // 특징 없는 자리의 3줄 (decisions/0022) — 실제 GM은 이번 판 세계에 맞춰 만든다
        ambientTexts: [...FALLBACK_AMBIENT],
        prologue: structuredClone(PROLOGUE),
      })
    },

    turn(request: GMTurnRequest): Promise<GMTurnResponse> {
      return Promise.resolve({ turnId: request.turnId, ...mockTurn(request) })
    },

    epilogue(request: EpilogueRequest): Promise<EpilogueResponse> {
      const { history } = request
      if (request.ending.type === 'clear') {
        return Promise.resolve({
          epilogue:
            `혓바닥 전사는 ${history.reachedFloor}층 광산의 몬스터 문제를 해결했다. ` +
            `쓰러뜨린 몬스터 ${history.defeatedMonsterIds.length}, 말로 이긴 상대 ${history.persuadedMonsterIds.length}. ` +
            `광산에는 다시 곡괭이 소리가 울린다.`,
        })
      }
      // gameover는 사망만이 아니다 — GM 자유 사유(도망 승인 등) 종료는 사망 문구를 쓰면
      // 서사가 어긋난다 (decisions/0011, Codex 리뷰 PR #30). player-death만 사망 어조.
      if (request.ending.cause === 'player-death') {
        return Promise.resolve({
          epilogue:
            `혓바닥 전사는 ${request.deathContext?.floor ?? history.reachedFloor}층에서 ` +
            `${request.deathContext?.cause ?? '무언가'}에 당해 혀를 깨물고 말았다. ` +
            `그래도 설득 ${history.persuasionSuccess}번은 통했으니, 다음 생엔 좀 낫겠지.`,
        })
      }
      return Promise.resolve({
        epilogue:
          `혓바닥 전사의 모험은 여기서 끝났다 — ${request.ending.cause}. ` +
          `광산의 몬스터 문제는 여전하지만, 설득 ${history.persuasionSuccess}번은 통했으니 아주 헛걸음은 아니었다.`,
      })
    },
  }
}

/** mock 갈래 서술 — 굴림 눈금과 무관 (판정 라인이 눈금을 따로 보여준다, decisions/0013) */
function branchNarrations(solo: boolean): { success: string; failure: string } {
  return {
    success: solo
      ? '시도가 먹혀들었다. 기대한 대로 흘러간다.'
      : '시도가 먹혀들었다. 상대의 태도가 눈에 띄게 누그러진다.',
    failure: solo ? '아슬아슬하게 빗나갔다. 괜한 짓이었나.' : '아슬아슬하게 빗나갔다. 상대의 표정이 굳는다.',
  }
}

/** 평문 승인의 기본 번들 — 실패 갈래에 mock 핸디캡 (RULES.md 6절 — GM이 제시) */
function defaultOutcomes(solo: boolean): GMOutcomes {
  const n = branchNarrations(solo)
  return {
    success: { narration: n.success },
    failure: { narration: n.failure, effects: [{ type: 'stats', changes: { hp: -2 } }] },
  }
}

/** 지시 승인의 번들 — 구획 생략 = 정산 없음(서술만). 지시가 정산의 전부다 (기본 핸디캡 미부착) */
function directiveOutcomes(directive: MockDirective, solo: boolean): GMOutcomes {
  const n = branchNarrations(solo)
  const branch = (narration: string, changes?: StateChanges, ending?: EndingInfo): GMOutcome => {
    const effects = changes && Object.keys(changes).length > 0 ? effectsFromStateChanges(changes) : []
    // 엔딩 토큰 — 흐름 제어형 ending 행위 (갈래당 최대 1개, 엔딩 분기 테스트용)
    if (ending) effects.push({ type: 'ending', ending })
    return effects.length > 0 ? { narration, effects } : { narration }
  }
  return {
    success: branch(n.success, directive.onSuccess, directive.onSuccessEnding),
    failure: branch(n.failure, directive.onFailure, directive.onFailureEnding),
  }
}

function mockTurn(request: GMTurnRequest): GMResponse {
  switch (request.turnType) {
    case 'rejudge': {
      // mock 재판단: 문제가 된 stateChanges를 포기하고 서술만 유지 (안전 쪽으로)
      const previous = request.rejudge.previous
      return { verdict: previous.verdict, narration: previous.narration }
    }
    case 'free-action':
    case 'combat-persuasion': {
      // 몬스터 없는 장면(탐사 자유행동)은 상대 없는 문구로
      const solo = !request.monster

      // 지시 입력(!승인/!거절/!역제안) — 테스터가 GM 응답을 직접 지정 (mockDirective.ts).
      // DEV·테스트 전용 — 프로덕션 mock에서 해석하면 입력 문자열이 곧 치트가 된다 (PR #42 P1)
      const directive = ALLOW_MOCK_GM_DIRECTIVES ? parseMockDirective(request.userInput) : null
      if (directive) {
        const warn = directive.warnings.length > 0 ? ` (지시 해석 불가: ${directive.warnings.join(' · ')})` : ''
        if (directive.verdict === 'approve') {
          const dc = directive.dc ?? (request.node.kind === 'boss' ? MOCK_BOSS_DC : MOCK_DEFAULT_DC)
          return {
            verdict: 'approve',
            narration: (directive.narration ?? '지시대로 승인한다. 주사위가 갈래를 고를 것이다.') + warn,
            diceRoll: { required: true, stat: 'tongue', dc },
            // 지시의 갈래 정산은 승인 응답의 번들에 그대로 실린다 (사전 확정, decisions/0013)
            outcomes: directiveOutcomes(directive, solo),
          }
        }
        const fallbackNarration =
          directive.verdict === 'counter'
            ? '조건이 하나 붙었다. 다음 제안으로 응답해 보자.'
            : '지시대로 거절한다.'
        return { verdict: 'reject', narration: (directive.narration ?? fallbackNarration) + warn }
      }

      // 설득 시도 판정 (기존 mock 규칙: 입력 길이 기준)
      const input = request.userInput.trim()
      if (input.length < MOCK_APPROVE_MIN_LENGTH) {
        return {
          verdict: 'reject',
          narration: solo
            ? '그 정도로는 아무 일도 일어날 것 같지 않다. 조금 더 구체적으로 말해보자.'
            : '상대가 갸웃한다. 그 말만으로는 마음이 움직이지 않는 모양이다. 조금 더 구체적으로 말해보자.',
        }
      }
      const dc = Math.min(DC_MAX, Math.max(DC_MIN, request.node.kind === 'boss' ? MOCK_BOSS_DC : MOCK_DEFAULT_DC))
      return {
        verdict: 'approve',
        narration: solo
          ? '해볼 만한 시도다. 어떻게 될지는 운에 달렸다 — 혀끝에 운을 실어보자.'
          : '그럴듯한 말이다. 상대가 귀를 기울이기 시작한다. 이제 혀끝에 운을 실어보자.',
        diceRoll: { required: true, stat: 'tongue', dc },
        outcomes: defaultOutcomes(solo),
      }
    }
    default: {
      const exhaustive: never = request
      throw new Error(`알 수 없는 turnType: ${JSON.stringify(exhaustive)}`)
    }
  }
}

// ── core 상태 연결 헬퍼 ──────────────────────────────────────────────────────

/** 이니셜라이즈된 GameState에서 시작 생성 요청 뼈대를 만든다 */
export function buildGenerateWorldRequest(state: GameState): GenerateWorldRequest {
  const encounters: GenerateWorldRequest['encounters'] = []
  const descriptions: GenerateWorldRequest['descriptions'] = []
  const monsterFloor = new Map<string, number>()

  for (const floor of state.map) {
    for (const node of floor.nodes) {
      if (node.content.type === 'encounter') {
        encounters.push({ nodeId: node.id, floor: floor.floor, kind: node.content.kind })
        if (node.content.monsterId) monsterFloor.set(node.content.monsterId, floor.floor)
      }
      if (node.content.type === 'description') {
        const chain: GenerateWorldRequest['descriptions'][number]['chain'] = []
        let step: typeof node.content.followUp | null = node.content.followUp
        while (step) {
          chain.push(step.type)
          if (step.type === 'encounter') {
            // 묘사 후속 인카운터도 intro·폴백 준비 대상 (체인당 최대 1개 — 종결 스텝)
            encounters.push({ nodeId: node.id, floor: floor.floor, kind: step.kind })
            if (step.monsterId) monsterFloor.set(step.monsterId, floor.floor)
          }
          step = step.type === 'description' ? step.followUp : null
        }
        descriptions.push({ nodeId: node.id, floor: floor.floor, chain })
      }
    }
  }

  const bossId = state.boss.monsterId
  return {
    monsters: Object.values(state.monsters)
      .filter((m) => m.id !== bossId)
      .map((m) => ({ id: m.id, stats: m.stats, floor: monsterFloor.get(m.id) ?? 3 })),
    boss: {
      monsterId: bossId,
      stats: state.monsters[bossId].stats,
      cracks: state.boss.cracks,
      nodeId: state.map[2].endNodeId,
    },
    clues: state.clues.map((clue) => {
      const floor = state.map.find((f) => f.nodes.some((n) => n.clueId === clue.id))!
      return { id: clue.id, crackId: clue.crackId, floor: floor.floor }
    }),
    encounters,
    descriptions,
    // 지도는 생성 입력이 아니라 **판정 턴이 세계를 알기 위한** 통로다 (decisions/0024)
    map: buildMapBrief(state),
  }
}

/**
 * 시작 생성 응답의 페르소나를 상태에 반영 (누락 몬스터는 null 유지 → 폴백 대상).
 * 세이브 슬롯의 몬스터에도 반영한다 — 처음부터/층 처음 로드 후에도 서사가 유지되도록.
 */
export function applyPersonas(state: GameState, personas: GenerateWorldResponse['personas']): GameState {
  const next = structuredClone(state)
  const targets = [
    next.monsters,
    next.saves.gameStart.monsters,
    next.saves.lastNodeEntry.monsters,
    ...Object.values(next.saves.floorStart).map((saved) => saved.monsters),
  ]
  for (const monsters of targets) {
    for (const [monsterId, persona] of Object.entries(personas)) {
      if (monsters[monsterId]) monsters[monsterId].persona = structuredClone(persona)
    }
  }
  return next
}
