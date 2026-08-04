# AI-ENGINE-FLOW.md — 사용 플로우

> 프롬프트 엔진이 게임 한 판 동안 언제 무엇을 호출하는가.
> 엔진 명세는 `docs/AI-PROMPT-ENGINE.md`, 결정 배경은 `decisions/0005`.

## 0. 층 구조

```mermaid
flowchart TD
    UI[게임 화면 · Zustand 스토어] --> S[src/gm/session.ts<br/>GM 프로토콜 오케스트레이션]
    S -->|GmClient 계약| M[mockGm]
    S -->|GmClient 계약| L[llmGmClient 어댑터]
    L --> E[packages/prompt-engine<br/>프롬프트 조립 · 세션 · 검증 · 재요청]
    E --> D[드라이버<br/>anthropic · openai · google · mock]
    D --> API[(LLM API)]
    S --> C[src/core<br/>맵 · 주사위 · 상태 전이]
```

엔진은 게임을 모른다. 룰·세계관·스키마·검증기를 주입받고 **대화 맥락만** 소유한다.
주사위와 상태 전이는 끝까지 `src/core/`가 한다.

## 1. 전체 흐름

```mermaid
flowchart TD
    Start([새 게임]) --> Sc{커스텀 시나리오<br/>입력?}
    Sc -->|있음| Skel
    Sc -->|없음| Skel
    Skel[core: 절차 생성<br/>맵 그래프 · 노드 배치 · 몬스터 스탯 · 균열 수] --> WB

    subgraph WB[월드빌드 · 게임당 1회 · 약 100초 · 호출 7]
        direction TB
        W1[① 시나리오 해석<br/>자유 텍스트 → 구조화 세계 정의] --> W2[안정 구간에 주입<br/>이후 전 호출이 이 세계를 공유]
        W2 --> W3[② 페르소나 · ③ 인카운터+폴백<br/>④ 묘사 · ⑤ 단서<br/>배치 병렬]
        W3 --> W4[⑥ 정합성 검사<br/>코드로 · LLM 재호출 없음]
    end

    WB --> Play
    Play[탐사 루프] --> Move[노드 이동<br/>core]
    Move --> Node{노드 내용}
    Node -->|특이사항 없음| Play
    Node -->|묘사| Desc[사전 생성 서술 출력<br/>LLM 호출 없음]
    Desc --> Play
    Node -->|인카운터| Enc[사전 생성 디테일 출력<br/>LLM 호출 없음]
    Enc --> Turn

    Turn{플레이어 행동} -->|선택지 선택| Resolve
    Turn -->|자유 텍스트| Adj[판정 호출 · 1회]
    Adj --> Resolve[core 주사위]
    Resolve --> Out[outcomes에서 결과 서술 선택<br/>LLM 재호출 없음]
    Out --> Done{인카운터 해소?}
    Done -->|아니오| Turn
    Done -->|예| Floor{층 끝?}
    Floor -->|아니오| Play
    Floor -->|예, 1·2층| Play
    Floor -->|예, 3층| Boss[보스전]

    Boss --> End{엔딩}
    End -->|클리어/사망| Epi[에필로그 호출 · 1회]
    Epi --> Fin([종료])
```

**한 판의 LLM 호출 예산** — 월드빌드 7회 + 자유행동 판정 N회 + 에필로그 1회.
묘사·인카운터 서술은 시작할 때 만들어 두므로 **탐사 중에는 호출이 없다.**

## 2. 자유행동 판정 한 턴

```mermaid
sequenceDiagram
    participant P as 플레이어
    participant S as session.ts
    participant E as 프롬프트 엔진
    participant A as LLM
    participant C as core

    P->>S: "대장이 네 몫을 빼돌린다고 속삭인다"
    S->>E: ask({ prompt, schema, validators, aux, fallback, kind:'turn' })

    Note over E: 라우팅 → turn 모델·effort low<br/>스킬 선택 → negotiation만 로드<br/>안정 구간은 캐시 프리픽스

    E->>A: system(캐시) + 이력 + [스킬·맥락·입력]
    A-->>E: verdict / narration / diceRoll / difficulty / leverage / outcomes

    alt 검증 통과
        E-->>S: ok
    else 규칙 위반
        Note over E: 위반 사유 + 교정 지시를 붙여 1회 재요청<br/>실패 응답은 이력에 남기지 않는다
        E->>A: 재요청
        A-->>E: 교정된 응답
        E-->>S: ok (source: llm-retried)
    else 재요청도 실패 / 드라이버 장애
        E-->>S: 인카운터 폴백 (source: fallback)
    end

    S->>C: 주사위 (GM은 DC만 제시했다)
    C-->>S: 성공/실패
    S->>P: outcomes.success 또는 outcomes.failure

    Note over S,P: 결과 서술이 이미 있으므로 LLM 재호출 없음<br/>왕복 2회 → 1회
```

