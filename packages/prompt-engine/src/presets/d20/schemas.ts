// task별 응답 스키마 — 게임 한 판을 만들고 굴리는 데 필요한 전부.
//
// ⚠ 구조화 출력 제약 (실호출로 확인한 것들):
//   - `additionalProperties`는 false만. 스키마 객체를 넣으면 400
//     → Record<string, X> 표현 불가. 임의 키 맵은 [{key, value}] 배열로 받는다
//   - `minimum`/`maximum`/`multipleOf`/`minLength` 등 제약 키워드 금지 → description으로 알린다
//   - `format.name` 금지 (드라이버가 처리)
// 강제는 검증기가 한다 — 어차피 모델을 믿지 않는 게 원칙이다.

import type { JsonSchema } from '../../provider/driver'
import type { D20Ruleset } from './ruleset'
import { abilityKeys } from './ruleset'

const str = (description: string) => ({ type: 'string', description })
const strArray = (description: string) => ({ type: 'array', items: { type: 'string' }, description })
/**
 * items 항목 — 이름 문자열(사전 정의 품목) 또는 아이템 정의 객체(창작).
 * "1 이상 정수" 제약은 description과 검증기(isItemSpec·RULE_ITEMS_SHAPE)로만 강제한다 —
 * minimum 같은 수치 제약 키워드는 구조화 출력 스키마에서 실호출 400을 만든다
 * (이 파일 상단 규약, Codex 리뷰 PR #41 P2).
 *
 * 창작 필드를 `required`로 걸 수는 없다 — 같은 배열이 사전 정의 품목(이름만)과 회수도
 * 담기 때문이다. 실제 지급 경로인 effects는 아예 JSON 문자열이라 스키마가 닿지도 않는다.
 * 그래서 **필드 설명에 "창작이면 필수"를 박고**, 강제는 검증기가 한다
 */
const itemSpecArray = (description: string) => ({
  type: 'array',
  description: `${description}. 항목: 사전 정의 품목은 이름 문자열(또는 {name, count}), 창작 아이템은 id·name·type·desc를 갖춘 정의 객체 — 수량은 count로만 (이름 뒤 괄호 숫자는 효과값). 회수(remove)에는 이름과 수량만 쓴다`,
  items: {
    anyOf: [
      { type: 'string' },
      {
        type: 'object',
        additionalProperties: false,
        required: ['name'],
        properties: {
          name: { type: 'string' },
          count: { type: 'integer', description: '지급·회수 수량 (1 이상)' },
          // 아래는 창작 아이템의 정의 — 사전 정의 품목·회수에는 쓰지 않는다 (게임 코어가 버린다)
          id: { type: 'string', description: '창작 아이템 식별자 — 창작 지급이면 필수. 같은 물건엔 늘 같은 값을' },
          type: {
            type: 'string',
            enum: ['usable', 'normal', 'gold'],
            description: '아이템 종류 — 창작 지급이면 필수. gold는 재화 지급(이름과 무관하게 그 판의 재화로 들어간다)',
          },
          effect: { type: 'integer', description: 'usable이 회복시키는 체력 (1 이상) — type이 usable이면 필수' },
          stackable: { type: 'boolean', description: '같은 아이템끼리 한 칸에 쌓이는가' },
          maxCount: { type: 'integer', description: '한 칸에 쌓이는 최대 수량 (1 이상)' },
          desc: { type: 'string', description: '창작 아이템의 설명 — 창작 지급이면 필수' },
        },
      },
    ],
  },
})

function obj(required: string[], properties: Record<string, unknown>): JsonSchema {
  return { type: 'object', additionalProperties: false, required, properties }
}

// ── 판정 (adjudicate) ───────────────────────────────────────────────────────

/** 난이도 등급 — dc와의 정합성을 검증기가 대조한다 */
export const DIFFICULTY_LEVELS = ['trivial', 'easy', 'medium', 'hard', 'extreme'] as const
export type DifficultyLevel = (typeof DIFFICULTY_LEVELS)[number]

/** 등급별 허용 DC 폭 (SRD 난이도 표 · DOS2 GM 모드 관행 기준, 인접 밴드까지 허용) */
export const DIFFICULTY_RANGE: Record<DifficultyLevel, [number, number]> = {
  trivial: [1, 8],
  easy: [5, 13],
  medium: [10, 18],
  hard: [16, 25],
  extreme: [22, 30],
}

