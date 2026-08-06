// 스킬 콘텐츠 — 인덱스만 상주하고 필요할 때 본문이 실린다.
//
// 판정 축은 인카운터 종류마다 다른 절차를 타는데(전투는 굴림 1회, 함정은 지각→해제→회피),
// 이걸 전부 안정 구간에 넣으면 매 턴 안 쓰는 지침까지 토큰을 먹는다. 지연 로드가 이 지점에서
// 토큰과 지연을 함께 줄인다.

import type { Skill } from '../../prompt/skills'
import type { D20Ruleset } from './ruleset'

// ── 판정 축 ─────────────────────────────────────────────────────────────────

const combat: Skill = {
  id: 'combat',
  description: '전투 중 판정 — 공격 해소와 전투 중 설득',
  order: 10,
  match: ({ prompt, aux }) =>
    aux?.kind === 'combat' || /공격|때리|찌르|베|전투|싸운다|덤빈다|밀친다|던진다/.test(prompt),
  body: [
    '전투는 명중 판정 없이 한 번의 굴림으로 해소된다. 공격 자체에는 DC를 매기지 않는다.',
    '플레이어가 단순 공격을 선언하면 승인하되, 굴림 요구 대신 전투 절차로 넘긴다는 것을 서술로 알린다.',
    '전투 중에도 위협·회유·기만은 가능하다. 상대 페르소나가 말이 통하는 쪽이면 말빨 판정으로 받아준다.',
    '지형·도구를 이용한 공격(무거운 것을 굴린다, 버팀목을 무너뜨린다)은 공격이 아니라 별도 판정으로 다룬다.',
  ].join('\n'),
}

const trap: Skill = {
  id: 'trap',
  description: '함정 판정 — 지각 → 해제(실패 시 즉시 피해) 또는 조심히 통과(회피)',
  order: 10,
  match: ({ prompt, aux }) => aux?.kind === 'trap' || /함정|덫|실|철사|장치|해제|살펴본다|더듬/.test(prompt),
  body: [
    '함정은 순서가 정해져 있다. 지각으로 알아채면 해제 시도와 조심히 통과(회피 판정) 중 하나를 고른다. 지각에 실패하면 회피 판정이다.',
    '해제에 실패하면 함정을 건드린 것이다 — 회피 기회 없이 피해가 즉시 확정된다. 해제는 무피해 확정에 도전하는 고위험 선택으로 다룬다.',
    '지각과 해제는 말빨, 회피는 운으로 굴린다.',
    '플레이어가 함정의 존재를 이미 알고 손대는 상황이면 지각을 다시 굴리지 않는다.',
    '해제 난이도는 함정마다 정해져 있으니 임의로 낮추지 않는다. 다만 도구·환경을 활용하면 조정할 수 있다.',
  ].join('\n'),
}

const negotiation: Skill = {
  id: 'negotiation',
  description: '교섭 판정 — 상대의 욕구와 태도를 지렛대로',
  order: 10,
  match: ({ prompt }) =>
    /설득|협상|회유|거래|제안|속인다|꼬드|부탁|묻는다|말을 건다/.test(prompt),
  body: [
    '교섭은 상대가 무엇을 원하는지에 걸린다. 페르소나의 want와 weakness를 찌른 말은 난이도를 낮춘다.',
    '상대의 현재 태도를 반영한다. 이미 호의적이면 쉬워지고, 방금 모욕당했다면 어려워진다.',
    '태도는 요청에 동봉된 대화 이력(dialogue)과 기록(flags)에서 읽는다 — 이미 찔린 약점, 받은 뇌물,',
    '들은 모욕을 반영해 dcAdjustment로 남긴다. 여러 턴에 걸친 설득은 쌓인 만큼 쉬워져야 한다.',
    '이번 교섭이 태도나 관계를 바꿨다면 결과 갈래의 effects에 flags로 새긴다 — "상대이름-빚-인정" 같은 사실의 형태로.',
    '승인하더라도 성패는 주사위가 정한다. 설득이 통했다고 서술로 확정하지 않는다.',
    '결렬했을 때 무엇이 벌어지는지는 상황에 맞게 정한다. 항상 전투로 번질 필요는 없다.',
  ].join('\n'),
}

const bossPersuasion: Skill = {
  id: 'boss-persuasion',
  description: '보스 설득 — 균열과 단서 활용',
  order: 5,
  match: ({ prompt, aux }) => aux?.kind === 'boss' || /보스|대장|우두머리/.test(prompt),
  body: [
    '보스는 스스로 옳다고 믿는다. 정면으로 부정하면 반발한다.',
    '보스에게는 균열이 있다. 플레이어가 균열을 정확히 찌르면 난이도를 크게 낮춘다.',
    '플레이어가 노트에 모은 단서를 실제로 활용했는지 본다. 단서 없이 어림짐작으로 맞혀도 인정한다.',
    '균열과 무관한 일반적인 설득은 난이도를 높게 잡는다.',
    '기계적인 난이도 보정 규칙은 없다. 말의 내용이 얼마나 정확히 균열에 닿았는지로 판단한다.',
    '보스 설득은 한 방이 아니라 누적이다 — 이미 건드린 균열, 흔들린 믿음은 결과 갈래의 effects에',
    'flags로 새기고("보스-균열이름-드러남" 식), 다음 판정에서 그만큼 무너진 상태로 시작한다.',
  ].join('\n'),
}

