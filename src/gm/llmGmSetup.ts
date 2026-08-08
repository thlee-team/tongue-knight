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
import {
  d20Skills,
  d20StableSections,
  qualityPolicy,
  qualityProfile,
  qualityRoutes,
  type QualityLevel,
} from '@tongue-knight/prompt-engine/presets/d20'
import worldText from '../../prompts/world.md?raw'
import scenarioSample from '../../prompts/scenario-sample.md?raw'
import { TONGUE_KNIGHT_RULESET as RULESET } from './ruleset'
import { createLlmGmClient } from './llmGmClient'
import { authorizeRelay, resetSessionGrant } from './relayAuth'
import type { GmClient, GMTurnRequest } from './types'
import type { GmProgress } from './gmClientFactory'

/** 기본 시나리오 — 파일 머리의 설명 주석은 프롬프트에 넣지 않는다 */
const SCENARIO = scenarioSample.replace(/^<!--[\s\S]*?-->\s*/, '').trim()

/**
 * 정확도 레벨 — **엔진과 월드빌드 양쪽에 같은 값을 건다.**
 *
 * 예전에는 buildWorld에만 걸려 chunkSize·해석 분할만 레벨을 따랐고, 엔진 정책
 * (재요청·동시성·제한 시간·헤지)은 하드코딩된 다른 값이었다. 그래서 프로필이
 * 실측으로 정해 둔 `maxRetries: 2`가 운영에 적용되지 않았다 — 그 주석이 적어 둔
 * "1회로는 4판 중 1판이 항목 하나를 잃었다"가 그대로 새고 있었다.
 */
const QUALITY: QualityLevel = 'balanced'

/**
 * 모델은 **두 축으로 나눈다** (khai 결정, 2026-08-08). 성격이 다르기 때문이다:
 *
 *   world  시작 생성 — 수십 호출이 한 번에 나가고, 그 결과가 판 전체의 재료가 된다.
 *          싼 모델로 바꾸면 비용은 크게 줄지만 페르소나·인카운터가 평평해진다
 *   turn   판정 — 짧고 잦다. 플레이어가 매번 기다리므로 지연이 그대로 체감된다
 *
 * 개발 중에 시작 생성만 싼 모델로 돌려보는 식으로 따로 잡을 수 있어야 한다.
 * 기본값은 둘 다 sonnet — ray 속도 실측 구성(PR #31, 턴 8.9초)이다.
 *
 * **중계의 ALLOWED_MODELS 안에 있어야 한다** — 밖이면 거부가 아니라 목록 첫 모델로
 * 조용히 대체된다 (lambda/gm-relay/index.mjs).
 */
const DEFAULT_MODEL = 'claude-sonnet-5'
const MODEL_WORLD = (import.meta.env.VITE_GM_MODEL_WORLD as string | undefined) || DEFAULT_MODEL
const MODEL_TURN = (import.meta.env.VITE_GM_MODEL_TURN as string | undefined) || DEFAULT_MODEL

