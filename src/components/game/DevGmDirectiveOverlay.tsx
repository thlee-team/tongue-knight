import { useRef } from 'react'
import { motion } from 'framer-motion'
import { Terminal, X } from 'lucide-react'
import { MOCK_CONTENT } from '@/gm/fixtures/mockContent'
import { MOCK_APPROVE_MIN_LENGTH } from '@/gm/mockGm'
import { useFocusTrap } from '@/lib/useFocusTrap'

// DEV 전용 — mock GM 지시 입력 도우미 모달 (문법·정산 표기·레시피 치트시트).
// 정본은 docs/MOCK-GM-GUIDE.md — 여기는 테스트 중 눈으로 보는 요약본이다.
// 레시피 클릭 = 자유행동 입력창에 채움 (onUseRecipe). mock GM과 함께 LLM 연동 시 제거 예정.
// 렌더는 호출부(GameScreen)가 IS_DEV로 게이트한다 — 프로덕션 번들 경로에 두지 않는다.
//
// 캡처 팩(MOCK_CONTENT)이 있으면 이 모달은 **캡처 세계 기준**으로 동작한다 — mock 모드가
// 실호출 캡처 콘텐츠(fixtureGm)를 재생 중이므로, 테스터가 만나는 페르소나 목록과 캡처
// 판의 실제 입력 레시피(캡처 DC 분포를 태우는 평문 경로)를 함께 보여준다 (decisions/0014)

interface DevGmDirectiveOverlayProps {
  onClose: () => void
  /** 레시피 클릭 — 자유행동 입력창에 예시를 채우고 모달을 닫는다 */
  onUseRecipe: (text: string) => void
}

// ── 캡처 팩 파생 (모듈 상수 — 팩은 정적 생성 파일이라 렌더마다 계산할 필요 없다) ──

/** 이번 캡처 세계의 페르소나 — 테스터가 이름·역할을 알고 말을 걸 수 있게 */
const CAPTURE_PERSONAS: { name: string; role: string }[] = MOCK_CONTENT
  ? [
      ...MOCK_CONTENT.personas.map((p) => ({ name: p.name, role: p.role })),
      ...(MOCK_CONTENT.bossPersona
        ? [{ name: `${MOCK_CONTENT.bossPersona.name} (보스)`, role: MOCK_CONTENT.bossPersona.role }]
        : []),
    ]
  : []

/**
 * 캡처 판의 실제 승인 입력을 평문 레시피로 — 지시(!) 없이 넣으면 mock 판정 규칙을
 * 거쳐 캡처 DC 분포가 재생된다 (지시 입력은 이 경로를 우회하므로 별도 절로 구분).
 * 판정은 여전히 mock 규칙(길이 기준)이 내리므로, 실제 LLM은 승인했어도 mock이 거절할
 * 짧은 입력("안녕" 등)은 레시피에서 뺀다 — 안내 문구(캡처 DC 경로)와 어긋난다 (Codex P2)
 */
const CAPTURE_RECIPES: { label: string; text: string }[] = (MOCK_CONTENT?.judgeTurns ?? [])
  .filter(
    (t) =>
      t.verdict === 'approve' &&
      !t.userInput.includes('!') &&
      t.userInput.trim().length >= MOCK_APPROVE_MIN_LENGTH,
  )
  .filter((t, i, all) => all.findIndex((o) => o.userInput === t.userInput) === i)
  .slice(0, 5)
  .map((t, i) => ({ label: `캡처 입력 ${i + 1}${t.dc !== undefined ? ` — 캡처 DC ${t.dc}` : ''}`, text: t.userInput }))

const VERDICTS: { directive: string; effect: string }[] = [
  { directive: '!승인 15', effect: '승인 + 주사위 요구 (DC 생략 시 12, 1~30 클램프)' },
  { directive: '!거절', effect: '거절 — 재시도 규칙 그대로 (사용 1회당 2회)' },
  { directive: '!역제안', effect: '거절 + 조건 제시 멘트 — 재시도 입력으로 이어간다' },
]

const SETTLEMENTS: { token: string; effect: string }[] = [
  { token: 'hp+3 / hp-2', effect: 'HP 증감 (±5까지 — 초과는 재판단 경로)' },
  { token: '+은 조각', effect: '아이템 획득 (6칸 초과분은 무시)' },
  { token: '+회복 물약(5)', effect: '회복 아이템 획득 — 괄호가 회복량' },
  { token: '-낡은 단검', effect: '아이템 제거 (이름 일치 첫 슬롯, 없으면 무시)' },
  { token: '엔딩(클리어)', effect: '즉시 클리어 엔딩 (ending effect — 엔딩 분기 테스트)' },
  { token: '엔딩(게임오버:사유)', effect: '즉시 게임오버 — 사유 생략 가능, player-death면 사망 표현' },
]

