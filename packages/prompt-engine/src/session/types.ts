import type { DriverMessage, DriverUsage, JsonSchema } from '../provider/driver'
import type { PromptSection } from '../prompt/layers'
import type { Validator, Violation } from '../validate/types'

/** ask() 한 번의 입력. 필수는 prompt 하나뿐이고 나머지는 전부 선택이다. */
export interface AskInput<T = unknown> {
  /** 이번 턴 지시·유저 입력 */
  prompt: string
  /** 늦게 온 응답 폐기용. 생략하면 세션이 순번으로 만든다. 응답에 그대로 에코된다. */
  turnId?: string
  /** 구조화 출력 스키마. 주면 응답을 JSON으로 파싱해 T로 돌려준다. */
  schema?: JsonSchema
  schemaName?: string
  /** 주입 검증기. 위반이 있으면 사유를 붙여 재요청한다. */
  validators?: readonly Validator<T>[]
  /** 이번 턴 한정 추가 맥락 — 변동 구간에 붙는다 */
  context?: string | readonly string[] | readonly PromptSection[]
  /**
   * 보조 맥락 — 구조화 데이터. JSON으로 직렬화해 주입하고 검증기에도 그대로 전달한다.
   * 게임 상태 요약처럼 매 턴 달라지는 값을 여기에 둔다.
   */
  aux?: Record<string, unknown>
  /** 이번 턴만 안정 구간 뒤에 덧대는 섹션. 캐시 프리픽스가 달라지므로 상시 사용은 피한다. */
  extraStable?: readonly PromptSection[]
  /** 이번 입력의 역할. 운영자 지시는 'system'. 기본 'user' */
  role?: 'user' | 'system'
  /** 대화 이력에 남길지. 기본 true — 일회성 질의는 false로 맥락을 오염시키지 않는다. */
  remember?: boolean
  /** 최종 실패 시 돌려줄 값. 주면 ok:false여도 value가 채워진다. */
  fallback?: T
  /** 이번 턴 재요청 상한. 기본은 엔진 정책값 */
  maxRetries?: number
  maxTokens?: number
  model?: string
  effort?: string
  /** 확장 사고 사용 여부. 미지정이면 드라이버 기본값 */
  thinking?: boolean
  cache?: boolean
  signal?: AbortSignal
  /** 검증 전 후처리 — 파싱 결과를 T로 변환한다 */
  transform?: (value: unknown) => T
}

export type AskSource = 'llm' | 'llm-retried' | 'fallback' | 'error'

export interface AskResult<T> {
  ok: boolean
  value: T
  source: AskSource
  sessionId: string
  turnId: string
  /** 최종 응답에 남은 위반. ok:true면 빈 배열 */
  violations: Violation[]
  /**
   * 재요청을 유발했으나 결국 해결된 위반. 성공 응답에서도 남는다 —
   * 통과한 뒤에는 사유가 사라져, 어떤 규정이 실전에서 새는지 관측할 길이 없어진다.
   */
  retried?: Violation[]
  /** 드라이버 호출 횟수 (1 = 재요청 없음) */
  attempts: number
  usage: DriverUsage
  elapsedMs: number
  /** 마지막 드라이버 본문 — 디버깅·골든 로그용 */
  raw?: string
  /** 드라이버가 던진 오류 (source: 'fallback' | 'error'일 때) */
  error?: Error
}

/** 세션 직렬화 — 세이브/로드 시 대화 맥락을 게임 상태와 함께 되돌리기 위한 것 */
export interface ConversationSnapshot {
  sessionId: string
  turns: DriverMessage[]
  turnSeq: number
  meta: Record<string, unknown>
  /** 안정 구간 지문 — 복원 시 룰·세계관이 바뀌었는지 확인용 */
  stableFingerprint: string
}
