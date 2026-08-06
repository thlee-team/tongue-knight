import { AnimatePresence, motion } from 'framer-motion'
import { HERO_PORTRAITS } from './gameAssets'
import PixelShield from './PixelShield'
import type { StatusVM } from './viewModel'

interface StatusPanelProps {
  status: StatusVM
  /** verdict 리액션 표정 재생 중이면 초상화를 덮어쓴다 (approve=만족 / reject=당황 — ART.md) */
  portraitOverride?: StatusVM['portrait'] | null
  /** 회복 연출 — HP 바 녹색 글로우 (ART.md) */
  healGlow?: boolean
  /** 재생 시퀀스 — 연속 동일 verdict에서도 초상화 글로우 애니메이션 재시작 보장 */
  fxSeq?: number
}

// 하단 우측 — 주인공 상태. 시그니처는 **랜턴 초상 로켓**: 황동 리벳 픽셀 프레임 안의
// 초상에 HP 비율 연동 비네트를 씌운다 (빛=생명 — 만HP는 은은한 앰버 림, 저HP는
// 꺼져가는 붉은 잔불. --life 변수 하나로 CSS가 색·강도를 유도). 이름줄에는 게임
// 정체성 스탯인 말빨 배지를 상시 표시한다 (RULES.md 2절 — 설득 판정 스탯)
export default function StatusPanel({ status, portraitOverride, healGlow, fxSeq = 0 }: StatusPanelProps) {
  const portrait = portraitOverride ?? status.portrait
  const life = status.maxHp > 0 ? status.hp / status.maxHp : 0
  return (
    <section className="panel-game" aria-label="주인공 상태">
      <h2 className="panel-game-title">상태</h2>
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2">
        <div
          key={portraitOverride ? `verdict-${fxSeq}` : 'portrait'}
          className={`portrait-locket relative shrink-0 ${
            portraitOverride === 'pleased'
              ? 'fx-portrait-approve'
              : portraitOverride === 'flustered'
                ? 'fx-portrait-reject'
                : ''
          }`}
          style={{ '--life': life } as React.CSSProperties}
          title={`초상화 (${portrait})`}
        >
          <img
            src={HERO_PORTRAITS[portrait]}
            alt=""
            width={96}
            height={96}
            draggable={false}
            className="[image-rendering:pixelated]"
          />
          {/* 방어 태세 — 초상 로켓 우상단 픽셀 방패 (몬스터 씬 방패와 같은 어휘, RULES.md 4절.
              1인칭이라 씬에 플레이어가 없으므로 "플레이어의 몸"인 초상이 태세를 입는다) */}
          <AnimatePresence>
            {status.defending && (
              <motion.span
                key="hero-shield"
                className="hero-shield"
                initial={{ scale: 0.3, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ scale: 0.6, opacity: 0, transition: { duration: 0.18 } }}
                transition={{ type: 'spring', stiffness: 420, damping: 16 }}
                aria-label="방어 태세"
                role="img"
              >
                <PixelShield size={26} />
              </motion.span>
            )}
          </AnimatePresence>
        </div>

        <div className="flex w-[108px] shrink-0 flex-col gap-1.5">
          {/* 아이브로우 — LORE의 주인공 한 줄 (프롤로그 어감과 동일) */}
          <span className="font-pixel text-[10px] leading-none text-[--ink-dim]">말로 먹고사는 떠돌이</span>
          <span className="font-pixel text-sm leading-none text-[--ink-pale]">{status.name}</span>
          <div
            className={healGlow ? 'hp-bar fx-heal-glow w-full shrink-0' : 'hp-bar w-full shrink-0'}
            role="meter"
            aria-label="생명력"
            aria-valuenow={status.hp}
            aria-valuemin={0}
            aria-valuemax={status.maxHp}
          >
            <div className="hp-bar-fill" style={{ width: `${(status.hp / status.maxHp) * 100}%` }} />
          </div>
          <div className="flex items-center justify-between">
            <span className="font-pixel text-xs leading-none text-[--ink-dim]">
              HP {status.hp}/{status.maxHp}
            </span>
            <span className="portrait-tongue-badge" title="말빨 — 설득 판정 스탯 (RULES 2절)">
              말빨 {status.tongue}
            </span>
          </div>
        </div>
      </div>
    </section>
  )
}
