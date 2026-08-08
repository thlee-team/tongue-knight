# GM-ENGINE-INTEGRATION.md — GM 코어 ↔ 프롬프트 엔진 연동 스펙

> **상태**: `src/gm/llmGmClient.ts`가 **구현·검증되어 있다** (ray, 2026-08-04).
> 이 문서는 그 어댑터가 무엇을 어떻게 옮기는지에 대한 설명이고, 아래 코드 예시는
> 실제 구현과 일치한다.
>
> - 계약 적합성·풀 플로우 (오프라인, `pnpm test`): `src/gm/llmGmClient.test.ts`
> - 실호출 한 판 (`LIVE=1`): `scripts/live-playthrough.test.ts`
>
> **스토어 배선 완료 (khai, 2026-08-05). Lambda 중계 배포 완료 (khai, 2026-08-07).**
> `gameStore`는 `createGmClient()`(src/gm/gmClientFactory.ts)로 mock ↔ LLM을 고른다.
> 브라우저에 키를 둘 수 없으므로 LLM은 **중계 경유로만** 돈다:
> - dev — vite dev 서버의 로컬 중계 `/gm-relay` (vite.config.ts가 .env 키를 주입.
>   `.env`에 `VITE_GM_MODE=local`로 켠다)
> - 프로덕션 — API Gateway → Lambda 중계 (`lambda/gm-relay`). `VITE_GM_MODE=relay` +
>   `VITE_GM_RELAY_URL` + 접근 코드. 클라이언트 배선(src/gm/llmGmSetup.ts)은 주소만 다르다
>
> `src/gm/` 소유권은 khai이므로 어댑터를 고치거나 스토어에 꽂는 것은 khai가 판단한다 —
> 엔진 쪽 문제는 ray에게 넘긴다.
>
> 엔진 내부는 `docs/AI-PROMPT-ENGINE.md`, 호출 흐름은 `docs/AI-ENGINE-FLOW.md`.
>
> **`GmClient` 계약(`src/gm/types.ts`)은 바꾸지 않는다.** 엔진은 리치 포맷으로 받고
> 어댑터가 `GmClient` 형태로 축약한다. mock GM과 완전히 교체 가능해야 한다.

## 0. 어디에 끼는가

```
gameStore  →  src/gm/session.ts  →  GmClient  ← gmClientFactory.ts가 선택
                                      ├─ mockGm.ts        (기본 — LLM 없이 전체 플로우)
                                      └─ llmGmSetup.ts → llmGmClient.ts
                                            ↓
                                      packages/prompt-engine
                                            ↓
                                      중계 → Anthropic API
                                        ├─ dev: vite /gm-relay   (배선 완료)
                                        └─ 프로덕션: Lambda      (← 남은 작업, ray)
```

`session.ts`는 어느 쪽이 꽂혔는지 몰라야 한다. 폴백·재판단 정책은 계속 `session.ts`가
갖고, 엔진은 스키마·룰 위반 검출과 재요청 실행만 한다.

## 1. 연동

### 1-1. 엔진 생성 (앱 기동 시 1회)

엔진은 **브라우저에서** 돈다. 중계(Lambda)는 엔진을 돌리지 않는 정책 게이트라 모델도
라우팅도 고르지 않는다 — 클라이언트가 보낸 `model`을 화이트리스트로 검사할 뿐이다.
그래서 모델·토큰·사고 강도는 서버 환경변수가 아니라 아래 코드가 정한다.

```ts
// src/gm/llmGmSetup.ts (요지)
// 모델은 두 축이다 — 시작 생성(에필로그 포함)과 판정은 성격이 다르다
const MODEL_WORLD = (import.meta.env.VITE_GM_MODEL_WORLD as string | undefined) || 'claude-sonnet-5'
const MODEL_TURN = (import.meta.env.VITE_GM_MODEL_TURN as string | undefined) || 'claude-sonnet-5'

const client = new Anthropic({
  baseURL,                      // 중계 주소 (dev /gm-relay 또는 VITE_GM_RELAY_URL)
  apiKey: 'relay',              // 자리표시 — 실제 자격증명은 중계가 주입한다
  dangerouslyAllowBrowser: true,
})

createPromptEngine({
  driver: createAnthropicDriver({ client, model: MODEL_TURN, maxTokens: 8000, authMode }),
  stable: [
    ...d20StableSections(RULESET),                        // 규칙·판정 절차·난이도 밴드
    { id: 'world', title: '세계관', body: worldText },    // prompts/world.md
  ],
  skills: d20Skills(RULESET),                             // 지연 로드 지침 11종
  routes: [
    // 프로필보다 앞에 둔다 — resolveRoute는 첫 매칭을 쓴다
    kindRule('epilogue', ['epilogue'], { model: MODEL_WORLD, effort: 'medium', thinking: true, maxTokens: 8000 }),
    ...qualityRoutes(qualityProfile(QUALITY), { craft: MODEL_WORLD, turn: MODEL_TURN }),
  ],
  policy: qualityPolicy(QUALITY),   // 재요청·동시성·제한 시간·헤지
  onUnstable: 'throw',              // 안정 구간에 변동 값이 섞이면 기동 시점에 막는다
})
```