export function stateChangesSchema(ruleset: D20Ruleset): JsonSchema {
  const clamp = ruleset.stateChange.clamp
  const numeric = Object.fromEntries(
    ruleset.stateChange.numericKeys.map((k) => [
      k,
      { type: 'integer', description: `${k} 변화량. -${clamp} 이상 ${clamp} 이하의 정수` },
    ]),
  )
  return {
    type: 'object',
    additionalProperties: false,
    properties: {
      ...numeric,
      // 항목: 이름 문자열 또는 {name, count, heal} 객체 (RULES 7절 재화·중첩 —
      // 검증기 RULE_ITEMS_SHAPE·RULE_STACK_LIMIT와 형태 계약 일치)
      items: obj([], {
        add: itemSpecArray('지급할 아이템'),
        remove: itemSpecArray('회수할 아이템'),
      }),
      // 임의 키 맵을 표현할 수 없어 배열로 받는다. normalizeAdjudication()이 Record로 되돌린다.
      flags: {
        type: 'array',
        description: '기록할 플래그',
        items: obj(['key', 'value'], { key: { type: 'string' }, value: { type: 'boolean' } }),
      },
    },
  }
}

// ── GM 행위 (effects) ───────────────────────────────────────────────────────

/** GM 행위 유형 (RULES 10절 한도표, decisions/0010·0013) — 스키마가 곧 권한 */
export const EFFECT_TYPES = [
  'stats',
  'items',
  'flags',
  'note',
  'adjust-monster-hp',
  'stun-monster',
  'resolve-encounter',
  'reveal-nodes',
  'spawn-encounter',
  'teleport',
  'ending',
] as const

/**
 * effects 전송 표현 — **JSON 문자열 배열** (decisions/0013).
 *
 * effect를 객체 스키마로 펼치면 — 판별 유니온은 물론, 평평한 초집합 + `$defs` 공유로도 —
 * 구조화 출력의 문법 컴파일이 `400 "Schema is too complex."`로 거부된다(실호출 확인,
 * 244초 컴파일 후 400 — live-schema.test.ts). 문법 비용이 사실상 0인 문자열 배열로 싣고,
 * 각 항목은 effect JSON 객체 하나를 그대로 문자열로 담는다.
 *
 * 형태 강제는 3중이다: ① normalizeAdjudication이 파싱(실패 항목은 원문 유지) →
 * ② effectsWithinRuleset 검증기가 형태·한도 검사(위반 시 재요청) → ③ core가 상태 기준
 * 최종 검증(위반 시 rejudge). 어차피 "모델을 믿지 않는" 원칙이라 강제 지점만 옮긴 것이다.
 */
function effectsAsStrings(purpose: string, required = false): JsonSchema {
  return {
    type: 'array',
    items: { type: 'string' },
    description:
      `${purpose}. 각 항목은 effect JSON 객체 하나를 그대로 문자열로 담는다 ("GM 행위" 절의 형태). ` +
      (required ? '정말 아무 변화도 없으면 빈 배열' : '변화가 없으면 생략'),
  }
}

/**
 * 판정 응답 스키마.
 *
 * ⚠ **크기가 곧 가용성이다.** 이 스키마에 stateChanges(숫자 6종 + items 객체 + flags 배열)와
 * 중첩 leverage 객체까지 넣었더니 API가 `400 "Schema is too complex."`를 **180초 만에**
 * 돌려줬다(실호출로 확인 — Haiku 4.5). 판정 턴이 실제 Claude로 한 번도 성공하지 못하고
 * 매번 폴백으로 떨어지고 있었다.
 *
 * 그래서:
 * - `leverage`는 중첩 객체 대신 평평한 두 필드로 (`leverageImpact`·`dcAdjustment`)
 * - effects는 객체 스키마가 아니라 **JSON 문자열 배열**로 (effectsAsStrings — `$defs`
 *   공유로도 400이 났다, 실호출 확인)
 * - outcomes 갈래는 서술+effects 번들 — 정산도 굴리기 전에 양 갈래로 확정된다
 *   (decisions/0013 — 굴림 결과 통보 턴 폐지의 전제)
 *
 * 필드를 더할 때는 실호출로 다시 재라. 통과 여부는 오프라인 테스트로 알 수 없다.
 */
