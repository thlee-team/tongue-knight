// Anthropic 드라이버 — 요청을 SDK가 받는 모양으로 옮기는가.
//
// 실호출 검증은 scripts/live-*.test.ts가 한다. 여기서는 **SDK에 무엇을 넘기는지**를
// 가짜 클라이언트로 붙잡는다. 실호출로는 잡기 어렵거나(중단) 비싼(400) 지점들이다.

import { describe, expect, it } from 'vitest'
import { createAnthropicDriver, supportsAdaptiveThinking } from './anthropic'
import type { AnthropicLike } from './anthropic'

interface Captured {
  params: Record<string, unknown>
  options?: { signal?: AbortSignal }
}

function fakeClient(): { client: AnthropicLike; calls: Captured[] } {
  const calls: Captured[] = []
  const client: AnthropicLike = {
    messages: {
      async create(params, options) {
        calls.push({ params, options })
        return {
          content: [{ type: 'text', text: '{"ok":true}' }],
          stop_reason: 'end_turn',
          model: 'test',
          usage: { input_tokens: 1, output_tokens: 1 },
        }
      },
    },
  }
  return { client, calls }
}

const base = { system: '규칙', messages: [{ role: 'user' as const, content: '안녕' }] }

describe('중단 신호', () => {
  // signal을 params에 넣으면 요청이 취소되지 않고, 모르는 본문 필드를 거부하는 환경에서는
  // 400이 난다. SDK는 두 번째 인자(요청 옵션)로 받는다 (Codex 리뷰 PR #18).
  it('본문이 아니라 요청 옵션으로 넘어간다', async () => {
    const { client, calls } = fakeClient()
    const ac = new AbortController()
    await createAnthropicDriver({ client }).send({ ...base, signal: ac.signal })

    expect(calls[0].options?.signal).toBe(ac.signal)
    expect(calls[0].params.signal).toBeUndefined()
  })

  it('신호가 없으면 요청 옵션도 넘기지 않는다', async () => {
    const { client, calls } = fakeClient()
    await createAnthropicDriver({ client }).send(base)
    expect(calls[0].options).toBeUndefined()
  })
})

describe('system 역할 메시지', () => {
  // Messages API의 messages는 user·assistant만 받는다. 계약(AskInput.role)이 허용하는
  // system을 그대로 넣으면 드라이버 오류로 끝난다 (Codex 리뷰 PR #18).
  it('messages에 남지 않고 시스템 프롬프트 쪽으로 간다', async () => {
    const { client, calls } = fakeClient()
    await createAnthropicDriver({ client }).send({
      ...base,
      messages: [
        { role: 'system', content: '지금부터 심판 모드' },
        { role: 'user', content: '문을 민다' },
      ],
    })

    const messages = calls[0].params.messages as { role: string }[]
    expect(messages.map((m) => m.role)).toEqual(['user'])
    expect(JSON.stringify(calls[0].params.system)).toContain('심판 모드')
  })

  it('안정 구간 블록을 오염시키지 않는다 — 캐시 프리픽스가 유지되어야 한다', async () => {
    const { client, calls } = fakeClient()
    const driver = createAnthropicDriver({ client })

    await driver.send(base)
    const plain = (calls[0].params.system as { text: string }[])[0]

    await driver.send({ ...base, messages: [{ role: 'system', content: '추가 지시' }, ...base.messages] })
    const blocks = calls[1].params.system as { text: string; cache_control?: unknown }[]

    // 첫 블록(캐시 대상)의 바이트가 그대로여야 프리픽스 캐시가 살아 있다
    expect(blocks[0].text).toBe(plain.text)
    expect(blocks[0].cache_control).toBeDefined()
    // 운영자 지시는 캐시 밖 별도 블록으로 뒤에 붙는다
    expect(blocks[1].text).toBe('추가 지시')
    expect(blocks[1].cache_control).toBeUndefined()
  })
})

describe('모델 능력 분기', () => {
  it('adaptive를 지원하지 않는 모델에는 thinking·effort를 보내지 않는다', async () => {
    const { client, calls } = fakeClient()
    await createAnthropicDriver({ client, model: 'claude-haiku-4-5' }).send({ ...base, effort: 'low' })

    expect(supportsAdaptiveThinking('claude-haiku-4-5')).toBe(false)
    expect(calls[0].params.thinking).toBeUndefined()
    expect(calls[0].params.output_config).toBeUndefined()
  })

  it('지원 모델에는 adaptive thinking과 effort가 실린다', async () => {
    const { client, calls } = fakeClient()
    await createAnthropicDriver({ client, model: 'claude-opus-5' }).send({ ...base, effort: 'low' })

    expect(calls[0].params.thinking).toEqual({ type: 'adaptive' })
    expect(calls[0].params.output_config).toMatchObject({ effort: 'low' })
  })

  // 이 세대는 thinking을 **생략하면 기본값이 adaptive**다. 그래서 "안 보낸다"로는
  // 꺼지지 않고, 껐다고 믿는 자리가 조용히 켜진 채 돈다 — 시작 생성 지연·비용으로만
  // 드러난다. 끌 때는 disabled를 명시해야 한다
  it('thinking을 끄면 disabled를 명시한다 — 생략은 켜진 것과 같다', async () => {
    const { client, calls } = fakeClient()
    await createAnthropicDriver({ client, model: 'claude-sonnet-5' }).send({ ...base, thinking: false })

    expect(calls[0].params.thinking).toEqual({ type: 'disabled' })
  })

  // Fable·Mythos는 사고를 끌 수 없어 disabled가 400이다 — 생략해야 한다
  it('사고를 끌 수 없는 모델에는 disabled를 보내지 않는다', async () => {
    const { client, calls } = fakeClient()
    await createAnthropicDriver({ client, model: 'claude-fable-5' }).send({ ...base, thinking: false })

    expect(calls[0].params.thinking).toBeUndefined()
  })

  it('스키마를 주면 format이 실리고 name은 넣지 않는다 — name은 400이다', async () => {
    const { client, calls } = fakeClient()
    const schema = { type: 'object', properties: {} }
    await createAnthropicDriver({ client }).send({ ...base, schema, schemaName: '무시됨' })

    const oc = calls[0].params.output_config as { format?: Record<string, unknown> }
    expect(oc.format).toEqual({ type: 'json_schema', schema })
    expect(oc.format).not.toHaveProperty('name')
  })
})

describe('응답 해석', () => {
  it('refusal은 200이어도 거부로 돌려준다', async () => {
    const client: AnthropicLike = {
      messages: {
        async create() {
          return { content: [], stop_reason: 'refusal', model: 't' }
        },
      },
    }
    const r = await createAnthropicDriver({ client }).send(base)
    expect(r.stopReason).toBe('refusal')
    expect(r.text).toBe('')
  })
})
