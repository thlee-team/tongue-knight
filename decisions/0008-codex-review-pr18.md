# 0008. PR #18 Codex 리뷰 반영 — 폴백 굴림 경로·캐시 키·라우팅 이력

- 날짜: 2026-08-04
- 결정자: ray (@anthropic-ai/sdk 승인은 사용자)
- 브랜치: ai-prompt-engine

## 상황

PR #18에 Codex 리뷰가 P1 5건을 달았다. 코드와 대조한 결과 3건은 실제 결함,
1건은 부분 타당, 1건은 사람의 승인이 필요한 정책 항목이었다.

## 선택지

각 지적을 ①수용 ②부분 수용 ③반박 중 하나로 처리한다.

## 근거

**1. 인카운터 폴백이 항상 `reject` — 수용 (가장 무거운 건).**
RULES.md 10절이 "인카운터 생성시 fallback 값도 함께 생성됨. 이 값을 이용함.
**verdict는 주사위 결과로 결정**"이라고 확정했고, khai의 `src/gm/types.ts`
`EncounterDetail.fallback` 주석도 같은 문장을 인용한다. 그런데 스키마가
`verdict: enum ['reject']`로 굳어 있어 **확정 명세를 정면으로 위반**했다.
LLM 장애 시 플레이어의 자유행동이 굴려보지도 못하고 잘리고 사용 횟수만 소모된다.

원래 이렇게 줄인 이유는 실호출에서 판정 스키마 전체를 중첩했을 때 응답이 잘렸기
때문이다(180초에 0개 생성). 그래서 되돌리는 대신 **주사위 경로에 필요한 최소 필드만**
받는다: `approve` + `diceRoll{required,stat,dc}` + `outcomes{success,failure}`.
stateChanges·leverage·rationale·difficulty는 넣지 않는다.

**2. 응답 캐시 키에 맥락이 빠짐 — 수용.**
키가 `fingerprint|driver|model|aux|prompt`뿐이라 `context`·스키마·effort·maxTokens가
달라도 같은 키가 된다. 게다가 적중 경로가 검증기를 실행하지 않아, 다른 맥락에서 만든
답이 검증 없이 채택된다. 키에 요청을 결정짓는 값을 전부 넣고, **적중한 값도 이번 호출의
검증기를 통과해야 쓰도록** 했다(통과 못 하면 적중을 버리고 정상 경로로).

**3. 라우팅된 드라이버의 이력이 세션에 안 돌아옴 — 수용.**
`RouteDecision.driver`로 다른 드라이버를 고르면 임시 `Conversation`을 만들어 쓰고
버린다. 그 턴은 세션 이력에서 사라져 다음 턴이 직전 GM 응답을 모른 채 진행된다.
현재 `d20Routes`는 `driver`를 설정하지 않아 잠재 결함이지만, 고치는 비용이 작다.

**4. 난이도 밴드를 패키지가 고정 — 부분 수용.**
"게임 규칙은 `src/core/`에만"이라는 AGENTS.md 조항을 그대로 적용하면 d20 프리셋 전체가
위반이 되는데, 프리셋을 패키지에 두는 것은 decisions/0005에서 확정한 구조다. 또한
`difficultyMatchesDc`는 DC를 정하지 않고 모델 응답의 **내적 모순만** 본다 —
실제 판정 결과는 여전히 core가 정한다. 그래서 "core로 옮겨라"는 수용하지 않는다.

다만 **주입 경계 지적은 타당하다.** 같은 파일의 다른 검증기는 전부 `ruleset`을 받아
주입값으로 검사하는데 이것만 모듈 상수를 썼다. `ruleset.dc.difficultyRanges`로
주입받고, 주지 않을 때만 SRD 관행값으로 떨어지게 고쳤다.

**5. `@anthropic-ai/sdk` 사전 승인 — 타당, 사용자 승인 받음.**
devDependency이고 엔진 패키지는 런타임 의존성 0(클라이언트 주입)이지만, 리포 정책상
새 라이브러리는 사전 승인 대상이 맞다. 사용자가 현행 유지로 승인했다.

## 결과

1. 인카운터 폴백은 `approve` + `diceRoll` + `outcomes`로 생성. `fallbackIsRollable`
   검증기가 생성 시점에 강제하고, 재요청해도 못 고치면 그 인카운터를 빼서
   core의 하드코딩 안전망이 받게 한다
2. 캐시 키에 prompt·role·context·aux·extraStable·schema·model·effort·maxTokens 전부 포함.
   적중값도 검증기를 통과해야 채택
3. 라우팅 턴의 이력을 원본 세션에 반영 (`remember: false`면 그대로 남기지 않음)
4. `difficultyMatchesDc(ruleset)` — 밴드 폭은 주입된 룰셋이 정한다
5. `@anthropic-ai/sdk` devDependency 유지 (승인됨)

### 리뷰가 짚지 않았지만 이 작업에서 드러난 것

폴백 스키마를 키우자 실호출에서 모델이 **요청하지 않은 노드를 지어내거나**
(`fallback-safe`, `f2-n6-alt`) **같은 노드를 두 벌 만들었다.** `completeCoverage`가
누락만 보고 초과·중복은 안 봐서 그대로 통과했다. 유령 노드는 core의 맵에 대응이 없어
영영 쓰이지 않고, 대신 진짜 노드가 밀려 빠진다.

`CRAFT_EXTRA_ITEMS`·`CRAFT_DUPLICATE_ITEMS`를 추가하고, 배치 프롬프트가 개수와 식별자
목록을 못 박도록 고쳤다. 이후 실호출 2회 모두 정합성 문제 0.

### 대가

시작 시간이 45.8초 → 69~75초로 늘었다(Haiku, 2회 실측). 폴백이 필드 4개를 더 만들고
검증기가 재요청을 더 걸기 때문이다. 규칙 준수가 우선이지만 시작 시간 목표(10~20초)와는
더 멀어졌다 — STATE-ray '막힌 것'의 3안 중 선택이 더 급해졌다.

## 검증

- `pnpm test` 412 통과 (게이트 15건 신설: 캐시 5 · 폴백/개수 10)
- `STRESS=1 SCALE=10` 46,000 케이스 오탐·미검출 0
- 실호출: 인카운터 3/3 전부 굴림 가능 폴백(40.7초) · 월드빌드 2회 정합성 0
