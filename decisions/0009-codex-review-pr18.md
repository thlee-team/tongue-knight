# 0009. PR #18 Codex 리뷰 반영 — 폴백 굴림 경로·캐시 키·라우팅 이력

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

---

## 2차 리뷰 (2026-08-04) — 신규 P1 3건

푸시 후 Codex가 재리뷰했고 3건이 더 나왔다. **셋 다 실제 결함**이었다.

**6. 스키마 자체가 검증되지 않음 — 수용 (가장 날카로운 지적).**
`parseJsonResponse`는 JSON 문법만 본다. `required`·타입·`additionalProperties` 같은
스키마 제약은 아무도 확인하지 않았다. Anthropic 드라이버는 프로바이더가 형태를 보장하지만
**mock 드라이버와 스텁은 그렇지 않다.** "mock GM만으로 전체 플로우가 돌아야 한다"
(AGENTS.md)는 요건이 거짓이 되는 지점이다.

증거가 이 리포 안에 있었다: `worldbuild.test.ts`의 `BRIEF` 픽스처는 `floors[].theme`·
`boss.role`·`boss.belief`·`cracks[].label`이 전부 빠진 스키마 위반인데 정상 생성물로
통과하고 있었다. 내가 쓴 픽스처다.

`prompt/schema.ts`에 구조 검증을 추가했다. 완전한 JSON Schema 구현이 아니라 **이 엔진이
실제로 내보내는 부분집합**(type/required/properties/additionalProperties/items/enum)만
본다 — 프로바이더가 강제하는 것을 흉내 내는 안전망이다. 파싱 직후·`transform` 전에 돌고,
위반은 재요청 사유가 된다. 사유는 12건에서 끊는다(형태가 통째로 어긋나면 재요청 프롬프트가
망가진다).

부수 효과로 룰마스터 검증기보다 **먼저** 걸리는 위반이 생겼다(폴백의 verdict·diceRoll
누락 등). 어느 계층이 잡든 결과는 같으므로 테스트를 그에 맞췄고, 스키마로 표현할 수 없는
것(DC 범위, 빈 문자열)이 도메인 검증기 몫으로 남는다는 것을 테스트로 못 박았다.

**7. AbortSignal을 요청 본문에 넣음 — 수용.**
`client.messages.create(params)` 한 인자로 부르면서 `params.signal`에 넣고 있었다. SDK는
두 번째 인자(요청 옵션)로 받는다. 그래서 중단·타임아웃이 HTTP 요청을 실제로 취소하지
못했고, 모르는 본문 필드를 거부하는 환경에서는 400이 날 수 있었다.

**8. `system` 역할 메시지를 messages에 그대로 넣음 — 수용.**
`AskInput.role`이 `'system'`을 허용하는데 Messages API의 `messages`는 user·assistant만
받는다. 시스템 프롬프트 쪽으로 올리되 **안정 구간 블록 뒤에 별도 블록으로** 붙였다 —
앞에 합치거나 한 덩어리로 이으면 캐시 프리픽스 바이트가 매 턴 달라져 프롬프트 캐시가
통째로 깨진다. 이건 리뷰가 짚지 않은 부분이고 테스트로 고정했다.

### 검증

- `pnpm test` 593 통과 (신설 게이트: 구조 검증 11 · 드라이버 8 · GM 연동 8)
- `pnpm build` 통과. 브라우저 번들에 키·SDK·엔진 코드 유출 0건

---

## 3차 — 실호출 풀 플레이에서 드러난 것 (2026-08-04)

`src/gm/llmGmClient.ts`를 만들어 실제 GM 엔진 경유로 게임 한 판을 돌렸다. **오프라인
테스트가 전부 통과하는 상태에서 실호출은 거의 전부 폴백으로 돌고 있었다.**
증상은 "GM이 밋밋한 문구로 대답한다" 하나뿐이라 원인 특정에 계측이 필요했다.

### 원인 1 — API가 스키마를 거부하고 있었다 (판정 턴이 100% 실패)

```
400 {"type":"error","error":{"type":"invalid_request_error",
     "message":"Schema is too complex."},"request_id":"req_011Cdhid…"}
```

그 400이 **180초 뒤에** 온다. 판정 턴은 실제 Claude로 **한 번도 성공한 적이 없었고**,
매번 `session.ts`의 하드코딩 폴백이 나갔다. DC가 항상 12였던 것이 증거다(FALLBACK_DC=12).

스키마를 계단식으로 키우며 경계를 찾았다 (Haiku 4.5):