const RECIPES: { label: string; text: string }[] = [
  { label: '탐사 발굴 성공 보상', text: '땅을 파본다 !승인 10 / 성공: +은 조각' },
  { label: '실패 핸디캡', text: '절벽을 기어오른다 !승인 15 / 실패: hp-4' },
  { label: '거절 → 재시도', text: '비켜달라고 한다 !거절 / 멘트: 경비 몬스터가 고개를 젓는다' },
  { label: '역제안 (아이템 거는 교섭 도입)', text: '!역제안 / 멘트: 말은 됐고, 칼이면 인정하지' },
  { label: '아이템 소모 교섭 (양 갈래 소모)', text: '물약을 던진다 !승인 12 / 성공: -회복 물약 / 실패: -회복 물약, hp-3' },
  { label: '확정 성공 (DC 1)', text: '싸울 이유가 없다고 설득한다 !승인 1 / 멘트: 상대가 수긍하며 물러난다' },
  { label: '확정 실패 (DC 30)', text: '허세를 부려본다 !승인 30 / 실패: hp-2' },
  // DC 30 = 확정 실패 — 실패 갈래(±5 위반)가 항상 실행돼야 재판단이 재현된다 (Codex 리뷰 PR #28)
  { label: '재판단 경로 (±5 위반)', text: '!승인 30 / 실패: hp-99' },
  // 엔딩 직행 3종 — DC 1 확정 성공으로 갈래 고정 (엔딩 화면 표현·삽화 확인용)
  { label: '엔딩 직행 — 클리어', text: '광산장과 담판을 짓는다 !승인 1 / 성공: 엔딩(클리어)' },
  { label: '엔딩 직행 — 사망 표현', text: '!승인 1 / 성공: 엔딩(게임오버:player-death)' },
  { label: '엔딩 직행 — 비사망 게임오버', text: '!승인 1 / 성공: 엔딩(게임오버:광산에서 정중히 추방당했다)' },
]

const NOTES: string[] = [
  '승인 = 사용횟수 즉시 차감 (컨텍스트당 3회, 리필 없음). 굴리지 않고 재제안하면 대기 굴림 파기',
  '구획은 이름이 붙어 순서 자유·전부 생략 가능. ! 없는 입력은 기존 mock 판정(10자 이상 승인)',
  '멘트 안에 / 금지, 아이템 이름에 , 금지 (구분자 충돌). 지시 오타는 "지시 해석 불가"로 표시된다',
  '주사위 갈래를 고정하려면 DC 1(확정 성공) / DC 30(확정 실패)',
]

