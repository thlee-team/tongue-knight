// GM(LLM) 인터페이스 정의 — core ↔ AI 프롬프트 경계 (담당: khai ↔ ray)
//
// 호출 시점 3종 (PROJECT.md 시작 시 생성 / RULES.md 3·6·9·10절 / decisions/0003):
//   1. 시작 생성 — 페르소나·인카운터 디테일·묘사 서술·단서 텍스트·폴백 (게임 시작 시 1회)
//   2. GM 턴 — 자유행동·교섭·전투 중 설득·재판단 (런타임 반복. 굴림 결과는 GM에
//      통보하지 않는다 — 판정 응답의 outcomes 양 갈래에서 core가 고른다, decisions/0013)
//   3. 에필로그 — 플레이 이력 반영 엔딩 문구 (엔딩 시 1회)
//
// GMResponse는 PROJECT.md 초안을 따른다. 이 파일의 인터페이스 변경은 사전 승인 대상
// (AGENTS.md). 미확정 항목은 [열린 결정]으로 표시.

import type { BossCrack, EncounterKind, EndingInfo, FollowUpContent, Item, Persona, Stats, Verdict } from '@/core/types'
import type { StateChanges } from '@/core/stateChanges'
import type { GMEffect } from '@/core/gmEffects'
import type { WorldMapBrief } from './mapBrief'

// ── GMResponse (PROJECT.md 초안) ────────────────────────────────────────────

/**
 * 갈래 결과 — 서술과 정산이 한 몸이다 (khai 결정 2026-08-05, decisions/0013).
 * GM의 판단은 원자적: "승인한다, 성공하면 이 일이(서술+정산), 실패하면 저 일이 일어난다"
 */
export interface GMOutcome {
  /** 이 갈래가 확정됐을 때의 결과 서술 — 굴림 눈금과 무관해야 한다 (사전 확정) */
  narration: string
  /** 이 갈래가 확정됐을 때 적용될 정산 (RULES.md 10절 — core가 적용 시점 상태로 재검증) */
  effects?: GMEffect[]
}

/** 승인 시점에 사전 확정되는 성공/실패 양 갈래 — 주사위는 갈래를 고를 뿐이다 (RULES.md 10절) */
export interface GMOutcomes {
  success: GMOutcome
  failure: GMOutcome
}

export interface GMResponse {
  /** GM 설득 판정 2종 — tell_me_more 없음 (RULES.md 3절) */
  verdict: Verdict
  /** GM 서술 — 평상시 2~3문장, 최대 5문장 (LORE.md 7절) */
  narration: string
  /**
   * approve 시 GM은 diceRoll을 반드시 요구한다 (RULES.md 3절).
   * stat은 판정별 지정 스탯(2절), DC 유효범위 1~30 — 검증은 core가 한다.
   * [열린 결정] 초안의 stat: string을 keyof Stats로 좁힘 — ray 확인 필요
   */
  diceRoll?: { required: boolean; stat: keyof Stats; dc: number }
  /**
   * approve + diceRoll 응답의 양 갈래 결과 번들 (decisions/0013) — 굴림 후 GM 재호출
   * 없이 core가 갈래를 골라 서술 출력·effects 적용한다. 누락 시 session이 폴백 번들로
   * 보정한다 (정산 없는 중립 서술)
   */
  outcomes?: GMOutcomes
  /**
   * GM 행위 목록 (RULES.md 10절, decisions/0010) — 스키마가 곧 권한.
   * 정산은 갈래가 확정된 뒤에만 적용된다: 판정 응답에서는 outcomes의 갈래별 effects가
   * 정산 통로이고, 이 최상위 effects는 **rejudge 응답**(갈래 확정 후 반려 교정)에서만
   * 읽힌다. core가 상태 기준으로 검증한다 (위반 시 재판단). 흐름 제어형
   * (spawn-encounter/teleport/ending)은 응답당 최대 1개.
   */
  effects?: GMEffect[]
  /**
   * @deprecated effects로 전환 중인 구 채널 (decisions/0010 전환 절차) — core가
   * effects로 변환해 같은 경로로 적용한다. effects가 함께 오면 effects가 우선.
   * ray의 프롬프트 스키마 전환 완료 후 제거 예정 (제거 요청은 ray → khai)
   */
  stateChanges?: StateChanges
}

// ── 1. 시작 생성 ─────────────────────────────────────────────────────────────

