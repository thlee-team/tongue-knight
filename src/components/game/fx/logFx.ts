// 로그 스트림 → FX 이벤트 매핑 — 연출 매핑은 UI 소유 (ali-0804c 합의).
// 스토어는 사실(LogEntry)만 방출하고, 어떤 연출로 표현할지는 여기서 결정한다.
// 로그 텍스트 패턴 매칭 금지 — 구조화 데이터(cue·check·amount·target)만 해석한다
// (docs/UI-STORE-GUIDE.md 4절 FX 소비 규약).

import { plainText, type LogEntry } from '@/core/log'
import type { FxEvent } from './fxEvents'

/**
 * d20 풀 롤 연출을 재생하는 판정 종류와 표기 — 유저가 직접 결정한 굴림만
 * (RULES.md 3절: 주사위 연출은 유저의 굴림 행동에 붙는다).
 * 자동 굴림(attack·perception·trapEvade)은 로그 라인·피해/회복 피드백이 담당한다 —
 * 자동 진행되는 전투 턴마다 풀 롤(2.8초)을 재생하면 큐가 실플레이를 못 따라간다
 */
const DICE_FX_LABELS: Record<string, string> = {
  negotiation: '말빨',
  trapDisarm: '해제',
}

export interface LogFxContext {
  /** boss-intro cue 라인에는 몬스터 토큰이 없다 — 이름은 게임 상태에서 공급받는다 */
  bossName: string
}

/** 로그 항목 하나가 유발하는 연출 — 토큰 순서가 곧 재생 순서다 */
export function fxEventsFromEntry(entry: LogEntry, ctx: LogFxContext): FxEvent[] {
  if (entry.channel !== 'player') return [] // dev 채널은 연출 계기가 아니다
  const events: FxEvent[] = []
  if (entry.cue?.type === 'verdict') events.push({ type: 'verdict', verdict: entry.cue.verdict })
  if (entry.cue?.type === 'boss-intro') {
    events.push({ type: 'boss-intro', monsterName: ctx.bossName, line: plainText(entry) })
  }
  for (const token of entry.tokens) {
    if (typeof token === 'string') continue
    if (token.check) {
      const label = DICE_FX_LABELS[token.check.kind]
      if (label) {
        const { roll, modifier, dc, success } = token.check
        events.push({ type: 'dice-roll', label, roll, modifier, dc, success })
      }
      // 지각 판정 = 함정 발동 사실 → 씬 떨림 (ART.md: 함정은 팝인 대신 떨림).
      // 지각 실패 자동 해소 경로에는 국면 진입이 없어 로그가 유일한 돌입 신호다
      if (token.check.kind === 'perception') events.push({ type: 'encounter-start', kind: 'trap' })
    }
    if (token.tag === 'damage' && token.amount !== undefined && token.target === 'player') {
      events.push({ type: 'damage', amount: token.amount }) // 비네트는 플레이어 피격 전용
    }
    if (token.tag === 'heal' && token.amount !== undefined) {
      events.push({ type: 'heal', amount: token.amount }) // amount 없는 heal 토큰은 HP 표시용
    }
  }
  return events
}

/** 소비 포인터(afterId) 이후의 로그 diff만 연출로 변환한다 — id는 전역 단조증가 */
export function collectNewLogFx(log: LogEntry[], afterId: number, ctx: LogFxContext): FxEvent[] {
  const events: FxEvent[] = []
  for (const entry of log) {
    if (entry.id <= afterId) continue
    events.push(...fxEventsFromEntry(entry, ctx))
  }
  return events
}
