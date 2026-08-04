# @tongue-knight/prompt-engine

**프롬프트가 들어오면, 호출자가 요구한 포맷에 맞는 답변을 낸다.** 그게 전부다.

게임을 알지 못한다. 룰·세계관·스키마·검증기를 전부 **주입받고**, `sessionId`로 대화
맥락을 유지하며 AI를 호출해 **검증된** 응답을 돌려준다. 게임 규칙 판정·상태 전이·GM
프로토콜은 호출자 몫이다.

런타임 의존성 0 — 프로바이더 클라이언트를 주입받으므로 SDK에 의존하지 않는다.

## 이 패키지가 아닌 것

- ❌ GM(게임마스터) 구현체 — GM 프로토콜은 `src/gm/session.ts`가 소유한다
- ❌ 주사위를 굴리거나 상태를 바꾸는 곳 — `src/core/`의 몫이다
- ❌ 특정 게임 전용 — d20 규칙은 **선택적 프리셋**이고, 엔진 코어는 그것도 모른다

```
gameStore (Zustand)
    ↓
src/gm/session.ts                GM 프로토콜 오케스트레이션
    ↓  GmClient 계약 (src/gm/types.ts)
src/gm/mockGm.ts | llmGmClient   어댑터
    ↓
packages/prompt-engine           ← 이 패키지
    ↓
Anthropic | mock | (OpenAI·Google 스텁)
```

## 설치

pnpm 워크스페이스라 별도 설치가 없다. 의존하는 쪽 `package.json`에 추가한다.

```jsonc
{ "dependencies": { "@tongue-knight/prompt-engine": "workspace:*" } }
```

```ts
import { createPromptEngine } from '@tongue-knight/prompt-engine'
import { d20StableSections } from '@tongue-knight/prompt-engine/presets/d20'
```

## 5분 사용법

### 1. 키 없이 — mock 드라이버

mock은 테스트 더블이 아니라 **1급 드라이버**다. LLM 없이 전체 플로우가 돌아야 한다는
요건(PROJECT.md)을 이 드라이버가 담당한다.

```ts
import { createMockDriver, createPromptEngine, sequenceScript } from '@tongue-knight/prompt-engine'

const engine = createPromptEngine({
  driver: createMockDriver({ script: sequenceScript([{ verdict: 'approve' }]) }),
  // 안정 구간 — 모든 세션이 공유하고 프롬프트 캐시의 프리픽스가 된다
  stable: [{ id: 'world', title: '세계관', body: '버려진 소금 광산이다.' }],
})

const session = engine.session({ sessionId: 'game-1' })
const r = await session.ask({ prompt: '문을 밀어본다', schema: MY_SCHEMA })
// → { ok, value, source, turnId, violations, attempts, usage, elapsedMs, … }
```

### 2. 실제 프로바이더 — Anthropic

키는 **주입**한다. 이 패키지를 통과하지 않으며, 실제 배포에서는 Lambda에만 있다.
API 키(`sk-ant-api…`)와 OAuth 토큰(`sk-ant-oat…`)은 전송 방식이 달라 자동 판별한다.

```ts
import Anthropic from '@anthropic-ai/sdk'
import { createAnthropicDriver, resolveAnthropicAuth } from '@tongue-knight/prompt-engine'

const { mode, clientOptions } = resolveAnthropicAuth(process.env.ANTHROPIC_API_KEY!)
const client = new Anthropic(clientOptions)

const engine = createPromptEngine({
  // authMode를 빼먹으면 OAuth 토큰에서 상위 모델이 429로 막힌다 (아래 '주의' 참조)
  driver: createAnthropicDriver({ client, model: 'claude-sonnet-5', maxTokens: 8000, authMode: mode }),
  stable,
  skills,                        // 지연 로드 지침 — 인덱스만 상주하고 본문은 필요할 때
  routes,                        // 요청 성격별 모델·effort 라우팅
  policy: { maxRetries: 1, concurrency: 8 },
  onUnstable: 'throw',           // 안정 구간에 타임스탬프·UUID가 섞이면 생성 시점에 막는다
})
```