**손잡이는 정확도 레벨 하나다.** 라우팅(모델·사고 강도·토큰)과 엔진 정책(재요청·동시성·
제한 시간·헤지)이 같은 `QUALITY`에서 나온다 — 레벨별 값과 그 실측 근거는
`presets/d20/quality.ts`에 있다. 예전에는 레벨이 `buildWorld`에만 걸리고 엔진 정책은
따로 하드코딩돼 있어, 프로필이 실측으로 정해 둔 재요청 횟수가 운영에 적용되지 않았다.

모델은 **두 축으로 나뉜다.** 시작 생성은 수십 호출이 한 번에 나가고 그 결과가 판 전체의
재료가 되며, 판정은 짧고 잦아 플레이어가 매번 기다린다 — 싼 모델로 내릴 때의 손익이
서로 다르므로 따로 잡는다. 기본값은 둘 다 `claude-sonnet-5`.

> `policy.concurrency`는 전역 상한이 아니라 **`batch()` 호출마다** 적용된다. 시작
> 생성은 여러 배치를 동시에 여니 실제 피크는 그 배수다 — 중계 동시성을 잡을 때
> 이 값을 상한으로 읽으면 안 된다 (lambda/gm-relay/README.md).

**주의** — `stable`에 타임스탬프·랜덤 ID를 넣으면 프롬프트 캐시가 매번 깨진다.
`onUnstable: 'throw'`가 이를 기동 시점에 잡는다.

### 1-2. 세션 = 게임 한 판

```ts
const session = engine.session({ sessionId: `game-${saveId}` })
```

세션은 **LLM 대화 맥락**만 갖는다. 게임 상태는 계속 core 소유.
세이브/로드 시 `session.snapshot()` / `session.restore(snap)`로 대화도 함께 되돌린다
(RULES.md 9절 — 안 되돌리면 GM이 "없던 일"을 기억한다).

## 2. 호출 3종

`GmClient`의 세 메서드를 각각 어떻게 채우는가.

---

### 2-1. `generateWorld(request)` — 게임 시작 시 1회

**요청** — core가 만든 뼈대를 엔진 `WorldSkeleton`으로 옮긴다.

```ts
const result = await buildWorld({
  engine, ruleset: RULESET,
  scenario: customScenarioText,      // 커스텀 시나리오. 없으면 기본 시나리오 텍스트
  skeleton: {
    floors: 3,
    monsters: request.monsters.map((m) => ({ id: m.id, floor: m.floor })),
    boss: { id: request.boss.monsterId, crackCount: request.boss.cracks.length },
    encounters: request.encounters.map((e) => ({ nodeId: e.nodeId, floor: e.floor, kind: e.kind })),
    descriptions: request.descriptions.map((d) => ({
      nodeId: d.nodeId, floor: d.floor, steps: d.chain.length,
    })),
    clues: request.clues.map((c) => ({ id: c.id, floor: c.floor })),
  },
  chunkSize: 1,
  onProgress: (stage, detail) => setLoadingLine(`${stage}: ${detail}`),   // 로딩 화면용
})
```

**결과 JSON**

