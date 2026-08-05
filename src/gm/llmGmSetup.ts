// LLM GM 부트스트랩 — 중계 경유로 프롬프트 엔진을 브라우저에서 구동한다.
//
// 키는 브라우저에 없다: Anthropic SDK는 자리표시 자격증명으로 만들고, 요청은
// VITE_GM_RELAY_URL(없으면 dev 서버의 /gm-relay 프록시 — vite.config.ts)이 받아
// 서버 쪽 자격증명을 주입해 Anthropic으로 전달한다. Lambda 중계(ray)가 서면
// VITE_GM_RELAY_URL만 교체하면 된다 (docs/GM-ENGINE-INTEGRATION.md).
//
// 엔진 구성은 ray의 실호출 검증 구성을 따른다 (scripts/live-playthrough.test.ts,
// 속도 실측 PR #31 — 턴 effort low, 시작 생성 effort medium).
//
// 대화 세션은 세이브에 함께 실려 새로고침 이어하기 때 복원되고, 인게임 되감기(loadFrom)도
// 슬롯별 거울 스냅샷(스토어 gmSaves)으로 같은 시점의 대화로 되돌아간다 (RULES.md 9절,
// decisions/0013 후속 — GM이 "없던 일"을 기억하지 않는다)

import Anthropic from '@anthropic-ai/sdk'
import {
  createAnthropicDriver,
  createPromptEngine,
  kindRule,
  type AnthropicLike,
  type PromptEngine,
} from '@tongue-knight/prompt-engine'
import { d20Skills, d20StableSections } from '@tongue-knight/prompt-engine/presets/d20'
import worldText from '../../prompts/world.md?raw'
import scenarioSample from '../../prompts/scenario-sample.md?raw'
import { TONGUE_KNIGHT_RULESET as RULESET } from './ruleset'
import { createLlmGmClient } from './llmGmClient'
import type { GmClient, GMTurnRequest } from './types'
import type { GmProgress } from './gmClientFactory'

/** 기본 시나리오 — 파일 머리의 설명 주석은 프롬프트에 넣지 않는다 */
const SCENARIO = scenarioSample.replace(/^<!--[\s\S]*?-->\s*/, '').trim()

/** ray 속도 실측 구성(PR #31)의 모델 — VITE_GM_MODEL로 덮어쓸 수 있다 (비밀 아님) */
const MODEL = (import.meta.env.VITE_GM_MODEL as string | undefined) || 'claude-sonnet-5'

function createEngine(baseURL: string): PromptEngine {
  // OAuth 자격증명은 전용 system 접두가 필요하다 — 유형은 vite.config.ts define이 알려준다
  const authMode = import.meta.env.VITE_GM_AUTH_MODE === 'oauth' ? 'oauth' : 'api-key'
  const client = new Anthropic({
    baseURL,
    // 실제 자격증명은 중계가 주입한다 — SDK 생성 요건을 채우는 자리표시 값
    ...(authMode === 'oauth' ? { authToken: 'relay' } : { apiKey: 'relay' }),
    dangerouslyAllowBrowser: true,
  }) as unknown as AnthropicLike

  return createPromptEngine({
    driver: createAnthropicDriver({ client, model: MODEL, maxTokens: 8000, authMode }),
    stable: [...d20StableSections(RULESET), { id: 'world', title: '세계관', body: worldText }],
    skills: d20Skills(RULESET),
    routes: [
      kindRule('craft', ['world', 'epilogue'], { effort: 'medium', maxTokens: 8000 }),
      kindRule('turn', ['turn', 'negotiation', 'combat', 'boss'], { effort: 'low', maxTokens: 2000 }),
    ],
    policy: { maxRetries: 1, concurrency: 8 },
    onUnstable: 'throw',
  })
}

function makeClient(engine: PromptEngine, gameNo: number, onProgress?: GmProgress): GmClient {
  return createLlmGmClient({
    engine,
    ruleset: RULESET,
    scenario: SCENARIO,
    sessionId: `game-${gameNo}`,
    chunkSize: 1,
    onProgress,
  })
}