export function adjudicationSchema(ruleset: D20Ruleset): JsonSchema {
  // effects를 required로 두는 이유: 선택 필드일 때 모델은 아예 생각하지 않는다.
  // 실플레이에서 골드를 대가로 건 교섭이 승인됐는데 양 갈래 모두 effects가 없고 실패
  // 서술이 "placeholder"인 응답이 검증을 그대로 통과했다 (khai 2026-08-06, decisions/0021).
  // 굴림 결과 통보 턴이 없으므로(0013) 이 자리의 공백은 곧 "판정이 아무 일도 일으키지
  // 않음"이다. 빈 배열은 여전히 허용 — 다만 그것을 **능동적으로 결정**하게 만든다
  const outcome = (label: string) =>
    obj(['narration', 'effects'], {
      narration: str(`${label} 결과 서술`),
      effects: effectsAsStrings(`${label} 확정 시 적용될 정산·행위`, true),
    })
  return obj(['verdict', 'narration'], {
    verdict: {
      type: 'string',
      enum: ['approve', 'reject'],
      // 거절 기준은 "판정 절차" 1항과 **같은 세 가지**여야 한다 — 여기가 물리적 불가능만
      // 말하면 같은 요청 안에서 지시가 충돌해 논리 단절·세계관 밖 입력이 approve로 샌다
      // (Codex 리뷰 P1 PR #47). 잣대의 원본은 프롬프트이고 여기는 그 요약이다
      description:
        '시도할 만한 행동이면 approve. reject는 셋뿐이다 — 물리적으로 불가능하거나, 앞뒤가 논리적으로 성립하지 않거나, 이 세계관에 없는 것을 끌어들일 때',
    },
    narration: str('상황 서술. 성패를 확정하지 말 것'),
    diceRoll: obj(['required', 'stat', 'dc'], {
      required: { type: 'boolean', description: 'approve면 반드시 true' },
      stat: { type: 'string', enum: abilityKeys(ruleset) },
      dc: { type: 'integer', description: `난이도. ${ruleset.dc.min} 이상 ${ruleset.dc.max} 이하의 정수` },
    }),
    difficulty: {
      type: 'string',
      enum: [...DIFFICULTY_LEVELS],
      description: '이 판정의 난이도 등급. dc와 어긋나면 승인되지 않는다',
    },
    rationale: str('왜 이 능력치와 난이도인지 한 문장. 플레이어에게 보이지 않는다'),
    leverageImpact: {
      type: 'string',
      enum: ['none', 'minor', 'major'],
      description: '플레이어가 환경·맥락을 활용해 판정을 얼마나 유리하게 만들었는가',
    },
    dcAdjustment: { type: 'integer', description: '활용으로 조정한 난이도 폭. 유리하면 음수' },
    outcomes: obj(['success', 'failure'], {
      success: outcome('주사위가 성공했을 때의'),
      failure: outcome('실패했을 때의 — 막다른 길이 아니라 상황이 달라지게'),
    }),
    // attitudeDelta는 두지 않는다 — 갈래 번들(decisions/0013)에서 태도 변화는 성공/실패
    // 갈래마다 다르므로 최상위 필드로는 표현할 수 없고, 어댑터도 읽지 않던 고아 필드였다
    // (생성-후-폐기: 출력 토큰 낭비 + "태도를 전달했다"는 착각으로 flags 기록을 막는다).
    // 수치 태도는 갈래 내 adjust-attitude effect로 도입 예정 (후속 트랙 — khai 2026-08-06)
    effects: effectsAsStrings('재판단(rejudge) 응답 전용 — 교정된 정산. 판정 턴에서는 outcomes 갈래에 넣는다'),
  })
}

export function narrationOnlySchema(): JsonSchema {
  return obj(['narration'], { narration: str('서술') })
}

/** [{key,value}] 배열 → Record (스키마의 additionalProperties: false 제약 우회 되돌리기) */
function pairsToRecord(pairs: unknown[]): Record<string, boolean> {
  const record: Record<string, boolean> = {}
  for (const entry of pairs) {
    if (typeof entry === 'object' && entry !== null) {
      const e = entry as { key?: unknown; value?: unknown }
      if (typeof e.key === 'string' && typeof e.value === 'boolean') record[e.key] = e.value
    }
  }
  return record
}