**핵심 두 가지.**

- GM은 **DC만 제시**하고 주사위는 core가 굴린다 (RULES 10절). 조작 불가가 구조로 보장된다
- `outcomes`를 굴리기 전에 받으므로 결과 통보용 재호출이 없다. 턴 지연이 절반이 된다

## 3. 실패 경로

```mermaid
flowchart LR
    A[LLM 응답] --> V{스키마·룰 검증}
    V -->|통과| OK[채택]
    V -->|위반| R{재요청 여유}
    R -->|있음| A
    R -->|소진| F1[인카운터 동봉 폴백]
    A -.드라이버 장애·거부.-> F1
    F1 -.없음.-> F2[하드코딩 폴백 세트]
    F2 -.없음.-> F3[mock 드라이버]
    F1 --> OK
    F2 --> OK
    F3 --> OK
```

폴백은 **인카운터 생성 시점에 함께 만들어 둔 것**이라 그 자리에서 자연스럽다.
검증기를 통과한 것만 폴백으로 쓰이므로 장애 상황에서도 규칙이 깨지지 않는다.
어느 경로로 가든 게임은 멈추지 않는다 (PROJECT.md 대체 동작 필수).

## 4. 프롬프트 조립과 캐시

```
┌─ 안정 구간 (system · 캐시 프리픽스) ────────────────
│ 출력 계약 / 판정 절차
│ 룰셋 / 난이도 밴드 / 서술 규약
│ 시나리오 해석 결과 (세계·층·보스·균열·경계·활용 요소)
│ always 스킬 + 스킬 인덱스
└──────────────────────────── 한 판 동안 바이트 불변
┌─ 변동 구간 (messages) ──────────────────────────────
│ 대화 이력 (세션이 유지 · 상한 초과 시 오래된 것부터)
│ 선택된 스킬 본문 → 추가 맥락 → 보조 맥락(aux) → 입력
└─────────────────────────────────────────────────────
```

안정 구간에 타임스탬프·UUID가 섞이면 캐시가 매번 깨진다. 조립 시점에 기계로 검출한다
(`onUnstable: 'throw'`면 생성 자체를 막는다).

## 5. 모델 지정

세 단계로 지정하며 아래쪽이 우선한다.

```ts
// ① 엔진 기본
createPromptEngine({ driver: createAnthropicDriver({ client, model: 'claude-opus-5' }) })

// ② 요청 성격별 라우팅
createPromptEngine({
  routes: d20Routes({
    craft: 'claude-opus-5',      // 월드빌드 — 크고 드물다, 품질 우선
    turn: 'claude-haiku-4-5',    // 턴 판정 — 짧고 잦다, 지연 우선
    epilogue: 'claude-opus-5',
  }),
})

// ③ 호출별 오버라이드 (라우팅보다 우선)
await session.ask({ prompt, model: 'claude-sonnet-5' })
```

모델별 파라미터 차이는 드라이버가 흡수한다 — 이전 세대(Haiku 4.5 등)에는
adaptive thinking과 effort를 보내지 않는다. 보내면 400이 난다.

## 6. 세이브·로드와 대화 맥락

```mermaid
flowchart LR
    N[노드 진입] --> Snap[core 스냅샷 + session.snapshot]
    Snap --> Play[플레이]
    Play -->|사망| Load{로드 지점 선택}
    Load -->|인카운터 직전| R1[core 복원 + session.restore]
    Load -->|층 처음| R1
    Load -->|처음부터| R1
    R1 --> Play
```

게임 상태만 되돌리고 대화 맥락을 그대로 두면 GM이 "없던 일"을 기억한다.
`session.snapshot()/restore()`로 함께 되돌린다 (RULES 9절).

## 7. 실측치 (claude-haiku-4-5 · OAuth 토큰)

| 구간 | 호출 | 소요 |
|---|---|---|
| 시나리오 해석 | 1 | 48s |
| 페르소나 3종 | 1 | 17s |
| 인카운터 3종 (폴백 포함) | 1 | 37s |
| 묘사 2종 | 1 | 23s |
| 단서 2종 | 1 | 10s |
| **월드빌드 전 구간** | **7** | **102s** |
| 자유행동 판정 1회 | 1 | 약 11s |

상위 모델(Opus 5 / Sonnet 5)은 토큰 쿼터 문제로 아직 미측정이다.
