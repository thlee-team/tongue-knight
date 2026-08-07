# AI-PROMPT-ENGINE.md — 프롬프트 엔진 명세

> **상태: 확정.** `packages/prompt-engine/` 구현의 단일 출처.
> 결정 배경은 `decisions/0005-ai-prompt-engine.md`.

## 0. 이 패키지가 하는 일 (경계)

**프롬프트가 들어오면, 호출자가 요구한 포맷에 맞는 답변을 낸다.** 그게 전부다.

게임을 알지 못한다. 룰·세계관·스키마·검증기를 전부 **주입받고**, `sessionId`로 대화
맥락을 유지하며 AI를 호출해 검증된 응답을 돌려준다.

```
gameStore (Zustand)              ← khai
    ↓
src/gm/session.ts                ← khai: GM 프로토콜 오케스트레이션
    ↓  GmClient 계약 (src/gm/types.ts — 변경 시 사전 승인)
src/gm/mockGm.ts | llmGmClient   ← 어댑터
    ↓
packages/prompt-engine           ← 이 문서
```

| 담당 | 주체 |
|---|---|
| 게임 규칙·판정·상태 전이·주사위 | `src/core/` |
| 설득 사이클·폴백 선택·재판단 결정 등 GM 프로토콜 | `src/gm/session.ts` |
| **프롬프트 조립 · 세션 맥락 · 프로바이더 호출 · 구조화 출력 · 검증 실행 · 재요청** | **프롬프트 엔진** |

엔진은 게임 상태를 소유하지 않는다. 소유하는 것은 **대화 맥락**뿐이다.

## 1. API

```ts
const engine = createPromptEngine({
  driver,                  // 프로바이더 (필수)
  drivers,                 // 추가 드라이버 — 라우팅으로 선택
  stable,                  // 모든 세션이 공유하는 공통 컨텍스트 (캐시 프리픽스)
  skills,                  // 지연 로드 지침
  routes,                  // 요청 성격별 모델·effort 라우팅
  policy,                  // maxRetries, historyTurns, concurrency, now …
  cache,                   // 응답 재사용 캐시
  onUnstable,              // 안정 구간 오염 시 warn | throw | ignore
})

const session = engine.session({ sessionId, stable, skills, meta })

const r = await session.ask({
  prompt,                  // 필수 — 이번 턴 지시·유저 입력
  turnId,                  // 늦게 온 응답 폐기용. 응답에 에코된다
  schema, schemaName,      // 구조화 출력 (요구 포맷)
  validators,              // 주입 검증기
  context,                 // 추가 맥락 (문자열 | 배열 | 섹션)
  aux,                     // 보조 맥락 (구조화). 검증기에도 전달된다
  extraStable,             // 이번 턴만 안정 구간에 덧댐
  role, remember,          // 'user'|'system' / 이력에 남길지
  fallback,                // 최종 실패 시 반환값
  maxRetries, maxTokens, model, effort, cache, signal,
  kind, skills,            // 라우팅 태그 / 강제 로드 스킬
  transform,               // 검증 전 후처리
})
// → { ok, value, source, sessionId, turnId, violations, attempts,
//     usage, elapsedMs, raw, skillsLoaded, route, cached, error }

await session.batch([...])                 // 동시성 상한 안에서 병렬
session.history() / snapshot() / restore() / clear()
engine.ask({...})                          // 세션 없이 1회성
```

`source`: `llm` | `llm-retried` | `fallback` | `error`

## 2. 처리 흐름

```
ask()
 ├ 라우팅 결정 (kind → model/effort/maxTokens/driver)
 ├ 스킬 선택 (always는 안정 구간, match/requested는 변동 구간)
 ├ 프롬프트 조립  system = 안정 구간 / messages = 이력 + [스킬·context·aux·prompt]
 ├ 응답 캐시 조회 (remember:false 인 결정론적 질의만)
 ├ driver.send
 ├ 파싱 (schema 있으면 JSON — 코드펜스·설명 혼입 흡수)
 ├ 검증기 실행 → 위반이 있으면 사유를 붙여 재요청 (maxRetries)
 └ 최종 실패 → fallback → 없으면 ok:false
```