```jsonc
{
  "brief": {                               // 시나리오 해석 — 제목·목표·프롤로그는 여기 없다.
                                           // 고정 텍스트다 (src/gm/prologue.ts)
    "floors": [{ "floor": 1, "theme": "…", "mood": "…", "monsterTrend": "…" }],
    "boss": {
      "name": "광산장", "role": "…", "belief": "부하들에게 일자리를 줬다",
      "cracks": [{ "id": "recognition", "label": "인정욕구", "hint": "누구도 고마워하지 않는다" }]
    },
    "forbidden": ["마법", "순간이동"],      // 판정에서 거절 기준이 된다
    "props": ["수정 원석과 저울", "낡은 근무표", "기름등"]   // 환경 활용 재료
  },
  "personas":     [{ "monsterId": "m-f1-1", "name": "그릭", "role": "…", "personality": "…",
                     "want": "…", "weakness": "…", "quirk": "…", "flaw": "…", "talkable": true }],
  "encounters":   [{ "nodeId": "f1-n3", "intro": "…", "hotspots": ["…"], "choices": ["…"],
                     "leverage": ["…"],
                     // 폴백은 **주사위를 탈 수 있는 형태**로 온다 (RULES 10절
                     // "verdict는 주사위 결과로 결정"). reject로 굳은 폴백은 오지 않는다
                     "fallback": { "verdict": "approve", "narration": "…",
                                   "diceRoll": { "required": true, "stat": "tongue", "dc": 13 },
                                   "outcomes": { "success": "…", "failure": "…" } } }],
  "descriptions": [{ "nodeId": "f1-n2", "steps": ["…", "…"] }],
  "clues":        [{ "clueId": "clue-1", "crackId": "recognition", "text": "…" }],
  "issues":       [],                      // 정합성 문제. 비어 있어야 정상
  "stats":        { "calls": 17, "elapsedMs": 72000, "cacheReadTokens": 36596, "fallbacks": 0 }
}
```

**`GenerateWorldResponse`로 축약**

| GmClient 필드 | 엔진 결과 |
|---|---|
| `personas[monsterId]` | `personas[]` → `{ name, role, personality, want, weakness, habit: quirk, flaw }` |
| `encounterDetails[nodeId]` | `encounters[]` → `{ intro, fallback }` (hotspots·choices·leverage는 확장 시 추가). `fallback`은 `GMResponse` 그대로 쓸 수 있다 — approve + diceRoll이라 `session.ts`의 주사위 경로를 그대로 탄다 |
| `descriptionDetails[nodeId]` | `descriptions[].steps` — **chain 길이와 일치**(엔진이 검증기로 보장) |
| `prologue` | **생성물이 아니다** — 고정 텍스트를 그대로 넣는다 (`src/gm/prologue.ts`) |
| `clueTexts[clueId]` | `clues[].text` |

**이후 플로우**

1. `issues`가 비어 있지 않으면 그 항목만 mock GM 생성물로 메운다 — 게임은 시작시킨다
2. `brief`를 **세션 안정 구간에 넣어 둔다.** 이후 모든 판정이 같은 세계를 공유하고 캐시가 먹는다
3. `request.map`(던전 지도)도 **같은 자리에** 넣어 둔다 — 아래 2-2 「지도」 참고 (decisions/0024)
4. 프롤로그는 고정 텍스트다 — 생성 성패와 무관하게 같은 값이 나가고, **시작 생성에
   참고자료로도 들어간다**(extraStable) 그래서 생성물이 도입부와 같은 이야기를 한다
5. `personas`를 core 상태에 반영 (`applyPersonas`)

> `stats.elapsedMs` 69~75초(Haiku 기준, 2회 실측). 로딩 화면이 필수다.
> 폴백을 주사위 경로에 맞추면서 45.8초 → 약 72초로 늘었다 — 규칙 준수가 먼저지만
> 시작 시간 단축은 여전히 열린 문제다 (STATE-ray '막힌 것').

---

### 2-2. `turn(request)` — 자유행동·교섭·전투 설득

**요청**

```ts
const r = await session.ask({
  kind: request.node.kind === 'boss' ? 'boss' : request.node.kind,   // 라우팅·스킬 선택
  prompt: request.userInput,
  context: encounterIntro,                     // 이 인카운터의 상황
  schema: adjudicationSchema(RULESET),
  validators: d20RichValidators(RULESET),
  transform: normalizeAdjudication,            // flags 배열 → Record
  turnId: request.turnId,                      // 응답에 그대로 에코된다
  aux: {
    phase: 'adjudicate',                       // 'narrate'면 결과 확정 서술이 허용된다
    floor: request.node.floor,
    hp: request.player.hp,
    monster: request.monster?.persona,         // 페르소나가 설득 난이도 근거가 된다
    cracks: request.boss?.cracks,              // 보스전
    notes: request.boss?.notes,                // 플레이어가 모은 단서
    freeActionUsesLeft: request.freeAction?.usesLeft,
  },
  fallback: encounterFallback,                 // 생성 시 동봉된 것
})
```

**지도 (decisions/0024)**

GM은 노드 하나만 보고 판정하지 않는다. 던전 전체의 연결과 배치를 안다 — 그래야
"저 앞에서 쇳소리가 난다" 같은 복선이 근거를 갖고, `teleport`·`reveal-nodes`의 대상
선택도 무작위가 아니게 된다.