function createEngine(baseURL: string, needsSession: boolean): PromptEngine {
  // OAuth 자격증명은 전용 system 접두가 필요하다. 누가 붙이는지가 중계 종류에 따라 다르다:
  //
  //   relay  람다가 붙인다. 자격증명을 가진 쪽이 판단하는 게 맞고, 클라이언트에 맡기면
  //          중계의 키 유형과 어긋날 수 있는데 그 사고는 프롬프트만 조용히 오염시킨다
  //   local  dev 프록시는 본문을 건드리지 않는 순수 프록시라 여기서 붙여야 한다.
  //          유형은 dev 서버가 로컬 .env를 보고 알려준다 (vite.config.ts define)
  const authMode = !needsSession && import.meta.env.VITE_GM_LOCAL_AUTH === 'oauth' ? 'oauth' : 'api-key'
  const client = new Anthropic({
    baseURL,
    // 실제 자격증명은 중계가 주입한다 — SDK 생성 요건을 채우는 자리표시 값
    apiKey: 'relay',
    dangerouslyAllowBrowser: true,
    // 세션 토큰은 판마다 바뀌므로 생성 시점에 고정할 수 없다 — 요청 직전에 주입한다.
    // dev 로컬 중계에는 /session이 없으므로(vite.config.ts는 순수 프록시) 건너뛴다.
    ...(needsSession ? { fetch: sessionInjectingFetch(baseURL) } : {}),
  }) as unknown as AnthropicLike

  return createPromptEngine({
    // 라우팅이 kind마다 모델을 고르므로 여기 값은 어디에도 걸리지 않은 kind의 기본값이다
    driver: createAnthropicDriver({ client, model: MODEL_TURN, maxTokens: 8000, authMode }),
    stable: [...d20StableSections(RULESET), { id: 'world', title: '세계관', body: worldText }],
    skills: d20Skills(RULESET),
    routes: [
      // **프로필보다 앞에 둔다** — resolveRoute는 첫 매칭을 쓴다.
      // 엔딩은 한 판의 서사를 회수하는 한 번뿐인 글이라 사고를 남긴다 (khai 결정).
      // 시작 생성의 사고를 끄는 것은 프로필이 이미 그렇게 정해 두었다 (craft.thinking)
      // 에필로그는 판정이 아니라 **글쓰기**다 — 시작 생성과 같은 모델을 쓴다
      kindRule('epilogue', ['epilogue'], { model: MODEL_WORLD, effort: 'medium', thinking: true, maxTokens: 8000 }),
      ...qualityRoutes(qualityProfile(QUALITY), { craft: MODEL_WORLD, turn: MODEL_TURN }),
    ],
    policy: qualityPolicy(QUALITY),
    onUnstable: 'throw',
  })
}

/**
 * 세션 토큰을 실어 보내는 fetch. 중계는 `x-gm-session`도 `x-api-key`도 받지만, SDK가
 * 자리표시 값을 이미 실어둔 `x-api-key`를 덮어쓰지 않고 전용 헤더를 쓴다 — 자리표시가
 * 그대로 남아 있어야 SDK 내부 계약이 깨지지 않는다.
 *
 * 토큰을 못 받으면(코드 없음·상한 소진) **헤더 없이 그대로 보낸다.** 중계가 401을 주고
 * session.ts 폴백이 받아 mock으로 게임을 이어간다 — 여기서 막으면 그 경로가 끊긴다.
 */
function sessionInjectingFetch(baseURL: string): typeof fetch {
  return async (input, init) => {
    const token = await authorizeRelay(baseURL)
    if (!token) return fetch(input, init)
    const headers = new Headers(init?.headers)
    headers.set('x-gm-session', token)
    return fetch(input, { ...init, headers })
  }
}

function makeClient(engine: PromptEngine, gameNo: number, onProgress?: GmProgress): GmClient {
  return createLlmGmClient({
    engine,
    ruleset: RULESET,
    scenario: SCENARIO,
    sessionId: `game-${gameNo}`,
    quality: QUALITY,
    chunkSize: 1,
    onProgress,
  })
}

/** 콘솔 로그용 턴 용도 라벨 — RULES.md 10절 호출 시점 3종 + 턴 3종 (decisions/0013·0015) */
const TURN_PURPOSE: Record<GMTurnRequest['turnType'], string> = {
  'free-action': '자유행동 판정',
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
  // 원격 중계(relay)일 때만 접근 코드·세션 토큰이 필요하다. dev 로컬 중계(local)는
  // loopback 전용이라 그 자체가 접근 통제고, /session 엔드포인트도 없다 (vite.config.ts)
  const needsSession = import.meta.env.VITE_GM_MODE === 'relay'
  const relayUrl = needsSession ? ((import.meta.env.VITE_GM_RELAY_URL as string | undefined) ?? '') : '/gm-relay'
  const baseURL = /^https?:/.test(relayUrl) ? relayUrl : new URL(relayUrl, window.location.origin).toString()
  const engine = createEngine(baseURL, needsSession)

  let gameNo = 0
  let current = makeClient(engine, gameNo, onProgress)
  return withConsoleLogging({
    generateWorld(request) {
      // 새 판 = 새 판당 예산. 중계의 sess# 카운터가 토큰 단위라 토큰을 갈지 않으면
      // 이전 판이 쓴 호출 수를 그대로 물려받는다
      if (needsSession) resetSessionGrant()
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
