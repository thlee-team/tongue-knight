# STATE-ray

마지막 갱신: 2026-08-05

## 지금 하는 일
프롬프트 **응답 속도 + 정확도** (prompt-quality 브랜치, PR #32 드래프트).
PR #31(속도 1차)은 main 병합 완료.

**전 구간 품질 (balanced 5라운드 확증)** — 시작 생성·굴림 결과·재판단·에필로그
1차 100%, 판정 턴 1차 93% / 최종 100%. 시작 생성 5판 전부 생성물 10/10 · 정합성 0.
`fast`·`accurate`도 1라운드씩 돌려 전 구간 100% 확인 (accurate 59.4초로 느린 대신
DC 폭이 1~25로 넓다). 마지막 두 수정이 이걸 만들었다:
① 길이 위반을 반려가 아니라 **잘라내기** (반려하면 재요청이 임계 경로에 얹히고,
판정 턴에서는 10초 예산을 넘겨 폴백이 나간다) ② 헤지가 **먼저 성공한 쪽**을 쓰게
(빠른 실패가 느린 성공을 이기고 있었다).

속도: 시작 생성 중앙값 30~35초, 판정 턴 중앙 9.1초(8회, 10초 초과 2/8).
**편차가 크다** — 시작 생성 26~49초, 턴 7~14초. 5회 이상 중앙값으로 보고,
개선 여부는 같은 세션에서 전후를 재라.
**정확도 레벨** `fast`/`balanced`/`accurate` 추가 — effort·확장 사고·재요청·청크·헤지·
해석 분할을 한 손잡이로. 레벨은 바닥값이고 개별 지정이 이긴다. 모델은 이 손잡이에 없다.

속도의 핵심 사실: **지연은 출력 토큰 수가 정한다** (약 50 tok/s + 요청당 5~8초).
호출 수나 동시성은 병목이 아니다. 그래서 (1) 안 쓰는 출력 안 만들기, (2) 기다려야
하는 것과 아닌 것을 같은 응답에 안 묶기, (3) 꼬리 자르기 순으로 효과가 크다.

`scripts/live-quality.test.ts`(전 구간 품질)로 실호출에서만 드러나는 것을 잡는다.
첫 실행에서 **판정 턴이 세계를 모른 채 판정하던 것**(턴 세션 안정 구간에 시나리오가
없었다 — 마법 없는 세계에서 불꽃 서술을 승인)과 **intro 길이 미검증**이 잡혔다.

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
- [x] **시작 시간 20~30초 목표** — 중앙값 29.9초 달성. 해석 3분할 + 안 쓰는 필드 제거 +
      느린 호출 헤지. 품질 손실 없음 (5판 연속 누락 0 · 정합성 0)
- [ ] **전 구간 품질 반복 측정** — `LIVE=1 Q_ROUNDS=n live-quality.test.ts`.
      1차 준수율(프롬프트가 유도를 잘 하는가)과 최종 성공률(폴백이 나가는 빈도)을
      위반 코드별로 본다. 속도 벤치와 같이 돌려야 "빠르지만 더 틀리는" 변경을 거른다
- [x] **1차 준수율** — 25% → 100%. 프롬프트로는 8→6문장이 한계였고, 길이 위반을
      잘라내는 쪽으로 바꿔 해결. 규칙 위반은 그대로 반려한다(자른다고 안 사라진다)
- [ ] SRD 발췌 + CC-BY 표기 (prompts/srd/) — decisions/0005 결과
- [ ] khai 연동 중 나오는 엔진 쪽 요청 대응
- [ ] OpenAI·Gemini 스텁 승격 (마감 후)

## khai에게 전달
- ray-0805a **판정 턴 재요청은 10초 예산을 넘긴다** — 길이 위반은 잘라내서 없앴지만,
  규칙 위반(난이도-DC 불일치·과도한 지렛대 보정·reject인데 굴림 제시)은 잘라낼 수 없어
  재요청으로 간다. 실측 40턴 중 3건(7%)이고 재요청은 약 8초를 더 쓴다 — `GM_TIMEOUT_MS`
  10초에서는 그 턴이 폴백으로 나간다. 엔진은 최종 100%지만 게임에서는 7%가 폴백이다.
  타임아웃 상향 또는 폴백 수용 여부는 session.ts 정책이라 khai 판단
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