/**
 * effects 배열 정규화 — JSON 문자열 항목을 객체로 파싱하고(effectsAsStrings 전송 표현),
 * flags(set: [{key,value}])는 게임 형태(Record)로 되돌린다.
 * 파싱 실패 항목은 원문 그대로 남긴다 — 검증기(effectsWithinRuleset)가 반려한다
 */
function normalizeEffects(effects: unknown): unknown {
  if (!Array.isArray(effects)) return effects
  return effects.map((effect) => {
    let parsed: unknown = effect
    if (typeof effect === 'string') {
      try {
        parsed = JSON.parse(effect)
      } catch {
        return effect
      }
    }
    if (typeof parsed !== 'object' || parsed === null) return parsed
    const e = parsed as Record<string, unknown>
    if (e.type === 'flags' && Array.isArray(e.set)) return { ...e, set: pairsToRecord(e.set) }
    return e
  })
}

/**
 * 모델 응답을 게임 쪽 형태로 되돌린다.
 * `flags`는 스키마 제약 때문에 `[{key,value}]`로 받지만 게임은 Record를 기대한다 —
 * 구 stateChanges.flags와 effects(최상위·outcomes 갈래)의 flags.set 모두 해당한다.
 */
/**
 * narration 문자열에 박힌 effect JSON 회수 (Codex 리뷰 P1 PR #44).
 *
 * 모델이 "effects는 JSON 객체를 문자열로 담는다"는 규약을 서술 필드로 오해석해,
 * 실캡처에서 두 형태가 확인됐다: `[[EFFECTS]][{...}]` 자작 마커, 생 JSON 한 줄.
 * 걸러내지 않으면 원시 JSON이 화면 서술로 나가고 의도한 정산은 사라진다.
 * 판정은 줄 단위 — 줄 전체가 effect 형태({"type":...} 객체 또는 그 배열)로 파싱될
 * 때만 서술에서 정산으로 옮긴다. 산문 줄이 통째로 effect JSON인 경우는 없다.
 */
export function extractEmbeddedEffects(text: string): { text: string; effects: unknown[] } {
  const effects: unknown[] = []
  const kept: string[] = []
  for (const line of text.split('\n')) {
    const candidate = line.trim().replace(/^\[\[\s*EFFECTS\s*\]\]/i, '').trim()
    if (candidate.startsWith('{') || candidate.startsWith('[')) {
      try {
        const parsed: unknown = JSON.parse(candidate)
        const items = Array.isArray(parsed) ? parsed : [parsed]
        const effectLike = (e: unknown) =>
          typeof e === 'object' && e !== null && typeof (e as { type?: unknown }).type === 'string'
        if (items.length > 0 && items.every(effectLike)) {
          effects.push(...items)
          continue
        }
      } catch {
        // JSON이 아니다 — 산문으로 유지
      }
    }
    kept.push(line)
  }
  return { text: kept.join('\n').trim(), effects }
}

export function normalizeAdjudication(raw: unknown): unknown {
  if (typeof raw !== 'object' || raw === null) return raw
  let value = raw as Record<string, unknown>

  // narration에 박힌 effect JSON 회수 — 서술은 산문만 남기고 정산은 effects 채널로
  if (typeof value.narration === 'string') {
    const cut = extractEmbeddedEffects(value.narration)
    if (cut.effects.length > 0) {
      value = {
        ...value,
        narration: cut.text,
        effects: [...(Array.isArray(value.effects) ? value.effects : []), ...cut.effects],
      }
    }
  }

  // effects — 최상위(rejudge 응답) + outcomes 갈래 (decisions/0013)
  if (Array.isArray(value.effects)) value = { ...value, effects: normalizeEffects(value.effects) }
  const outcomes = value.outcomes
  if (typeof outcomes === 'object' && outcomes !== null && !Array.isArray(outcomes)) {
    const branches = outcomes as Record<string, unknown>
    const next: Record<string, unknown> = { ...branches }
    for (const key of ['success', 'failure']) {
      const branch = next[key]
      if (typeof branch === 'string') {
        // 구형 문자열 갈래 — 서술 정제만 한다 (회수한 정산을 실을 자리가 없어 버린다)
        const cut = extractEmbeddedEffects(branch)
        if (cut.text !== branch) next[key] = cut.text
        continue
      }
      if (typeof branch !== 'object' || branch === null) continue
      let b = branch as Record<string, unknown>
      if (typeof b.narration === 'string') {
        const cut = extractEmbeddedEffects(b.narration)
        if (cut.effects.length > 0) {
          b = { ...b, narration: cut.text, effects: [...(Array.isArray(b.effects) ? b.effects : []), ...cut.effects] }
        }
      }
      if (Array.isArray(b.effects)) b = { ...b, effects: normalizeEffects(b.effects) }
      next[key] = b
    }
    value = { ...value, outcomes: next }
  }

  // 구 stateChanges 채널 (전환기 호환)
  const sc = value.stateChanges
  if (typeof sc !== 'object' || sc === null) return value
  const changes = sc as Record<string, unknown>
  if (!Array.isArray(changes.flags)) return value
  return { ...value, stateChanges: { ...changes, flags: pairsToRecord(changes.flags) } }
}