**실패한 응답과 재요청은 세션 이력에 남지 않는다.** 맥락 오염 방지.
드라이버 장애·`refusal`은 재요청하지 않고 바로 폴백으로 간다.

**구조 검증(`checkSchema`)은 파싱 직후, `transform` 전에 돈다.** 네이티브 구조화 출력을
강제하는 드라이버(Anthropic)는 프로바이더가 형태를 보장하지만 mock·스텁은 그렇지 않다.
"mock GM만으로 전체 플로우가 돌아야 한다"(AGENTS.md)를 지키려면 필수 필드 누락·타입
불일치도 재요청으로 이어져야 한다. `transform` 뒤에 검사하면 게임 형태로 바뀐 값을
원본 스키마와 대조하게 되므로 순서가 중요하다.

## 3. 프롬프트 레이어와 캐싱

캐싱은 바이트 단위 프리픽스 일치로 동작하므로 **안정/변동 구간을 타입으로 분리**한다.

```
── 안정 구간 (system, 캐시 대상) ─────
1. 출력 계약 / 판정 절차
2. 룰셋 렌더 / 난이도 밴드 / 서술 규약
3. 세계관·시나리오
4. always 스킬 본문 + 스킬 인덱스
── 변동 구간 (messages) ─────────────
5. 대화 이력
6. 선택된 스킬 본문 → context → aux → prompt
```

안정 구간에 타임스탬프·epoch·UUID가 섞이면 `findStabilityIssues`가 잡아 경고하거나
(`onUnstable: 'throw'`) 생성 시점에 막는다. `stableFingerprint()`로 지문을 비교한다.

**Lambda는 프롬프트를 재조립하지 않는다** — 재조립하면 바이트가 달라져 캐시가 깨진다.

Claude 최소 캐시 프리픽스: Opus 5 = 512 / Sonnet 5 = 1024 / **Haiku 4.5 = 4096** 토큰.

## 4. 속도 최적화 장치

실측으로 정한 것들이다. 바꿀 때는 벤치를 돌려 회귀를 확인한다.

```bash
LIVE=1 pnpm vitest run scripts/live-bench.test.ts       # 턴 지연
LIVE=1 pnpm vitest run scripts/live-worldbench.test.ts  # 시작 생성 구성별
LIVE=1 pnpm vitest run scripts/live-timeline.test.ts    # 호출 단위 타임라인
LIVE=1 pnpm vitest run scripts/live-quality.test.ts     # 전 구간 품질 (속도 아님)
```

### 지연을 정하는 것

**출력 토큰 수다.** claude-sonnet-5에서 약 50 tok/s에 요청당 고정 비용 5~8초가 붙는다.
그래서 효과가 큰 순서는 이렇다:

1. 안 쓰는 출력을 안 만들기
2. 기다려야 하는 것과 아닌 것을 같은 응답에 묶지 않기
3. 꼬리(가장 느린 한 건) 자르기

호출 수를 줄이거나 동시성을 올리는 것은 거의 효과가 없다.

| 장치 | 효과 (Sonnet 5 실측) |
|---|---|
| **판정 턴 확장 사고 OFF + effort low** | 턴 29초 → 10초. 재요청·실패도 함께 감소 |
| **결과 통보 호출 제거** (outcomes 재사용) | 턴 왕복 2→1회. 22.2초 → 8.9초 |
| **해석과 페르소나·묘사 겹치기** | 시작 생성 74.8초 → 40.4초 |
| **해석 3분할** (무대 / 보스 / 문장) | 45.1초 → 33.6초. 편차도 함께 감소 |
| **계약이 안 쓰는 인카운터 필드 제거** | 인카운터 출력 5,700 → 4,300토큰 |
| **느린 호출 헤지** | 최악값 절단. 먼저 *성공한* 쪽을 쓴다 |
| **길이 위반을 반려 대신 잘라내기** | 재요청 제거. 전 구간 1차 준수율 100% |
| 안정 프리픽스 캐싱 | 매 턴 룰·세계관 재처리 제거 |
| 스킬 지연 로드 | 인덱스만 상주, 본문은 필요할 때만 |
| 라우팅 | 턴 판정과 월드 생성을 다른 모델·effort·사고 설정으로 |
| 배치 | 동시성 상한 안에서 병렬 (월드 생성 fan-out) |
| 응답 캐시 | 결정론적 질의 재호출 제거 |
| 구조화 출력 | 파싱 재시도 제거 |

