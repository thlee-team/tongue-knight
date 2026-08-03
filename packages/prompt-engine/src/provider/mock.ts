// mock 드라이버 — 테스트 더블이 아니라 1급 드라이버다.
// LLM 없이 전체 플로우가 돌아야 한다는 요건(PROJECT.md)을 이 드라이버가 담당한다.

import type { Driver, DriverRequest, DriverResponse } from './driver'
import { DriverError } from './driver'

export interface MockScript {
  /**
   * 요청을 받아 본문을 만든다. 문자열이면 그대로, 객체면 JSON.stringify.
   * 오류를 던지면 드라이버 장애로 취급된다.
   */
  respond(req: DriverRequest, callIndex: number): string | object | Promise<string | object>
}

export interface MockDriverOptions {
  script: MockScript
  /** 호출 지연(ms) — 비동기 순서 테스트용 */
  latencyMs?: number
  /** 호출마다 기록. 프롬프트 조립 검증에 쓴다. */
  record?: boolean
}

export interface MockDriver extends Driver {
  readonly calls: DriverRequest[]
  reset(): void
}

export function createMockDriver(options: MockDriverOptions): MockDriver {
  const calls: DriverRequest[] = []
  let callIndex = 0

  return {
    id: 'mock',
    caps: { structuredOutput: 'json-schema', promptCache: 'none', minCachePrefixTokens: null },
    calls,
    reset() {
      calls.length = 0
      callIndex = 0
    },
    async send(req: DriverRequest): Promise<DriverResponse> {
      if (options.record !== false) calls.push(req)
      const i = callIndex++
      if (options.latencyMs) await new Promise((r) => setTimeout(r, options.latencyMs))
      if (req.signal?.aborted) throw new DriverError('요청이 취소됨', 'network')
      const out = await options.script.respond(req, i)
      const text = typeof out === 'string' ? out : JSON.stringify(out)
      return {
        text,
        model: 'mock',
        usage: { inputTokens: req.system.length >> 2, outputTokens: text.length >> 2 },
      }
    },
  }
}

/** 순서대로 하나씩 돌려주는 스크립트. 마지막 항목은 소진 후 반복된다. */
export function sequenceScript(items: readonly (string | object)[]): MockScript {
  return {
    respond(_req, i) {
      if (items.length === 0) throw new DriverError('mock 스크립트가 비어 있음', 'invalid-request')
      return items[Math.min(i, items.length - 1)]
    },
  }
}

/** 항상 던지는 스크립트 — 폴백 경로 검증용 */
export function failingScript(kind: DriverError['kind'] = 'server'): MockScript {
  return {
    respond() {
      throw new DriverError(`mock 장애 (${kind})`, kind)
    },
  }
}