// ── 시나리오 해석 (월드빌드 1단계) ──────────────────────────────────────────

// 원문은 안정 구간에 그대로 들어간다. 해석은 원문만으로는 얻을 수 없는,
// 게임이 구조적으로 요구하는 것만 뽑는다 — 층별 테마·보스 균열·세계의 경계·활용 요소.
//
// 해석은 **두 조각으로 나눠 동시에** 던진다. 인카운터·단서 생성은 층 테마와 보스 균열을
// 기다려야 하는데, 프롤로그·제목까지 한 응답에 묶으면 그 문장들이 다 나올 때까지 생성이
// 멈춰 선다. 실측(claude-sonnet-5): 한 덩어리 1188토큰 24초, 그중 프롤로그가 약 30%.
// 지연을 정하는 것은 **출력 토큰 수**(약 50 tok/s)이므로, 쪼개면 그만큼 앞당겨진다.
//
//   core    층·보스·금지·소품 → 인카운터·단서가 기다리는 것
//   flavor  제목·목표·프롤로그 → 화면에만 쓰인다. 아무도 기다리지 않는다
//
// 둘을 합치면 기존 ScenarioBrief와 같은 모양이 된다(`mergeScenario`).

/** 해석 중 **무대** — 층 테마와 세계의 경계. 인카운터·묘사가 이걸 기다린다 */
export function scenarioStageSchema(floors: number): JsonSchema {
  return obj(['floors', 'forbidden', 'props', 'ambient'], {
    floors: {
      type: 'array',
      description: `층별 설계. 정확히 ${floors}개`,
      items: obj(['floor', 'theme', 'mood', 'monsterTrend'], {
        floor: { type: 'integer', description: '층 번호' },
        theme: str('공간 컨셉 한 구절'),
        mood: str('분위기 한 구절'),
        monsterTrend: str('서식 몬스터 경향 한 구절'),
      }),
    },
    forbidden: strArray('이 세계에 없는 것. 3~5개, 각각 짧게'),
    props: strArray('활용 가능한 환경 요소. 5~8개, 각각 단어나 짧은 구'),
    ambient: strArray(
      '특징 없는 자리의 묘사. 정확히 3개, 각각 한 문장 한 줄(30자 이내). 볼 것도 할 것도 없다는 인상만 남기고 사건·물건·존재를 등장시키지 않는다',
    ),
  })
}

/** 해석 중 **보스** — 단서가 균열에 걸리므로 단서 생성이 이걸 기다린다 */
export function scenarioBossSchema(): JsonSchema {
  return obj(['boss'], {
    boss: obj(['name', 'role', 'belief', 'cracks'], {
      name: str('보스 이름'),
      role: str('보스의 위치와 역할'),
      belief: str('보스가 스스로 옳다고 믿는 것'),
      cracks: {
        type: 'array',
        description: '설득의 실마리가 되는 균열(약점)',
        items: obj(['id', 'label', 'hint'], {
          id: str('균열 식별자. 영문 소문자와 하이픈'),
          label: str('균열 이름'),
          hint: str('이 균열을 찌르려면 무엇을 알아야 하는가. 한 문장'),
        }),
      },
    }),
  })
}