**안정 구간과 변동 구간을 나눈다.** 지도는 절차 생성 시점에 확정되어 판이 끝날 때까지
바뀌지 않으므로 안정 구간(`mapSections`, `src/gm/mapBrief.ts`)에 얹혀 캐시 프리픽스가 된다.
매 턴 바뀌는 것 — 현재 위치(`node.id`), 발견 목록(`discoveredNodeIds`), 해소 목록
(`resolvedNodeIds`) — 은 `aux`로 간다. **뒤바꾸면 위치가 바뀔 때마다 룰셋·세계관까지
다시 계산된다.**

```
f1-n3[전투(m-f1-n3)] 남:f1-n2 서:f1-n4 동:f1-n9
f1-n8[묘사 후속:함정 보물:회복 물약] 서:f1-n2 북:f1-n9
```

간선은 명시한다. 격자에 붙어 있어도 연결되지 않은 쌍(벽)이 판당 0~6개 있어, 좌표만
주면 GM이 없는 통로를 있다고 판단한다.

열람 규율은 지도와 **같은 섹션**에 명령형으로 쓴다 — 미발견 노드의 내용은 지목하지 않고,
해소된 노드는 끝난 일로 다룬다. 지도만 주고 규율을 빼면 GM이 배치표를 그대로 읊는다.

이어하기(세이브 로드)는 `generateWorld` 없이 턴부터 시작하므로, 지도는 `brief`와 함께
대화 스냅샷(`snapshotConversation`)에 실린다. 안 실으면 그 판은 GM이 끝까지 지도를 모른다.

**결과 JSON**

```jsonc
{
  "verdict": "approve",
  "narration": "코볼트가 곡괭이를 고쳐 쥔다. 눈이 잠깐 흔들린다.",
  "diceRoll": { "required": true, "stat": "tongue", "dc": 13 },

  "difficulty": "medium",                      // dc와의 정합성을 검증기가 대조한다
  "rationale": "상관에 대한 불만을 찌른 말이라 먹힐 여지가 있다",
  "leverageImpact": "minor",                   // 중첩 객체는 스키마 복잡도 한계로 평평하게
  "dcAdjustment": -2,
  "outcomes": {                                // ★ 굴리기 전에 서술+정산이 양 갈래로 확정된다
    "success": {
      "narration": "코볼트가 곡괭이를 내리고 옆으로 비켜선다.",
      "effects": ["{\"type\":\"flags\",\"set\":{\"koboldYielded\":true}}"]
    },
    "failure": {
      "narration": "코웃음 치며 곡괭이를 고쳐 쥔다. 다만 눈길이 통로 안쪽을 한 번 훑는다.",
      "effects": ["{\"type\":\"stats\",\"changes\":{\"hp\":-2}}"]
    }
  }
}
```

> **effects는 JSON 문자열 배열**이다 — effect를 객체 스키마로 펼치면(`$defs` 공유 포함)
> 구조화 출력이 `400 "Schema is too complex."`로 거부된다(실호출 확인, decisions/0013).
> `normalizeAdjudication`이 파싱하고 `effectsWithinRuleset` 검증기 + core가 형태·한도를
> 강제한다. effect의 정확한 형태는 안정 구간 `effectsChannelSection`이 가르친다.

엔진 반환값은 이 응답을 감싼 형태다.

```jsonc
{
  "ok": true, "value": { …위 JSON… },
  "source": "llm",              // llm | llm-retried | fallback | error
  "sessionId": "game-1", "turnId": "t-42",
  "violations": [], "attempts": 1,
  "usage": { "inputTokens": 0, "outputTokens": 310, "cacheReadTokens": 4544 },
  "elapsedMs": 11156,
  "raw": "…모델 원문…",         // 디버깅·골든 로그용
  "skillsLoaded": ["leverage", "negotiation"], "route": "d20-turn", "cached": false
}
```

**`GMTurnResponse`로 축약** — `{ turnId, verdict, narration, diceRoll, outcomes }`.
outcomes 갈래의 effects 문자열은 어댑터를 거치며 파싱된 객체로 전달된다.
`difficulty`·`rationale`·`leverageImpact`는 계약 밖이므로 버린다.
(구 `attitudeDelta`는 스키마에서 제거 — 갈래 번들에서 태도 변화는 갈래마다 달라
최상위 필드로 표현 불가. 수치 태도는 갈래 내 adjust-attitude effect로 도입 예정)

**이후 플로우 — 여기가 핵심이다 (decisions/0013)**

