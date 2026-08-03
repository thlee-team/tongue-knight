// d20 판정 응답의 JSON Schema — 호출자(GM 엔진)가 요구하는 기술 포맷을
// 프로바이더 네이티브 구조화 출력으로 강제해 파싱 재시도를 없앤다.

import type { JsonSchema } from '../../provider/driver'
import type { D20Ruleset } from './ruleset'
import { abilityKeys } from './ruleset'

/** 자유행동·교섭 판정 응답 스키마 */
export function adjudicationSchema(ruleset: D20Ruleset): JsonSchema {
  return {
    type: 'object',
    additionalProperties: false,
    required: ['verdict', 'narration'],
    properties: {
      verdict: { type: 'string', enum: ['approve', 'reject'] },
      narration: { type: 'string' },
      diceRoll: {
        type: 'object',
        additionalProperties: false,
        required: ['required', 'stat', 'dc'],
        properties: {
          required: { type: 'boolean' },
          stat: { type: 'string', enum: abilityKeys(ruleset) },
          dc: { type: 'integer', minimum: ruleset.dc.min, maximum: ruleset.dc.max },
        },
      },
      stateChanges: stateChangesSchema(ruleset),
    },
  }
}

export function stateChangesSchema(ruleset: D20Ruleset): JsonSchema {
  const numeric = Object.fromEntries(
    ruleset.stateChange.numericKeys.map((k) => [
      k,
      { type: 'integer', minimum: -ruleset.stateChange.clamp, maximum: ruleset.stateChange.clamp },
    ]),
  )
  return {
    type: 'object',
    additionalProperties: false,
    properties: {
      ...numeric,
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          add: { type: 'array', items: { type: 'string' } },
          remove: { type: 'array', items: { type: 'string' } },
        },
      },
      flags: { type: 'object', additionalProperties: { type: 'boolean' } },
    },
  }
}

/** 서술만 필요한 턴(주사위 결과 통보 후 서술 등) */
export function narrationOnlySchema(): JsonSchema {
  return {
    type: 'object',
    additionalProperties: false,
    required: ['narration'],
    properties: { narration: { type: 'string' } },
  }
}
