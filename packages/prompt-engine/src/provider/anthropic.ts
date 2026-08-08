// Anthropic 드라이버.
//
// 패키지는 런타임 의존성 0을 유지하므로 SDK를 import하지 않고 **클라이언트를 주입받는다**.
// 호출자(Lambda 등)가 `new Anthropic()`으로 만든 인스턴스를 그대로 넘기면 된다.
// 이렇게 하면 API 키가 이 패키지를 통과하지 않고, 브라우저 번들에 SDK가 딸려오지도 않는다.

import type { Driver, DriverRequest, DriverResponse } from './driver'
import { DriverError } from './driver'
import { OAUTH_SYSTEM_PREFIX, type AnthropicAuthMode } from './anthropic-auth'

/** @anthropic-ai/sdk 의 messages.create 만 구조적으로 요구한다 */
export interface AnthropicLike {
  messages: {
    /** `options`는 SDK의 요청 옵션(signal 등) — 본문이 아니다 */
    create(
      params: Record<string, unknown>,
      options?: { signal?: AbortSignal },
    ): Promise<AnthropicMessage>
  }
}

interface AnthropicMessage {
  content: { type: string; text?: string }[]
  stop_reason?: string | null
  model?: string
  usage?: {
    input_tokens?: number
    output_tokens?: number
    cache_read_input_tokens?: number
    cache_creation_input_tokens?: number
  }
}

export interface AnthropicDriverOptions {
  client: AnthropicLike
  /** 기본 모델. 라우팅이 지정하면 그쪽이 우선한다. */
  model?: string
  /** 기본 max_tokens. thinking 토큰도 여기 포함되므로 넉넉히 잡는다. */
  maxTokens?: number
  /** 적응형 사고 사용. 기본 true — 끄면 도구 호출이 평문으로 새는 실패 모드가 있다. */
  thinking?: boolean
  /**
   * 자격증명 방식. `'oauth'`면 OAuth가 요구하는 system 블록을 맨 앞에 붙인다.
   * 붙이지 않으면 상위 모델이 429로 거부된다 (anthropic-auth.ts OAUTH_SYSTEM_PREFIX).
   * `resolveAnthropicAuth()`가 돌려주는 `mode`를 그대로 넘기면 된다.
   */
  authMode?: AnthropicAuthMode
}

const DEFAULT_MODEL = 'claude-opus-5'
const DEFAULT_MAX_TOKENS = 16000

/**
 * 적응형 사고(`thinking: adaptive`)와 `output_config.effort`를 받는 모델.
 * Haiku 4.5·Sonnet 4.5 같은 이전 세대에 이 파라미터를 보내면 400이 난다.
 */
const ADAPTIVE_MODELS = [
  'claude-fable-5',
  'claude-mythos-5',
  'claude-opus-5',
  'claude-opus-4-8',
  'claude-opus-4-7',
  'claude-opus-4-6',
  'claude-sonnet-5',
  'claude-sonnet-4-6',
]

/**
 * 사고를 **끌 수 없는** 모델. `thinking: {type:'disabled'}`를 보내면 400이므로 생략한다.
 *
 * Opus 5는 끌 수 있지만 effort가 `xhigh`·`max`일 때만 400이다. 이 프리셋의 라우팅은
 * `medium` 이하만 쓰므로 걸리지 않는다 — 상위 effort를 도입하면 여기도 함께 본다.
 */
const THINKING_ALWAYS_ON = ['claude-fable-5', 'claude-mythos-5']

export function supportsAdaptiveThinking(model: string): boolean {
  return ADAPTIVE_MODELS.some((m) => model.startsWith(m))
}

