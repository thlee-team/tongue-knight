# STATE-ray

마지막 갱신: 2026-08-04

## 지금 하는 일
AI 프롬프트 엔진 (ai-prompt-engine 브랜치, PR #18) — main 병합 후 Codex 리뷰 2회 반영 완료.
**`src/gm/llmGmClient.ts`까지 만들어 실제 GM 엔진 경유로 게임 한 판을 실호출로 돌렸다.**
남은 것은 Lambda 중계와 스토어 배선.

## 작업 순서 (의존)
```
[완료] ray: packages/prompt-engine + llmGmClient + 연동 스펙
   ↓  docs/GM-ENGINE-INTEGRATION.md
[다음] ray: Lambda 중계 (키 은닉) — 브라우저에 키를 둘 수 없어 선행 조건
   ↓
[다음] khai: gameStore의 createMockGm()을 llmGmClient로 교체 (src/gm·src/store 소유)
```

## 다음 할 일
- [ ] **Lambda 중계** — 키 은닉. 엔진이 클라이언트를 주입받으므로 Lambda가 SDK를 소유한다
- [ ] **턴 지연 해결** — 실측 턴당 55초 안팎. GM_TIMEOUT_MS가 10초라 실제 게임에서는
      매번 폴백이 나간다 (ray-0804l). 구조화 출력 스키마 축소가 1순위 후보
- [ ] **시작 시간 20초 목표** — 실측 78초. 병목은 시나리오 해석(병렬 불가).
      선택지 3안은 '막힌 것' 참조. ali 로딩 화면과 함께 체감 시간부터 재는 게 순서
- [ ] 상위 모델 실측 (Opus 5 / Sonnet 5) — API 키 확보 시
- [ ] SRD 발췌 + CC-BY 표기 (prompts/srd/) — decisions/0005 결과
- [ ] khai 연동 중 나오는 엔진 쪽 요청 대응
- [ ] OpenAI·Gemini 스텁 승격 (마감 후)

## khai에게 전달
- khai-0803a 해결 — 열린 결정 4건 확정, decisions/0008. 요약: ①②는 찬성,
  ③은 분할 확정(실측 45.8초 / 1회 묶음은 180초에 0개 생성), ④는 유지하되 core가 최종 결정권
- khai-0803d 해결 — 교섭 몬스터 포함분 반영, buildWorld skeleton.monsters로 전달
- ray-0804g **엔진 준비 완료 — 연동은 khai 작업이다.** src/gm/은 khai 소유라
  `llmGmClient.ts`(GmClient 구현체)를 khai가 만들어 session.ts에 꽂으면 된다.
  mock GM과 교체 가능하도록 계약은 그대로다. 막히는 지점은 나에게 넘겨라
- ray-0804b 연동 스펙 — docs/GM-ENGINE-INTEGRATION.md (요청·JSON 응답·이후 플로우·
  실패 경로·구현 체크리스트). 이 문서만 보고 구현 가능하게 썼다
- ray-0804c 폴백은 생성 시점에 룰마스터 검증을 통과한 것만 나온다 —
  session.ts 폴백 계층이 그대로 써도 규칙이 깨지지 않는다
- ray-0804f **outcomes로 dice-result 턴을 생략할 수 있다** — 판정 응답에 성공/실패 서술이
  이미 들어 있어 결과 통보용 재호출이 불필요하다. 턴당 왕복 2→1회
  (docs/GM-ENGINE-INTEGRATION.md 2-2절)
- ray-0804h **GM LLM 프로바이더 미정은 해결됨** — Anthropic 완제품 + OpenAI/Google 스텁,
  decisions/0005. 실측까지 끝났으니 양쪽 STATE '막힌 것'에서 지워도 된다
- ray-0804i ali-0803e(승인 후 주사위 대기)와 outcomes는 궁합이 좋다 — 승인 시점에
  성공/실패 서술을 미리 받아두므로 유저가 나중에 굴려도 **추가 LLM 호출이 0**이다.
  세션 분리 시 엔진 쪽 변경은 필요 없다
- ray-0804k **생성 폴백 형태가 바뀌었다** — reject 고정에서 approve + diceRoll +
  outcomes로. RULES 10절 "verdict는 주사위 결과로 결정"을 어기고 있었다(Codex 지적).
  session.ts의 prepared 폴백을 GMResponse 그대로 쓰면 주사위 경로를 그대로 탄다
  (decisions/0009, docs/GM-ENGINE-INTEGRATION.md 2-1절)
- ray-0804l **GM_TIMEOUT_MS 10초로는 실제 LLM 턴이 못 들어온다** — Haiku 실측 턴당
  55초 안팎(구조화 출력 + 검증 재요청). 지금 값이면 매 턴 폴백이 나가 GM 서술이 게임에
  도달하지 못한다. 엔진 쪽 단축은 내가 하되, 타임아웃 값·로딩 표시는 session.ts 정책이라
  협의 필요
- ray-0804m **llmGmClient 구현·검증 완료** — src/gm/llmGmClient.ts. mockGm과 교체 가능.
  `createLlmGmClient({ engine, ruleset, scenario })` 한 줄이면 된다.
  스토어 배선(`createMockGm()` 교체)은 Lambda 중계 후에 khai가 판단.
  게이트: src/gm/llmGmClient.test.ts(11, 오프라인) · scripts/live-playthrough.test.ts(LIVE=1)

## ali에게 전달
- ray-0804d ali-0803d 반영 — ScenarioBrief에 **prologue(문단 배열)** 추가했다.
  PrologueContent 매핑: title←title / paragraphs←prologue / objective←goal.
  누락 시 WB_NO_PROLOGUE로 잡힌다. GenerateWorldResponse 필드 추가는 khai 승인 선행
- ray-0804j 연출 재료 (ali-0803c 참고) — 판정 응답에 attitudeDelta·leverage.impact·
  difficulty가 있다. 태도 변화·기발한 해법 인정·난이도 등급을 FxEvent로 쓸 수 있다
- ray-0804e 로딩 화면이 실제로 필요하다 — 월드빌드 69~75초(Haiku 기준).
  엔진이 onProgress(stage, detail)로 진행을 흘려주므로 실제 진행률 표시 가능
  (scenario → craft → done)

## 최근 결정 사항 (최근 5개)
- 굴림 결과 통보는 판정 턴이 아니다 — 전용 스키마·검증기로 분리 (decisions/0009)
- 생성 누락은 어댑터가 mock GM 생성물로 그 자리만 메운다 (게임에 빈 노드를 남기지 않음)
- PR #18 Codex 리뷰 8건 처리 — 6건 수용·1건 부분 수용·1건 사용자 승인 (decisions/0009)
- 생성 폴백은 주사위를 탄다 (approve + diceRoll + outcomes) — RULES 10절 준수
- 이 패키지는 GM이 아니라 **AI 프롬프트 엔진** — 게임 규칙을 모르고 룰·세계관·스키마·
  검증기를 주입받는다. GM 프로토콜은 session.ts 몫 (decisions/0005)

## 막힌 것 / 주의
- **상위 모델 미측정** — 받은 OAuth 토큰이 Opus 5·Sonnet 5에 429로 막혀 전 측정이
  Haiku 4.5 기준이다. 실제 쓸 모델의 품질·지연·비용을 모른다. 엔진은 API 키·OAuth 둘 다 지원
- GM LLM 프로바이더는 **결정됨** (decisions/0005) — ali·khai STATE에 아직 미정으로 남아 있다
- **시작 시간 78초** (목표 10~20초 미달, 3회 실측). 병목은 시나리오 해석 단일 호출로
  병렬화 불가. 선택지: ① 상위 모델로 재측정 ② skipInterpretation(단서 품질↓)
  ③ 해석을 백그라운드로 (생성 먼저, 단서만 나중). **선택이 더 급해졌다**
- **턴 지연 55초** — GM_TIMEOUT_MS(10초)를 크게 넘어 실제 게임에서는 매번 폴백이다.
  구조화 출력 스키마가 클수록 느려지므로 판정 스키마 축소가 1순위 (ray-0804l)
- 오프라인 테스트만으로는 이런 결함이 안 잡힌다 — 실호출 한 판에서 결과 통보가 매번
  폴백으로 새는 것, 에필로그가 없는 인물을 지어내는 것이 드러났다.
  `LIVE=1 pnpm vitest run scripts/live-playthrough.test.ts`를 바꿀 때마다 돌릴 것
- Node 22.13+ 필요 (pnpm 11.18 요구) — nvm 22.23.2 설치해 사용. 새 터미널에서 `nvm use 22`
- @anthropic-ai/sdk는 devDependency (라이브 실증용). 엔진 패키지는 런타임 의존성 0이며
  클라이언트를 주입받는다 — Lambda 구현 시 그쪽에 설치