/**
 * 무대 + 보스 — 생성물이 기다리는 전부를 한 응답으로.
 *
 * 나눠 던지면 빠르지만 층 테마와 보스가 서로를 못 보고 만들어진다.
 * `accurate` 레벨은 이 합본을 써서 그 응집을 산다 (`quality.ts`).
 */
export function scenarioCoreSchema(floors: number): JsonSchema {
  const stage = scenarioStageSchema(floors)
  const boss = scenarioBossSchema()
  return obj(
    [...(stage.required as string[]), ...(boss.required as string[])],
    { ...(stage.properties as object), ...(boss.properties as object) },
  )
}

/** 해석 중 **화면에만 쓰이는** 부분 — 어떤 생성물도 이걸 기다리지 않는다 */
export function scenarioFlavorSchema(): JsonSchema {
  return obj(['title', 'goal', 'prologue'], {
    title: str('이 모험의 제목. 짧게'),
    goal: str('플레이어의 클리어 목표 한 줄'),
    // 프롤로그 화면 본문 (ali-0803d) — 게임 시작 시 세계관을 보여주는 문단들
    prologue: {
      type: 'array',
      description: '시작 화면에 보여줄 도입부. 2~3개 문단, 각 문단 2~3문장. 플레이어를 이 세계로 데려온다',
      items: { type: 'string' },
    },
  })
}

/**
 * 자유 형식 시나리오 텍스트 → 구조화된 세계 정의 (한 덩어리 판).
 *
 * `buildWorld`는 속도 때문에 `scenarioCoreSchema` + `scenarioFlavorSchema`로 나눠 쓴다.
 * 이 합본은 한 번에 받고 싶은 외부 호출자를 위해 남긴다.
 */
export function scenarioBriefSchema(floors: number): JsonSchema {
  const core = scenarioCoreSchema(floors)
  const flavor = scenarioFlavorSchema()
  return obj(
    [...(flavor.required as string[]), ...(core.required as string[])],
    { ...(flavor.properties as object), ...(core.properties as object) },
  )
}

// ── 생성물 ──────────────────────────────────────────────────────────────────

/**
 * 성격 수치 3축 (decisions/0017) — 전투 턴 행동을 코드가 가중 추첨하는 입력.
 * "0~10 정수" 제약은 description과 검증기(personaTraitsValid)로만 강제한다 —
 * minimum 키워드는 구조화 출력 실호출 400 (파일 상단 규약)
 */
function traitsSchema(): JsonSchema {
  return obj(['aggression', 'caution', 'whimsy'], {
    aggression: { type: 'integer', description: '공격성 0~10 정수 — 싸움을 거는 성향. 성격 묘사와 맞아야 한다' },
    caution: { type: 'integer', description: '신중함 0~10 정수 — 방어 태세 성향. 다칠수록 증폭된다' },
    whimsy: { type: 'integer', description: '변덕 0~10 정수 — 우물쭈물·산만함. 높으면 전투 중 딴짓을 한다' },
  })
}

/** 몬스터 페르소나 — 스탯은 절차 생성 몫이라 포함하지 않는다 (RULES 4절). traits는 예외로 GM 생성 (decisions/0017) */
export function personaSchema(): JsonSchema {
  return obj(['personas'], {
    personas: {
      type: 'array',
      items: obj(
        ['monsterId', 'name', 'role', 'personality', 'want', 'weakness', 'quirk', 'flaw', 'talkable', 'traits'],
        {
          monsterId: str('요청받은 식별자 그대로'),
          name: str('이름'),
          role: str('광산에서 맡은 역할'),
          personality: str('성격'),
          want: str('지금 원하는 것'),
          weakness: str('설득이나 행동의 실마리가 되는 약점 하나'),
          quirk: str('말버릇이나 행동 습관 하나'),
          flaw: str('코믹한 결함 하나'),
          talkable: { type: 'boolean', description: '대화가 통하는가. false여도 전투 외 해결 여지는 남긴다' },
          traits: traitsSchema(),
        },
      ),
    },
  })
}