export function createAnthropicDriver(options: AnthropicDriverOptions): Driver {
  const { client } = options

  return {
    id: 'anthropic',
    caps: {
      structuredOutput: 'json-schema',
      promptCache: 'explicit',
      // 모델별로 다르다 (Opus 5 = 512, Sonnet 5 = 1024, Haiku 4.5 = 4096).
      // 가장 큰 값을 기준으로 잡아 "캐시가 안 걸릴 수 있음"을 보수적으로 알린다.
      minCachePrefixTokens: 4096,
    },

    async send(req: DriverRequest): Promise<DriverResponse> {
      const model = req.model ?? options.model ?? DEFAULT_MODEL
      const adaptive = supportsAdaptiveThinking(model)

      // Messages API의 대화 메시지는 user·assistant만 받는다. 계약이 허용하는 system 역할은
      // 시스템 프롬프트 쪽으로 올린다 — 그대로 넣으면 400이다 (Codex 리뷰 PR #18).
      //
      // 단, 안정 구간 **뒤에** 별도 블록으로 붙인다. 앞에 합치거나 한 덩어리로 이으면
      // 캐시 프리픽스의 바이트가 매 턴 달라져 프롬프트 캐시가 통째로 깨진다.
      const conversation = req.messages.filter((m) => m.role !== 'system')
      const operator = req.messages.filter((m) => m.role === 'system')

      // OAuth 토큰은 이 블록이 **맨 앞에** 있어야 상위 모델을 열어준다. 없으면 429다
      // (anthropic-auth.ts OAUTH_SYSTEM_PREFIX — 실측으로 확인).
      // 상수라 캐시 프리픽스의 바이트 안정성은 그대로다.
      const prefix =
        options.authMode === 'oauth' ? [{ type: 'text', text: OAUTH_SYSTEM_PREFIX }] : []

      const params: Record<string, unknown> = {
        model,
        max_tokens: req.maxTokens ?? options.maxTokens ?? DEFAULT_MAX_TOKENS,
        system:
          req.cache === false && operator.length === 0 && prefix.length === 0
            ? req.system
            : [
                ...prefix,
                req.cache === false
                  ? { type: 'text', text: req.system }
                  : { type: 'text', text: req.system, cache_control: { type: 'ephemeral' } },
                ...operator.map((m) => ({ type: 'text', text: m.content })),
              ],
        messages: conversation.map((m) => ({ role: m.role, content: m.content })),
      }

      // 이전 세대 모델에 adaptive/effort를 보내면 400이 난다 — 모델 능력에 맞춰 생략한다
      // 요청이 지정하면 그쪽이 우선한다 — 라우팅으로 판정 턴만 끌 수 있어야 한다
      //
      // **끌 때는 `disabled`를 명시해야 한다.** 이 세대는 파라미터를 빼면 기본값이
      // adaptive라서, 생략만으로는 꺼지지 않는다 — 껐다고 믿는 자리가 조용히 켜져 있다.
      // (Sonnet 5·Opus 5 실동작. Opus 4.8·4.7은 생략 시 꺼지므로 명시해도 결과는 같다)
      const useThinking = req.thinking ?? options.thinking !== false
      if (adaptive) {
        // 사고를 끌 수 없는 모델은 `disabled`가 400이라 생략한다 — 어차피 항상 켜져 있다
        const canDisable = !THINKING_ALWAYS_ON.some((m) => model.startsWith(m))
        if (useThinking) params.thinking = { type: 'adaptive' }
        else if (canDisable) params.thinking = { type: 'disabled' }
      }
      if (adaptive && req.effort) params.output_config = { effort: req.effort }
      if (req.schema) {
        // `format`은 type과 schema만 받는다. name을 넣으면 400 (Extra inputs are not permitted).
        // req.schemaName은 다른 프로바이더용이라 계약에는 남기고 여기서만 무시한다.
        params.output_config = {
          ...(params.output_config as object | undefined),
          format: { type: 'json_schema', schema: req.schema },
        }
      }
      // signal은 요청 본문이 아니라 **요청 옵션**이다. params에 넣으면 중단이 HTTP 요청을
      // 취소하지 못하고, 알 수 없는 본문 필드를 거부하는 환경에서는 400이 난다
      // (Codex 리뷰 PR #18).
      const requestOptions = req.signal ? { signal: req.signal } : undefined

      let msg: AnthropicMessage
      try {
        msg = await client.messages.create(params, requestOptions)
      } catch (err) {
        throw toDriverError(err)
      }

      // refusal은 정상 200으로 오므로 content를 읽기 전에 확인한다
      if (msg.stop_reason === 'refusal') {
        return { text: '', stopReason: 'refusal', model: msg.model, usage: mapUsage(msg) }
      }

      const text = msg.content
        .filter((b) => b.type === 'text' && typeof b.text === 'string')
        .map((b) => b.text as string)
        .join('')

      return {
        text,
        stopReason: msg.stop_reason ?? undefined,
        model: msg.model,
        usage: mapUsage(msg),
        raw: msg,
      }
    },
  }
}

function mapUsage(msg: AnthropicMessage): DriverResponse['usage'] {
  const u = msg.usage
  if (!u) return undefined
  return {
    inputTokens: u.input_tokens,
    outputTokens: u.output_tokens,
    cacheReadTokens: u.cache_read_input_tokens,
    cacheWriteTokens: u.cache_creation_input_tokens,
  }
}

function toDriverError(err: unknown): DriverError {
  const status = (err as { status?: number } | null)?.status
  const message = err instanceof Error ? err.message : String(err)
  if (status === 429) return new DriverError(message, 'rate-limit', err)
  if (status !== undefined && status >= 500) return new DriverError(message, 'server', err)
  if (status !== undefined && status >= 400) return new DriverError(message, 'invalid-request', err)
  return new DriverError(message, 'network', err)
}