### 3. 검증기로 응답을 강제한다

**모델을 믿지 않는 것이 원칙이다.** 위반이 있으면 사유(`fix`)를 붙여 재요청하고,
끝내 실패하면 `fallback`으로 내려간다. **실패한 응답과 재요청은 세션 이력에 남지 않는다**
— 맥락 오염을 막기 위해서다.

```ts
const r = await session.ask({
  prompt: userInput,
  schema: adjudicationSchema(RULESET),
  validators: d20RichValidators(RULESET),
  fallback: PREPARED_RESPONSE,     // 최종 실패 시 반환값
  turnId,                          // 늦게 온 응답 폐기용. 응답에 에코된다
  kind: 'turn',                    // 라우팅·스킬 선택 태그
})
if (!r.ok) console.warn(r.violations)
```

### 4. 배치 — 동시성 상한 안에서 병렬

```ts
const results = await session.batch(items.map((i) => ({ prompt: i.prompt, schema: S })))
```

## d20 프리셋 (선택)

엔진 코어는 게임 규칙을 모른다. d20 계열을 붙일 때 쓰는 **옵트인 프리셋**이며,
전부 주입된 `D20Ruleset`에서 파생된다.

```ts
import {
  adjudicationSchema,    // 룰셋 → 구조화 출력 스키마
  d20StableSections,     // 룰셋 → 프롬프트 섹션 (출력 계약·판정 절차·난이도 밴드)
  d20RichValidators,     // 룰마스터 역할 불변식 검증기 세트
  d20Skills, d20Routes,  // 스킬 세트 / 요청 성격별 모델 라우팅
  buildWorld,            // 시나리오 텍스트 + core 뼈대 → 게임 한 판
} from '@tongue-knight/prompt-engine/presets/d20'
```