const leverage: Skill = {
  id: 'leverage',
  description: '환경·맥락 활용 인정 — 기발한 해법에 보상',
  order: 1,
  always: true,
  body: [
    '이 게임의 재미는 정해진 답이 아니라 플레이어가 찾아낸 해법에서 나온다.',
    '주변 사물, 앞서 얻은 정보, 상대의 성격, 방금 벌어진 일 — 무엇이든 활용했다면 인정하고 난이도를 낮춘다.',
    '억지스러워도 세계 안에서 말이 되면 받아준다. 기발할수록 후하게 본다.',
    '반대로 아무 근거 없이 결과만 요구하는 입력은 난이도를 낮추지 않는다.',
    'leverageImpact에 활용 정도를, dcAdjustment에 조정 폭을 남긴다 (유리하면 음수).',
  ].join('\n'),
}

// ── 생성 축 ─────────────────────────────────────────────────────────────────

const personaCraft: Skill = {
  id: 'persona-craft',
  description: '몬스터 페르소나 생성 규칙',
  order: 20,
  match: ({ aux }) => aux?.task === 'persona',
  body: [
    '몬스터는 악의적인 침략자가 아니라 제멋대로 살아가는 어설픈 공동체다.',
    '각자 욕심과 불만, 사소한 사정이 있어 싸움 말고도 해결할 여지가 있다.',
    '이름·역할·성격·지금 원하는 것·약점 하나·말버릇 하나·코믹한 결함 하나를 모두 채운다.',
    '약점은 설득이나 행동의 실마리가 되어야 한다. "불에 약하다" 같은 전투 속성이 아니라 사정이나 성격의 틈이다.',
    '대화가 통하지 않는 개체도 있을 수 있지만, 그때도 유인·교란·기만·환경 활용의 여지는 남긴다.',
    '잔혹하거나 선정적인 묘사는 쓰지 않는다. 톤은 가볍게 유지한다.',
    '능력치는 이미 정해져 있다. 수치를 만들어내거나 언급하지 않는다.',
  ].join('\n'),
}

const encounterCraft: Skill = {
  id: 'encounter-craft',
  description: '인카운터 디테일 생성 — 상황·핫스팟·선택지·폴백',
  order: 20,
  match: ({ aux }) => aux?.task === 'encounter',
  body: [
    '돌입 서술은 플레이어가 무엇을 마주했는지 즉시 알 수 있게 쓴다.',
    '핫스팟은 살펴볼 만한 지점이다. 판정 없이 관찰만으로 정보를 주는 자리다.',
    '선택지는 서로 다른 접근을 담는다. 같은 행동의 말만 바꾼 것을 나열하지 않는다.',
    'leverage에는 이 자리에서 실제로 쓸 수 있는 환경 요소를 넣는다. 플레이어가 기발하게 쓸 재료다.',
    'fallback은 AI가 응답하지 못할 때 대신 나갈 응답이다. 이 인카운터에서 자연스럽고, 규칙을 어기지 않아야 한다.',
    'fallback의 verdict는 approve이고 diceRoll과 성공·실패 서술을 함께 담는다 — 성패는 주사위가 정한다.',
  ].join('\n'),
}

const descriptionCraft: Skill = {
  id: 'description-craft',
  description: '묘사 노드 서술 생성',
  order: 20,
  match: ({ aux }) => aux?.task === 'description',
  body: [
    '묘사는 판정도 상태 변화도 없는 순수 서술이다. 분위기와 단서를 흘리는 자리다.',
    '요청받은 체인 개수만큼 정확히 만든다. 각 단계는 앞 단계에서 이어져야 한다.',
    '플레이어가 반응할 여지를 남긴다. 살펴볼 것, 만져볼 것, 지나칠 것.',
    '층 테마를 반영한다.',
  ].join('\n'),
}

const clueCraft: Skill = {
  id: 'clue-craft',
  description: '보스 균열 단서 생성',
  order: 20,
  match: ({ aux }) => aux?.task === 'clue',
  body: [
    '단서는 보스의 균열을 짐작하게 하되 답을 그대로 말해주지 않는다.',
    '부하의 불평, 남겨진 흔적, 낙서처럼 세계 안에서 자연스럽게 발견될 형태로 쓴다.',
    '노트에 한 줄로 남을 문장이다. 짧고 기억에 남게 쓴다.',
    '연결된 균열을 정확히 지정한다.',
  ].join('\n'),
}

const epilogueCraft: Skill = {
  id: 'epilogue-craft',
  description: '엔딩 에필로그 생성',
  order: 20,
  match: ({ aux }) => aux?.task === 'epilogue',
  body: [
    '플레이어가 실제로 한 일을 되짚는다. 설득했는지 싸웠는지, 어디까지 갔는지.',
    '클리어든 사망이든 톤은 가볍게 유지한다. 사망도 과한 비극으로 만들지 않는다.',
    '짧게 쓴다. 크레딧에 얹힐 분량이다.',
  ].join('\n'),
}

