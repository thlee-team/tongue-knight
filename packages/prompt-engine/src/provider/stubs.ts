// OpenAI · Google 어댑터 스텁.
//
// 드라이버 계약과 능력 매트릭스는 3사 모두 정의하되, 런타임 검증은 Anthropic + mock에
// 집중한다 (decisions/0005). 스텁을 실물로 승격할 때 caps 표와 docs를 함께 갱신한다.
//
// 두 스텁 모두 클라이언트를 주입받는 형태를 유지한다 — 패키지 의존성 0 원칙.

import type { Driver, DriverResponse } from './driver'
import { DriverError } from './driver'

export interface OpenAILike {
  responses?: { create(params: Record<string, unknown>): Promise<unknown> }
  chat?: { completions: { create(params: Record<string, unknown>): Promise<unknown> } }
}

export interface GoogleLike {
  models?: { generateContent(params: Record<string, unknown>): Promise<unknown> }
}

/**
 * OpenAI 어댑터 — 미검증.
 * 승격 시 확인할 것: 구조화 출력이 `response_format: {type:'json_schema', json_schema:{schema, strict}}`
 * 형태인지, 프리픽스 캐싱이 자동인지.
 */
export function createOpenAIDriver(options: { client: OpenAILike; model?: string }): Driver {
  void options
  return {
    id: 'openai',
    caps: { structuredOutput: 'json-schema', promptCache: 'automatic', minCachePrefixTokens: null },
    async send(): Promise<DriverResponse> {
      throw new DriverError(
        'OpenAI 드라이버는 아직 스텁입니다. decisions/0005에 따라 Anthropic + mock만 런타임 검증 대상입니다.',
        'invalid-request',
      )
    },
  }
}

/**
 * Google Gemini 어댑터 — 미검증.
 * 승격 시 확인할 것: `responseMimeType: 'application/json'` + `responseSchema` 형태인지,
 * 컨텍스트 캐싱이 명시적 생성인지.
 */
export function createGoogleDriver(options: { client: GoogleLike; model?: string }): Driver {
  void options
  return {
    id: 'google',
    caps: { structuredOutput: 'json-schema', promptCache: 'explicit', minCachePrefixTokens: null },
    async send(): Promise<DriverResponse> {
      throw new DriverError(
        'Google 드라이버는 아직 스텁입니다. decisions/0005에 따라 Anthropic + mock만 런타임 검증 대상입니다.',
        'invalid-request',
      )
    },
  }
}