핵심은 **d20에서 GM은 판정자이지 해결자가 아니라는 것**이고, 검증기가 이 경계를
기계로 지킨다 (`ROLE_RESOLVES_OUTCOME`, `ROLE_DECIDES_FOR_PLAYER`, …).
전체 코드 표는 [AI-PROMPT-ENGINE.md](../../docs/AI-PROMPT-ENGINE.md#6-d20-프리셋-presetsd20).

### 월드빌드

```ts
const world = await buildWorld({
  engine, ruleset, skeleton,          // skeleton = core가 만든 맵·몬스터 뼈대
  scenario: '버려진 소금 광산…',       // 유저가 넣는 자유 텍스트
  quality: 'balanced',                // 정확도 레벨 (아래)
  onProgress: (stage, detail) => setLoading(stage, detail),
})
// → { brief, personas, encounters, descriptions, clues, issues, stats }
```

해석은 **무대(층·금지·소품)** / **보스(균열)** / **문장(제목·목표·프롤로그)** 세 조각으로
쪼개 동시에 던진다. 생성이 기다리는 것은 무대·보스뿐이고, 프롤로그는 화면에만 쓰이므로
아무도 기다리지 않는다. 페르소나·묘사는 원문만으로 만들 수 있어 처음부터 함께 출발한다.
`issues`가 비어 있어야 정상이다 — 정합성 검사는 LLM이 아니라 **코드**가 한다.

## 정확도 레벨

속도와 품질을 한 손잡이로 바꾼다. **레벨은 바닥값이고 개별 지정이 항상 이긴다.**

```ts
import { qualityProfile, qualityPolicy, qualityRoutes } from '@tongue-knight/prompt-engine/presets/d20'

const level = 'accurate'
const engine = createPromptEngine({
  driver, stable, skills,
  routes: qualityRoutes(qualityProfile(level), { craft: 'claude-opus-5' }),  // 모델은 따로
  policy: qualityPolicy(level),
})
await buildWorld({ engine, ruleset, scenario, skeleton, quality: level })
```

| | `fast` | `balanced` (기본) | `accurate` |
|---|---|---|---|
| 판정 턴 effort · 확장 사고 | low · 끔 | low · 끔 | high · **켬** |
| 생성 effort · 확장 사고 | low · 끔 | medium · 끔 | high · **켬** |
| 검증 위반 재요청 | 1회 | 1회 | **2회** |
| 배치 청크 | 2 | 1 | 1 |
| 해석 쪼개기 | 함 | 함 | **안 함** (층 테마와 보스가 서로를 본다) |
| 느린 호출 헤지 | 켬 | 켬 | **끔** (재현성) |

`d20Routes({ quality })`로도 같은 값이 걸린다. **모델은 이 손잡이에 없다** — 모델 교체는
비용이 배로 뛰는 결정이라 부수효과로 일어나면 안 된다. `d20Routes({ craft, turn })`로
따로 지정한다.

## 속도 장치

실측으로 정했다. 바꿀 때는 벤치를 돌려 회귀를 확인한다.

**지연을 정하는 것은 출력 토큰 수다** — claude-sonnet-5에서 약 50 tok/s에 요청당
고정 비용 5~8초가 붙는다. 그래서 효과가 큰 순서는 (1) 안 쓰는 출력을 안 만들기,
(2) 기다려야 하는 것과 아닌 것을 같은 응답에 묶지 않기, (3) 꼬리 자르기다.
호출 수를 줄이거나 동시성을 올리는 것은 거의 효과가 없다.

| 장치 | 효과 (Sonnet 5 실측) |
|---|---|
| 판정 턴 확장 사고 OFF + `effort: low` | 턴 29초 → 10초 |
| 결과 통보 호출 제거 (outcomes 재사용) | 턴 22.2초 → **중앙 9.1초** (실게임 경로 8회) |
| 해석과 페르소나·묘사 겹치기 | 시작 생성 74.8초 → 40.4초 |
| 해석을 무대·보스·문장으로 쪼개기 | 45.1초 → 33.6초 (편차도 함께 감소) |
| 계약이 안 쓰는 인카운터 필드 제거 | 인카운터 출력 5,700 → 4,300토큰 |
| 느린 호출 헤지 | 최악값 절단 (37.5초 낙오자 → 복제본 채택) |
| 길이 위반을 반려 대신 **잘라내기** | 재요청 제거 — 1차 준수율 33% → **100%** |
| 안정 프리픽스 캐싱 | 매 턴 룰·세계관 재처리 제거 |
| 스킬 지연 로드 | 인덱스만 상주, 본문은 필요할 때만 |
| 라우팅 | 턴 판정과 월드 생성을 다른 모델·effort·사고 설정으로 |
| 응답 캐시 | 결정론적 질의 재호출 제거 |
| 구조화 출력 | 파싱 재시도 제거 |

```bash
LIVE=1 pnpm vitest run scripts/live-bench.test.ts --disableConsoleIntercept       # 턴
LIVE=1 pnpm vitest run scripts/live-worldbench.test.ts --disableConsoleIntercept  # 시작 생성
LIVE=1 pnpm vitest run scripts/live-timeline.test.ts --disableConsoleIntercept    # 호출 타임라인
```

**효과가 없어 되돌린 것** — 해석을 같은 크기의 두 축으로 쪼개 동시 호출(각 축이 전체와
같은 20초), 배치 동시성 8→24(이득 0), 청크 1→3(오히려 느려짐), 확장 사고 OFF만 단독
적용(45.1→40.7초, 4초뿐).

**주의: 실행 편차가 크다.** 같은 코드로 시작 생성이 26~49초, 판정 턴이 7~14초로
나온다. 시간대에 따라 중앙값이 30초와 35초 사이를 오간다 — **한 판의 수치로 판단하지
말고 5회 이상 돌려 중앙값을 본다.** 편차의 원인은 병렬 호출 중 하나가 튀는 것이고,
헤지가 그 최악값을 줄인다.

측정 시점이 다른 수치를 나란히 놓고 비교하지 마라. 개선 여부를 보려면 **같은 세션에서
전후를 재라.**

## 이 게임에 붙이는 법

`src/gm/llmGmClient.ts`가 이 엔진을 `GmClient` 계약으로 감싼 어댑터다. 실제 배선은
그 파일 하나로 끝난다.

```ts
import { createLlmGmClient } from '@/gm/llmGmClient'

const gm = createLlmGmClient({ engine, ruleset: TONGUE_KNIGHT_RULESET, scenario, quality: 'balanced' })
// 이제 mockGm과 완전히 교체 가능 — session.ts는 어느 쪽이 꽂혔는지 모른다
```

`quality`는 여기서 **시작 생성**에만 걸린다. 판정 턴까지 같은 레벨로 맞추려면 엔진을
만들 때도 넘긴다 — `routes: d20Routes({ quality })`, `policy: qualityPolicy(quality)`.

요청·응답 구조와 이후 플로우는 [GM-ENGINE-INTEGRATION.md](../../docs/GM-ENGINE-INTEGRATION.md).

## 테스트

```bash
pnpm test                                          # 전체 (오프라인)
STRESS=1 SCALE=10 pnpm vitest run scripts/stress-eval.test.ts    # 46,000 케이스

# 실호출 — .env의 ANTHROPIC_API_KEY가 있어야 돌고, 없으면 조용히 건너뛴다
LIVE=1 pnpm vitest run scripts/live-features.test.ts --disableConsoleIntercept    # 기능별 생성
LIVE=1 pnpm vitest run scripts/live-eval.test.ts --disableConsoleIntercept        # 판정 품질
LIVE=1 pnpm vitest run scripts/live-playthrough.test.ts --disableConsoleIntercept # 게임 한 판
```

- `LIVE_FEATURE`: `scenario | persona | encounter | description | clue | epilogue | world`
- `LIVE_MODEL`: 기본 `claude-haiku-4-5`
- `LIVE_TURNS`: 풀 플레이에서 시도할 자유행동 횟수 (기본 3)

## 주의

- **OAuth 토큰은 `authMode: 'oauth'`가 필수.** 없으면 상위 모델이 `429 rate_limit_error`로
  거부된다 — 한도 초과가 아니라 거절인데 코드가 오해를 부른다. Haiku만 통과해서
  "Haiku 전용 토큰"으로 오진하기 쉽다. `resolveAnthropicAuth()`의 `mode`를 그대로 넘기면 된다
- **키는 서버(Lambda) 전용.** `VITE_` 접두사를 붙이면 브라우저 번들에 노출된다 — 절대 금지
- 이 리포는 **공개 리포**다. 키·엔드포인트를 코드·문서·`session-state/`에 넣지 않는다
- `max_tokens`에 사고 토큰이 포함된다. 서술 길이만 보고 잡으면 응답이 잘린다
- Node 22.13+ 필요 (pnpm 11.x 요구)
- Anthropic 최소 캐시 프리픽스: Opus 5 = 512 / Sonnet 5 = 1024 / **Haiku 4.5 = 4096** 토큰

## 문서

| 문서 | 내용 |
|---|---|
| [docs/AI-PROMPT-ENGINE.md](../../docs/AI-PROMPT-ENGINE.md) | **명세 (단일 출처)** — 전체 API·처리 흐름·레이어·검증기 코드 표 |
| [docs/AI-ENGINE-FLOW.md](../../docs/AI-ENGINE-FLOW.md) | 게임 한 판 동안의 호출 순서·실패 경로 (mermaid) |
| [docs/GM-ENGINE-INTEGRATION.md](../../docs/GM-ENGINE-INTEGRATION.md) | **GM 코어 연동 스펙** — 요청·JSON 응답 구조·이후 플로우 |
| [decisions/0005](../../decisions/0005-ai-prompt-engine.md) | 왜 GM이 아니라 프롬프트 엔진인가 |
| [decisions/0008](../../decisions/0008-gm-interface-open-decisions.md) | GM 인터페이스 열린 결정 4건 |
| [decisions/0009](../../decisions/0009-codex-review-pr18.md) | 폴백 굴림 경로·캐시 키·라우팅 이력 |
| [docs/RULES.md](../../docs/RULES.md) 10절 | GM(LLM) 연동 경계 — 폴백 규칙·클램프·주사위 주체 |
