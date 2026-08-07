// d20 프리셋 — 룰셋 스키마.
//
// 엔진 코어는 이 타입을 모른다. d20 계열 게임을 붙일 때 쓰는 **선택적 프리셋**이며,
// 호출자는 자기 룰셋을 이 형태로 선언해 프롬프트 섹션과 검증기를 함께 얻는다.

export interface AbilityDef {
  key: string
  label: string
  /** 플레이어에게 공개되지 않는 능력치 (살펴보기 공개 범위 등) */
  hidden?: boolean
}

export interface CheckDef {
  id: string
  ability: string
  label: string
}

export interface DcBand {
  dc: number
  label: string
}

/** 옵셔널 d20 기능. 켜지 않으면 존재하지 않는 것으로 취급한다. */
export interface RulesetFeatures {
  advantage: boolean
  criticals: boolean
  proficiency: boolean
  conditions: boolean
}

export interface D20Ruleset {
  id: string
  /** 판정에 쓰는 능력치. 개수·이름을 엔진이 고정하지 않는다. */
  abilities: AbilityDef[]
  checks: CheckDef[]
  /** `⌊(score − base) / divisor⌋` — d20 기본값은 base 10, divisor 2 */
  modifier: { base: number; divisor: number }
  dc: {
    min: number
    max: number
    bands: DcBand[]
    /**
     * 난이도 등급별 허용 DC 폭. 게임이 정하는 값이며, 주면 검증기가 이것을 쓴다.
     * 주지 않으면 SRD 관행값(schemas.ts DIFFICULTY_RANGE)으로 떨어진다.
     */
    difficultyRanges?: Record<string, [number, number]>
  }
  stateChange: {
    /** 1회 변화량 절대값 상한 */
    clamp: number
    numericKeys: string[]
    objectKeys: string[]
  }
  inventory: { slots: number }
  /**
   * 재화 규정 (선택) — 있으면 프롬프트에 재화 이름·용도 지침이 실린다.
   * name은 지급·회수에 쓸 유일한 아이템 이름 (다른 이름은 별개 아이템로 스택이 갈라진다)
   */
  currency?: { name: string; startingAmount: number; guidance: string[] }
  /**
   * 사전 정의 아이템 카탈로그 (선택) — 있으면 프롬프트에 품목 목록이 실린다.
   * 게임 코어가 이름(+회복량) 일치로 사전 발급 ID에 매핑하므로, GM이 이 이름을
   * 그대로 쓰면 같은 종류로 스택된다. 목록 밖 창작 아이템도 허용된다.
   * maxCount는 품목별 스택 상한 — 지급 수량 검증(RULE_STACK_LIMIT)의 근거
   */
  itemCatalog?: {
    name: string
    type: string
    effect?: number
    maxCount?: number
    /**
     * 품목 한 줄 설명 (선택) — 회복량 표기로 담기지 않는 효과나 지급 기준을 적는다.
     * 있으면 프롬프트의 품목 줄이 이 문구를 그대로 쓴다 (게임이 쓰는 자리)
     */
    note?: string
  }[]
  /**
   * 창작 아이템 규정 (선택) — 있으면 카탈로그 **밖** 아이템을 지급할 때 GM이 아이템
   * 정의(종류·설명 등)를 쓰도록 프롬프트로 요구하고, 빠지면 검증기가 재요청한다
   * (RULE_ITEM_DESCRIPTION).
   *
   * 값은 게임 코어에서 파생해 넘긴다 — 여기와 코어가 어긋나면 엔진을 통과한 값이 코어
   * 클램프에서 조용히 달라진다. 한계값(descMaxChars·effectMax·stackLimit)은 프롬프트에
   * 싣되 **검증하지 않고 코어가 클램프한다**: 글자 수·수치는 LLM이 정확히 맞추지 못해
   * 반려로 걸면 재요청 루프만 생긴다 (narration 줄 규정과 같은 취급)
   */
  itemCreation?: { descMaxChars: number; effectMax: number; stackLimit: number }
  /**
   * 서술 분량 규정. 문장 상한(maxSentences·maxSentencesEvent)은 검증·자르기의 잣대이고,
   * 줄 규정(maxLines·maxLineChars)은 표시 영역 실측에서 온다 — 한 문장 = 한 줄 관례라
   * 문장 상한과 줄 상한은 같은 값이 자연스럽다. 줄 길이는 코드로 강제하지 않고
   * 프롬프트로만 유도한다 (LLM은 글자 수를 정확히 못 센다 — 반려 루프만 생긴다)
   */
  narration: { maxSentences: number; maxSentencesEvent: number; maxLines: number; maxLineChars: number }
  freeAction: { uses: number; retriesPerUse: number }
  features: RulesetFeatures
  /** 해소 공식의 산문 설명. 프롬프트 재료이며 엔진은 해석하지 않는다. */
  resolution: string[]
  /**
   * 이 룰셋에 존재하지 않는 개념. 응답에 등장하면 위반으로 잡는다.
   * SRD 원문을 참조 자료로 주입할 때 원문 규칙이 새어 들어오는 것을 막는 장치.
   */
  forbiddenConcepts: string[]
  /** 서술에 노출되면 안 되는 시스템 용어 (몰입 파괴) */
  metaTerms: string[]
}

export function abilityKeys(r: D20Ruleset): string[] {
  return r.abilities.map((a) => a.key)
}

export function hasAbility(r: D20Ruleset, key: string): boolean {
  return r.abilities.some((a) => a.key === key)
}

/** `⌊(score − base) / divisor⌋` — 음수 가능. d20 수정치 공식. */
export function modifierOf(r: D20Ruleset, score: number): number {
  return Math.floor((score - r.modifier.base) / r.modifier.divisor)
}
