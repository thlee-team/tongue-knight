// GM 클라이언트 선택 — mock ↔ LLM(중계 경유).
//
// 어느 쪽으로 갈지는 **`VITE_GM_MODE` 하나로 명시**한다 (mock | local | relay).
// 예전에는 `VITE_GM_USE_MOCK`과 `VITE_GM_RELAY_URL`의 조합으로 암묵 결정했는데, 둘 다
// 지정했을 때 무엇이 이기는지가 코드를 읽어야만 보였다.
//
//   mock   기본. LLM 없이 전체 플로우 (AGENTS.md — mock만으로 게임이 돌아야 한다)
//   local  dev 서버의 로컬 중계 /gm-relay. 자격증명은 dev 프로세스의 .env에만 있고
//          유형(oauth/api-key)은 vite.config.ts가 자동 판별한다. 접근 코드 불필요
//   relay  VITE_GM_RELAY_URL의 원격 중계(API Gateway → Lambda). 접근 코드 필요
//
// 어느 경로든 브라우저 번들에 키가 들어갈 길은 없다.

import {
  DEV_MOCK_GM_DELAY_MS,
  DEV_MOCK_GM_EPILOGUE_DELAY_MS,
  DEV_MOCK_GM_WORLDBUILD_DELAY_MS,
  IS_DEV,
} from '@/lib/dev'
import type { GmClient } from './types'
import { createMockGm } from './mockGm'
import { createFixtureGm } from './fixtureGm'
import { MOCK_CONTENT } from './fixtures/mockContent'
import { hasAccessCode } from './relayAuth'

export type GmProgress = (stage: string, detail: string) => void

export type GmMode = 'mock' | 'llm'

/** 선언한 모드가 성립하지 못한 이유 — 화면이 "왜 체험 모드인지"를 말할 수 있어야 한다 */
export type GmBlockReason =
  | 'none'
  /** relay 선언인데 접근 코드가 없다 — 링크 없이 들어온 방문. 코드 입력으로 풀린다 */
  | 'missing-access-code'
  /** relay 선언인데 VITE_GM_RELAY_URL이 비었다 — 빌드 설정 실수 */
  | 'missing-relay-url'
  /** local 선언인데 dev 서버가 중계를 못 세웠다 — .env에 자격증명이 없다 */
  | 'missing-local-relay'
  /** mock을 선언했거나 테스트 환경 */
  | 'by-config'

export interface GmSetup {
  mode: GmMode
  reason: GmBlockReason
}

export interface GmEnv {
  /** VITE_GM_MODE */
  mode?: string
  relayUrl?: string
  /** dev 서버가 실제로 /gm-relay를 세웠는가 (vite.config.ts define) */
  localRelay: boolean
  accessCode?: boolean
  test: boolean
}

/**
 * 선택 규칙 (순수 함수 — 게이트 테스트 대상).
 *
 * `relay`는 접근 코드까지 있어야 LLM이다. 코드 없이 켜면 세션 발급이 막혀 매 호출
 * 401→폴백으로 강등되는데, 그건 화면상 mock과 구별되지 않으면서 왕복만 낭비한다.
 * 코드가 없는 것은 오류가 아니라 정상 상태다 — 링크 없이 들어온 방문이다.
 *
 * `local`은 loopback 전용 프록시라 그 자체가 접근 통제이므로 코드를 요구하지 않는다.
 * 단 dev 서버에 자격증명이 없으면 중계가 서지 않으므로(vite.config.ts) mock으로 내린다 —
 * 켜두면 매 턴 404→폴백으로 조용히 강등된다 (셀프리뷰 P2).
 *
 * 모르는 값은 mock이다. 오타로 실 LLM이 켜지는 방향의 사고는 만들지 않는다.
 * 테스트 환경은 .env와 무관하게 mock 고정 (오프라인 전체 플로우 보장 — AGENTS.md)
 */
export function resolveGmSetup(env: GmEnv): GmSetup {
  if (env.test) return { mode: 'mock', reason: 'by-config' }

  switch (env.mode) {
    case 'relay':
      if (!env.relayUrl) return { mode: 'mock', reason: 'missing-relay-url' }
      if (!env.accessCode) return { mode: 'mock', reason: 'missing-access-code' }
      return { mode: 'llm', reason: 'none' }
    case 'local':
      return env.localRelay ? { mode: 'llm', reason: 'none' } : { mode: 'mock', reason: 'missing-local-relay' }
    default:
      return { mode: 'mock', reason: 'by-config' }
  }
}

/** 현재 .env·접근 코드 상태로 본 설정 — 화면(체험 모드 배지·코드 입력)이 읽는다 */
export function currentGmSetup(): GmSetup {
  return resolveGmSetup({
    mode: import.meta.env.VITE_GM_MODE as string | undefined,
    relayUrl: import.meta.env.VITE_GM_RELAY_URL as string | undefined,
    // dev 서버가 프록시를 세웠을 때만 채워진다 (vite.config.ts define, serve 한정)
    localRelay: IS_DEV && Boolean(import.meta.env.VITE_GM_LOCAL_RELAY),
    accessCode: hasAccessCode(),
    test: import.meta.env.MODE === 'test',
  })
}

