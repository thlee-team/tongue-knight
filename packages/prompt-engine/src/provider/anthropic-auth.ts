// Anthropic 자격증명 판별 — API 키와 OAuth 액세스 토큰은 전송 방식이 다르다.
//
//   API 키    sk-ant-api...   → 헤더 `x-api-key`          (SDK: apiKey)
//   OAuth     sk-ant-oat...   → 헤더 `Authorization: Bearer` + `anthropic-beta: oauth-2025-04-20`
//                               (SDK: authToken)
//
// 둘을 바꿔 쓰면 401이 난다. 자격증명 문자열만 보고 옳은 형태를 만들어 준다.
// 이 패키지는 SDK에 의존하지 않으므로 **클라이언트 생성자에 넘길 옵션**만 만든다.

export type AnthropicAuthMode = 'api-key' | 'oauth'

export interface AnthropicClientOptions {
  apiKey?: string
  authToken?: string
  defaultHeaders?: Record<string, string>
}

export interface ResolvedAnthropicAuth {
  mode: AnthropicAuthMode
  clientOptions: AnthropicClientOptions
}

/** OAuth 토큰을 /v1/messages에 쓸 때 필요한 beta 헤더 */
export const OAUTH_BETA_HEADER = 'oauth-2025-04-20'

/**
 * OAuth 토큰이 요구하는 **첫 system 블록**.
 *
 * 이게 없으면 상위 모델이 `429 rate_limit_error`로 거부된다. 코드가 오해를 부른다 —
 * 실제로는 한도 초과가 아니라 이 블록이 없어서 거절된 것이다. Haiku만 예외적으로
 * 통과해서 "Haiku만 쓸 수 있는 토큰"으로 오진하기 쉽다(실제로 그랬다).
 *
 * 실측(같은 토큰, claude-sonnet-5):
 *   - 이 블록 없음 → 429
 *   - 이 블록 있음 → 200
 *
 * API 키(`sk-ant-api…`)에는 필요 없고, 붙이면 오히려 시스템 프롬프트를 오염시킨다.
 */
export const OAUTH_SYSTEM_PREFIX = "You are Claude Code, Anthropic's official CLI for Claude."

const OAUTH_PREFIXES = ['sk-ant-oat', 'sk-ant-ort']

export function detectAuthMode(credential: string): AnthropicAuthMode {
  const c = credential.trim()
  return OAUTH_PREFIXES.some((p) => c.startsWith(p)) ? 'oauth' : 'api-key'
}

/**
 * 자격증명 → SDK 클라이언트 옵션.
 *
 * ```ts
 * const { clientOptions } = resolveAnthropicAuth(process.env.ANTHROPIC_API_KEY!)
 * const client = new Anthropic(clientOptions)
 * ```
 *
 * @param mode 자동 판별을 덮어쓸 때만 지정한다.
 */
export function resolveAnthropicAuth(credential: string, mode?: AnthropicAuthMode): ResolvedAnthropicAuth {
  const value = credential.trim()
  if (value.length === 0) throw new Error('Anthropic 자격증명이 비어 있습니다.')

  const resolved = mode ?? detectAuthMode(value)
  if (resolved === 'oauth') {
    return {
      mode: 'oauth',
      clientOptions: {
        authToken: value,
        defaultHeaders: { 'anthropic-beta': OAUTH_BETA_HEADER },
      },
    }
  }
  return { mode: 'api-key', clientOptions: { apiKey: value } }
}

/** 로그·리포트에 안전하게 남길 수 있는 형태 (앞 12자 + 길이) */
export function maskCredential(credential: string): string {
  const c = credential.trim()
  if (c.length <= 12) return '***'
  return `${c.slice(0, 12)}…(${c.length}자)`
}
