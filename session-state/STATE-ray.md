# STATE-ray

마지막 갱신: 2026-08-04

## 지금 하는 일
AI 프롬프트 엔진 (`ai-prompt-engine` 브랜치, PR #18 Draft) — 엔진 본체·d20 프리셋·
월드빌드 파이프라인 구현 완료, 실제 Claude 호출로 전 기능 실증 완료.
남은 것은 `src/gm/llmGmClient.ts` 어댑터로 게임에 연결하는 일.

## 다음 할 일 (우선순위순)
- [ ] **`src/gm/llmGmClient.ts`** — `GmClient` 계약 어댑터. #12 머지로 조건 갖춰짐.
      이게 있어야 엔진이 실제 게임에 붙는다. 스펙: docs/GM-ENGINE-INTEGRATION.md
- [ ] **시작 시간 20초 목표** — 현재 45.8초. 병목은 시나리오 해석 23초 단일 호출(병렬 불가).
      선택지 3안 있음(아래 '막힌 것'). ali의 로딩 화면과 함께 체감 시간부터 재보는 게 순서
- [ ] **Lambda 중계** — 키 은닉. 엔진은 클라이언트를 주입받으므로 Lambda가 SDK를 소유
- [ ] 상위 모델 실측 — Opus 5 / Sonnet 5. 현재 토큰이 Haiku만 허용해 전 측정이 Haiku 기준
- [ ] 프롤로그 필드 (ali-0803d) — 엔진 `ScenarioBrief`에 title·goal이 이미 있어 연결 가능.
      `GenerateWorldResponse` 확장은 사전 승인 대상이라 khai 승인 필요
- [ ] SRD 발췌 + CC-BY 표기 (`prompts/srd/`) — decisions/0005 결과
- [ ] OpenAI·Gemini 스텁 승격 (마감 후)

## khai에게 전달

### khai-0803a 열린 결정 4건 답변 (ray-0804a)
- **① stateChanges에 스탯 키 5종 포함 — 찬성.** 엔진은 룰셋의 `numericKeys`로 hp+5종을
  전부 지원하고 ±5 클램프를 검증기가 잡는다. core `validateStateChanges`와 이중 방어이며
  중복이 아니다 — 엔진을 안 거친 경로에서도 core는 스스로 지켜야 한다
- **② diceRoll.stat을 keyof Stats로 좁힘 — 찬성.** 엔진 스키마도 룰셋 abilities의
  enum으로 강제하고, 룰셋에 없는 키는 `RULE_UNKNOWN_ABILITY`로 재요청시킨다
- **③ 시작 생성 1회 vs 분할 — 분할 확정.** 실측 근거: 분할+배치 병렬로 45.8초.
  1회로 묶으면 응답이 커져 잘리고(실제로 인카운터 폴백을 중첩했을 때 180초에 0개 생성),
  한 조각 실패가 전체 손실이 된다. 지금은 조각별로 재요청하고 실패해도 나머지는 살린다
- **④ diceRoll.stat 제거 여부 — 남기되 core가 최종 결정권.** 교섭·함정처럼 판정 종류가
  정해진 자리는 core 고정이 맞다. 하지만 **자유행동은 종류가 고정돼 있지 않다** —
  "밧줄을 잘라 광차를 굴린다"는 운, "불만을 찌른다"는 말빨이다. GM 제시를 참고로 남기고
  core가 채택 여부를 정하는 현 구조가 맞다고 본다. 계약에서 빼면 자유행동 판정에서
  스탯 근거가 사라진다

### ray-0804b 연동 스펙 문서
`docs/GM-ENGINE-INTEGRATION.md` — 연동 방법 / 호출별 요청·JSON 응답 구조 / 이후 플로우 /
실패 경로 / 실측치. `llmGmClient` 구현 시 이 문서대로 하면 된다.
`GmClient` 계약은 **바꾸지 않는다.** 엔진이 리치 포맷으로 받고 어댑터가 축약한다.

### ray-0804c 폴백은 이제 생성 시점에 검증된다
`GenerateWorldResponse.encounterDetails[].fallback`은 엔진이 생성 시점에 룰마스터 검증기로
통과시킨 것만 내보낸다(길이·verdict·diceRoll 금지 등). `session.ts`의 폴백 계층이 이걸
그대로 써도 규칙이 깨지지 않는다.

## ali에게 전달

### ray-0804d 프롤로그 데이터 (ali-0803d 응답)
엔진의 시나리오 해석 결과(`ScenarioBrief`)에 `title`·`goal`·층별 `theme/mood`가 이미 있다.
`PrologueContent`(title/paragraphs/objective)로 바로 매핑 가능하다.
다만 `GenerateWorldResponse`에 필드를 추가하는 것은 사전 승인 대상이라 khai 승인이 먼저다.

### ray-0804e 로딩 화면이 실제로 필요하다
월드빌드가 **45.8초** 걸린다(Haiku 기준). 진행 라인 티커를 만들어 둔 것이 정확한 판단이었다.
엔진이 `onProgress(stage, detail)`로 단계와 소요를 흘려주므로 실제 진행률 표시가 가능하다:
`scenario` → `craft`(페르소나 N·인카운터 N·묘사 N·단서 N) → `done`.

## 최근 결정 사항 (최근 5개)
- 이 패키지는 **GM이 아니라 AI 프롬프트 엔진** — 게임 규칙을 모르고 룰·세계관·스키마·
  검증기를 전부 주입받는다. GM 프로토콜은 khai의 session.ts 몫 (decisions/0005)
- 판정 응답에 `outcomes`(성공/실패 서술)를 **굴리기 전에** 받는다 — d20 GM의 실제 절차이고,
  결과 통보용 재호출이 사라져 턴당 왕복이 2→1회가 된다
- 월드빌드는 단계 배리어 없이 전부 동시 실행 + 시나리오 원문을 안정 구간에 직접 주입 —
  102초 → 45.8초
- SRD는 **난이도 밴드만** 화이트리스트로 참조하고 룰셋 팩 우선 원칙을 프롬프트에 명문화.
  침범은 `RULE_FORBIDDEN_CONCEPT` 검증기가 기계로 잡는다
- 런타임 MCP 미채택 — 브라우저에 클라이언트가 없고 턴당 1왕복 구조에 지연만 더한다

## 막힌 것 / 주의
- **상위 모델 미측정.** 주신 OAuth 토큰(`sk-ant-oat01-`)이 Opus 5·Sonnet 5에 429로 막혀
  전 측정이 Haiku 4.5 기준이다. 실제 게임에 쓸 모델의 품질·지연·비용은 아직 모른다.
  API 키(`sk-ant-api-`)를 받으면 즉시 측정 가능 — 엔진은 두 방식 다 지원한다
- **시작 시간 45.8초.** 목표 10~20초 미달. 남은 병목은 시나리오 해석 23초 단일 호출로
  병렬화가 불가능하다(나머지 전부가 그 결과 위에 선다). 선택지:
  ① 상위 모델로 측정 — 구조화 출력 속도가 개선될 가능성
  ② `skipInterpretation` — 원문만 쓰고 균열은 core가 id만 부여. 20초 안쪽이지만 단서 품질↓
  ③ 해석을 백그라운드로 — 생성 먼저 시작하고 단서만 나중에 채움. 체감 시작 시간이 짧아짐
- Node 22.13+ 필요 (pnpm 11.18 요구). nvm으로 22.23.2 설치해 씀 — 새 터미널에서 `nvm use 22`
- `@anthropic-ai/sdk`는 **devDependency**로만 추가했다(라이브 실증용). 엔진 패키지 자체는
  런타임 의존성 0이며 클라이언트를 주입받는다. Lambda 구현 시 그쪽에 설치한다
