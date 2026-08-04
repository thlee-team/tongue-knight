# STATE-ray

마지막 갱신: 2026-08-04

## 지금 하는 일
AI 프롬프트 엔진 (ai-prompt-engine 브랜치, PR #18 Draft) — 엔진·d20 프리셋·월드빌드
파이프라인 구현 완료, 실제 Claude 호출로 전 기능 실증 완료. 남은 것은 게임 연결.

## 다음 할 일
- [ ] **src/gm/llmGmClient.ts** — GmClient 계약 어댑터. #12 머지로 조건 갖춰짐.
      스펙·체크리스트: docs/GM-ENGINE-INTEGRATION.md
- [ ] **시작 시간 20초 목표** — 현재 45.8초. 병목은 시나리오 해석 23초(병렬 불가).
      선택지 3안은 '막힌 것' 참조. ali 로딩 화면과 함께 체감 시간부터 재는 게 순서
- [ ] Lambda 중계 — 키 은닉. 엔진은 클라이언트를 주입받으므로 Lambda가 SDK를 소유
- [ ] 상위 모델 실측 (Opus 5 / Sonnet 5) — API 키 확보 시
- [ ] SRD 발췌 + CC-BY 표기 (prompts/srd/) — decisions/0005 결과
- [ ] OpenAI·Gemini 스텁 승격 (마감 후)

## khai에게 전달
- khai-0803a 해결 — 열린 결정 4건 확정, decisions/0007. 요약: ①②는 찬성,
  ③은 분할 확정(실측 45.8초 / 1회 묶음은 180초에 0개 생성), ④는 유지하되 core가 최종 결정권
- khai-0803d 해결 — 교섭 몬스터 포함분 반영, buildWorld skeleton.monsters로 전달
- ray-0804b 연동 스펙 — docs/GM-ENGINE-INTEGRATION.md (요청·JSON 응답·이후 플로우·
  실패 경로·체크리스트). GmClient 계약은 바꾸지 않는다, 어댑터가 축약한다
- ray-0804c 폴백은 생성 시점에 룰마스터 검증을 통과한 것만 나온다 —
  session.ts 폴백 계층이 그대로 써도 규칙이 깨지지 않는다
- ray-0804f **outcomes로 dice-result 턴을 생략할 수 있다** — 판정 응답에 성공/실패 서술이
  이미 들어 있어 결과 통보용 재호출이 불필요하다. 턴당 왕복 2→1회
  (docs/GM-ENGINE-INTEGRATION.md 2-2절)

## ali에게 전달
- ray-0804d ali-0803d 관련 — 프롤로그 데이터는 엔진 ScenarioBrief(title·goal·층별
  theme/mood)로 매핑 가능. GenerateWorldResponse 확장은 사전 승인 대상이라 khai 승인 선행
- ray-0804e 로딩 화면이 실제로 필요하다 — 월드빌드 45.8초(Haiku 기준).
  엔진이 onProgress(stage, detail)로 진행을 흘려주므로 실제 진행률 표시 가능
  (scenario → craft → done)

## 최근 결정 사항 (최근 5개)
- GM 인터페이스 열린 결정 4건 확정 (decisions/0007)
- 이 패키지는 GM이 아니라 **AI 프롬프트 엔진** — 게임 규칙을 모르고 룰·세계관·스키마·
  검증기를 주입받는다. GM 프로토콜은 session.ts 몫 (decisions/0005)
- 판정 응답에 outcomes(성공/실패 서술)를 굴리기 전에 받는다 — d20 GM의 실제 절차이고
  결과 통보용 재호출이 사라진다
- 월드빌드는 단계 배리어 없이 동시 실행 + 시나리오 원문을 안정 구간에 직접 주입 (102→45.8초)
- SRD는 난이도 밴드만 참조하고 룰셋 팩 우선을 프롬프트에 명문화 — 침범은
  RULE_FORBIDDEN_CONCEPT 검증기가 기계로 잡는다

## 막힌 것 / 주의
- **상위 모델 미측정** — 받은 OAuth 토큰이 Opus 5·Sonnet 5에 429로 막혀 전 측정이
  Haiku 4.5 기준이다. 실제 쓸 모델의 품질·지연·비용을 모른다. 엔진은 API 키·OAuth 둘 다 지원
- **시작 시간 45.8초** (목표 10~20초 미달). 병목은 시나리오 해석 23초 단일 호출로
  병렬화 불가. 선택지: ① 상위 모델로 재측정 ② skipInterpretation(20초 안쪽, 단서 품질↓)
  ③ 해석을 백그라운드로 (생성 먼저, 단서만 나중)
- Node 22.13+ 필요 (pnpm 11.18 요구) — nvm 22.23.2 설치해 사용. 새 터미널에서 `nvm use 22`
- @anthropic-ai/sdk는 devDependency (라이브 실증용). 엔진 패키지는 런타임 의존성 0이며
  클라이언트를 주입받는다 — Lambda 구현 시 그쪽에 설치
