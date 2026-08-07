import { useState, useSyncExternalStore } from 'react'
import { Flame } from 'lucide-react'
import { currentGmSetup, type GmBlockReason } from '@/gm/gmClientFactory'
import { getRelayStatus, subscribeRelayStatus } from '@/gm/relayAuth'
import AccessCodeDialog from './AccessCodeDialog'

// 체험 모드 표시 — GM이 mock으로 돌고 있음을 화면에 상시 고정한다.
//
// 이 표시가 없을 때의 실패 모드가 가장 위험하다: 심사자가 체험 모드로 끝까지 플레이하고
// mock 문구를 AI 생성 결과로 오해하는 것. AI 활용이 심사 축인 대회에서 그건 조용히
// 최악을 만든다. 그래서 눈에 띄되 방해하지 않는 위치에 **항상** 둔다.
//
// 표식은 **꺼진 랜턴**이다. 이 화면의 다른 모든 강조는 랜턴 앰버(--lantern)로 빛나는데,
// 이것만 회색이다 — 없는 빛이 곧 신호다.

/** 왜 체험 모드인지 — 사용자가 할 수 있는 일이 다르므로 문구를 나눈다 */
const REASON_TEXT: Record<GmBlockReason, string> = {
  none: '',
  'missing-access-code': 'AI 게임마스터가 연결되지 않았습니다',
  'missing-relay-url': '중계 주소가 설정되지 않았습니다',
  'missing-local-relay': '로컬 중계가 서지 않았습니다',
  'by-config': 'mock 게임마스터로 실행 중입니다',
}

interface GmModeBadgeProps {
  /** title: 설명과 코드 입력까지 / compact: 게임 화면 메뉴바용 한 줄 */
  variant: 'title' | 'compact'
}

export default function GmModeBadge({ variant }: GmModeBadgeProps) {
  const [dialogOpen, setDialogOpen] = useState(false)
  // 마운트 시 1회만 읽는다. currentGmSetup()은 접근 코드를 조회하면서 URL 회수(주소창
  // 정리)까지 할 수 있어 렌더마다 부르면 렌더 중 부작용이 된다. 코드가 바뀌는 유일한
  // 경로(입력 성공)는 재기동을 동반하므로 값이 낡을 일도 없다
  const [setup] = useState(currentGmSetup)
  // **실제 발급 결과**를 함께 본다. 코드가 있다는 것과 그 코드가 통한다는 것은 다르다 —
  // 폐기·오타·상한 소진이면 모든 호출이 mock으로 폴백하는데, 그때도 배지가 숨어 있으면
  // 심사자가 mock을 AI 결과로 오해한다 (Codex 리뷰 P1)
  const relayStatus = useSyncExternalStore(subscribeRelayStatus, getRelayStatus, () => 'unknown' as const)

  // 연결됐을 때만 아무것도 말하지 않는다 — 정상 상태에 배지를 붙이면 신호가 죽는다
  if (setup.mode === 'llm' && relayStatus !== 'failed') return null

  // 발급이 실패했다면 코드가 있어도 다시 입력할 길을 열어 준다
  const canEnterCode = setup.reason === 'missing-access-code' || relayStatus === 'failed'
  const relayUrl = (import.meta.env.VITE_GM_RELAY_URL as string | undefined) ?? ''

  if (variant === 'compact') {
    return (
      <span className="gm-mode-badge gm-mode-badge-compact" title={REASON_TEXT[setup.reason]}>
        <Flame size={12} className="mr-1.5 inline-block align-[-2px]" aria-hidden />
        체험 모드 · AI 미연결
      </span>
    )
  }

  return (
    <>
      <div className="gm-mode-panel">
        <span className="gm-mode-badge">
          <Flame size={13} className="mr-1.5 inline-block align-[-2px]" aria-hidden />
          체험 모드
        </span>
        <p className="gm-mode-reason">
          {relayStatus === 'failed' && setup.reason !== 'missing-access-code'
            ? '접근 코드가 거부되었거나 오늘 사용량을 모두 썼습니다'
            : REASON_TEXT[setup.reason]}
        </p>
        {canEnterCode && (
          <button type="button" className="btn-pixel btn-pixel-sm" onClick={() => setDialogOpen(true)}>
            접근 코드 입력
          </button>
        )}
      </div>

      {dialogOpen && <AccessCodeDialog relayUrl={relayUrl} onClose={() => setDialogOpen(false)} />}
    </>
  )
}
