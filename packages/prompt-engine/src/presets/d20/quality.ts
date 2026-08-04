// 정확도 레벨 — 속도와 품질을 한 손잡이로 바꾼다.
//
// 지연을 만드는 값(effort·확장 사고·재요청·배치 크기)이 지금까지 라우팅·정책·buildWorld
// 인자에 흩어져 있었다. 흩어져 있으면 "빠르게" 한 번 하려고 세 군데를 손봐야 하고,
// 손보다 만 조합이 남는다. 레벨 하나로 묶는다.
//
//   fast      체감 우선. 판정이 거칠어지는 것을 감수한다
//   balanced  기본값. 실측으로 고른 값
//   accurate  품질 우선. 느려지는 것을 감수한다
//
// **모델은 이 손잡이에 포함하지 않는다.** 모델 교체는 비용이 배로 뛰는 결정이라
// 부수효과로 일어나면 안 된다. 필요하면 `d20Routes({ craft, turn })`로 따로 지정한다.

import { kindRule, type RouteRule } from '../../provider/route'
import type { EnginePolicy } from '../../engine'

export type QualityLevel = 'fast' | 'balanced' | 'accurate'

export interface QualityAxis {
  /** 사고 강도: low | medium | high | xhigh | max */
  effort: string
  /** 확장 사고 사용 여부 */
  thinking: boolean
  maxTokens: number
}

export interface QualityProfile {
  level: QualityLevel
  /** 판정 턴 — 유저가 그대로 기다리는 자리 */
  turn: QualityAxis
  /** 월드빌드·에필로그 — 로딩 화면이 가려주는 자리 */
  craft: QualityAxis
  /** 검증 위반 시 재요청 횟수 (RULES.md 10절 "재판단 1회"가 기본) */
  maxRetries: number
  /**
   * 생성 배치 한 호출에 담는 항목 수.
   *
   * **속도 손잡이가 아니다.** 동시성이 허용하는 한 호출들은 병렬로 나가므로, 묶으면
   * 벽시계는 그만큼 길어진다(청크 1→3 실측: 더 느림). 줄어드는 것은 호출 수와
   * 캐시 프리픽스 비용이다. 그리고 묶을수록 항목당 주의가 줄어 품질이 깎인다.
   * 그래서 세 레벨 모두 1이다 — 비용을 아껴야 할 때만 올린다.
   */
  chunkSize: number
  /** 동시 호출 상한 */
  concurrency: number
  /**
   * 호출 하나의 제한 시간. 넘기면 중단하고 재요청·폴백으로 넘긴다.
   * 매달린 호출 하나가 시작 생성을 16분 붙잡은 적이 있다(실측).
   */
  requestTimeoutMs: number
  /**
   * 느린 호출 복제 기준 — 배치의 꼬리를 자른다. `false`면 끈다.
   * 토큰을 조금 더 쓰는 대신 시작 생성의 최악값이 줄어든다.
   */
  hedge: { factor: number; minMs: number; max: number } | false
  /**
   * 시나리오 해석을 무대·보스로 쪼개 던질 것인가.
   *
   * 쪼개면 각 응답이 짧아져 생성이 훨씬 일찍 출발한다(지연은 출력 토큰 수가 정한다).
   * 대신 층 테마와 보스가 서로를 보지 못한 채 만들어진다 — 광산장의 믿음이 층 분위기와
   * 겉도는 식의 어긋남이 생길 수 있다. 그 응집이 필요하면 한 응답으로 받는다.
   */
  splitInterpretation: boolean
}

/**
 * 레벨별 값. 근거는 `scripts/live-timeline.test.ts`·`live-worldbench.test.ts` 실측이다.
 *
 * 판정 턴은 세 레벨 모두 확장 사고를 기본으로 끈다 — 켜서 느려지는 것은 확인됐지만
 * 규칙을 더 잘 지키는 것은 확인되지 않았다(실측 29초 → 10초, 재요청·실패도 함께 감소).
 * accurate만 예외로 켜서 "느려도 좋으니 더 낫게"를 선택할 수 있게 둔다.
 */
