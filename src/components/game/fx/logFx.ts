// 로그 스트림 → FX 이벤트 매핑 — 연출 매핑은 UI 소유 (ali-0804c 합의).
// 스토어는 사실(LogEntry)만 방출하고, 어떤 연출로 표현할지는 여기서 결정한다.
// 로그 텍스트 패턴 매칭 금지 — 구조화 데이터(cue·check·amount·target·토큰 태그)만
// 해석한다 (docs/UI-STORE-GUIDE.md 4절 FX 소비 규약).

import { STAT_LABELS, type LogEntry, type TaggedToken } from '@/core/log'
import { FLOOR_NAMES } from '../gameText'
import type { FxEvent } from './fxEvents'

/**
 * 판정 종류별 d20 롤 표기·변형 — d20 굴림에 주사위 연출을 붙인다 (ali 기획).
 * 유저가 직접 결정한 굴림(설득·해제)은 full, 자동 굴림(공격·회피)은 quick으로
 * 압축해 자동 전투 턴 페이스를 지킨다 (몬스터 턴 진행은 연출 종료에 맞춰 이어진다).
 * (지각은 주사위를 생략하는 예외였으나 판정 자체가 폐지됐다 — RULES.md 5절)
 */
const DICE_FX: Record<string, { label: string; variant: 'full' | 'quick' }> = {
  negotiation: { label: '말빨', variant: 'full' },
  trapDisarm: { label: '해제', variant: 'full' },
  attack: { label: '공격', variant: 'quick' },
  trapEvade: { label: '회피', variant: 'quick' },
  flee: { label: '도망', variant: 'full' }, // 유저 결정 굴림 — 정식 롤 (4절 개정)
}

export interface LogFxContext {
  /** boss-intro cue 라인에는 몬스터 토큰이 없다 — 이름은 게임 상태에서 공급받는다 */
  bossName: string
  /** 몬스터 표시 이름 조회 — cue는 id만 나른다 (표기는 UI 소유, DISPLAY-SPEC 5절) */
  monsterName?: (monsterId: string) => string | undefined
  /** 보스 여부 조회 — 처치 대역 스프라이트의 외형 근거 (이름과 같은 층위의 표시 조회) */
  isBoss?: (monsterId: string) => boolean
}

