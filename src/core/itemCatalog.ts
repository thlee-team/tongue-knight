// 아이템 카탈로그 (RULES.md 7절 — khai 결정 2026-08-05)
// - 사전 정의 아이템(items.json)은 종류별 ID가 미리 발급되어 있다 (gold, potion-5/10/20).
// - GM items 채널의 이름·효과값은 **카탈로그 우선**으로 해석한다: 이름이나 (이름+효과)가
//   일치하면 그 정의를 쓰고, 없으면 GM이 쓴 정의로 새 아이템을 발급한다 (창작 아이템).
// - 창작 아이템의 정의는 GM이 쓴다 (khai 결정 2026-08-07, decisions/0025) — ID까지.
//   다만 ID는 `gm-` 네임스페이스에 들어가고 한계값은 클램프된다. 카탈로그 품목의 정의는
//   GM이 못 덮는다 — 기계 효과가 확정된 물건이라 판마다 흔들리면 안 된다.

import type { Item, ItemType } from './types'
import catalog from './items.json'

/** 카탈로그 정의 — Item에서 인스턴스 필드(count)를 뺀 것 */
export type ItemDef = Omit<Item, 'count'>

export const ITEM_CATALOG: readonly ItemDef[] = catalog.items as ItemDef[]

/**
 * 정의에 maxCount가 없을 때의 스택 상한 (khai 결정 2026-08-06 — 미정의 GM 창작 아이템 포함).
 * 엔진 검증기(prompt-engine validators)의 기본값과 반드시 일치해야 한다
 */
export const DEFAULT_STACK_LIMIT = 10

/**
 * GM이 쓴 아이템 설명의 표시 상한 (khai 결정 2026-08-07 — 40자 1~2문장).
 * **초과는 반려하지 않고 자른다.** 글자 수는 LLM이 정확히 못 세는 값이라 반려로 걸면
 * 재요청 루프만 생긴다 (narration의 줄 길이와 같은 취급 — d20 ruleset 주석).
 * 누락 쪽은 엔진 검증기가 재요청으로 잡는다 (decisions/0025)
 */
export const ITEM_DESC_MAX_CHARS = 40

/** 40자 초과분을 말줄임으로 잘라 상한에 맞춘다 (총 길이가 상한을 넘지 않는다) */
function clipDescription(desc: string): string {
  const text = desc.trim()
  return text.length <= ITEM_DESC_MAX_CHARS ? text : `${text.slice(0, ITEM_DESC_MAX_CHARS - 1)}…`
}

/** 아이템 정의의 스택 상한 — maxCount 없으면 기본 상한 */
export function stackLimit(def: Pick<Item, 'maxCount'>): number {
  return def.maxCount ?? DEFAULT_STACK_LIMIT
}

/** ID로 카탈로그 정의 조회 */
export function catalogItem(id: string): ItemDef | undefined {
  return ITEM_CATALOG.find((def) => def.id === id)
}

/**
 * 카탈로그 아이템 인스턴스 생성. 미등록 ID는 컨텐츠 배치 코드의 오타이므로 던진다
 * (GM 입력 경로가 아니라 개발 시점에 잡혀야 한다)
 */
export function instantiateItem(id: string, count = 1): Item {
  const def = catalogItem(id)
  if (!def) throw new Error(`카탈로그에 없는 아이템 ID: ${id}`)
  return count === 1 ? { ...def } : { ...def, count }
}

/**
 * 이름(+회복량)으로 카탈로그 정의를 찾는다 — GM 채널 해석의 1차 경로.
 * - heal 지정: 이름과 effect가 모두 일치하는 potion만 매칭 (회복량이 다르면 다른 물건)
 * - heal 미지정: 이름 일치 정의 (GM이 "회복 물약"만 써도 카탈로그 품목으로 해석)
 */
