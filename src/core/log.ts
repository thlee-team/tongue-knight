// 로그 포맷팅 모델 — 태그드 세그먼트(토큰 배열)
// 한 로그 항목 = 토큰 배열. 토큰은 평문 문자열 또는 태그가 붙은 강조 조각.
// - 생산은 store/core, 소비(렌더)는 UI — 렌더링 계약은 docs/UI-STORE-GUIDE.md 로그 절
// - GM narration 등 외부 텍스트는 반드시 평문 토큰으로 통짜 삽입한다 (마크업 파싱 금지 —
//   외부 텍스트에 구분 문자가 들어와도 오파싱될 수 없는 구조가 이 모델을 고른 이유)
// - ref는 엔티티 id — hover popup 등 확장 시 조회 키로 쓴다 (렌더에 필수 아님)

import { CHECK_STAT, type CheckKind } from './dice'
import type { Item, Monster, Stats, Verdict } from './types'

export type LogTag = 'monster' | 'item' | 'damage' | 'heal' | 'dice' | 'node' | 'clue'

/**
 * 능력치의 표시 이름 (RULES.md 1절) — 로그·아이템 표시가 같은 말을 쓰도록 core에 둔다.
 * UI가 따로 문자열을 들면 규칙 개명 때 한쪽만 남는다
 */
export const STAT_LABELS: Record<keyof Stats, string> = {
  vitality: '생명력',
  attack: '공격력',
  defense: '방어력',
  tongue: '말빨',
  luck: '운',
}

/** d20 판정 상세 — 연출(FX)이 소비하는 구조화 데이터 (core dice CheckResult 호환) */
export interface DiceTokenData {
  kind: string
  roll: number
  modifier: number
  total: number
  dc: number
  success: boolean
}

export interface TaggedToken {
  text: string
  tag: LogTag
  /** 엔티티 조회 키 (몬스터/아이템 id 등) — hover popup 확장용 */
  ref?: string
  /** 판정 상세 (dice 토큰) — 굴림 연출용. 렌더는 text만 써도 된다 (ali-0804c ①) */
  check?: DiceTokenData
  /** 피해·회복량 (damage/heal 토큰) — 연출용 수치 데이터 (ali-0804c ①) */
  amount?: number
  /** 피해를 받은 쪽 (damage 토큰) — 대상 없는 피해량은 해석이 갈린다 (Codex 리뷰 PR #22) */
  target?: 'player' | 'monster'
  /** 상승한 능력치 (statGain 토큰) — HP 회복과 연출·미터 반영을 구분하는 근거
      (같은 heal 태그지만 HP가 아니다 — ali 리포트 2026-08-07 실플레이 2R) */
  stat?: keyof Stats
}

export type LogToken = string | TaggedToken

/**
 * 토큰으로 표현되지 않는 연출 계기 — 엔트리에 동봉하는 구조화 사실 (ali-0804c ②).
 * 어떤 연출로 표현할지의 매핑은 UI 소유 — 여기는 사실만 기록한다.
 */
export type LogCue =
  | { type: 'verdict'; verdict: Verdict } // 이 줄이 GM 판정 서술이라는 사실 + 판정 값
  | { type: 'boss-intro' } // 이 줄이 보스 등장 서술이라는 사실
  | { type: 'item-gain' } // 이 줄의 item 토큰들이 인벤토리에 실제로 들어온 획득이라는 사실
  | { type: 'note-gain' } // 이 줄의 clue 토큰이 노트에 실제로 기록된 획득이라는 사실
  | { type: 'trap-found' } // 이 줄이 함정 발견이라는 사실 (지각 판정 폐지 후 유일한 돌입 신호 — 5절)
  | { type: 'teleport' } // 이 줄이 GM teleport의 위치 변경 서술이라는 사실 (같은 노드 재진입 포함)
  // ── 표시 계층 재설계 신설 4종 (DISPLAY-SPEC 5절 확정 2026-08-08) ──
  // 페이로드는 사실만 — 표시 문구(층 이름·몬스터 이름)는 UI가 상태에서 조회한다.
  // 발화는 지연 재생되므로 "지금 상태"가 그 줄의 사실과 어긋난다: 조회로 대신할 수 없는
  // 값만 싣는다
  | { type: 'arrival' } // 이 줄이 도착 장소 묘사라는 사실 (여러 줄이면 마지막 줄 — 씬 렌더 경계)
  | { type: 'floor'; floor: 1 | 2 | 3 } // 이 줄이 층 이동이라는 사실 + 도착 층
  | { type: 'encounter-start'; monsterId: string } // 이 줄이 전투 개시라는 사실 + 상대 (함정·보스 제외)
  | {
      type: 'defeat'
      monsterId: string
      /** 이번 처치로 실제 감소한 HP — UI는 알 수 없다 (스토어 HP는 이미 0).
          오버킬 막타의 원시 피해로 역보정하면 굴림 중 체력바가 피격 전 수치 너머로
          차오른다 (Codex 리뷰 P1 PR #55) */
      hpLoss: number
    }

