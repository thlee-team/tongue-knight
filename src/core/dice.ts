// d20 판정 (RULES.md 2절)
// - 판정 공식: d20 + (판정별 지정 스탯의) 수정치 >= DC
// - 전투 공격은 판정이 아니라 별도 피해 공식(4절)이라 여기 포함하지 않는다.

import type { Stats } from './types'
import { randomInt, type Rng } from './rng'

/** DC 판정 종류 (2절). 교섭·해제는 말빨, 회피·도망은 운
    (지각 판정은 폐지 — 5절·decisions/0023. 도망 굴림은 4절 개정 — ali 확정 2026-08-07) */
export type CheckKind = 'negotiation' | 'trapDisarm' | 'trapEvade' | 'flee'

export const CHECK_STAT: Record<CheckKind, keyof Stats> = {
  negotiation: 'tongue',
  trapDisarm: 'tongue',
  trapEvade: 'luck',
  flee: 'luck',
}

export const DC_MIN = 1
export const DC_MAX = 30

/** GM 제시 DC 검증 — 범위 밖이면 폴백 DC를 써야 한다 (10절 GM 경계) */
export function isValidDc(dc: number): boolean {
  return Number.isInteger(dc) && dc >= DC_MIN && dc <= DC_MAX
}

/** 수정치: ⌊(stat − 10) / 2⌋ — 음수 가능 */
export function modifier(stat: number): number {
  return Math.floor((stat - 10) / 2)
}

export function rollD20(rng: Rng): number {
  return randomInt(rng, 1, 20)
}

export interface CheckResult {
  kind: CheckKind
  roll: number
  modifier: number
  total: number
  dc: number
  success: boolean
}

/** 판정 1회 수행. 크리티컬 없음, 성공/실패 2단계 (2절) */
export function performCheck(rng: Rng, kind: CheckKind, stats: Stats, dc: number): CheckResult {
  if (!isValidDc(dc)) throw new Error(`DC 범위 위반: ${dc} (유효범위 ${DC_MIN}~${DC_MAX})`)
  const roll = rollD20(rng)
  const mod = modifier(stats[CHECK_STAT[kind]])
  const total = roll + mod
  return { kind, roll, modifier: mod, total, dc, success: total >= dc }
}