const PROFILES: Record<QualityLevel, Omit<QualityProfile, 'level'>> = {
  fast: {
    turn: { effort: 'low', thinking: false, maxTokens: 2000 },
    craft: { effort: 'low', thinking: false, maxTokens: 8000 },
    maxRetries: 1,
    // 속도 우선 레벨이라고 청크를 키우면 오히려 느려진다 (위 주석)
    chunkSize: 1,
    concurrency: 16,
    hedge: { factor: 1.8, minMs: 20_000, max: 3 },
    requestTimeoutMs: 45_000,
    splitInterpretation: true,
  },
  balanced: {
    turn: { effort: 'low', thinking: false, maxTokens: 2000 },
    craft: { effort: 'medium', thinking: false, maxTokens: 8000 },
    // 재요청은 **실패했을 때만** 드는 비용이다. 1회로는 4판 중 1판이 항목 하나를
    // 잃었다(실측) — 그 자리는 mock으로 메워지므로 게임은 돌지만 품질이 깎인다
    maxRetries: 2,
    chunkSize: 1,
    concurrency: 16,
    hedge: { factor: 2, minMs: 22_000, max: 2 },
    requestTimeoutMs: 60_000,
    splitInterpretation: true,
  },
  accurate: {
    turn: { effort: 'high', thinking: true, maxTokens: 4000 },
    craft: { effort: 'high', thinking: true, maxTokens: 12000 },
    maxRetries: 2,
    chunkSize: 1,
    concurrency: 8,
    // 복제는 같은 요청을 두 번 보내는 것이라 어느 쪽이 쓰일지 재현되지 않는다.
    // 품질 우선 레벨에서는 결정성을 택한다
    hedge: false,
    // 확장 사고를 켜므로 정상 응답도 길어진다 — 제한도 그만큼 넉넉히
    requestTimeoutMs: 120_000,
    // 층 테마와 보스를 한 응답에서 함께 정한다 — 느린 대신 서로를 보고 만들어진다
    splitInterpretation: false,
  },
}

export const DEFAULT_QUALITY: QualityLevel = 'balanced'

export function qualityProfile(level: QualityLevel = DEFAULT_QUALITY): QualityProfile {
  return { level, ...PROFILES[level] }
}

/** 레벨이 정하는 엔진 정책 (재요청·동시성) */
export function qualityPolicy(level: QualityLevel = DEFAULT_QUALITY): EnginePolicy {
  const p = qualityProfile(level)
  return {
    maxRetries: p.maxRetries,
    concurrency: p.concurrency,
    requestTimeoutMs: p.requestTimeoutMs,
    ...(p.hedge === false ? {} : { hedge: p.hedge }),
  }
}

/**
 * 레벨이 정하는 라우팅. 모델만 따로 받는다.
 *
 * ```ts
 * const q = qualityProfile('accurate')
 * createPromptEngine({
 *   driver,
 *   routes: qualityRoutes(q, { craft: 'claude-opus-5' }),
 *   policy: qualityPolicy('accurate'),
 * })
 * ```
 */
export function qualityRoutes(
  profile: QualityProfile,
  models: { craft?: string; turn?: string; epilogue?: string } = {},
): RouteRule[] {
  return [
    kindRule('d20-craft', ['world', 'scenario'], {
      model: models.craft,
      effort: profile.craft.effort,
      thinking: profile.craft.thinking,
      maxTokens: profile.craft.maxTokens,
    }),
    kindRule('d20-epilogue', ['epilogue'], {
      model: models.epilogue ?? models.craft,
      effort: profile.craft.effort,
      thinking: profile.craft.thinking,
      maxTokens: 2000,
    }),
    kindRule('d20-turn', ['turn', 'combat', 'trap', 'negotiation', 'boss'], {
      model: models.turn,
      effort: profile.turn.effort,
      thinking: profile.turn.thinking,
      maxTokens: profile.turn.maxTokens,
    }),
  ]
}