export default function DevGmDirectiveOverlay({ onClose, onUseRecipe }: DevGmDirectiveOverlayProps) {
  const panelRef = useRef<HTMLDivElement>(null)
  useFocusTrap(panelRef)
  return (
    <motion.div
      ref={panelRef}
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 8 }}
      transition={{ duration: 0.15 }}
      className="overlay-panel overlay-dev"
      role="dialog"
      aria-modal="true"
      aria-label="GM 지시 도우미 (DEV)"
    >
      <div className="mb-3 flex shrink-0 items-center gap-2">
        <h2 className="overlay-title">
          <Terminal size={16} className="mr-2 inline-block align-[-2px]" aria-hidden />
          GM 지시 도우미 — mock GM 테스트 (DEV)
        </h2>
        <span className="flex-1" />
        <button type="button" className="btn-pixel btn-pixel-sm btn-pixel-ghost" onClick={onClose}>
          <X size={13} className="mr-1 inline-block align-[-2px]" aria-hidden />
          닫기<span className="key-hint">Esc</span>
        </button>
      </div>

      <div className="flex min-h-0 flex-1 gap-5 overflow-y-auto text-[13px] leading-relaxed">
        {/* 좌측 — 문법·판정·정산·주의 */}
        <div className="flex min-w-0 flex-1 flex-col gap-3">
          <section>
            <h3 className="font-pixel mb-1 text-[--modal-accent]">문법 (자유행동 입력창에)</h3>
            <code className="block bg-[--mine-deep] px-2 py-1.5 font-mono text-xs text-[--ink-pale]">
              행동 묘사 !판정 / 성공: 결과 / 실패: 결과 / 멘트: 문구
            </code>
            <p className="mt-1 text-xs text-[--ink-dim]">
              승인 시점에 성공/실패 양 갈래 정산이 확정되고, 주사위가 갈래를 고른다.
            </p>
          </section>

          <section>
            <h3 className="font-pixel mb-1 text-[--modal-accent]">판정 (필수, 3종)</h3>
            <dl className="flex flex-col gap-1">
              {VERDICTS.map((v) => (
                <div key={v.directive} className="flex gap-2">
                  <dt className="w-20 shrink-0 font-mono text-xs text-[--ink-pale]">{v.directive}</dt>
                  <dd className="text-xs text-[--ink-dim]">{v.effect}</dd>
                </div>
              ))}
            </dl>
          </section>

          <section>
            <h3 className="font-pixel mb-1 text-[--modal-accent]">정산 표기 (성공:/실패: 안에 콤마 나열)</h3>
            <dl className="flex flex-col gap-1">
              {SETTLEMENTS.map((s) => (
                <div key={s.token} className="flex gap-2">
                  <dt className="w-28 shrink-0 font-mono text-xs text-[--ink-pale]">{s.token}</dt>
                  <dd className="text-xs text-[--ink-dim]">{s.effect}</dd>
                </div>
              ))}
            </dl>
          </section>

          <section>
            <h3 className="font-pixel mb-1 text-[--modal-accent]">주의</h3>
            <ul className="flex flex-col gap-1 text-xs text-[--ink-dim]">
              {NOTES.map((note) => (
                <li key={note}>· {note}</li>
              ))}
            </ul>
          </section>
        </div>

        {/* 우측 — 캡처 세계 요약 + 레시피 (클릭 = 입력창에 채움) */}
        <div className="flex w-72 shrink-0 flex-col gap-1.5">
          {CAPTURE_PERSONAS.length > 0 && (
            <section className="mb-1.5">
              <h3 className="font-pixel mb-1 text-[--modal-accent]">
                이번 캡처 세계 ({MOCK_CONTENT!.meta.model})
              </h3>
              <ul className="flex flex-col gap-0.5 text-[11px] text-[--ink-dim]">
                {CAPTURE_PERSONAS.map((p) => (
                  <li key={p.name} className="truncate">
                    <span className="text-[--ink-pale]">{p.name}</span> — {p.role}
                  </li>
                ))}
              </ul>
              <p className="mt-1 text-[11px] text-[--ink-dim]">
                mock 모드는 위 캡처 콘텐츠를 재생 중 — 페르소나·인트로·묘사·단서·에필로그가
                실제 LLM 생성물이다. 턴 서술만 mock 문구 (decisions/0014).
              </p>
            </section>
          )}

          {CAPTURE_RECIPES.length > 0 && (
            <>
              <h3 className="font-pixel mb-0.5 text-[--modal-accent]">캡처 입력 재현 — 평문(캡처 DC 경로)</h3>
              {CAPTURE_RECIPES.map((recipe) => (
                <button
                  key={recipe.label}
                  type="button"
                  className="btn-pixel btn-pixel-ghost px-2 py-1.5 text-left"
                  onClick={() => onUseRecipe(recipe.text)}
                >
                  <span className="font-pixel block text-xs text-[--ink-pale]">{recipe.label}</span>
                  <span className="mt-0.5 block truncate font-mono text-[11px] text-[--ink-dim]">{recipe.text}</span>
                </button>
              ))}
            </>
          )}

          <h3 className="font-pixel mb-0.5 mt-1.5 text-[--modal-accent]">지시 레시피 — 클릭하면 입력창에 채워진다</h3>
          {RECIPES.map((recipe) => (
            <button
              key={recipe.label}
              type="button"
              className="btn-pixel btn-pixel-ghost px-2 py-1.5 text-left"
              onClick={() => onUseRecipe(recipe.text)}
            >
              <span className="font-pixel block text-xs text-[--ink-pale]">{recipe.label}</span>
              <span className="mt-0.5 block truncate font-mono text-[11px] text-[--ink-dim]">{recipe.text}</span>
            </button>
          ))}
        </div>
      </div>

      <p className="font-pixel mt-2 shrink-0 text-xs text-[--ink-dim]">
        임시 테스트 도구 — LLM 연동 시 mock GM과 함께 제거 예정. 상세: docs/MOCK-GM-GUIDE.md
        {MOCK_CONTENT !== null && ' · 캡처 재생: decisions/0014'}
      </p>
    </motion.div>
  )
}