export function createGmClient(onProgress?: GmProgress): GmClient {
  const { mode } = currentGmSetup()
  if (mode === 'llm') {
    return lazyGm(() => import('./llmGmSetup').then((m) => m.createRelayLlmGm(onProgress)))
  }
  // mock 모드는 실호출 캡처 콘텐츠 팩이 있으면 픽스처 재생으로 승격 — 판정 규칙은
  // mock 그대로, 문구만 실제 LLM 캡처를 재생한다 (팩이 없으면 하드코딩 mock).
  // 테스트는 항상 하드코딩 mock — 재캡처 때마다 문구 기대가 흔들리면 안 된다
  const isTest = import.meta.env.MODE === 'test'
  const mockGm = !isTest && MOCK_CONTENT ? createFixtureGm(MOCK_CONTENT) : createMockGm()
  // DEV 브라우저 런타임만 인위 지연 — mock 즉답으로는 비동기 대기 UI(로딩·판정 대기
  // 카드·에필로그 대기)가 안 보인다. 테스트는 지연 없이 그대로 (759개 즉답 전제)
  return IS_DEV && !isTest ? withDevLatency(mockGm, DEV_MOCK_GM_DELAY_MS) : mockGm
}

/**
 * LLM 개입 3지점(세계 생성·턴 판정·에필로그)에 인위 지연을 끼운 데코레이터 —
 * 실 LLM의 대기 체감을 mock에서 재현한다 (ali 요청 2026-08-06). 지점마다 대기가
 * 흡수되는 사정이 달라 길이도 따로 잡는다 (전부 dev.ts 상수):
 * - 턴 판정: 인자 ms — 판정 대기 카드가 곧바로 뜨는 자리라 기본값으로 충분
 * - 세계 생성: 프롤로그 화면이 대기를 겸하므로 도입부를 읽는 동안 살아 있어야 한다
 * - 에필로그: 선발주(엔딩 확정 순간)라 잔여 연출 활주로가 시간을 흡수한다
 * 대화 스냅샷 계약은 동기 그대로 위임
 */
function withDevLatency(gm: GmClient, ms: number): GmClient {
  const delay = (delayMs: number) => new Promise<void>((resolve) => window.setTimeout(resolve, delayMs))
  return {
    ...gm,
    generateWorld: (request) => delay(DEV_MOCK_GM_WORLDBUILD_DELAY_MS).then(() => gm.generateWorld(request)),
    turn: (request) => delay(ms).then(() => gm.turn(request)),
    epilogue: (request) => delay(DEV_MOCK_GM_EPILOGUE_DELAY_MS).then(() => gm.epilogue(request)),
  }
}

/**
 * LLM 셋업(SDK·프롬프트 원문)은 첫 호출 시점에만 로드 — mock 경로 번들에 실리지 않는다.
 * 로드 실패는 각 호출의 reject로 흐르고, session.ts 폴백 계층(mock 안전망)이 받는다.
 * 실패한 로드는 캐시하지 않는다 — 일시 오류(청크 로드 순단)가 영구 강등이 되지 않게 (셀프리뷰 P2)
 */
function lazyGm(load: () => Promise<GmClient>): GmClient {
  let loading: Promise<GmClient> | null = null
  let inner: GmClient | null = null
  /** 로드 전에 들어온 복원 스냅샷 — 로드 완료 시 적용하고, 그때까지 스냅샷 요청에 되돌려준다 */
  let pendingRestore: unknown
  const get = () =>
    (loading ??= load()
      .then((gm) => {
        inner = gm
        if (pendingRestore !== undefined) gm.restoreConversation?.(pendingRestore)
        return gm
      })
      .catch((error: unknown) => {
        loading = null
        throw error
      }))
  return {
    generateWorld: (request) => get().then((gm) => gm.generateWorld(request)),
    turn: (request) => get().then((gm) => gm.turn(request)),
    epilogue: (request) => get().then((gm) => gm.epilogue(request)),
    // 스냅샷은 동기 계약인데 로드는 비동기다 — 로드 전에는 마지막 복원 값을 그대로
    // 되돌려준다 (복원 직후 첫 GM 호출 전에 저장이 돌아도 대화 스냅샷이 유실되지 않게)
    snapshotConversation: () => (inner ? (inner.snapshotConversation?.() ?? null) : (pendingRestore ?? null)),
    restoreConversation: (snapshot) => {
      pendingRestore = snapshot
      if (inner) inner.restoreConversation?.(snapshot)
      // 로드를 당겨 복원을 미리 적용해 둔다 — 실패해도 다음 호출이 재시도한다
      else void get().catch(() => {})
    },
  }
}