/** 절차 생성 결과의 서사 없는 뼈대 — 세계관·톤·페르소나 규칙은 프롬프트(ray 몫)에 고정 */
export interface GenerateWorldRequest {
  monsters: { id: string; stats: Stats; floor: number }[]
  /** nodeId: 보스 노드 — 보스 intro·준비 폴백 생성 대상 (encounterDetails 키) */
  boss: { monsterId: string; stats: Stats; cracks: BossCrack[]; nodeId: string }
  clues: { id: string; crackId: string; floor: number }[]
  encounters: { nodeId: string; floor: number; kind: EncounterKind }[]
  /** 묘사 노드 — chain은 후속 스텝 타입 순서 (서술 개수 산정용) */
  descriptions: { nodeId: string; floor: number; chain: FollowUpContent['type'][] }[]
  /**
   * 던전 지도 (khai 결정 2026-08-06, decisions/0024) — 노드 연결과 배치.
   * 판 내내 불변이라 턴 세션의 **안정 구간**에 얹힌다 (llmGmClient). 생성 자체에는
   * 쓰이지 않는다 — 이 요청을 판의 시작점으로 삼아 지도를 붙드는 통로다
   */
  map: WorldMapBrief
}

export interface EncounterDetail {
  /** 인카운터 돌입 서술 */
  intro: string
  /** LLM 실패·한도 소진 시 폴백 응답 — verdict는 주사위 결과로 결정 (RULES.md 10절) */
  fallback: GMResponse
}

/** 새 게임 프롤로그 — 로딩 후 스토리 화면에 표시 (ali PrologueContent와 동형) */
export interface WorldPrologue {
  title: string
  paragraphs: string[]
  /** UI 우측 "현재 목표" 한 줄과 동일 문구 (LORE.md) */
  objective: string
}

export interface GenerateWorldResponse {
  personas: Record<string, Persona>
  encounterDetails: Record<string, EncounterDetail>
  /** 묘사 노드별 스텝 서술 — chain 길이와 일치해야 한다 (core가 검증) */
  descriptionDetails: Record<string, string[]>
  /** 단서 획득 시 노트에 기록될 문구 */
  clueTexts: Record<string, string>
  /**
   * 특징 없는 노드의 씬 묘사 후보 (khai 결정 2026-08-06, decisions/0022) — **전 맵 공용 3줄**.
   *
   * 어느 노드가 어느 줄을 쓰는지는 저장하지 않는다. `nodeId`로 결정론적으로 고르므로
   * (core/ambient) 재방문·되감기·이어하기에서 저절로 같은 줄이 나온다.
   * 빈 배열이면 화면이 층별 고정 문구로 되돌아간다 (components/game/gameText).
   */
  ambientTexts: string[]
  /** 이번 판 프롤로그 (khai 승인 2026-08-04, ali-0803d) — 당분간 mock은 하드코딩 반환 */
  prologue: WorldPrologue
}

// ── 2. GM 턴 ────────────────────────────────────────────────────────────────

export type GMTurnType =
  | 'free-action' // 자유행동 (모든 "내 턴" 공통 — 인카운터·묘사·탐사, RULES.md 3절)
  | 'combat-persuasion' // 전투 중 설득 — 보스 포함 (페르소나에 따라 — RULES.md 4절)
  | 'rejudge' // effects 위반 재판단 요청 (RULES.md 10절 — 갈래 확정 후 정산 교정)

/**
 * 컨텍스트(인카운터·소환·노드) 내 대화 한 줄 (khai-0804a) — GM의 역제안·조건 제시를
 * 다음 시도가 정확히 기억하게 한다. history(최근 로그)와 달리 이 컨텍스트의 대화만 담는다
 */
export interface DialogueEntry {
  role: 'player' | 'gm'
  text: string
  /** GM 줄의 판정 — 역제안·거절(reject)과 승인(approve)을 구분한다 */
  verdict?: Verdict
}