export function matchCatalog(name: string, heal?: number): ItemDef | undefined {
  if (heal !== undefined) {
    return ITEM_CATALOG.find((def) => def.name === name && def.type === 'usable' && def.effect === heal)
  }
  return ITEM_CATALOG.find((def) => def.name === name)
}

/**
 * GM이 쓴 아이템 정의 초안 (khai 결정 2026-08-07 — 아이템 포맷대로 생성).
 * `count`는 인스턴스 값이라 여기 없다
 */
export interface ItemDraft {
  /** GM이 지은 식별자 — 게임 안에서는 `gm-` 네임스페이스로 들어간다 (issueItemDef) */
  id?: string
  name: string
  type?: ItemType
  /** usable(쓸 수 있는 물건)이 회복시키는 체력 */
  effect?: number
  stackable?: boolean
  maxCount?: number
  /** GM이 쓴 설명 — 40자 초과는 잘린다 */
  desc?: string
  /** 구 표기 — `type: 'usable'` + `effect`와 같다 (mock·폴백·"이름(N)" 문자열 경로) */
  heal?: number
}

/**
 * 창작 usable 아이템의 효과값 상한 — **회복 품목**의 카탈로그 최대치에서 파생한다.
 * 상한을 두지 않으면 GM이 999 회복 물약 하나로 게임을 끝낼 수 있다. 반려가 아니라
 * 클램프인 이유는 이 값이 서사가 아니라 밸런스 값이기 때문 — 왕복을 태울 일이 아니다.
 *
 * 능력치 상승 품목(useKind 'stat')은 계산에서 뺀다. 창작 아이템은 언제나 회복이라
 * 회복량 상한을 구하는 자리인데, 섞어 두면 능력치 품목의 값을 올리는 순간 창작 회복량
 * 상한이 함께 뛴다 — 두 값은 서로 아무 관계가 없다
 */
export const CREATED_EFFECT_MAX = Math.max(
  ...ITEM_CATALOG.filter((d) => d.type === 'usable' && d.useKind !== 'stat').map((d) => d.effect ?? 0),
)

/** GM이 지은 ID가 들어가는 네임스페이스 — 카탈로그 ID('gold')를 참칭할 수 없게 한다 */
export const CREATED_ID_PREFIX = 'gm-'

/**
 * 규칙이 아는 유일한 재화 (RULES.md 7절). GM이 `type:'gold'`로 무엇을 적든 이 품목으로
 * 수렴한다 — 통화의 값은 규칙이 쥔다 (khai 지시 2026-08-07)
 */
export const CURRENCY_DEF: ItemDef = ITEM_CATALOG.find((d) => d.type === 'gold')!

function clampInt(value: number, min: number, max: number): number {
  return Math.min(Math.max(Math.round(value), min), max)
}

/** heal 표기는 그 자체로 usable 선언이다 (구 표기 하위호환) */
function isUsableDraft(draft: ItemDraft): boolean {
  return draft.type === 'usable' || draft.heal !== undefined
}

/**
 * 창작 아이템의 ID — GM이 지은 것을 `gm-` 네임스페이스에 넣는다 (khai 지시 2026-08-07).
 *
 * **ID가 곧 같은 물건의 판정 기준이다** (inventory.stacksWith). GM이 ID를 지으면
 * "이름은 같아도 용도가 다르면 다른 아이템"이 자연스럽게 성립한다 — 이름 짓기에 기대지
 * 않아도 된다. 반대로 같은 물건에는 같은 ID를 계속 써야 스택으로 합쳐진다.
 *
 * 접두를 강제하는 이유는 **참칭 방지**다. 접두가 없으면 GM이 `gold`를 그대로 써서
 * 카탈로그 재화로 둔갑시킬 수 있다. ID를 안 쓴 경로(mock·폴백)는 이름으로 되돌아간다 —
 * 결정적이라 같은 물건이 턴이 달라도 같은 ID를 받는다
 */