/**
 * 인카운터 상황 디테일 + 폴백 (RULES 10절 — 생성 시점에 폴백을 함께 만든다).
 *
 * `rich`는 **아직 GM 계약이 받지 않는** 필드까지 만들지 정한다 — hotspots·choices·
 * leverage는 `EncounterDetail`(src/gm/types.ts)에 자리가 없어 어댑터가 버린다.
 * 인카운터는 시작 생성에서 가장 느린 배치이고 이 셋이 출력의 약 40%였다. 기본은 끈다.
 *
 * RULES 3절의 선택지·살펴보기를 화면에 붙이려면 **계약에 필드를 먼저 열고** 여기를
 * 켠다. 능력은 남겨두되 값을 안 하는 동안은 만들지 않는다.
 */
export function encounterDetailSchema(ruleset: D20Ruleset, rich = false): JsonSchema {
  const extra = rich
    ? {
        hotspots: strArray('살펴볼 수 있는 지점'),
        choices: strArray('플레이어에게 제시할 선택지'),
        leverage: strArray('이 자리에서 활용 가능한 환경 요소'),
      }
    : {}
  return obj(['details'], {
    details: {
      type: 'array',
      items: obj(['nodeId', 'intro', ...(rich ? ['hotspots', 'choices', 'leverage'] : []), 'fallback'], {
        nodeId: str('요청받은 노드 식별자 그대로'),
        // 인카운터 돌입은 LORE 7절의 "새로운 장소·이벤트" — 평시 상한이 아니라
        // 사건 상한을 쓴다. 평시 상한으로 재면 규칙대로 쓴 서술이 반려된다
        intro: str(`인카운터 돌입 서술. ${ruleset.narration.maxSentencesEvent}문장 이내`),
        ...extra,
        // 폴백은 LLM 장애 때 **실제로 게임에 나가는 응답**이다. RULES 10절이
        // "verdict는 주사위 결과로 결정"이라고 정했으므로 approve + 주사위가 필수다.
        // reject로 굳히면 플레이어의 자유행동이 굴림 없이 잘리고 사용 횟수만 소모된다.
        // 다만 판정 스키마 전체를 중첩하면 응답이 비대해져 잘리므로(실호출로 확인)
        // 주사위 경로에 필요한 최소 필드만 받는다.
        fallback: obj(['verdict', 'narration', 'diceRoll', 'outcomes'], {
          verdict: {
            type: 'string',
            enum: ['approve'],
            description: '항상 approve — 성패는 주사위가 정한다',
          },
          narration: str('시도를 받아들이는 서술. 성패를 확정하지 말 것. 2문장 이내'),
          diceRoll: obj(['required', 'stat', 'dc'], {
            required: { type: 'boolean', description: '항상 true' },
            stat: {
              type: 'string',
              enum: abilityKeys(ruleset),
              description: '이 인카운터에서 무난하게 쓰일 능력치',
            },
            dc: {
              type: 'integer',
              description: `이 인카운터의 표준 난이도. ${ruleset.dc.min} 이상 ${ruleset.dc.max} 이하의 정수`,
            },
          }),
          outcomes: obj(['success', 'failure'], {
            success: str('주사위가 성공했을 때의 서술. 2문장 이내'),
            failure: str('실패했을 때의 서술. 막다른 길이 아니라 상황이 달라지게. 2문장 이내'),
          }),
        }),
      }),
    },
  })
}

/** 묘사 노드 서술 — 후속 체인 길이만큼 (RULES 0절) */
export function descriptionSchema(): JsonSchema {
  return obj(['nodes'], {
    nodes: {
      type: 'array',
      items: obj(['nodeId', 'steps'], {
        nodeId: str('요청받은 노드 식별자 그대로'),
        steps: strArray('체인 순서대로의 서술. 요청받은 개수와 같아야 한다'),
      }),
    },
  })
}

/** 균열 단서 — 노트에 기록될 문구 (RULES 9절) */
export function clueSchema(): JsonSchema {
  return obj(['clues'], {
    clues: {
      type: 'array',
      items: obj(['clueId', 'crackId', 'text'], {
        clueId: str('요청받은 단서 식별자 그대로'),
        crackId: str('연결된 균열 식별자'),
        text: str('노트에 남을 한 문장. 균열을 짐작하게 하되 답을 그대로 알려주지 않는다'),
      }),
    },
  })
}

/** 엔딩 에필로그 (decisions/0003) */
export function epilogueSchema(): JsonSchema {
  return obj(['epilogue'], {
    epilogue: str('플레이 결과를 반영한 짧은 마무리'),
  })
}