interface GMTurnRequestBase {
  /** 늦게 온 응답 폐기용 — 응답에 에코된다 (비동기 턴 검증, AGENTS.md 리뷰 규칙) */
  turnId: string
  player: { stats: Stats; hp: number; inventory: (Item | null)[] }
  /**
   * 'start'·'end'·'none'은 탐사 중 자유행동 — 몬스터 없는 장면 (RULES.md 3절 가능 시점).
   * spawned: GM spawn-encounter로 소환된 장면 — 노드에 준비된 인트로·폴백과 무관한
   * 독립 인카운터 (khai 결정 2026-08-05)
   */
  node: { id: string; floor: number; kind: EncounterKind | 'boss' | 'description' | 'start' | 'end' | 'none'; spawned?: boolean }
  /** 대상 몬스터 (전투·보스) */
  monster?: { id: string; stats: Stats; persona: Persona | null }
  /** 보스전 컨텍스트 — 활성 균열 + 수집한 노트 (RULES.md 9절: DC 보정 없이 GM 참고) */
  boss?: { cracks: BossCrack[]; notes: string[] }
  /**
   * GM이 effects(flags)로 새겨 둔 사실들 — 기록을 되돌려 보여줘야 "기억"이 된다
   * (쓰기만 있고 읽기가 없으면 flags는 죽은 채널이다). 비어 있으면 생략
   */
  flags?: Record<string, boolean>
  /** 플레이어 노트(단서·note effect) — 보스전(boss.notes)만이 아니라 모든 턴에서 참고. 비어 있으면 생략 */
  notes?: string[]
  /** 자유행동 잔여 (RULES.md 3절) */
  freeAction?: { usesLeft: number; retriesLeft: number | null }
  /**
   * effects 대상 후보 (RULES.md 10절, decisions/0010) — GM은 이 목록 안에서만 ID를
   * 고른다. core는 목록과 무관하게 상태 기준으로 재검증한다 (환각 방어 이중화)
   */
  candidates?: {
    /**
     * adjust-monster-hp·stun-monster 대상 후보 (생존 개체 전부 — 현재 조우 상대·보스 포함).
     * spawn-encounter는 이 목록을 쓰지 않는다 — 소환수는 GM이 페르소나를 창조해
     * 제시하는 신규 개체다 (khai 결정 2026-08-04)
     */
    monsters: string[]
    /** teleport·reveal-nodes 대상 노드 (전 층 전체) */
    nodes: string[]
  }
  /**
   * 플레이어가 밝힌 노드 (decisions/0024) — 지도는 안정 구간에 통째로 실리지만, GM이
   * 서술로 흘려도 되는 범위는 이 목록까지다. 여기 없는 노드의 내용은 지목하지 않는다
   */
  discoveredNodeIds: string[]
  /**
   * 해소된 인카운터 노드 — 끝난 일을 아직 남은 것처럼 서술하지 않게 한다 (khai 지시
   * 2026-08-06). 비어 있어도 싣는다 (없음과 모름을 GM이 구분해야 한다)
   */
  resolvedNodeIds: string[]
  /** 최근 대화·서술 이력 (연속성 — 장면 전체의 로그 줄) */
  history: string[]
  /** 이 컨텍스트의 대화 이력 (khai-0804a) — 역제안 후 재시도가 흐름을 잇는 근거. 비어 있으면 생략 */
  dialogue?: DialogueEntry[]
}

/** turnType을 판별자로 하는 유니온 — 턴별 필수 payload를 타입으로 강제한다 */
export type GMTurnRequest =
  | (GMTurnRequestBase & {
      turnType: 'free-action' | 'combat-persuasion'
      /** 자유행동·설득 유저 입력 */
      userInput: string
    })
  | (GMTurnRequestBase & {
      turnType: 'rejudge'
      /** 미승인 사유 + 직전 응답 (갈래 확정 후의 정산 교정 — 응답은 최상위 effects로) */
      rejudge: { reason: string; previous: GMResponse }
    })

export interface GMTurnResponse extends GMResponse {
  /** 요청 turnId 에코 — 도착 시점 턴 검증용 */
  turnId: string
}

// ── 3. 에필로그 ──────────────────────────────────────────────────────────────

export interface EpilogueRequest {
  /** 통합 엔딩 정보 — type은 삽화 구분, cause는 종료 사유 (RULES.md 9절, decisions/0011) */
  ending: EndingInfo
  /** RULES.md 10절 플레이 이력 */
  history: {
    persuasionSuccess: number
    persuasionFail: number
    approvedActions: string[]
    reachedFloor: number
    defeatedMonsterIds: string[]
    persuadedMonsterIds: string[]
  }
  /** 사망 맥락 (death일 때) — 어디서 무엇에게 */
  deathContext?: { floor: number; nodeId: string; cause: string }
}

export interface EpilogueResponse {
  /** 실패·한도 소진 시 고정 문구 폴백 (PROJECT.md 엔딩 시점 생성) */
  epilogue: string
}

// ── 클라이언트 계약 ──────────────────────────────────────────────────────────

/** GM 통신 클라이언트 — 실구현은 AWS Lambda 중계, mock GM이 동일 계약 구현 */
export interface GmClient {
  generateWorld(request: GenerateWorldRequest): Promise<GenerateWorldResponse>
  turn(request: GMTurnRequest): Promise<GMTurnResponse>
  epilogue(request: EpilogueRequest): Promise<EpilogueResponse>
  /**
   * LLM 대화 맥락 스냅샷 — 직렬화 가능한 불투명 값 (세이브에 그대로 실린다).
   * 안 되돌리면 복원된 판에서 GM이 기억을 잃거나 "없던 일"을 기억한다 (RULES.md 9절).
   * mock GM처럼 대화 상태가 없는 구현은 생략 — 호출자는 없으면 건너뛴다
   */
  snapshotConversation?(): unknown
  /** 스냅샷 복원 — 대화가 아직 없으면(새로고침 직후) 세션 구성 전에 맥락을 심는다 */
  restoreConversation?(snapshot: unknown): void
}