const scenarioInterpret: Skill = {
  id: 'scenario-interpret',
  description: '시나리오 해석 — 자유 텍스트를 게임 구조로',
  order: 20,
  match: ({ aux }) => aux?.task === 'scenario',
  body: [
    '주어진 시나리오를 이 게임의 구조에 맞게 옮긴다. 없는 설정은 시나리오의 결에 맞게 채운다.',
    '층마다 공간 컨셉과 서식 몬스터 경향이 달라야 한다. 같은 말을 반복하지 않는다.',
    '보스는 스스로 옳다고 믿는 존재로 만든다. 균열은 그 믿음의 틈이어야 하고, 각각 다른 방향이어야 한다.',
    'forbidden에는 이 세계에서 플레이어가 시도해도 불가능한 것을 넣는다. 마법이 없는 세계면 그렇게 적는다.',
    'props에는 던전 곳곳에서 활용할 수 있는 사물을 넣는다. 플레이어가 기발하게 쓸 재료다.',
    '게임 규칙(능력치·판정·난이도)은 이미 정해져 있다. 새 규칙을 만들지 않는다.',
  ].join('\n'),
}

/** 전체 스킬 세트 */
export function d20Skills(_ruleset: D20Ruleset): Skill[] {
  void _ruleset
  return [
    leverage,
    bossPersuasion,
    combat,
    trap,
    negotiation,
    scenarioInterpret,
    personaCraft,
    encounterCraft,
    descriptionCraft,
    clueCraft,
    epilogueCraft,
  ]
}

/** 판정 축만 */
export function d20AdjudicationSkills(): Skill[] {
  return [leverage, bossPersuasion, combat, trap, negotiation]
}

/** 생성 축만 */
export function d20CraftSkills(): Skill[] {
  return [scenarioInterpret, personaCraft, encounterCraft, descriptionCraft, clueCraft, epilogueCraft]
}

// ── 라우팅 프리셋 ───────────────────────────────────────────────────────────

import { kindRule, type RouteRule } from '../../provider/route'
import { qualityProfile, type QualityLevel } from './quality'

export interface D20ModelPlan {
  /**
   * 정확도 레벨 — 속도와 품질의 손잡이. 기본 'balanced'.
   * 아래 개별 값을 지정하면 레벨보다 그쪽이 우선한다.
   */
  quality?: QualityLevel
  /** 월드빌드·생성 — 크고 드물다. 품질 우선 */
  craft?: string
  /** 턴 판정 — 짧고 잦다. 지연 우선 */
  turn?: string
  /** 엔딩 에필로그 — 게임당 1회. 품질 우선 */
  epilogue?: string
  craftEffort?: string
  turnEffort?: string
  /** 생성 축의 확장 사고. 지정하지 않으면 레벨이 정한다 */
  craftThinking?: boolean
  /** 판정 턴의 확장 사고. 지정하지 않으면 레벨이 정한다 */
  turnThinking?: boolean
  craftMaxTokens?: number
  turnMaxTokens?: number
}

/**
 * 요청 성격별 모델·설정 라우팅.
 *
 * ```ts
 * createPromptEngine({
 *   driver,                                  // 기본 모델
 *   routes: d20Routes({ craft: 'claude-opus-5', turn: 'claude-haiku-4-5' }),
 * })
 * await session.ask({ kind: 'turn', ... })   // → turn 모델
 * await session.ask({ model: '직접지정' })    // → 라우팅보다 우선
 * ```
 */
export function d20Routes(plan: D20ModelPlan = {}): RouteRule[] {
  // 레벨이 바닥값을 깔고, 개별 지정이 그 위를 덮는다
  const q = qualityProfile(plan.quality)
  return [
    kindRule('d20-craft', ['world', 'scenario'], {
      model: plan.craft,
      effort: plan.craftEffort ?? q.craft.effort,
      thinking: plan.craftThinking ?? q.craft.thinking,
      maxTokens: plan.craftMaxTokens ?? q.craft.maxTokens,
    }),
    kindRule('d20-epilogue', ['epilogue'], {
      model: plan.epilogue ?? plan.craft,
      effort: plan.craftEffort ?? q.craft.effort,
      thinking: plan.craftThinking ?? q.craft.thinking,
      maxTokens: 2000,
    }),
    // 판정 턴은 유저가 그대로 기다리는 자리다. 확장 사고를 끄고 effort를 낮추면
    // 실측 29초 → 10초가 된다(Sonnet 5). 게다가 재요청·실패도 함께 줄었다 —
    // 오래 생각한다고 규칙을 더 잘 지키는 게 아니다.
    kindRule('d20-turn', ['turn', 'combat', 'trap', 'boss'], {
      model: plan.turn,
      effort: plan.turnEffort ?? q.turn.effort,
      thinking: plan.turnThinking ?? q.turn.thinking,
      maxTokens: plan.turnMaxTokens ?? q.turn.maxTokens,
    }),
  ]
}
