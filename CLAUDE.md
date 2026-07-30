# CLAUDE.md

AI 게임마스터 기반 인터랙티브 픽션 RPG, 핵심 판정 시스템은 D&D 스타일 d20 판정.
기획·범위·해커톤 제약은 **docs/PROJECT.md**, 작업 사이클·파일 변경 정책·절차는
**docs/WORKFLOW.md 참조** (작업 전 필독).

사용자에게는 항상 **한국어 존댓말**로 답한다.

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
```

## 컨벤션

- 코딩 스타일·함정·최적화 기준은 **docs/CODING-GUIDE.md** (권장 가이드, 어긴 자리는 인지할 것)
- 세션 인수인계는 `session-state/STATE-<user>.md`로 추적 (훅이 자동 로드).
  규칙은 **docs/SESSION-STATE.md** — 큰 작업 완료 시 갱신 제안, 갱신은 작업 커밋에 포함
- 게임 규칙·상태·판정은 `src/core/`의 순수 함수로. 컴포넌트에 게임 로직 금지
- LLM 연동 전까지 mock GM으로 전체 플로우가 돌아야 함
- GMResponse 인터페이스 변경 시 사람에게 먼저 확인
- 새 라이브러리 추가 전 사람에게 확인
- 비밀 값(API 키, 엔드포인트) 커밋 금지. .env는 .gitignore
- 외부/AI 생성 에셋 추가 시 즉시 `ASSETS.md`에 출처·라이선스 기재
- 데스크톱 브라우저 우선

## 커밋 규칙 (커밋 히스토리 자체가 심사 대상)

- rewrite / force push / squash 금지
- 기능 하나당 커밋 하나. 빌드 깨진 상태로 커밋 금지
- 메시지 형식: `[영역] 요약` — 영역: game-core / ui / gm / infra / assets / docs
- AI 작성 커밋에 `Co-authored-by: Claude <noreply@anthropic.com>` 명시
- AI 산출물 반려 시 사유·수정 과정을 `decisions/`에 기록
- 커밋 전 사용자에게 확인 필수