/** 줄 수준 톤 — 토큰 태그와 독립적으로 줄 전체의 색/스타일을 정한다 */
export type LogEntryKind =
  | 'narration' // GM·묘사 서술
  | 'event' // 시스템 이벤트 (획득·이동·전투 개시 등)
  | 'check-success' // 판정 성공 결과
  | 'check-fail' // 판정 실패 결과
  | 'input' // 플레이어 자유행동 입력 에코

export type LogChannel = 'player' | 'dev'

export interface LogEntry {
  /** 세션 내 전역 단조증가 — 새 게임에도 리셋되지 않아 FX 소비 포인터로 안전 (ali-0804c ③) */
  id: number
  channel: LogChannel
  kind: LogEntryKind
  tokens: LogToken[]
  /** 연출 계기 (없으면 순수 텍스트 줄) */
  cue?: LogCue
}

/** 판정 토큰에 필요한 최소 형태 (core dice CheckResult 호환) */
interface CheckLike {
  kind?: string
  roll: number
  modifier: number
  total: number
  dc: number
  success?: boolean
}

/** 토큰 빌더 — 호출부 가독성용 */
export const L = {
  monster(monster: Monster): TaggedToken {
    return { text: monster.persona?.name ?? '몬스터', tag: 'monster', ref: monster.id }
  },
  item(item: Item): TaggedToken {
    // 스택은 수량 병기 (RULES.md 7절 재화·중첩 — "골드 ×10")
    const count = item.count ?? 1
    return { text: count > 1 ? `${item.name} ×${count}` : item.name, tag: 'item', ref: item.id }
  },
  itemName(name: string): TaggedToken {
    return { text: name, tag: 'item' }
  },
  /** target 필수 — 대상 없는 피해량은 누가 맞았는지 해석할 수 없다 */
  damage(amount: number, target: 'player' | 'monster'): TaggedToken {
    return { text: `피해 ${amount}`, tag: 'damage', amount, target }
  },
  /** 실제 회복량 (절대 HP 아님 — Codex 리뷰 PR #22) */
  heal(amount: number): TaggedToken {
    return { text: `회복 ${amount}`, tag: 'heal', amount }
  },
  /** 현재 HP 표시 — 연출 데이터 없음 (amount 미동봉) */
  hp(value: number): TaggedToken {
    return { text: `HP ${value}`, tag: 'heal' }
  },
  /**
   * 능력치 영구 상승 (RULES.md 7절 stat 아이템 — khai 2026-08-07).
   * 회복과 같은 'heal' 태그를 쓴다 — 플레이어에게 좋은 일이라는 표시 층위는 같다
   */
  statGain(stat: keyof Stats, amount: number): TaggedToken {
    return { text: `${STAT_LABELS[stat]} +${amount}`, tag: 'heal', amount, stat }
  },
  /**
   * DC 판정 굴림 (RULES.md 2절) — 공격 굴림(attackRoll)과 **같은 표기 문법**을 쓴다
   * (khai 2026-08-07): 굴림, 보너스, 그리고 그 굴림이 겨룬 상대. 공격이 피격자
   * 방어력을 적는 자리에 판정은 DC를 적는다.
   *
   * 보너스 앞에 **어느 능력치인지**를 박는 이유: 판정마다 쓰는 스탯이 다른데(2절 —
   * 교섭·해제는 말빨, 회피는 운) 로그 어디에도 그게 안 적혀서, 함정 회피가 운 판정인
   * 걸 줄만 보고는 알 수 없었다. kind를 모르면 스탯 없이 "보너스"로만 적는다.
   * 합계(total)는 적지 않는다 — 세 항이 다 있으면 유도되고, 성공/실패는 같은 줄의
   * 결과 문구와 판정 스탬프가 이미 말한다
   */
  dice(check: CheckLike): TaggedToken {
    const sign = check.modifier >= 0 ? '+' : ''
    const stat = CHECK_STAT[check.kind as CheckKind] as keyof Stats | undefined
    const bonus = stat ? `${STAT_LABELS[stat]} 보너스` : '보너스'
    return {
      text: `주사위 ${check.roll}, ${bonus} ${sign}${check.modifier}, DC ${check.dc}`,
      tag: 'dice',
      check: {
        kind: check.kind ?? 'unknown',
        roll: check.roll,
        modifier: check.modifier,
        total: check.total,
        dc: check.dc,
        success: check.success ?? check.total >= check.dc,
      },
    }
  },
  /** 판정 상세 없이 굴림 값만 강조할 때 (주도권 굴림 등 — 기준값 없는 비교 굴림) */
  roll(value: number): TaggedToken {
    return { text: String(value), tag: 'dice' }
  },
  /**
   * 전투 공격 굴림 — check.kind='attack', dc는 명중 최소치(피격자 방어력 + 1),
   * success는 명중. 공격치 == 방어력은 회피(피해 0)라 dc를 방어력 그대로 쓰면
   * total === dc에서 "total ≥ dc = 성공" 관례와 어긋난다 (Codex 리뷰 PR #22).
   * d20 데이터가 있는 굴림은 전부 check를 동봉한다.
   *
   * 표기는 **피해를 만든 세 항을 그대로 나열**한다 (khai 2026-08-07):
   * 이전 형태 `14+0=14`는 던전 내 성장이 없어 보너스가 늘 0이라 항등식이었고
   * (RULES.md 1절 — 성장의 유일한 예외는 능력치 상승 아이템), 정작 피해를 가른
   * 피격자 방어력은 어디에도 안 보였다. 방어력은 방어 태세(+5) 보정을 반영한
   * 실효값이라 "왜 이만큼 맞았나"가 이 줄에서 읽힌다. 피해량(z)은 같은 로그 줄의
   * damage 토큰이 잇는다 — 회피면 그 자리가 "회피됨"이 된다 (gameStore.logAttack)
   */
  attackRoll(data: { roll: number; modifier: number; total: number; defense: number; hit: boolean }): TaggedToken {
    const sign = data.modifier >= 0 ? '+' : ''
    return {
      text: `주사위 ${data.roll}, 공격력 보너스 ${sign}${data.modifier}, 방어력 ${data.defense}`,
      tag: 'dice',
      check: { kind: 'attack', roll: data.roll, modifier: data.modifier, total: data.total, dc: data.defense + 1, success: data.hit },
    }
  },
  floor(floor: number): TaggedToken {
    return { text: `${floor}층`, tag: 'node' }
  },
  clue(text: string, clueId?: string): TaggedToken {
    return { text, tag: 'clue', ref: clueId }
  },
}

/**
 * 받침 유무로 조사 선택 — 몬스터 이름 등 동적 텍스트 뒤에 붙는 조사용
 * (예: josa('뽈뽈이', '이', '가') === '가' → "뽈뽈이가").
 * 마지막 글자가 한글 음절이 아니면(라틴·숫자 등) 판정 불가 — 병기 "이(가)" 폴백
 */
export function josa(word: string, withBatchim: string, withoutBatchim: string): string {
  const code = word.charCodeAt(word.length - 1)
  if (Number.isNaN(code) || code < 0xac00 || code > 0xd7a3) return `${withBatchim}(${withoutBatchim})`
  return (code - 0xac00) % 28 > 0 ? withBatchim : withoutBatchim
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
