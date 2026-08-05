import { motion } from 'framer-motion'
import { GM_WRITING_ILLUST } from '../gameAssets'

// 에필로그 생성 대기 화면 — 시작 로딩과 같은 문법: 글쓰기 삽화가 단독 화면으로 뜨고,
// 에필로그가 도착하면 App이 엔딩 화면으로 전환한다 (엔딩 화면 하단에 삽화를 끼우는
// 형태는 어색하다는 피드백 — ali 2026-08-06)
export default function EpilogueWritingScreen() {
  return (
    <main className="title-scene flex min-h-dvh flex-col items-center justify-center gap-6 px-6">
      <motion.div
        className="portrait-locket portrait-locket--plain portrait-locket--writing"
        animate={{ opacity: [1, 0.7, 1] }}
        transition={{ duration: 2.2, repeat: Infinity, ease: 'easeInOut' }}
        aria-hidden
      >
        <img src={GM_WRITING_ILLUST} alt="" width={256} height={256} draggable={false} />
      </motion.div>
      <h1 className="title-main text-3xl">이야기의 끝이 적히는 중…</h1>
      <p className="font-pixel gm-pending-message text-sm text-[--ink-dim]" role="status" aria-live="polite">
        게임마스터가 모험의 결말을 곱씹고 있다
      </p>
    </main>
  )
}