function issueId(draft: ItemDraft, effect: number | undefined): string {
  const written = draft.id?.trim().replace(/\s+/g, '-')
  if (written) {
    return written.startsWith(CREATED_ID_PREFIX) ? written : `${CREATED_ID_PREFIX}${written}`
  }
  const base = `${CREATED_ID_PREFIX}${draft.name}`
  return effect !== undefined ? `${base}-${effect}` : base
}

/**
 * 미정의(GM 창작) 아이템 정의 발급 — GM이 쓴 정의를 규칙 안으로 들여놓는다
 * (khai 결정 2026-08-07, decisions/0025).
 *
 * - 재화(gold) 창작은 없다 — 규칙이 정하는 재화는 카탈로그 '골드' 하나다
 * - normal에 붙은 effect는 버린다 (RULES 7절 — normal의 효과 반영은 GM stateChanges 경유)
 * - 한계값(설명 길이·효과값·스택 상한)은 반려하지 않고 클램프한다
 * - 설명이 없으면 usable만 기존 템플릿을 쓴다 — mock·폴백 GM은 설명을 쓰지 않는다
 */
export function issueItemDef(draft: ItemDraft): ItemDef {
  const rawEffect = draft.effect ?? draft.heal
  // type이 없으면 효과값 유무로 가른다 (구 경로). gold는 창작될 수 없다 — 재화는 카탈로그 하나
  const type: ItemType = isUsableDraft(draft) ? 'usable' : 'normal'
  const effect = type === 'usable' && rawEffect !== undefined ? clampInt(rawEffect, 1, CREATED_EFFECT_MAX) : undefined

  const stackable = draft.stackable ?? true
  const def: ItemDef = {
    id: issueId(draft, effect),
    name: draft.name,
    type,
    stackable,
  }
  if (effect !== undefined) def.effect = effect
  // 상한은 창작 기본 상한을 넘지 못한다. 못 쌓는 물건의 상한은 1
  def.maxCount = stackable ? clampInt(draft.maxCount ?? DEFAULT_STACK_LIMIT, 1, DEFAULT_STACK_LIMIT) : 1

  const written = draft.desc?.trim()
  if (written) def.description = clipDescription(written)
  else if (effect !== undefined) def.description = '체력을 {n} 만큼 회복시킵니다'
  return def
}

/**
 * 아이템 초안 → 정의 — 카탈로그 우선, 없으면 신규 발급.
 * 카탈로그가 매칭되면 GM이 쓴 정의는 **통째로 버린다** — 기계 효과가 확정된 품목의
 * 설명·상한이 판마다 흔들리면 인벤 표시가 실제 효과와 어긋난다 (khai 결정 2026-08-07)
 */
export function resolveItemDef(draft: ItemDraft): ItemDef {
  // **재화는 하나뿐이다** (khai 지시 2026-08-07). type이 'gold'면 이름·ID가 무엇이든
  // 카탈로그 골드 그대로 지급한다 — 통화의 값은 규칙이 쥔다(개당 1). 사연 있는 동전은
  // normal로 얼마든지 만들 수 있고, 그건 통화가 아니라 소품이다
  if (draft.type === 'gold') return CURRENCY_DEF
  // 효과값으로 카탈로그를 좁히는 건 usable일 때뿐이다 — 다른 종류의 effect를 회복량으로
  // 넘기면 이름이 맞는 품목을 못 찾고 창작으로 새어 나간다
  const healLike = isUsableDraft(draft) ? (draft.effect ?? draft.heal) : undefined
  return matchCatalog(draft.name, healLike) ?? issueItemDef(draft)
}

/** description 템플릿 렌더 — "{n}"을 effect 값으로 치환 (표시용, UI·GM 요청 동봉 공용) */
export function itemDescription(item: Pick<Item, 'description' | 'effect'>): string | undefined {
  if (item.description === undefined) return undefined
  return item.description.replace(/\{n\}/g, String(item.effect ?? ''))
}
