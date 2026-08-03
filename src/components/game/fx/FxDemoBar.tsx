import type { FxController } from './useFxQueue'

export type ScreenPreview = 'loading' | 'prologue' | 'ending-clear' | 'ending-death'

interface FxDemoBarProps {
  fx: FxController
  onPreview: (preview: ScreenPreview) => void
}

// DEV 전용 연출 데모 트리거 — 스토어 방출 연동 전까지 전 연출을 눈으로 검증하는 장치.
// 프로덕션 빌드에는 포함되지 않는다 (GameScreen이 IS_DEV로 게이트)
export default function FxDemoBar({ fx, onPreview }: FxDemoBarProps) {
  const demos: [string, () => void][] = [
    ['주사위 성공', () => fx.play({ type: 'dice-roll', label: '말빨', roll: 14, modifier: 2, dc: 12, success: true })],
    ['주사위 실패', () => fx.play({ type: 'dice-roll', label: '운', roll: 4, modifier: -1, dc: 10, success: false })],
    ['전투 팝인', () => fx.play({ type: 'encounter-start', kind: 'combat', monsterName: '고블린' })],
    ['함정 떨림', () => fx.play({ type: 'encounter-start', kind: 'trap' })],
    ['승인', () => fx.play({ type: 'verdict', verdict: 'approve' })],
    ['거절', () => fx.play({ type: 'verdict', verdict: 'reject' })],
    ['피해', () => fx.play({ type: 'damage', amount: 5 })],
    ['회복', () => fx.play({ type: 'heal', amount: 8 })],
    ['층 전환', () => fx.play({ type: 'floor-transition', floor: 2, floorName: '중앙 갱도' })],
    ['보스', () => fx.play({ type: 'boss-intro', monsterName: '두목', line: '겁도 없이 여기까지 기어들어 왔군.' })],
    [
      '설득 시퀀스',
      () =>
        fx.play(
          { type: 'verdict', verdict: 'approve' },
          { type: 'dice-roll', label: '말빨', roll: 17, modifier: 2, dc: 14, success: true },
        ),
    ],
    ['로딩 화면', () => onPreview('loading')],
    ['프롤로그', () => onPreview('prologue')],
    ['엔딩(클리어)', () => onPreview('ending-clear')],
    ['엔딩(사망)', () => onPreview('ending-death')],
  ]

  return (
    <div className="absolute right-2 top-2 z-50 flex max-w-64 flex-wrap justify-end gap-1">
      {demos.map(([label, run]) => (
        <button
          key={label}
          type="button"
          className="btn-pixel btn-pixel-ghost px-2 py-1 text-[11px]"
          onClick={run}
        >
          {label}
        </button>
      ))}
    </div>
  )
}