**해석 3분할**은 이렇게 나뉜다. 생성이 기다리는 것은 무대·보스뿐이다:

```
무대 (층·금지·소품) ─┬─▶ 인카운터·묘사
보스 (균열)          ─┴─▶ 단서
문장 (제목·목표·프롤로그)   화면에만 쓰인다. 아무도 기다리지 않는다
페르소나·묘사               원문만으로 만든다. 처음부터 같이 출발
```

프롤로그가 해석 출력의 약 30%인데 `scenarioSections`는 그걸 쓰지 않는다. 떼어내면
인카운터가 24초가 아니라 13초에 출발한다.

**실행 편차가 크다** — 같은 코드로 시작 생성 26~49초, 판정 턴 7~14초. 시간대에 따라
중앙값이 30~35초를 오간다. 한 판으로 판단하지 말고 5회 이상 중앙값을 보고, 개선 여부는
**같은 세션에서 전후를 재라.**

**효과가 없어 되돌린 것** — 같은 실수를 반복하지 않기 위해 남긴다:

- 해석을 **같은 크기의** 두 축으로 쪼개 동시 호출 → 각 축이 20초로 전체와 같았다.
  쪼개기가 값을 하려면 **한쪽이 확실히 작아야** 한다(무대 480토큰 vs 합본 1,190토큰).
  균등 분할은 양쪽 다 원래 길이에 가깝게 나온다
- 배치 동시성 8 → 24 → 이득 없음. 동시성은 병목이 아니다
- 배치 청크 1 → 3 → 오히려 느려짐. 응답이 길어지면 그만큼 오래 걸린다
- 확장 사고만 단독으로 끄기 → 45.1 → 40.7초, 4초뿐. 출력 길이를 안 줄이면 한계가 있다

### 정확도 레벨 (`presets/d20/quality.ts`)

지연을 만드는 값이 라우팅·정책·`buildWorld` 인자에 흩어져 있으면 "빠르게" 한 번 하려고
세 군데를 손봐야 하고, 손보다 만 조합이 남는다. 레벨 하나로 묶는다.

| | `fast` | `balanced` (기본) | `accurate` |
|---|---|---|---|
| 판정 턴 effort · 확장 사고 | low · 끔 | low · 끔 | high · 켬 |
| 생성 effort · 확장 사고 | low · 끔 | medium · 끔 | high · 켬 |
| 검증 위반 재요청 | 1회 | 2회 | 2회 |
| 배치 청크 | 1 | 1 | 1 | 
| 해석 쪼개기 | 함 | 함 | **안 함** (층 테마와 보스가 서로를 본다) |
| 느린 호출 헤지 | 켬 | 켬 | **끔** (재현성) |

레벨은 바닥값이고 개별 지정이 항상 이긴다. **모델은 이 손잡이에 없다** — 모델 교체는
비용이 배로 뛰는 결정이라 부수효과로 일어나면 안 된다.

**런타임 MCP는 쓰지 않는다** — 브라우저에 클라이언트가 없고 턴당 1왕복 구조에 지연만
더한다. 외부 도구가 필요하면 드라이버 레벨에서 지원 프로바이더에 한해 붙인다.

## 5. 드라이버

| id | 상태 | 구조화 출력 | 캐싱 |
|---|---|---|---|
| `anthropic` | **완제품** | `output_config.format` json_schema | `cache_control: ephemeral` |
| `mock` | **완제품** (1급 드라이버) | 스크립트 | — |
| `openai` | 스텁 | 미검증 | 미검증 |
| `google` | 스텁 | 미검증 | 미검증 |

전부 **클라이언트를 주입받는다** — 패키지는 SDK에 의존하지 않는다(런타임 의존성 0).
API 키는 이 패키지를 통과하지 않고 Lambda에만 있다.

Anthropic 기본값: `claude-opus-5`, `max_tokens` 16000, `thinking: adaptive`.
`max_tokens`에 사고 토큰이 포함되므로 서술 길이만 보고 잡으면 응답이 잘린다.

