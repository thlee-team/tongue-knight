// 로그 포맷팅 모델 — 태그드 세그먼트(토큰 배열)
// 한 로그 항목 = 토큰 배열. 토큰은 평문 문자열 또는 태그가 붙은 강조 조각.
// - 생산은 store/core, 소비(렌더)는 UI — 렌더링 계약은 docs/UI-STORE-GUIDE.md 로그 절
// - GM narration 등 외부 텍스트는 반드시 평문 토큰으로 통짜 삽입한다 (마크업 파싱 금지 —
//   외부 텍스트에 구분 문자가 들어와도 오파싱될 수 없는 구조가 이 모델을 고른 이유)
// - ref는 엔티티 id — hover popup 등 확장 시 조회 키로 쓴다 (렌더에 필수 아님)

import type { Item, Monster } from './types'

export type LogTag = 'monster' | 'item' | 'damage' | 'heal' | 'dice' | 'node' | 'clue'

export interface TaggedToken {
  text: string
  tag: LogTag
  /** 엔티티 조회 키 (몬스터/아이템 id 등) — hover popup 확장용 */
  ref?: string
}

export type LogToken = string | TaggedToken

/** 줄 수준 톤 — 토큰 태그와 독립적으로 줄 전체의 색/스타일을 정한다 */
export type LogEntryKind =
  | 'narration' // GM·묘사 서술
  | 'event' // 시스템 이벤트 (획득·이동·전투 개시 등)
  | 'check-success' // 판정 성공 결과
  | 'check-fail' // 판정 실패 결과
  | 'input' // 플레이어 자유행동 입력 에코

export type LogChannel = 'player' | 'dev'

export interface LogEntry {
  id: number
  channel: LogChannel
  kind: LogEntryKind
  tokens: LogToken[]
}

/** 판정 토큰에 필요한 최소 형태 (core dice CheckResult 호환) */
interface CheckLike {
  roll: number
  modifier: number
  total: number
  dc: number
}

/** 토큰 빌더 — 호출부 가독성용 */
export const L = {
  monster(monster: Monster): TaggedToken {
    return { text: monster.persona?.name ?? '몬스터', tag: 'monster', ref: monster.id }
  },
  item(item: Item): TaggedToken {
    return { text: item.name, tag: 'item', ref: item.id }
  },
  itemName(name: string): TaggedToken {
    return { text: name, tag: 'item' }
  },
  damage(amount: number): TaggedToken {
    return { text: `피해 ${amount}`, tag: 'damage' }
  },
  hp(value: number): TaggedToken {
    return { text: `HP ${value}`, tag: 'heal' }
  },
  dice(check: CheckLike): TaggedToken {
    const sign = check.modifier >= 0 ? '+' : ''
    return { text: `${check.roll}${sign}${check.modifier}=${check.total} vs DC${check.dc}`, tag: 'dice' }
  },
  /** 판정 상세 없이 굴림 값만 강조할 때 (선공 굴림 등) */
  roll(value: number): TaggedToken {
    return { text: String(value), tag: 'dice' }
  },
  floor(floor: number): TaggedToken {
    return { text: `${floor}층`, tag: 'node' }
  },
  clue(text: string, clueId?: string): TaggedToken {
    return { text, tag: 'clue', ref: clueId }
  },
}

/** 토큰을 평문으로 합친다 — GM history 전달·테스트 어설션·접근성 텍스트용 */
export function plainText(entry: LogEntry): string {
  return entry.tokens.map((t) => (typeof t === 'string' ? t : t.text)).join('')
}

/**
 * 최근 player 채널 로그를 평문으로 — GM 턴 history 전달용.
 * dev 채널은 제외한다 (내부 생성 정보가 GM 컨텍스트로 새면 안 된다)
 */
export function recentPlayerText(log: LogEntry[], count: number): string[] {
  return log
    .filter((entry) => entry.channel === 'player')
    .slice(-count)
    .map(plainText)
}
