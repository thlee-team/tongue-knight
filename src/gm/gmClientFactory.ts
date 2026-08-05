// GM 클라이언트 선택 — mock ↔ LLM(중계 경유).
//
// LLM은 **중계가 있을 때만** 켤 수 있다: dev 서버 로컬 중계(vite.config.ts /gm-relay)
// 또는 VITE_GM_RELAY_URL(Lambda — ray 예정). 브라우저 번들에 키가 들어갈 경로는 없다.
// 켜는 방법: .env에 VITE_GM_USE_MOCK=false (+ dev 서버 프로세스에 ANTHROPIC_API_KEY).

import { DEV_MOCK_GM_DELAY_MS, DEV_MOCK_GM_EPILOGUE_DELAY_MS, IS_DEV } from '@/lib/dev'
import type { GmClient } from './types'
import { createMockGm } from './mockGm'
import { createFixtureGm } from './fixtureGm'
import { MOCK_CONTENT } from './fixtures/mockContent'

export type GmProgress = (stage: string, detail: string) => void

export type GmMode = 'mock' | 'llm'

/**
 * 선택 규칙 (순수 함수 — 게이트 테스트 대상).
 * 기본은 mock — LLM은 명시적 선언(useMock === 'false') + 중계 존재가 모두 필요하다.
 * localRelay는 "dev 서버가 실제로 중계를 세웠는가"다 — dev라도 .env에 자격증명이 없으면
 * 중계가 없어서(vite.config.ts) LLM을 켜면 매 턴 404→폴백으로 조용히 강등된다 (셀프리뷰 P2).
 * 테스트 환경은 .env 값과 무관하게 mock 고정 (오프라인 전체 플로우 보장 — AGENTS.md)
 */
export function resolveGmMode(env: { useMock?: string; relayUrl?: string; localRelay: boolean; test: boolean }): GmMode {
  if (env.test) return 'mock'
  if (env.useMock !== 'false') return 'mock'
  if (env.relayUrl || env.localRelay) return 'llm'
  return 'mock'
}

export function createGmClient(onProgress?: GmProgress): GmClient {
  const mode = resolveGmMode({
    useMock: import.meta.env.VITE_GM_USE_MOCK as string | undefined,
    relayUrl: import.meta.env.VITE_GM_RELAY_URL as string | undefined,
    // VITE_GM_AUTH_MODE는 dev 서버가 중계를 세울 때만 채워진다 (vite.config.ts define)
    localRelay: IS_DEV && Boolean(import.meta.env.VITE_GM_AUTH_MODE),
    test: import.meta.env.MODE === 'test',
  })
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
 * 실 LLM의 대기 체감을 mock에서 재현한다 (ali 요청 2026-08-06). 에필로그는 선발주
 * (엔딩 확정 순간 요청)라 잔여 연출 활주로에 흡수되므로 더 길게 잡아야 "쓰는 중"
 * 대기 상태가 화면에 잡힌다 (dev.ts 상수 참조). 대화 스냅샷 계약은 동기 그대로 위임
 */
function withDevLatency(gm: GmClient, ms: number): GmClient {
  const delay = (delayMs: number) => new Promise<void>((resolve) => window.setTimeout(resolve, delayMs))
  return {
    ...gm,
    generateWorld: (request) => delay(ms).then(() => gm.generateWorld(request)),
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
