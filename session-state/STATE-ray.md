# STATE-ray

마지막 갱신: 2026-08-04

## 지금 하는 일
프롬프트 응답 속도 개선 (prompt-speed 브랜치, PR #31). PR #18은 main 병합 완료.
**턴 40초 → 8.9초, 시작 생성 74.8초 → 40.4초** (Sonnet 5 실측).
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
- [ ] **GM_TIMEOUT_MS 조정 협의** — 판정 턴 8.9초(최대 9.9초)로 10초에 딱 붙어 있다 (ray-0804l)
- [ ] **시작 시간 20초 목표** — 40.4초. 남은 절감은 인카운터도 해석 전에 시작하는 것인데
      층 테마·보스 균열이 빠져 품질이 떨어진다. **기획 판단 필요**
- [ ] SRD 발췌 + CC-BY 표기 (prompts/srd/) — decisions/0005 결과
- [ ] khai 연동 중 나오는 엔진 쪽 요청 대응
- [ ] OpenAI·Gemini 스텁 승격 (마감 후)

## khai에게 전달
- khai-0803a 해결 — 열린 결정 4건 확정, decisions/0008. 요약: ①②는 찬성,
  ③은 분할 확정(실측 45.8초 / 1회 묶음은 180초에 0개 생성), ④는 유지하되 core가 최종 결정권
- khai-0803d 해결 — 교섭 몬스터 포함분 반영, buildWorld skeleton.monsters로 전달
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
- ray-0804l **GM_TIMEOUT_MS(10초)가 판정 턴(8.9초, 최대 9.9초)에 딱 붙어 있다** — 넘으면
  그 턴은 폴백이라 GM 서술이 도달하지 못한다. 엔진 쪽 단축은 40초→8.9초까지 했고
  여유가 1초뿐이다. 값 상향을 권한다 (session.ts 정책이라 khai 판단)
- ray-0804m **llmGmClient 구현·검증 완료** — src/gm/llmGmClient.ts. mockGm과 교체 가능.
  `createLlmGmClient({ engine, ruleset, scenario })` 한 줄이면 된다.
  스토어 배선(`createMockGm()` 교체)은 Lambda 중계 후에 khai가 판단.
  게이트: src/gm/llmGmClient.test.ts(11, 오프라인) · scripts/live-playthrough.test.ts(LIVE=1)

## ali에게 전달
- ray-0804d ali-0803d 반영 — ScenarioBrief에 **prologue(문단 배열)** 추가했다.
  PrologueContent 매핑: title←title / paragraphs←prologue / objective←goal.
  누락 시 WB_NO_PROLOGUE로 잡힌다. GenerateWorldResponse 필드 추가는 khai 승인 선행
- ray-0804j 연출 재료 (ali-0803c 참고) — 판정 응답에 attitudeDelta·leverageImpact·
  difficulty가 있다. 태도 변화·기발한 해법 인정·난이도 등급을 FX로 쓸 수 있다
  (leverage는 중첩 객체에서 평평한 필드로 바뀌었다 — 스키마 복잡도 한계, decisions/0009)
- ray-0804e 로딩 화면이 실제로 필요하다 — 월드빌드 68~78초(Haiku 기준).
  엔진이 onProgress(stage, detail)로 진행을 흘려주므로 실제 진행률 표시 가능
  (scenario → craft → done)

## 최근 결정 사항 (최근 5개)
- 속도는 실측으로만 정한다 — live-bench(턴)·live-worldbench(시작)로 회귀 확인.
  쪼개기는 항목이 많을 때만 값을 한다 (해석 2축 분할은 이득 0이라 되돌림)
- 판정 턴은 확장 사고 OFF + effort low, 결과 통보는 판정 응답의 outcomes 재사용
- 굴림 결과 통보는 판정 턴이 아니다 — 전용 스키마·검증기로 분리 (decisions/0009)
- 생성 누락은 어댑터가 mock GM 생성물로 그 자리만 메운다 (게임에 빈 노드를 남기지 않음)
- PR #18 Codex 리뷰 8건 처리 — 6건 수용·1건 부분 수용·1건 사용자 승인 (decisions/0009)
- 생성 폴백은 주사위를 탄다 (approve + diceRoll + outcomes) — RULES 10절 준수
- 이 패키지는 GM이 아니라 **AI 프롬프트 엔진** — 게임 규칙을 모르고 룰·세계관·스키마·
  검증기를 주입받는다. GM 프로토콜은 session.ts 몫 (decisions/0005)

## 막힌 것 / 주의
- **상위 모델 429는 해결됨** — 토큰 문제가 아니라 드라이버가 OAuth 필수 system 블록을
  안 붙인 것이었다. `authMode: 'oauth'`로 해결. Opus 5·Sonnet 5 전부 열린다 (PR #31)
- GM LLM 프로바이더는 **결정됨** (decisions/0005) — ali·khai STATE에 아직 미정으로 남아 있다
- **시작 시간 40.4초** (목표 10~20초 미달). 해석 22초가 여전히 절반이고, 인카운터·단서가
  그 뒤에 선다. 더 줄이려면 인카운터도 해석 전에 시작해야 하는데 층 테마·보스 균열이
  빠진다 — 속도 대 품질, 기획 판단이 필요하다
- **판정 턴 8.9초** — GM_TIMEOUT_MS(10초)에 딱 붙어 있다. 최대 9.9초 (ray-0804l)
- 오프라인 테스트만으로는 이런 결함이 안 잡힌다 — 실호출 한 판에서 결과 통보가 매번
  폴백으로 새는 것, 에필로그가 없는 인물을 지어내는 것이 드러났다.
  `LIVE=1 pnpm vitest run scripts/live-playthrough.test.ts`를 바꿀 때마다 돌릴 것
- Node 22.13+ 필요 (pnpm 11.18 요구) — nvm 22.23.2 설치해 사용. 새 터미널에서 `nvm use 22`
- @anthropic-ai/sdk는 devDependency (라이브 실증용). 엔진 패키지는 런타임 의존성 0이며
  클라이언트를 주입받는다 — Lambda 구현 시 그쪽에 설치
