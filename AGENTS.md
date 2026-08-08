# AGENTS.md

모든 AI 도구(Claude Code, Codex 등)가 따르는 공통 가이드.

AI 게임마스터 기반 인터랙티브 픽션 RPG, 핵심 판정 시스템은 D&D 스타일 d20 판정.

- 기획·범위·해커톤 제약: `docs/PROJECT.md` (작업 전 필독)
- 작업 사이클·파일 변경 정책·절차: `docs/WORKFLOW.md` (작업 전 필독)
- 코딩 스타일·함정·최적화 기준: `docs/CODING-GUIDE.md` (권장 가이드, 어긴 자리는 인지할 것)
- 세션 인수인계: `docs/SESSION-STATE.md`

## 명령어

```bash
pnpm dev       # 개발 서버
pnpm build     # 프로덕션 빌드 (tsc --noEmit + vite build)
pnpm test      # 테스트 (vitest)
pnpm lint      # 린트 (eslint)
pnpm preview   # 빌드 결과 로컬 확인
```

- 패키지 매니저는 **pnpm** (packageManager 필드로 11.x 고정). npm/yarn 사용 금지
- GitHub Pages 배포(GitHub Actions 예정)는 로컬 테스트 완료 후 **마지막 단계**에 설정

## 스택

- React + TypeScript + Zustand + Framer Motion
- Vite + Tailwind CSS v4 + shadcn/ui (`src/components/ui/`, `@/` 별칭 = `src/`)
- 게임엔진 금지. 무거운 이펙트만 예외적으로 Canvas
- LLM 호출은 AWS Lambda 중계 경유 (Lambda에 게임 로직 금지)

## 디렉토리 구조

```
src/
  core/        # 게임 코어 로직 (순수 TS, React 의존 금지)
  components/  # React 컴포넌트
  gm/          # GM 통신 클라이언트, mock GM, GMResponse 타입
  assets/      # 이미지·사운드
prompts/       # LLM 프롬프트 (파일로 버전 관리)
decisions/     # 기술 결정 기록 (1결정 1파일: 상황/선택지/근거/결과)
docs/          # PROJECT.md 등 문서
session-state/ # 세션 인수인계 스냅샷 (STATE-<user>.md)
```

## 공통 규칙

- 사용자에게는 항상 **한국어 존댓말**로 답한다
- 게임 규칙·상태·판정은 `src/core/`의 순수 함수로. 컴포넌트에 게임 로직 금지
- LLM 연동 전까지 mock GM으로 전체 플로우가 돌아야 함
- GMResponse 인터페이스 변경 시 사람에게 먼저 확인
- 새 라이브러리 추가 전 사람에게 확인
- 비밀 값(API 키, 엔드포인트) 커밋 금지. .env는 .gitignore
- 외부/AI 생성 에셋 추가 시 즉시 `ASSETS.md`에 출처·라이선스 기재
- 데스크톱 브라우저 우선

## 확정 명세 인덱스 (구현 전 해당 절 필독)

게임 명세는 RULES.md·LORE.md·ART.md에서 확정 상태다. 기억이나 추정으로 구현하지 말고,
작업 영역에 해당하는 절을 먼저 읽는다:

| 작업 영역 | 필독 문서 | 필독 스킬 (작업 전 로드) |
|---|---|---|
| 맵·이동·노드 배치 | RULES.md 0절(용어)·8절 | — |
| 캐릭터·판정·전투·함정·교섭 | RULES.md 1~6절 | — |
| 아이템·보스·엔딩·세이브 | RULES.md 7·9절 | — |
| GM 연동·폴백·stateChanges·프롬프트 | RULES.md 10절, LORE.md 7절, `prompts/` | — |
| UI 레이아웃·연출 | ART.md 인터페이스·연출 절, RULES.md 3절(선택지·자유행동·살펴보기) | frontend-design (Claude Code 내장) |
| 표시 계층 (나레이션 패널·발화 사이클·연출 타이밍) | docs/DISPLAY-SPEC.md (**확정 사양 — 구현 중 임의 변경 금지, 사양은 ali 소유**) | frontend-design (Claude Code 내장) |
| AI 프롬프트 엔진·프롬프트 조립·프로바이더 어댑터 | docs/AI-PROMPT-ENGINE.md · docs/AI-ENGINE-FLOW.md (decisions/0005), RULES.md 10절 | claude-api (Claude Code 내장) |
| GM 코어 ↔ 엔진 연동 (llmGmClient·Lambda) | docs/GM-ENGINE-INTEGRATION.md (요청·JSON 응답·이후 플로우) | claude-api (Claude Code 내장) |
| 게임 화면-스토어 연결 | docs/UI-STORE-GUIDE.md (selectPhase·액션 규약·렌더 함정) | — |
| 세계관·서사 텍스트 | LORE.md (단일 출처 — 다른 문서에 복사 금지, 참조만) | — |
| 커밋 (전 영역 공통) | 아래 커밋 규칙 절, WORKFLOW.md 커밋 게이트 | commit-format (`.claude/skills/`) |

스킬은 필요해질 때 추가하되, 추가하면 반드시 이 표에 등록한다 — 표가 스킬 사용 강제의
1차 장치다 (표에 있는데 로드하지 않고 작업하면 리뷰에서 지적 대상).

## 커밋 규칙 (커밋 히스토리 자체가 심사 대상)

