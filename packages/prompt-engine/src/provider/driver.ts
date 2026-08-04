// 프로바이더 드라이버 계약 — 엔진은 이 인터페이스만 알고 특정 SDK를 알지 못한다.
// 실제 SDK 호출과 API 키는 이 계약을 구현하는 쪽(Lambda 등)에 둔다.

export type JsonSchema = Record<string, unknown>

export type MessageRole = 'user' | 'assistant' | 'system'

export interface DriverMessage {
  role: MessageRole
  content: string
}

export interface DriverRequest {
  /** 안정 구간 — 캐시 프리픽스 대상. 세션 수명 동안 바이트가 같아야 한다. */
  system: string
  /** 대화 이력 + 이번 턴 입력 */
  messages: DriverMessage[]
  /** 구조화 출력 스키마. 지원 드라이버는 네이티브 기능으로 강제한다. */
  schema?: JsonSchema
  /** 스키마에 붙일 이름 — 일부 프로바이더가 요구한다 */
  schemaName?: string
  maxTokens?: number
  model?: string
  effort?: string
  /**
   * 확장 사고 사용 여부. 지정하지 않으면 드라이버 기본값을 따른다.
   * 판정처럼 짧고 잦은 요청은 끄는 편이 훨씬 빠르다 (실측 29초 → 10초).
   */
  thinking?: boolean
  /** 안정 구간 캐시 사용 여부 (지원 드라이버만) */
  cache?: boolean
  signal?: AbortSignal
}

export interface DriverUsage {
  inputTokens?: number
  outputTokens?: number
  cacheReadTokens?: number
  cacheWriteTokens?: number
}

export interface DriverResponse {
  /** 모델이 낸 본문. 구조화 출력이면 JSON 문자열. */
  text: string
  usage?: DriverUsage
  /** 프로바이더 원본 — 디버깅·확장용 */
  raw?: unknown
  /** 프로바이더별 종료 사유. 'refusal'이면 엔진이 폴백으로 넘긴다. */
  stopReason?: string
  model?: string
}

export interface DriverCaps {
  /** 구조화 출력 방식 */
  structuredOutput: 'json-schema' | 'tool-strict' | 'text-only'
  /** 프롬프트 캐싱 방식 */
  promptCache: 'automatic' | 'explicit' | 'none'
  /** 캐시가 걸리는 최소 프리픽스 토큰. 모르면 null */
  minCachePrefixTokens: number | null
}

export interface Driver {
  readonly id: string
  readonly caps: DriverCaps
  send(req: DriverRequest): Promise<DriverResponse>
}

/** 드라이버가 프로바이더 장애를 알릴 때 쓰는 오류. 엔진이 폴백 판단에 쓴다. */
export class DriverError extends Error {
  constructor(
    message: string,
    readonly kind:
      | 'network'
      | 'rate-limit'
      | 'refusal'
      | 'invalid-request'
      | 'server'
      | 'unknown' = 'unknown',
    readonly cause?: unknown,
  ) {
    super(message)
    this.name = 'DriverError'
  }
}