/** 로그 항목 하나가 유발하는 연출 — 토큰 순서가 곧 재생 순서다 */
export function fxEventsFromEntry(entry: LogEntry, ctx: LogFxContext): FxEvent[] {
  if (entry.channel !== 'player') return [] // dev 채널은 연출 계기가 아니다
  const events: FxEvent[] = []
  if (entry.cue?.type === 'verdict') events.push({ type: 'verdict', verdict: entry.cue.verdict })
  if (entry.cue?.type === 'boss-intro') {
    // 등장 서술 낭독은 GM 발화(패널)가 담당 — 연출은 줌인+배너만 (중복 표기 제거)
    events.push({ type: 'boss-intro', monsterName: ctx.bossName })
  }
  // 함정 발견 cue — 지각 판정이 폐지되어(RULES.md 5절) 굴림 토큰이 없다. 이 줄이 유일한
  // 돌입 신호이고, 함정은 항상 발견되므로 발동(떨림)이 아니라 경고(발밑 인지)로 받는다
  if (entry.cue?.type === 'trap-found') events.push({ type: 'trap-alert' })
  // teleport cue — 위치 전환을 이 줄의 순서(원인 판정·서술 뒤)에서 재생한다. 상태 diff의
  // 선두 전환 큐잉은 useLiveFx가 이 cue를 보고 양보한다 (Codex 리뷰 PR #45 — 결과 선공개 방지)
  if (entry.cue?.type === 'teleport') events.push({ type: 'move-transition' })
  // 층 전환 cue — 암전·타이틀 카드를 이 줄의 자리에서 재생한다. 층 이름은 표시 문구라
  // UI가 정한다 (cue는 층 번호만 나른다 — DISPLAY-SPEC 5절)
  if (entry.cue?.type === 'floor') {
    events.push({ type: 'floor-transition', floor: entry.cue.floor, floorName: FLOOR_NAMES[entry.cue.floor] })
  }
  // 전투 개시 cue — 경고(인지) → 팝인(등장) 순. 같은 줄의 주도권 굴림은 아래 토큰 매핑이
  // 이어받으므로 "경고 → 팝인 → 주도권"이 한 줄의 재생 순서가 된다
  if (entry.cue?.type === 'encounter-start') {
    const monsterId = entry.cue.monsterId
    events.push({ type: 'encounter-alert' })
    events.push({
      type: 'encounter-start',
      kind: 'combat',
      monsterId,
      monsterName: ctx.monsterName?.(monsterId),
    })
  }
  // 처치 cue — 붕괴 연출. hpLoss는 미터 역보정 상한(오버킬 방지)이라 cue가 나른다.
  // 막타 원시 피해(amount)는 같은 줄이 아니라 직전 공격 라인에 있다
  if (entry.cue?.type === 'defeat') {
    const monsterId = entry.cue.monsterId
    events.push({
      type: 'monster-defeat',
      monsterId,
      monsterName: ctx.monsterName?.(monsterId),
      isBoss: ctx.isBoss?.(monsterId) ?? false,
      hpLoss: entry.cue.hpLoss,
    })
  }

  const tagged = entry.tokens.filter((t): t is TaggedToken => typeof t !== 'string')
  // 획득 cue — 같은 줄의 item 토큰 표기가 곧 연출 데이터 (스택 ×N 표기 포함, UI 폴리싱 ⑦)
  if (entry.cue?.type === 'item-gain') {
    const names = tagged.filter((t) => t.tag === 'item').map((t) => t.text)
    if (names.length > 0) events.push({ type: 'item-gain', names })
  }
  // 노트 기록 cue — 같은 줄의 clue 토큰 표기(단서 서술)가 연출 데이터 (아이템 획득과 동형)
  if (entry.cue?.type === 'note-gain') {
    const texts = tagged.filter((t) => t.tag === 'clue').map((t) => t.text)
    if (texts.length > 0) events.push({ type: 'note-gain', texts })
  }
  // 몬스터 토큰이 같은 줄에 있으면 공격 굴림의 주체는 몬스터다 (전투 라인은 공격자 표기가
  // 플레이어=평문/몬스터=토큰 — UI-STORE-GUIDE 4절 "같은 줄의 문맥으로 구분")
  const hasMonsterToken = tagged.some((t) => t.tag === 'monster')
  // check 없는 dice 토큰 2개 = 주도권 대결 굴림 (가이드 4절: 기준값 없는 비교 굴림).
  // 방출 순서는 플레이어 → 몬스터, 동점은 core가 재굴림하므로 승자는 값 비교로 확정된다
  const plainRolls = tagged.filter((t) => t.tag === 'dice' && !t.check)
  if (plainRolls.length === 2) {
    const playerRoll = Number(plainRolls[0].text)
    const monsterRoll = Number(plainRolls[1].text)
    events.push({
      type: 'initiative-roll',
      playerRoll,
      monsterRoll,
      first: playerRoll > monsterRoll ? 'player' : 'monster',
      monsterName: tagged.find((t) => t.tag === 'monster')?.text,
    })
  }

  for (const token of tagged) {
    if (token.check) {
      const fx = DICE_FX[token.check.kind]
      if (fx) {
        const { roll, modifier, dc, success } = token.check
        // 몬스터 굴림은 몬스터 토큰이 있는 공격 라인뿐 — 설득·해제·회피는 전부 플레이어 굴림
        const isMonsterRoll = token.check.kind === 'attack' && hasMonsterToken
        const label = isMonsterRoll ? '상대의 공격' : fx.label
        events.push({
          type: 'dice-roll',
          label,
          roll,
          modifier,
          dc,
          success,
          variant: fx.variant,
          roller: isMonsterRoll ? 'monster' : 'player',
        })
        // 해제 실패 = 발견해 둔 함정이 이 순간 발동한다 (RULES.md 5절 즉시 피해) —
        // 발동 어휘(떨림+플래시)를 굴림 뒤·피해 비네트 앞에 재생
        if (token.check.kind === 'trapDisarm' && !success) {
          events.push({ type: 'encounter-start', kind: 'trap' })
        }
      }
    }
    if (token.tag === 'damage' && token.amount !== undefined) {
      // 플레이어 피격 = 비네트, 몬스터 피격 = 스프라이트 플래시+떨림+피해 숫자 (타격감)
      if (token.target === 'player') events.push({ type: 'damage', amount: token.amount })
      if (token.target === 'monster') events.push({ type: 'monster-hit', amount: token.amount })
    }
    if (token.tag === 'heal' && token.amount !== undefined) {
      // stat 동봉 = 능력치 상승 (HP가 아니다) — 회복 어휘를 빌리되 HP 표기·미터 반영 없음
      if (token.stat !== undefined) events.push({ type: 'stat-gain', amount: token.amount, label: STAT_LABELS[token.stat] })
      else events.push({ type: 'heal', amount: token.amount }) // amount 없는 heal 토큰은 HP 표시용
    }
  }
  return events
}
