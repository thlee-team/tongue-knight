# 코딩 가이드 (React + TypeScript)

이건 "강제 규칙"이 아니라 **권장 가이드**입니다. 빠른 프로토타입에선 일부 어겨도 됨 — 다만 어긴 자리는 본인이 인지하고 있어야 합니다.

## 1. 권장 (지키면 좋은 것)

**구조**
- 게임 규칙·상태 전이·판정은 `src/core/` **순수 함수**로. React·Zustand 의존 금지 (CLAUDE.md 강제 규칙이기도 함)
- 데이터(몬스터 스탯, 인카운터 템플릿, 밸런스 테이블, 드랍 테이블)는 로직과 분리된 데이터 모듈로 (`as const` 상수 or JSON) — Unity의 ScriptableObject 분리와 같은 의도
- 다형 동작은 **discriminated union + exhaustive switch**로 (인카운터 3종, GM verdict 3종에 딱 맞음).
  `switch`의 `default`에서 `never` 체크를 걸어 새 유형 추가 시 컴파일러가 누락을 잡게 할 것
- 랜덤이 필요한 로직(d20, 맵 생성)은 **RNG를 인자로 주입** — 시드 고정 테스트와 리플레이가 가능해짐

**React / 상태**
- 게임 진행 상태(맵, HP, 인벤토리, 플래그)는 Zustand 스토어에. 컴포넌트는 표시와 입력만
- 스토어 액션은 얇게: 상태 전이 계산은 `src/core/` 함수를 호출하고 결과만 반영
- 스토어 구독은 **셀렉터로 좁게** (`useStore(s => s.hp)`) — 통째 구독은 매 변경마다 리렌더
- 파생 값(남은 HP 비율, 이동 가능 칸)은 렌더 중 계산. `useEffect` + `setState`로 동기화하지 말 것

**TypeScript / 명명**
- `any` 회피, non-null 단언(`!`) 남발 회피. 좁히기(narrowing)로 해결
- 컴포넌트 `PascalCase`, 함수·변수 `camelCase`, 타입 `PascalCase`, 전역 상수 `UPPER_SNAKE_CASE`
- 파일명은 kebab-case 통일 (shadcn/ui가 이미 `button.tsx` 스타일)
- `as const`, `readonly` 적용 가능한 곳에 적용. 게임 상태는 불변 업데이트

**비자명한 동작 주석**
- "왜 이렇게 했는지" 비자명한 것만 짧게 주석. 코드가 자명하면 주석 없음
- 모든 export에 doc comment 강제하지 않음

## 2. 회피 (자주 발생하는 함정)

**DOM 직접 조작**
- `document.querySelector`, 수동 DOM 수정 — React 상태로 표현. ref는 포커스·스크롤·Canvas 등 진짜 필요한 곳만

**useEffect 남용**
- 파생 상태 계산, 이벤트 응답을 effect로 처리하는 패턴 — 각각 렌더 중 계산, 이벤트 핸들러로
- effect가 필요한 건 외부 시스템 동기화(타이머, 구독, GM 요청)뿐이라고 생각할 것

**리렌더 함정**
- 셀렉터가 매번 새 객체/배열을 반환하면 무한 리렌더 (`useStore(s => ({a: s.a}))` 금지 — 개별 선택 또는 `useShallow`)
- 렌더마다 새 객체·배열·함수를 만들어 memo를 깨는 것 — 단, memo 자체를 미리 도포하지 말 것 (3절)

**비동기/생명주기**
- GM 응답(LLM 호출)이 늦게 도착했을 때 **이미 지나간 턴에 반영되는 것** — 요청에 턴 ID를 태그하고 stale 응답은 버릴 것
- 언마운트된 컴포넌트에서 setState — 비동기 후속 처리는 스토어 액션으로 (컴포넌트 수명과 분리)
- StrictMode에서 effect가 2회 실행됨 — 이때 깨지는 코드는 클린업 누락 신호

**일반**
- 불필요한 폴링(`setInterval`로 상태 감시) — 상태 구독·이벤트 기반으로
- 애니메이션 상태와 게임 상태 섞지 말 것 — 게임 결과는 core가 즉시 확정, Framer Motion은 연출만 담당
- 게임엔진·무거운 라이브러리 도입 금지, 무거운 이펙트만 예외적으로 Canvas (CLAUDE.md 강제 규칙)

## 3. 측정 후 도입 (미리 최적화 금지)

다음은 React DevTools Profiler / 브라우저 성능 탭이 실제 문제를 가리킬 때만:
- `React.memo`, `useMemo`, `useCallback` 도포
- 리스트 가상화, 코드 스플리팅(lazy import)
- DOM 연출 → Canvas 전환, Web Worker
- 번들 사이즈 최적화

작은 게임에선 미리 최적화 금지 — Profiler가 문제를 가리킬 때만.

## 4. 아키텍처 선택 (대부분 결정됨 — decisions/ 참조)

- **상태**: Zustand 통일. Context/Redux 등 다른 상태 라이브러리 섞지 말 것
- **스타일**: Tailwind 통일. CSS Modules·CSS-in-JS 섞지 말 것. UI 프리미티브는 shadcn/ui (`src/components/ui/`)
- **라우팅**: 단일 화면 SPA — 라우터 도입하지 않음 (범위 제한). 화면 전환은 상태로 표현
- **에셋**: `src/assets/` import 기본. 추가 시 `ASSETS.md`에 출처·라이선스 즉시 기재
- **GM 통신**: `src/gm/`에 격리. LLM 연동 전까지 mock GM으로 전체 플로우가 돌아야 하고, 실전에서도 실패 시 mock 응답으로 폴백
- 이 결정을 바꾸려면 `decisions/`에 기록 후 변경

## 5. 개발 전용 기능 게이트 (이건 강제)

치트·강제해금·디버그 토글 등 개발 전용 동작은 반드시 **`import.meta.env.DEV`로 게이트**한다
— 프로덕션 빌드에 새어나가지 않도록 (Vite가 릴리즈 빌드에서 분기를 데드 코드로 제거).

- dev 파라미터는 코드 곳곳에 흩뿌리지 말고 **중앙 `src/lib/dev.ts` 한 곳**에 모은다.
  릴리즈에선 `null`이 되게 하고, 읽기는 옵셔널 체이닝으로:

  ```ts
  // src/lib/dev.ts — 개발 전용 플래그 중앙 관리
  export const dev = import.meta.env.DEV
    ? { godMode: false, revealMap: false, alwaysRoll: null as number | null }
    : null

  // 사용처
  const roll = dev?.alwaysRoll ?? rollD20(rng)
  ```

- localStorage·URL 파라미터로 켜는 치트도 반드시 이 게이트 안쪽에서만 읽는다

## 6. 테스트

- `src/core/` 순수 함수(판정, 맵 생성, 상태 전이)는 vitest 단위 테스트 **권장** — RNG 주입 덕에 시드 고정으로 결정적 테스트 가능
- UI·연출·체감은 브라우저에서 직접 확인
- "동작할 것 같다"가 아니라 **"사용자가 확인했음"이 완료 기준**