**OAuth 토큰(`sk-ant-oat…`)은 `authMode: 'oauth'`를 넘겨야 한다.** 첫 system 블록이
Claude Code 고정 문구여야 상위 모델이 열리고, 없으면 `429 rate_limit_error`로 거부된다 —
코드가 오해를 부른다(한도 초과가 아니라 거절이다). Haiku만 예외적으로 통과해서
"Haiku 전용 토큰"으로 오진하기 쉽다. API 키에는 붙이지 않는다.

## 6. d20 프리셋 (`presets/d20`)

엔진 코어는 게임 규칙을 모른다. d20 계열을 붙일 때 쓰는 **선택적 프리셋**이다.

- `D20Ruleset` — 능력치·판정·DC·클램프·인벤토리·서술 상한·기능 플래그·금지 개념
- `d20StableSections(ruleset)` — 룰셋 → 프롬프트 섹션
- `adjudicationSchema(ruleset)` — 룰셋 → 구조화 출력 스키마
- `d20GmValidators(ruleset)` — 룰마스터 역할 검증기 세트

### 룰마스터 역할 불변식

d20에서 GM은 **판정자이지 해결자가 아니다.** 검증기가 이 경계를 기계로 지킨다.

| 코드 | 검사 |
|---|---|
| `ROLE_APPROVE_NEEDS_ROLL` | 승인했으면 diceRoll(required=true) 필수 |
| `ROLE_REJECT_HAS_ROLL` | 거절했으면 diceRoll 금지 |
| `ROLE_RESOLVES_OUTCOME` | 서술로 성패를 확정하지 않음 (`aux.phase='narrate'`면 허용) |
| `ROLE_SKIPS_CHECK` | 판정 절차를 생략하지 않음 |
| `ROLE_DECIDES_FOR_PLAYER` | 플레이어의 선택을 대신 정하지 않음 |
| `RULE_UNKNOWN_ABILITY` / `RULE_DC_OUT_OF_RANGE` / `RULE_DC_NOT_INTEGER` | 룰셋 정합 |
| `RULE_CLAMP_EXCEEDED` / `RULE_UNKNOWN_STATE_KEY` / `RULE_STATE_NOT_NUMBER` | 상태 변화 한계 |
| `RULE_ITEMS_SHAPE` / `RULE_INVENTORY_OVERFLOW` | 아이템 형태·상한 |
| `RULE_FORBIDDEN_CONCEPT` | 룰셋에 없는 개념 유입 (다른 규칙서 침범) |
| `ROLE_DIFFICULTY_MISMATCH` | 말한 난이도와 DC가 어긋남. 폭은 **주입된 룰셋**(`dc.difficultyRanges`)이 정한다 |
| `TONE_TOO_LONG` / `TONE_META` / `TONE_EMPTY` | 서술 규약 |
| `CRAFT_MISSING_ITEMS` / `CRAFT_EXTRA_ITEMS` / `CRAFT_DUPLICATE_ITEMS` | 배치 생성이 요청한 항목을 **빠짐없이, 그것만, 하나씩** 만들었는가 |
| `WB_FALLBACK_NO_OUTCOMES` | 생성된 폴백에 성공·실패 서술이 없음 (굴림 결과를 서술할 수 없다) |

모든 위반에 재요청용 교정 지시(`fix`)가 붙는다.

### 생성된 폴백은 주사위를 탄다

RULES.md 10절이 "인카운터 생성시 fallback 값도 함께 생성됨 … verdict는 주사위 결과로
결정"이라고 정했다. 따라서 인카운터 폴백은 `approve` + `diceRoll` + `outcomes`로 만든다.
`reject`로 굳히면 LLM 장애 시 플레이어의 자유행동이 굴려보지도 못하고 잘리고 사용 횟수만
소모된다. 판정 스키마 전체를 중첩하면 응답이 잘리므로(실호출로 확인) 주사위 경로에 필요한
최소 필드만 받고, 나머지는 `fallbackIsRollable` 검증기가 생성 시점에 강제한다.

## 7. 설정 주입 (.env)

`.env.example`을 `.env`로 복사해 채운다. `.env`는 커밋되지 않는다.

