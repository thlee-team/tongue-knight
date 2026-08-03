// Anthropic 드라이버.
//
// 패키지는 런타임 의존성 0을 유지하므로 SDK를 import하지 않고 **클라이언트를 주입받는다**.
// 호출자(Lambda 등)가 `new Anthropic()`으로 만든 인스턴스를 그대로 넘기면 된다.
// 이렇게 하면 API 키가 이 패키지를 통과하지 않고, 브라우저 번들에 SDK가 딸려오지도 않는다.

import type { Driver, DriverRequest, DriverResponse } from './driver'
import { DriverError } from './driver'

/** @anthropic-ai/sdk 의 messages.create 만 구조적으로 요구한다 */
export interface AnthropicLike {
  messages: {
    create(params: Record<string, unknown>): Promise<AnthropicMessage>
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
}

const DEFAULT_MODEL = 'claude-opus-5'
const DEFAULT_MAX_TOKENS = 16000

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
      const params: Record<string, unknown> = {
        model: req.model ?? options.model ?? DEFAULT_MODEL,
        max_tokens: req.maxTokens ?? options.maxTokens ?? DEFAULT_MAX_TOKENS,
        system:
          req.cache === false
            ? req.system
            : [{ type: 'text', text: req.system, cache_control: { type: 'ephemeral' } }],
        messages: req.messages.map((m) => ({ role: m.role, content: m.content })),
      }

      if (options.thinking !== false) params.thinking = { type: 'adaptive' }
      if (req.effort) params.output_config = { effort: req.effort }
      if (req.schema) {
        params.output_config = {
          ...(params.output_config as object | undefined),
          format: { type: 'json_schema', schema: req.schema, name: req.schemaName ?? 'response' },
        }
      }
      if (req.signal) params.signal = req.signal

      let msg: AnthropicMessage
      try {
        msg = await client.messages.create(params)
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