| 스키마 | 결과 |
|---|---|
| verdict+narration | 6.3초 정상 |
| +diceRoll | 6.4초 정상 |
| +difficulty+outcomes | 17초 정상 |
| +rationale+leverage(중첩)+attitudeDelta+stateChanges | **180초 → 400** |

`stateChanges`는 애초에 판정 턴에 필요가 없었다 — core는 굴림 결과 통보 턴에서만
적용한다(`applyChangesWithRejudge`는 `resultResponse`에 대해 돈다). 그쪽으로 옮기고
`leverage` 중첩 객체를 `leverageImpact`·`dcAdjustment`로 폈다. → 판정 8.6초 정상.

### 원인 2 — 우리 검증기가 정상 응답을 반려하고 있었다 (결과 통보 턴)

API 실패가 아니었다. `[turn-fail] dice-result: TONE_TOO_LONG(narration)`.

LORE.md 7절은 "평상시 2~3문장, **새로운 장소·이벤트·전투 결과는 최대 5문장**"이라고
정했는데, 어댑터가 결과 통보 턴에 `aux.event`를 표시하지 않아 평상시 상한(3문장)으로
재고 있었다. 모델은 규칙대로 4~5문장을 썼고 검증기가 반려했다. 명세를 어긴 쪽은 우리다.

`aux.event = true`로 표시하고, 프롬프트에도 상한을 명시했다(말해주지 않으면 넘겨 쓰고
재요청 한 번을 더 쓴다).

### 결과 (실측, Haiku 4.5)

- 판정 턴 **180초 실패 → 6~11초 정상**. DC가 10·12·13으로 갈리며 GM이 실제로 판단한다
- 결과 통보 서술이 게임에 도달한다 (이전에는 전부 하드코딩 문구)
- 3턴 연속 폴백 0건

### 남은 것

`GM_TIMEOUT_MS`가 10초인데 판정 턴이 6~11초라 **경계에 걸린다**(3턴 중 1턴 초과).
값 조정은 `session.ts` 정책이라 khai와 협의 대상 (ray-0804l).

### 재발 방지

- `scripts/live-schema.test.ts` — 엔진이 내보내는 스키마 8종이 API에 받아들여지는지 실호출
- `scripts/live-playthrough.test.ts` — **하드코딩 폴백 문구가 나오면 실패**한다.
  이 단언이 없어서 1차 실호출에서 "테스트 통과 + 전부 폴백"을 놓쳤다
- 어댑터가 실패 사유를 `onProgress('turn-fail', …)`로 흘린다 — 게임에서도 원인이 보인다
- 오프라인 조기 경보: 판정 스키마 노드 수 상한

---

## 4차 — 생성 누락의 진짜 원인 (2026-08-04)

실호출에서 인카운터 9개 중 **5개가 빠져** mock으로 메워지고 있었다. 원인 계측을 위해
실패 사유를 `onProgress('craft-fail', …)`로 흘리게 했더니 한 줄로 드러났다:

```
[craft-fail] encounter: CRAFT_DUPLICATE_ITEMS · CRAFT_DUPLICATE_ITEMS · …(5건)
```

**내가 오늘 아침에 넣은 검증기가 원인이었다.** 모델이 같은 노드를 두 벌 담는 일이
잦은데(9건 중 5건), 중복을 반려하면 재요청 한 번을 쓰고 그래도 반복되면 **그 노드를
통째로 잃는다.** 중복은 버리면 그만인데 거부한 것이 잘못이다 — 빈 자리가 훨씬 나쁘다.

정리를 검증 앞으로 옮겼다(`keepRequested`): 요청한 id만, 하나씩 남긴다. 지어낸 id도
여기서 걸러진다. 그러고도 없으면 그때 `completeCoverage`가 재요청한다.

### 함께 나온 것 — 보스 노드가 생성 요청에서 빠져 있었다

`toSkeleton`이 `request.encounters`만 옮기고 `request.boss.nodeId`를 넣지 않았다.
`types.ts`가 "보스 노드 — 보스 intro·준비 폴백 생성 대상"이라고 명시했는데도
**클라이맥스인 보스전이 매번 mock 폴백으로** 돌고 있었다.

### 결과 (실측, Haiku 4.5)

생성 누락 0 · 정합성 문제 0 · 굴림 가능한 폴백 9/9 · 턴 폴백 0건.
판정 턴 11.6초.

### 교훈

검증기는 **고칠 수 있는 것만** 반려해야 한다. 버리면 되는 것(중복·지어낸 id)을
반려하면 재요청 비용을 쓰고 결국 콘텐츠를 잃는다. 그리고 실패는 조용히 사라지면 안 된다 —
`craft-fail`·`turn-fail`을 흘리지 않았다면 이 원인들을 특정하지 못했다.