```
verdict === 'reject'  → 재시도 카운트 차감, 서술만 출력. 끝
verdict === 'approve' → diceRoll + outcomes 번들이 PendingRoll에 실려 굴림 대기
                        (세이브에도 실린다 — 새로고침 복원 후 굴림도 LLM 호출 0)
                        ↓
                     core 주사위 (performCheck)
                        ↓
                     core가 갈래 선택 — GM 재호출 없음:
                     성공 → outcomes.success.narration 출력 + .effects 검증·적용
                     실패 → outcomes.failure.narration 출력 + .effects 검증·적용
                        ↓
                     검증 위반 시 판정 턴을 앵커로 rejudge 1회 → 재실패 시 최종 reject
```

**dice-result 턴은 없다.** 굴림 결과 통보용 LLM 재호출이 프로토콜에서 제거됐다 —
턴당 왕복은 항상 1회다 (rejudge는 위반 시에만 도는 예외 경로).

effects 검증은 **엔진과 core 양쪽에서 한다.** 중복이 아니라 경계 방어다 —
mock GM 등 엔진을 안 거친 경로에서도 core는 스스로 지켜야 한다.

---

### 2-3. `epilogue(request)` — 엔딩 시 1회

**요청**

```ts
const r = await session.ask({
  kind: 'epilogue',
  prompt: '이 모험의 마무리를 들려달라.',
  schema: epilogueSchema(),
  aux: { task: 'epilogue', ending: request.ending, ...request.history, ...request.deathContext },
  fallback: { epilogue: FIXED_EPILOGUE[request.ending] },
})
```

**결과 JSON** — `{ "epilogue": "…" }` → `EpilogueResponse` 그대로.

**이후 플로우** — 엔딩 화면에 출력. 실패해도 `fallback`이 채워지므로 화면이 비지 않는다.

## 3. 실패 경로

```
LLM 응답 → 스키마·룰 검증 → 위반 시 사유+교정지시를 붙여 1회 재요청
                              ↓ 그래도 실패 / 드라이버 장애 / refusal
                          인카운터 동봉 폴백 (생성 시점에 검증 통과한 것)
                              ↓ 없음
                          하드코딩 폴백 세트 (src/gm/fallback.ts)
                              ↓ 없음
                          mock GM
```

- `source` 필드로 어느 경로를 탔는지 알 수 있다. 로그에 남기면 운영 중 품질 추적이 된다
- 드라이버 장애·`refusal`은 재요청하지 않고 바로 폴백으로 간다 (같은 결과가 나오므로)
- **실패한 응답과 재요청은 세션 이력에 남지 않는다** — 다음 턴 맥락이 오염되지 않는다
- `ok: false`여도 `fallback`을 줬으면 `value`가 채워져 있다. 게임은 멈추지 않는다

## 4. 늦게 온 응답

`turnId`가 응답에 그대로 에코된다. `session.ts`/스토어의 `turnSeq` 검증과 맞물려
**지나간 턴의 응답을 버린다** (AGENTS.md 리뷰 규칙 P1).

## 5. 실측치 (claude-haiku-4-5)

| 구간 | 호출 | 소요 |
|---|---|---|
| 월드빌드 (게임 시작) | 14 | **45.8s** |
| ├ 시나리오 해석 | 1 | 23s (병렬 불가 — 나머지가 이 결과 위에 선다) |
| └ 생성 전체 (병렬) | 13 | 23s |
| 자유행동 판정 | 1 | 약 11s |
| 에필로그 | 1 | 10s |
| 탐사 중 묘사·인카운터 서술 | **0** | 사전 생성 |

안정 구간 캐시 적중 14,121토큰 확인.
상위 모델(Opus 5 / Sonnet 5)은 토큰 쿼터 문제로 미측정.

## 6. 체크리스트 (`llmGmClient` 구현 시)

- [ ] `GmClient` 세 메서드를 모두 구현했는가 (mock과 교체 가능해야 한다)
- [ ] `turnId`를 응답에 에코하는가
- [ ] `outcomes` 갈래 번들(서술+effects)을 계약으로 넘기는가 — 굴림 후 갈래 선택은
      core 몫이다 (dice-result 턴 없음, decisions/0013)
- [ ] `brief`를 세션 안정 구간에 넣었는가 (안 넣으면 판정이 세계관을 모른다)
- [ ] `request.map`도 안정 구간에 넣었는가 — 그리고 발견·해소 목록은 `aux`로 갔는가
      (섞으면 캐시가 매 턴 깨진다, decisions/0024)
- [ ] `issues`가 있을 때 그 조각만 mock으로 메우고 게임은 시작시키는가
- [ ] 세이브/로드에서 `session.snapshot()/restore()`를 함께 부르는가 — 스냅샷에 `brief`와
      지도가 함께 실리는가 (이어하기는 `generateWorld`를 거치지 않는다)
- [ ] API 키가 클라이언트 번들에 들어가지 않는가 (`VITE_` 접두사 금지)
