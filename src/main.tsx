import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { MotionGlobalConfig } from 'framer-motion'
import App from './App'
import './index.css'
import { IS_DEV } from '@/lib/dev'

// DEV 자동 검증용 — 헤드리스/백그라운드 탭에서는 rAF가 얼어 framer-motion 전환이
// 끝나지 않는다 (STATE 검증 팁). ?skip-anim으로 모션을 건너뛰어 자동 검증을 가능하게
// 한다. 프로덕션 경로에는 없는 플래그다 (IS_DEV 게이트 — AGENTS 리뷰 규칙)
if (IS_DEV && new URLSearchParams(window.location.search).has('skip-anim')) {
  MotionGlobalConfig.skipAnimations = true
}

// DEV 자동 검증용 — 콘솔에서 스토어 상태 조회·액션 디스패치 (자동 재현 스크립트 구동)
if (IS_DEV) {
  void import('@/store/gameStore').then((m) => {
    ;(window as unknown as Record<string, unknown>).__gameStore = m.useGameStore
  })
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
