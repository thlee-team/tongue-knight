// 로컬 세이브 영속화 — localStorage 직렬화 계층 (RULES.md 9절의 세이브 슬롯과 별개로,
// "새로고침해도 판이 유지"되기 위한 브라우저 저장소 접점이다. khai 결정 2026-08-05).
//
// - 저장 단위는 판 하나: game(노드 진입 스냅샷 saves 포함) + narrative(GM 서사물 —
//   GameState 밖이라 함께 직렬화하지 않으면 복원 판의 인트로·단서 문구·프롤로그가 빈다)
// - 스키마 버전 불일치·손상 데이터는 **조용히 폐기**한다 (구버전 마이그레이션 없음 — 해커톤)
// - LLM 대화 세션 스냅샷은 포함하지 않는다 (session.snapshot/restore 미배선 — 복원된
//   판에서 GM이 대화 맥락을 잃는 것은 알려진 한계. STATE-khai 후속 트랙)
//
// 브라우저 API 의존이므로 src/core/가 아니라 스토어 계층에 둔다. 저장소는 테스트에서
// 주입할 수 있게 인자로 받는다 (기본값: 브라우저 localStorage, node 환경이면 null → noop).

import type { GameState } from '@/core/types'
import type { CombatSession } from '@/core/combat'
import type { TrapSession } from '@/core/trap'
import type { FreeActionState } from '@/core/freeAction'
import type { LogEntry } from '@/core/log'
import type { PendingRoll, WorldNarrative } from '@/gm/session'
import type { DialogueEntry } from '@/gm/types'

/**
 * 저장 구조(GameState·WorldNarrative·세션 상태)가 바뀌면 올린다 — 이전 버전 세이브는 폐기된다.
 * v2: PendingRoll에 outcomes 갈래 번들 추가 (decisions/0013 — 복원 후 굴림도 LLM 호출 0)
 * v3: 교섭 인카운터 폐지 (decisions/0015) — 교섭 노드가 박힌 구세이브는 로드 시
 *     처리 경로가 없어(소프트락 위험) 폐기한다
 * v4: 아이템 모델 일반화 (RULES.md 7절 재화·중첩) — heal 필드가 type/effect로 바뀌어
 *     구세이브의 아이템이 사용 불가(not-consumable)가 되므로 폐기한다
 * v5: 전투 AP + 몬스터 성격 수치 (decisions/0017) — CombatSession.ap·Persona.traits가
 *     필수가 되어 구세이브의 전투 세션·페르소나가 형태 불일치이므로 폐기한다
 * v6: 아이템 종류 'potion' → 'usable' 개명 (decisions/0025) — 구세이브 인벤의 회복
 *     아이템이 사용 불가(not-consumable)가 되므로 폐기한다
 */
export const SAVE_SCHEMA_VERSION = 6

const STORAGE_KEY = 'tongue-knight:save'

export type SaveStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

export interface PersistedRun {
  game: GameState
  narrative: WorldNarrative
  // 스토어 세션 상태 — GameState 밖 진행 상태도 "마지막 상태"의 일부다 (Codex 리뷰 P1
  // PR #34): 빼면 새로고침이 주도권을 다시 굴리고, 사용횟수가 이미 차감된 승인 굴림
  // (awaiting-dice)을 잃는다. null이면 복원 측이 재발동 규약으로 재구성한다
  combat: CombatSession | null
  trapSession: TrapSession | null
  freeAction: FreeActionState | null
  pendingRoll: PendingRoll | null
  // 모험 로그 — 로그 패널의 진행 텍스트이자 다음 GM 턴의 대화 맥락(recentPlayerText)이다
  // (Codex 리뷰 P1 PR #34 2차): 빼면 복원 판의 기록·GM 맥락이 빈다. 복원 측은 id 단조
  // 증가 규약(React key·FX 포인터)을 위해 nextLogId를 최대 id 다음으로 되돌려야 한다
  log: LogEntry[]
  /**
   * GM(LLM) 대화 맥락 스냅샷 — GmClient.snapshotConversation의 불투명 값 (decisions/0013
   * 후속): 빼면 복원된 판에서 GM이 이 판의 대화를 잊는다. mock GM은 대화 상태가 없어 null
   */
  gmConversation: unknown
  /** 현재 컨텍스트의 대화 이력 (khai-0804a) — 빼면 복원 직후 재시도가 역제안 흐름을 잊는다 */
  dialogue: { key: string; entries: DialogueEntry[] } | null
  /**
   * 슬롯별 대화 스냅샷 — core 세이브 슬롯(saves.gameStart/floorStart/lastNodeEntry)의
   * 거울 (RULES.md 9절): 되감기(loadFrom) 때 GM 기억도 같은 시점으로 되돌린다.
   * 빼면 되감은 판에서 GM이 "없던 일"(취소된 대화)을 기억한다
   */
  gmSaves: GmConversationSaves | null
  /**
   * 노트 확인 지점 (노트 버튼 레드닷) — 없으면(구세이브) 복원 측이 전량 확인으로 간주.
   * 선택 필드라 버전 범프 없음 — 손상돼도 판에 영향 없는 표시 전용 값
   */
  notesSeenCount?: number
}

