// @tongue-knight/prompt-engine
//
// 프롬프트가 들어오면 호출자가 요구한 포맷에 맞는 답변을 낸다. 그게 전부다.
// 게임 규칙 판정·상태 전이·GM 프로토콜은 호출자 몫이며 이 패키지는 알지 못한다.

export { createPromptEngine } from './engine'
export type {
  EngineAskInput,
  EngineAskResult,
  EngineOptions,
  EnginePolicy,
  PromptEngine,
  PromptSession,
  ResponseCache,
  SessionOptions,
} from './engine'

export { Conversation } from './session/conversation'
export type { ResolvedPolicy } from './session/conversation'
export type { AskInput, AskResult, AskSource, ConversationSnapshot } from './session/types'

export type {
  Driver,
  DriverCaps,
  DriverMessage,
  DriverRequest,
  DriverResponse,
  DriverUsage,
  JsonSchema,
  MessageRole,
} from './provider/driver'
export { DriverError } from './provider/driver'

export { createAnthropicDriver, supportsAdaptiveThinking } from './provider/anthropic'
export type { AnthropicDriverOptions, AnthropicLike } from './provider/anthropic'
export {
  OAUTH_BETA_HEADER,
  OAUTH_SYSTEM_PREFIX,
  detectAuthMode,
  maskCredential,
  resolveAnthropicAuth,
} from './provider/anthropic-auth'
export type {
  AnthropicAuthMode,
  AnthropicClientOptions,
  ResolvedAnthropicAuth,
} from './provider/anthropic-auth'
export { createMockDriver, failingScript, sequenceScript } from './provider/mock'
export type { MockDriver, MockDriverOptions, MockScript } from './provider/mock'
export { createGoogleDriver, createOpenAIDriver } from './provider/stubs'
export type { GoogleLike, OpenAILike } from './provider/stubs'

export { kindRule, resolveRoute } from './provider/route'
export type { RouteDecision, RouteInput, RouteRule } from './provider/route'

export { findStabilityIssues, renderSections, stableFingerprint } from './prompt/layers'
export type { PromptSection, StabilityIssue, StableLayers, VolatileLayers } from './prompt/layers'
export { parseJsonResponse } from './prompt/parse'
export type { ParseOutcome } from './prompt/parse'
export { checkSchema } from './prompt/schema'
export {
  alwaysSkillSections,
  keywordSkill,
  selectSkills,
  skillIndexSection,
} from './prompt/skills'
export type { Skill, SkillMatchInput, SkillSelection } from './prompt/skills'

export { runValidators, toRejudgeReason } from './validate/types'
export type { ValidationOutcome, Validator, ValidatorContext, Violation } from './validate/types'
