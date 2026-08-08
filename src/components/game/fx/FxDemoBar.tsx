import { useState } from 'react'
import { createPortal } from 'react-dom'
import { FlaskConical, X } from 'lucide-react'
import type { FxController } from './useFxQueue'

export type ScreenPreview = 'loading' | 'prologue' | 'ending-clear' | 'ending-death'

interface FxDemoBarProps {
  fx: FxController
  onPreview: (preview: ScreenPreview) => void
  /** 패널 개폐 알림 — 열려 있는 동안 GameScreen이 씬에 데모 몬스터를 세운다
      (피격·팝인·HP 증감 연출을 실물 스프라이트 경로로 검증) */
  onOpenChange?: (open: boolean) => void
  /** GM 판정 대기 카드 토글 — 비동기 verdict 대기 UI 검증 (스토어 연동 전 데모 전용) */
  onToggleVerdictPending?: () => void
}

// DEV 전용 연출 데모 트리거 — 메뉴바 인라인 토글 버튼 + 위로 펼쳐지는 패널 (devtools 스타일).
// 스토어 방출 연동 전까지 전 연출을 눈으로 검증하는 장치, 프로덕션 빌드에는
// 포함되지 않는다 (GameScreen이 IS_DEV로 게이트, MenuBar devTools 슬롯에 배치)
export default function FxDemoBar({ fx, onPreview, onOpenChange, onToggleVerdictPending }: FxDemoBarProps) {
  const [open, setOpen] = useState(false)

  const toggleOpen = () => {
    const next = !open
    setOpen(next)
    onOpenChange?.(next)
  }

  // 데모는 큐를 무시하고 마지막 클릭을 즉시 재생한다 (playNow — 실게임 방출은 play로 순차 큐)
  const demos: [string, () => void][] = [
    ['주사위 성공', () => fx.playNow({ type: 'dice-roll', label: '말빨', roll: 14, modifier: 2, dc: 12, success: true, variant: 'full', roller: 'player' })],
    ['주사위 실패', () => fx.playNow({ type: 'dice-roll', label: '운', roll: 4, modifier: -1, dc: 10, success: false, variant: 'full', roller: 'player' })],
    ['압축 굴림 (상대)', () => fx.playNow({ type: 'dice-roll', label: '상대의 공격', roll: 11, modifier: 1, dc: 9, success: true, variant: 'quick', roller: 'monster' })],
    ['주도권 굴림', () => fx.playNow({ type: 'initiative-roll', playerRoll: 14, monsterRoll: 9, first: 'player', monsterName: '고블린' })],
    ['몬스터 피격', () => fx.playNow({ type: 'monster-hit', amount: 7, monsterId: 'demo-goblin' })],
    ['몬스터 처치', () => fx.playNow({ type: 'monster-defeat', monsterId: 'demo-goblin', monsterName: '고블린', amount: 12 })],
    // 보스 처치 — 대역 스프라이트가 전용 일러스트(256)를 유지하는지 확인용. 종 배정으로
    // 떨어지면 다른 몬스터가 죽는다 (ali 리포트 2026-08-08 — 데모에 이 자리가 없어 놓쳤다)
    ['보스 처치', () => fx.playNow({ type: 'monster-defeat', monsterId: 'boss', monsterName: '광산장', isBoss: true, amount: 20 })],
    ['조우 경고', () => fx.playNow({ type: 'encounter-alert' })],
    ['전투 팝인', () => fx.playNow({ type: 'encounter-start', kind: 'combat', monsterId: 'demo-goblin', monsterName: '고블린' })],
    ['함정 발견', () => fx.playNow({ type: 'trap-alert' })],
    ['함정 발동', () => fx.playNow({ type: 'encounter-start', kind: 'trap' })],
    ['승인', () => fx.playNow({ type: 'verdict', verdict: 'approve' })],
    ['거절', () => fx.playNow({ type: 'verdict', verdict: 'reject' })],
    ['판정 대기 토글', () => onToggleVerdictPending?.()],
    ['아이템 획득', () => fx.playNow({ type: 'item-gain', names: ['은 조각', '골드 ×10'] })],
    ['단서 획득', () => fx.playNow({ type: 'note-gain', texts: ['벽에 "월급날이 대체 언제야"라는 낙서가 새겨져 있다.'] })],
    ['피해', () => fx.playNow({ type: 'damage', amount: 5 })],
    ['회복', () => fx.playNow({ type: 'heal', amount: 8 })],
    ['능력치 상승', () => fx.playNow({ type: 'stat-gain', amount: 2, label: '말빨' })],
    ['이동 전환', () => fx.playNow({ type: 'move-transition' })],
    ['층 전환', () => fx.playNow({ type: 'floor-transition', floor: 2, floorName: '중앙 갱도' })],
    ['보스', () => fx.playNow({ type: 'boss-intro', monsterName: '두목' })],
    // '설득 시퀀스' 데모 제거 — 승인과 주사위는 한 세트가 아니다: 승인 후 굴림 여부는
    // 유저가 확정한다 (주사위 대기 국면 — STATE ali-0803e, khai 조율)
    ['로딩 화면', () => onPreview('loading')],
    ['프롤로그', () => onPreview('prologue')],
    ['엔딩(클리어)', () => onPreview('ending-clear')],
    ['엔딩(사망)', () => onPreview('ending-death')],
  ]

  return (
    <div className="relative">
      {/* 팝업은 포털로 body에 — 메뉴바의 픽셀 프레임 clip-path가 메뉴바 밖으로 펼쳐지는
          자식을 잘라내서(프레임 전역 도포 회귀) 메뉴바 내부에서는 보이지 않는다 */}
      {open &&
        createPortal(
          <div className="panel-game fixed bottom-16 right-3 z-50 flex w-72 !flex-row flex-wrap justify-end gap-1 !p-2">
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
          </div>,
          document.body,
        )}
      <button
        type="button"
        className="btn-pixel btn-pixel-sm btn-pixel-ghost"
        aria-expanded={open}
        onClick={toggleOpen}
      >
        {open ? (
          <X size={13} className="mr-1.5 inline-block align-[-2px]" aria-hidden />
        ) : (
          <FlaskConical size={13} className="mr-1.5 inline-block align-[-2px]" aria-hidden />
        )}
        FX 데모
      </button>
    </div>
  )
}