/** core saves 슬롯 3종의 대화 거울 — 기록 시점은 스토어 subscriber가 노드 진입 감지로 맞춘다 */
export interface GmConversationSaves {
  gameStart: unknown
  /** 층 번호 키 (JSON 직렬화상 문자열) — 층 최초 진입 시점의 대화 */
  floorStart: Record<string, unknown>
  lastNodeEntry: unknown
}

function defaultStorage(): SaveStorage | null {
  return typeof localStorage === 'undefined' ? null : localStorage
}

/** 저장 — 실패(쿼터 초과·프라이빗 모드 등)는 조용히 무시하고 false 반환 */
export function persistSave(run: PersistedRun, storage: SaveStorage | null = defaultStorage()): boolean {
  if (!storage) return false
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify({ version: SAVE_SCHEMA_VERSION, ...run }))
    return true
  } catch {
    return false
  }
}

/**
 * 복원 — 버전 불일치·파싱 실패·형태 불량이면 항목을 지우고 null (조용한 폐기).
 * 검증은 복원 경로가 실제로 딛는 필드만 본다 (player·saves.lastNodeEntry·narrative 골격)
 */
export function loadPersistedSave(storage: SaveStorage | null = defaultStorage()): PersistedRun | null {
  if (!storage) return null
  const raw = storage.getItem(STORAGE_KEY)
  if (raw === null) return null
  try {
    const parsed: unknown = JSON.parse(raw)
    if (
      typeof parsed === 'object' &&
      parsed !== null &&
      (parsed as { version?: unknown }).version === SAVE_SCHEMA_VERSION
    ) {
      const {
        game,
        narrative,
        combat = null,
        trapSession = null,
        freeAction = null,
        pendingRoll = null,
        log,
        gmConversation = null,
        dialogue = null,
        gmSaves = null,
        notesSeenCount,
      } = parsed as PersistedRun
      if (game?.player && game.saves?.lastNodeEntry && narrative?.encounterDetails) {
        // pendingRoll은 복원 후 굴림이 즉시 딛는 필드 — 갈래 번들 골격이 없으면(부분 손상)
        // 대기 굴림만 폐기하고 판은 살린다. freeAction도 함께 내려 재발동 규약이 자유행동을
        // 재구성하게 한다 (awaiting-dice인데 굴림 정보가 없는 모순 상태 방지)
        const rollIntact =
          pendingRoll === null ||
          (typeof pendingRoll.outcomes?.success?.narration === 'string' &&
            typeof pendingRoll.outcomes.failure?.narration === 'string')
        // log는 복원 즉시 순회(reduce)하는 필드 — 배열이 아니면(부분 손상 등) 그대로
        // 넘겼다가 이어하기가 크래시로 끝난다 (Codex 리뷰 P2 PR #34). 필드 단위 손상은
        // 빈 배열로 폴백해 판 자체는 살린다 — 로그 없던 세이브와 같은 경로
        return {
          game,
          narrative,
          combat,
          trapSession,
          freeAction: rollIntact ? freeAction : null,
          pendingRoll: rollIntact ? pendingRoll : null,
          log: Array.isArray(log) ? log : [],
          gmConversation,
          // 대화 이력은 요청에 그대로 순회 동봉되는 필드 — 골격 불량이면 버린다 (판은 살림)
          dialogue: dialogue && typeof dialogue.key === 'string' && Array.isArray(dialogue.entries) ? dialogue : null,
          gmSaves: gmSaves && typeof gmSaves.floorStart === 'object' && gmSaves.floorStart !== null ? gmSaves : null,
          // 표시 전용 값 — 형태 불량이면 버린다 (복원 측이 전량 확인으로 폴백)
          ...(typeof notesSeenCount === 'number' && notesSeenCount >= 0 ? { notesSeenCount } : {}),
        }
      }
    }
  } catch {
    // 손상 데이터 — 아래 폐기 경로로
  }
  try {
    storage.removeItem(STORAGE_KEY)
  } catch {
    // 삭제조차 실패하면 그대로 둔다 — 다음 로드에서 다시 null이 될 뿐
  }
  return null
}

export function clearPersistedSave(storage: SaveStorage | null = defaultStorage()): void {
  try {
    storage?.removeItem(STORAGE_KEY)
  } catch {
    // noop — 삭제 실패는 치명적이지 않다
  }
}

/** 이어할 세이브 존재 여부 — 손상·구버전 항목은 이 호출에서 함께 폐기된다 */
export function hasPersistedSave(storage: SaveStorage | null = defaultStorage()): boolean {
  return loadPersistedSave(storage) !== null
}
