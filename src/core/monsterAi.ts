// 몬스터 행동 AI (RULES.md 4절, decisions/0017)
// - 몬스터 턴 행동(공격/방어/우물쭈물)을 LLM 없이 성격 수치(traits) 가중 추첨으로 결정한다
// - 수치는 GM(LLM)이 페르소나와 함께 생성 — 여기서는 소비·보정만 한다
// - core는 행동 **종류**까지만 결정한다. 문구 변주·연출 매핑은 UI(ali)·GM(서사) 영역

import type { MonsterTraits } from './types'
import type { Rng } from './rng'

/** 몬스터 턴 행동 3종 — 도주(겁)는 범위 제외 (decisions/0017) */
export type MonsterAction = 'attack' | 'defend' | 'idle'

/** traits 유효 범위 (정수 0~10) */
export const TRAIT_MIN = 0
export const TRAIT_MAX = 10

/** GM 누락·폴백 기본값 — GM이 죽어도 전투 AI는 항상 동작한다 (decisions/0017 폴백 3중 방어) */
export const DEFAULT_TRAITS: MonsterTraits = { aggression: 5, caution: 5, whimsy: 5 }

/** 수치 1개 보정 — 비수치·NaN은 기본값, 범위 밖은 클램프, 소수는 반올림 */
export function clampTrait(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || Number.isNaN(value)) return fallback
  return Math.min(TRAIT_MAX, Math.max(TRAIT_MIN, Math.round(value)))
}

/** GM 응답의 traits 보정 — 누락 필드는 기본값 5 (어댑터·픽스처 로더 공용) */
export function sanitizeTraits(raw: Partial<MonsterTraits> | undefined | null): MonsterTraits {
  return {
    aggression: clampTrait(raw?.aggression, DEFAULT_TRAITS.aggression),
    caution: clampTrait(raw?.caution, DEFAULT_TRAITS.caution),
    whimsy: clampTrait(raw?.whimsy, DEFAULT_TRAITS.whimsy),
  }
}

/**
 * 행동 가중치 (decisions/0017 초기 계수 — 스펙 게이트 테스트와 함께 튜닝):
 * - attack = 2 + aggression        (하한 2 — 공격성 0이라도 가끔 공격, 전투 진행 보장)
 * - defend = caution × (2 − hpRatio) (만피 1.0배 → 빈사 2.0배: 다친 몬스터가 움츠림)
 * - idle   = whimsy / 2^idleStreak   (연속 우물쭈물 감쇠 — 전투가 영원히 서지 않게)
 */
export function actionWeights(traits: MonsterTraits, hpRatio: number, idleStreak: number): Record<MonsterAction, number> {
  const ratio = Math.min(1, Math.max(0, hpRatio))
  return {
    attack: 2 + traits.aggression,
    defend: traits.caution * (2 - ratio),
    idle: traits.whimsy / 2 ** Math.max(0, idleStreak),
  }
}

/** 몬스터 턴 행동 결정 — 가중 추첨, RNG 주입 (시드 테스트 — decisions/0004) */
export function decideMonsterAction(traits: MonsterTraits, hpRatio: number, idleStreak: number, rng: Rng): MonsterAction {
  const weights = actionWeights(traits, hpRatio, idleStreak)
  const total = weights.attack + weights.defend + weights.idle
  let pick = rng() * total
  for (const action of ['attack', 'defend', 'idle'] as const) {
    pick -= weights[action]
    if (pick < 0) return action
  }
  return 'attack' // 부동소수 끝자락 방어 — attack 가중치는 항상 양수다
}
