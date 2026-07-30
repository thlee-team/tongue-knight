# AGENTS.md

AI 게임마스터 기반 인터랙티브 픽션 RPG (React + TypeScript + Zustand + Vite).
프로젝트 규칙 상세: `CLAUDE.md`, `docs/PROJECT.md`, `docs/CODING-GUIDE.md`, `docs/WORKFLOW.md`.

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

### 범위·의존성 (P1)

- 확정 범위(던전 1개·3층·방 10~15칸, 인카운터 전투/함정/교섭 3종, 보스 1, 엔딩 2)를
  넘는 기능 추가를 지적한다.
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
