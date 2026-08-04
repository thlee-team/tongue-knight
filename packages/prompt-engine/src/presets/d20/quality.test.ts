// 정확도 레벨 게이트 — 손잡이가 실제로 한 방향으로만 움직이는가.
//
// 레벨이 세 군데(라우팅·정책·buildWorld)로 흩어져 나가므로, 한 군데만 반영되고 나머지는
// 기본값에 머무는 실수가 조용히 지나간다. "accurate인데 재요청은 1회"처럼.
// 여기서 단조성(fast ≤ balanced ≤ accurate)과 우선순위(개별 지정 > 레벨)를 못 박는다.

import { describe, expect, it } from 'vitest'
import { DEFAULT_QUALITY, qualityPolicy, qualityProfile, qualityRoutes, type QualityLevel } from './quality'
import { resolveRoute } from '../../provider/route'
import { d20Routes } from './skills'

const LEVELS: QualityLevel[] = ['fast', 'balanced', 'accurate']
const EFFORT_ORDER = ['low', 'medium', 'high', 'xhigh', 'max']
const effortRank = (e: string) => EFFORT_ORDER.indexOf(e)

/** 라우팅이 이 kind에 실제로 적용하는 결정 — 엔진과 같은 경로로 뽑는다 */
function settingsFor(rules: ReturnType<typeof d20Routes>, kind: string) {
  return resolveRoute(rules, { kind, prompt: '' })
}

describe('정확도 레벨', () => {
  it('기본값은 balanced다', () => {
    expect(DEFAULT_QUALITY).toBe('balanced')
    expect(qualityProfile().level).toBe('balanced')
    expect(qualityProfile()).toEqual(qualityProfile('balanced'))
  })

  it('레벨이 오를수록 판정 턴에 더 많이 쓴다 — 느려지는 대신', () => {
    const [fast, balanced, accurate] = LEVELS.map(qualityProfile)
    expect(effortRank(fast.turn.effort)).toBeLessThanOrEqual(effortRank(balanced.turn.effort))
    expect(effortRank(balanced.turn.effort)).toBeLessThan(effortRank(accurate.turn.effort))
    expect(accurate.turn.maxTokens).toBeGreaterThan(balanced.turn.maxTokens)
  })

  it('레벨이 오를수록 생성에도 더 많이 쓴다', () => {
    const [fast, balanced, accurate] = LEVELS.map(qualityProfile)
    expect(effortRank(fast.craft.effort)).toBeLessThan(effortRank(accurate.craft.effort))
    expect(accurate.craft.maxTokens).toBeGreaterThan(balanced.craft.maxTokens)
    // 확장 사고는 accurate에서만 켠다 — 켜면 느려지는 것은 실측으로 확인됐다
    expect(accurate.craft.thinking).toBe(true)
    expect(fast.craft.thinking).toBe(false)
  })

  it('레벨이 오를수록 재요청을 더 하고 배치를 더 잘게 쪼갠다', () => {
    const [fast, balanced, accurate] = LEVELS.map(qualityProfile)
    expect(fast.maxRetries).toBeLessThan(balanced.maxRetries)
    expect(balanced.maxRetries).toBeLessThanOrEqual(accurate.maxRetries)
    // 청크는 속도 손잡이가 아니다 — 묶으면 벽시계가 길어지고 항목당 주의도 준다.
    // 어느 레벨에서도 키울 이유가 없다 (비용을 아낄 때만 호출자가 직접 올린다)
    for (const p of [fast, balanced, accurate]) expect(p.chunkSize).toBe(1)
  })

  it('정책에도 같은 값이 실린다 — 라우팅만 바뀌고 재요청이 기본값에 머무르지 않는다', () => {
    for (const level of LEVELS) {
      const p = qualityProfile(level)
      expect(qualityPolicy(level)).toEqual({
        maxRetries: p.maxRetries,
        concurrency: p.concurrency,
        requestTimeoutMs: p.requestTimeoutMs,
        ...(p.hedge === false ? {} : { hedge: p.hedge }),
      })
    }
  })

  it('모든 레벨이 요청 제한 시간을 건다 — 매달린 호출 하나가 시작 생성을 16분 붙잡은 적이 있다', () => {
    for (const level of LEVELS) {
      expect(qualityProfile(level).requestTimeoutMs).toBeGreaterThan(0)
      expect(qualityPolicy(level).requestTimeoutMs).toBe(qualityProfile(level).requestTimeoutMs)
    }
    // accurate는 확장 사고를 켜므로 정상 응답도 길다 — 제한이 더 넉넉해야 한다
    expect(qualityProfile('accurate').requestTimeoutMs).toBeGreaterThan(qualityProfile('fast').requestTimeoutMs)
  })

  it('accurate는 헤지를 쓰지 않는다 — 같은 요청을 두 번 보내면 어느 답이 쓰일지 재현되지 않는다', () => {
    expect(qualityProfile('accurate').hedge).toBe(false)
    expect(qualityPolicy('accurate').hedge).toBeUndefined()
    // 속도 레벨은 켜져 있어야 한다 — 배치 꼬리가 시작 생성의 최악값을 만든다
    expect(qualityProfile('fast').hedge).not.toBe(false)
    expect(qualityProfile('balanced').hedge).not.toBe(false)
  })

  it('d20Routes가 레벨을 반영한다', () => {
    for (const level of LEVELS) {
      const p = qualityProfile(level)
      const rules = d20Routes({ quality: level })
      expect(settingsFor(rules, 'turn')).toMatchObject({
        effort: p.turn.effort,
        thinking: p.turn.thinking,
        maxTokens: p.turn.maxTokens,
      })
      expect(settingsFor(rules, 'world')).toMatchObject({
        effort: p.craft.effort,
        thinking: p.craft.thinking,
      })
    }
  })

  it('개별 지정이 레벨을 덮는다 — 레벨은 바닥값일 뿐이다', () => {
    const rules = d20Routes({ quality: 'accurate', turnEffort: 'low', turnThinking: false, craftThinking: false })
    expect(settingsFor(rules, 'turn')).toMatchObject({ effort: 'low', thinking: false })
    expect(settingsFor(rules, 'world')).toMatchObject({ thinking: false })
    // 지정하지 않은 축은 그대로 accurate를 따른다
    expect(settingsFor(rules, 'world')).toMatchObject({ effort: qualityProfile('accurate').craft.effort })
  })

  it('qualityRoutes는 모델을 건드리지 않는다 — 비용이 배로 뛰는 결정은 부수효과로 일어나지 않는다', () => {
    const rules = qualityRoutes(qualityProfile('accurate'))
    for (const kind of ['turn', 'world', 'epilogue']) {
      expect(settingsFor(rules, kind).model).toBeUndefined()
    }
    const named = qualityRoutes(qualityProfile('accurate'), { craft: 'claude-opus-5', turn: 'claude-haiku-4-5' })
    expect(settingsFor(named, 'world').model).toBe('claude-opus-5')
    expect(settingsFor(named, 'turn').model).toBe('claude-haiku-4-5')
    // epilogue는 지정이 없으면 craft를 따라간다
    expect(settingsFor(named, 'epilogue').model).toBe('claude-opus-5')
  })
})