/** 콘솔 로그용 턴 용도 라벨 — RULES.md 10절 호출 시점 3종 + 턴 4종 (dice-result 없음, decisions/0013) */
const TURN_PURPOSE: Record<GMTurnRequest['turnType'], string> = {
  'free-action': '자유행동 판정',
  negotiation: '교섭 판정',
  'combat-persuasion': '전투 설득 판정',
  rejudge: '재판단',
}

/**
 * GM 호출 콘솔 로깅 — 호출 용도·경과 시간과 함께 **요청·응답 전문을 가공 없이** 남긴다
 * (khai 요청 2026-08-05: 게임 로그가 아니라 콘솔 로그로).
 *
 * GmClient 계약 경계의 전문이다 — 엔진이 내부에서 쪼개는 실제 모델 호출(시작 생성은
 * 수십 회)은 ray의 prompt-engine 계층이라 여기서 보이지 않는다. 굴림 결과는 GM 호출
 * 없이 판정 응답의 outcomes 번들에서 core가 고르므로 여기 찍히지 않는다 (decisions/0013)
 */
function withConsoleLogging(gm: GmClient): GmClient {
  let callSeq = 0
  const wrap = async <Req, Res>(purpose: string, request: Req, run: () => Promise<Res>): Promise<Res> => {
    const id = ++callSeq
    const t0 = performance.now()
    console.log(`[GM #${id}] ${purpose} — 요청`, request)
    try {
      const response = await run()
      console.log(`[GM #${id}] ${purpose} — 응답 (${Math.round(performance.now() - t0)}ms)`, response)
      return response
    } catch (error) {
      console.log(`[GM #${id}] ${purpose} — 실패 (${Math.round(performance.now() - t0)}ms)`, error)
      throw error
    }
  }
  return {
    generateWorld: (request) => wrap('generateWorld · 시작 생성', request, () => gm.generateWorld(request)),
    turn: (request) =>
      wrap(`turn · ${TURN_PURPOSE[request.turnType]} (turnId ${request.turnId})`, request, () => gm.turn(request)),
    epilogue: (request) => wrap('epilogue · 에필로그', request, () => gm.epilogue(request)),
    // 대화 스냅샷/복원은 로깅 없이 통과 — 저장 주기(액션마다)라 콘솔이 시끄러워진다
    ...(gm.snapshotConversation ? { snapshotConversation: gm.snapshotConversation.bind(gm) } : {}),
    ...(gm.restoreConversation ? { restoreConversation: gm.restoreConversation.bind(gm) } : {}),
  }
}

/**
 * 중계 경유 LLM GmClient.
 *
 * 게임 한 판 = LLM 대화 한 세션: generateWorld가 판의 시작이므로 그 시점에 sessionId를
 * 갈아 새 클라이언트를 만든다 — 이전 판의 대화 맥락이 새 판으로 새지 않는다
 * (GM-ENGINE-INTEGRATION 1-2절. 엔진·안정 구간은 공유되어 프롬프트 캐시는 유지된다)
 */
export function createRelayLlmGm(onProgress?: GmProgress): GmClient {
  const relayUrl = (import.meta.env.VITE_GM_RELAY_URL as string | undefined) || '/gm-relay'
  const baseURL = /^https?:/.test(relayUrl) ? relayUrl : new URL(relayUrl, window.location.origin).toString()
  const engine = createEngine(baseURL)

  let gameNo = 0
  let current = makeClient(engine, gameNo, onProgress)
  return withConsoleLogging({
    generateWorld(request) {
      current = makeClient(engine, ++gameNo, onProgress)
      return current.generateWorld(request)
    },
    turn: (request) => current.turn(request),
    epilogue: (request) => current.epilogue(request),
    // 대화 스냅샷/복원은 현재 판의 클라이언트로 위임 — 복원은 generateWorld 없이 턴부터
    // 시작하는 이어하기 경로라 초기 클라이언트(game-0)가 받는다 (decisions/0013 후속)
    snapshotConversation: () => current.snapshotConversation?.() ?? null,
    restoreConversation: (snapshot) => current.restoreConversation?.(snapshot),
  })
}