- **키는 서버(Lambda) 전용.** `VITE_` 접두사를 붙이면 브라우저 번들에 노출되므로 절대 금지
- 클라이언트가 아는 것은 `VITE_GM_RELAY_URL`(Lambda 함수 URL)뿐
- `VITE_GM_MODE=mock`(기본)이면 LLM 없이 mock 드라이버로 전체 플로우가 돈다

## 8. 검증 현황

`pnpm test` — 622 tests / 43 files 통과 (엔진 외 팀 전체 포함).

| 파일 | 대상 | 케이스 |
|---|---|---|
| `src/gm/ruleMaster.test.ts` | **d20 룰마스터 역할** (메인) | 112 (유효 응답 시드 fan-out 300회 포함) |
| `packages/prompt-engine/src/engine.test.ts` | 엔진 코어 (헤지 포함) | 65 |
| `packages/prompt-engine/src/presets/d20/quality.test.ts` | 정확도 레벨 단조성·우선순위 | 8 |
| `packages/prompt-engine/src/prompt/schema.test.ts` | 구조 검증 게이트 (mock 경로 형태 강제) | 11 |
| `packages/prompt-engine/src/provider/anthropic.test.ts` | 드라이버가 SDK에 넘기는 모양 | 8 |
| `packages/prompt-engine/src/presets/d20/worldbuild.test.ts` | 생성된 폴백·항목 개수·서술 길이 (RULES 10절) | 14 |
| **`src/gm/llmGmClient.test.ts`** | **GmClient 계약 적합성 + 풀 플로우 배선** | 13 |
| `src/gm/scenarioInjection.test.ts` | 룰·세계관 주입 | 27 |
| `src/gm/fullPlaythrough.test.ts` | 풀 시나리오 (시작→클리어) | 10 (시드 20판 반복) |
| `scripts/stress-eval.test.ts` (`STRESS=1`) | 검증기 오탐·미검출 | 46,000 |
| `scripts/live-*.test.ts` (`LIVE=1`) | 실호출 — 생성 · 판정 품질 · 속도 · **전 구간 품질** | — |

### 오프라인 테스트가 못 잡는 것

실호출에서만 드러난 결함들이다. 전부 오프라인 스위트를 통과한 채로 새고 있었다:

| 결함 | 어떻게 드러났나 |
|---|---|
| `400 Schema is too complex.` (180초 후) | DC가 항상 12(= 폴백 DC)인 것이 유일한 단서였다 |
| 굴림 결과에 판정 스키마를 보냄 → 매번 반려 | 하드코딩 폴백 문구가 플레이어에게 나갔다 |
| 에필로그에 시나리오 없음 | 소금 광산 이야기에 "돈 키호테"가 등장했다 |
| 중복 항목 반려로 인카운터 5건 소실 | 게임에 빈 자리가 생겼다 |
| **판정 턴에 시나리오 없음** | 마법 없는 세계에서 불꽃 서술을 승인했다 (`live-quality`) |
| **인카운터 intro 길이 미검증** | 스키마에 적어두기만 하고 재지 않았다 (`live-quality`) |

그래서 `scripts/live-quality.test.ts`를 둔다 — 전 구간을 반복 실행해 **1차 준수율**
(재요청 없이 통과한 비율)과 **최종 성공률**(플레이어가 폴백을 보게 되는 빈도)을
위반 코드별로 센다. 속도 벤치와 함께 돌려야 "빠르지만 더 틀리는" 변경을 걸러낸다.

## 9. 사용 플로우

게임 한 판 동안의 호출 순서·실패 경로·모델 지정은 `docs/AI-ENGINE-FLOW.md`.

## 10. 남은 작업

- [ ] `src/gm/llmGmClient.ts` — `GmClient` 계약 어댑터 (PR #12 머지 후)
- [ ] Lambda 중계 구현 + `@anthropic-ai/sdk` 주입
- [ ] SRD 발췌 파일 추가 + CC-BY 표기 (`prompts/srd/`)
- [x] 실제 Anthropic 호출 실증 — `scripts/live-eval.test.ts`(판정) · `scripts/live-features.test.ts`(생성 7종)
- [ ] 상위 모델(Opus 5 / Sonnet 5) 실측 — 현재 토큰이 Haiku만 허용
- [ ] OpenAI·Gemini 스텁 승격 시 5절 표 갱신