- rewrite / force push / squash 금지
- 기능 하나당 커밋 하나. 빌드 깨진 상태로 커밋 금지
- 메시지 형식: `[영역] 요약` — 영역: game-core / ui / gm / prompt / infra / assets / docs
  - `gm`은 GM 계약·mock GM·세션 오케스트레이션(`src/gm/`), `prompt`는 AI 프롬프트 엔진
    (`packages/prompt-engine/`). 둘은 계층이 다르므로 영역도 나눈다
  - 이 형식은 **commit-msg 훅이 기계로 강제**한다 (`.githooks/commit-msg`, decisions/0006)
  - **클론마다 1회 활성화 필요**: `git config core.hooksPath .githooks`
    (git이 훅을 커밋으로 전파하지 않으므로 각자 실행해야 한다)
  - 거부되면 `/commit-format` 스킬로 메시지를 재생성한다. `--no-verify` 우회 금지
- AI 작성 커밋에는 해당 도구의 Co-authored-by 명시
- AI 산출물 반려 시 사유·수정 과정을 `decisions/`에 기록
- 커밋 전 사용자에게 확인 필수
- PR·이슈·리뷰 코멘트에서 팀원 지칭 시 `@` 멘션 금지 — 팀 핸들(ali·khai)은
  GitHub 계정이 아니라서 외부 동명 사용자가 태그된다. 이름만 표기

## Code Review Rules

리뷰 코멘트는 **한국어**로 작성한다. 지적은 우선순위를 붙인다:
P0(머지 차단급) / P1(수정 권장) / P2(참고).

### 보안·비밀 값 (P0)

- API 키, AWS Lambda 엔드포인트 URL, 토큰 등 비밀 값이 코드·문서·`session-state/`에
  포함되면 최우선으로 지적한다. 이 리포는 **공개 리포**다.
- 비밀 값은 `.env`(gitignore됨)로만 관리되어야 한다.

### 아키텍처 경계 (P1)

- 게임 규칙·d20 판정·상태 전이 로직은 `src/core/` 순수 TS에만 있어야 한다.
  React 컴포넌트나 Zustand 액션 본문에 게임 로직이 구현되면 지적한다.
- `src/core/` 안에 React·Zustand 등 UI 의존 import가 보이면 지적한다.
- `GMResponse` 인터페이스(`src/gm/`) 변경은 사전 승인 대상 — diff에 변경이 보이면
  승인 여부를 확인하라고 지적한다.
- GM(LLM) 호출이 실패·타임아웃일 때 폴백(사전 준비된 응답) 없이 에러로 끝나는
  경로를 지적한다. mock GM만으로 전체 플로우가 돌아야 한다.
- 랜덤이 필요한 core 로직(d20, 맵 생성)이 RNG를 인자로 주입받지 않고
  `Math.random()`을 직접 호출하면 지적한다 (시드 테스트 불가).
- core의 절차 생성·판정 로직에 **스펙 게이트 테스트**(RULES 절 번호를 인용하고 시드를
  대량 주입하는 vitest 테스트 — decisions/0004)가 없으면 지적한다.

### 범위·의존성 (P1)

- 확정 범위(던전 1개·3층·1·2층 층당 노드 10~15칸+3층 2칸, 인카운터 전투/함정 2종
  — 교섭은 항시 자유행동, 보스 1, 엔딩 2 — PROJECT.md·RULES.md 8절)를 넘는 기능
  추가를 지적한다.
- 새 npm 의존성 추가는 사전 승인 대상. package.json diff에 새 패키지가 보이면 확인을 요구한다.
- 게임엔진류(Phaser, PixiJS 등) 도입은 금지. 무거운 이펙트만 예외적으로 Canvas.

### React/TS 함정 (P1~P2)

- 치트·디버그·강제해금 기능이 `import.meta.env.DEV` 게이트 없이 프로덕션 경로에
  들어가면 지적한다 (P1). dev 플래그는 중앙 `src/lib/dev.ts`에 모여야 한다.
- 비동기 GM 응답이 도착 시점의 턴 검증 없이 상태에 반영되는 코드(늦게 온 응답이
  지나간 턴을 덮어쓰는 경우)를 지적한다 (P1).
- Zustand 셀렉터가 매 호출 새 객체/배열을 반환해 무한 리렌더를 유발하는 패턴 (P1).
- 파생 상태를 `useEffect` + `setState`로 동기화하는 패턴 — 렌더 중 계산으로 대체 (P2).
- discriminated union을 다루는 `switch`에 exhaustive 체크(`never`)가 없어
  새 유형 추가 시 누락될 수 있는 경우 (P2).
- `any`, non-null 단언(`!`) 남용 (P2).

### 지적하지 않는 것

- 미리 최적화 제안 금지: `React.memo`/`useMemo` 도포, 풀링, 가상화 등은
  Profiler 근거 없이는 권하지 않는다 (docs/CODING-GUIDE.md 원칙).
- 스타일 취향(세미콜론, 따옴표 등)은 lint가 잡는다 — 리뷰에서 다루지 않는다.
- 모든 export에 doc comment를 요구하지 않는다.

### 에셋·문서 (P2)

- 새 에셋 파일(이미지·사운드)이 `ASSETS.md`에 출처·라이선스 기재 없이 추가되면 지적한다.
- 외부/AI 생성 에셋은 생성 도구·프롬프트 기록도 필요하다.
