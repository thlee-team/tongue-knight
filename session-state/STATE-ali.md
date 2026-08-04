# STATE-ali

마지막 갱신: 2026-08-04

## 지금 하는 일
UI 폴리싱 (ui-polish 브랜치, core-vertical-slice에서 분기) — 실플레이 테스트 결과
최초 기획 UI가 적절하지 않은 부분들의 개편. 개편 대상 목록은 ali가 정리 예정.
직전 작업: 코어 연동 수직 슬라이스 PR #21 제출 (전 화면 플로우·로그 모델 적응·오토맵 개편)

## 다음 할 일 (우선순위순)
- [ ] UI 폴리싱 — 개편 대상 확정 후 진행 (ui-polish 브랜치)
- [ ] core-vertical-slice PR #21 리뷰 대응 → main 병합 (로그 포맷팅 모델 khai-0804b 적응
      포함 — LogPanel 토큰 렌더·채널 게이트·tok-* 스타일. 문자열 휴리스틱은 제거 완료)
- [ ] **연출 실플레이 연결** — 방출 방식은 별도 FxEvent 채널 대신 **로그 스트림 확장**으로
      제안 중 (ali-0804c — ali-0803c 구체화). khai 합의 후 토큰 확장 + UI 소비 규약 구현
- [ ] 에셋 파일럿 병렬 트랙 — 몬스터 회색조 1종·씬 배경 1종 프롬프트 준비(ali 생성) →
      틴트 시스템·2× 크롭 실측 검증 후 양산
- [ ] 프롤로그 GM 생성물 연결 — GenerateWorldResponse 확장 승인 후 (ali-0803d, 현재 폴백 문구)
- [ ] 설득 '주사위 대기' 국면 — 세션 분리 + rollDice() 조율 (ali-0803e)
- [ ] 마이너: 모달 포커스 트랩, 씬 묘사 vs 로그 역할 규칙 문서화
      (자유행동 IME Enter는 수직 슬라이스에서 처리 — isComposing 가드)

## khai에게 전달
- ali-0804a **스토어 소폭 수정 검토 요청** — newGame의 초기화 로그를 완료 후 일괄 반영에서
  진행 중 실시간 반영으로 변경 (로딩 화면 티커가 소비, turnSeq 가드 유지 — gameStore.ts).
  게임 로직 변경 없음. 몬스터 턴 자동 진행은 가이드대로 UI(컨테이너)가 소유.
  **로그 모델 병합 시 재정합(ali)**: 스트리밍을 pushDev 실시간 방출로 통합 — 완료 후
  pushDev(...initLog) 일괄 방출은 중복이라 제거. 로딩 티커는 dev 채널을 plainText로 소비.
  **셀렉터 1개 추가(ali, Codex 리뷰 P1 반영)**: selectCanAdvanceFloor — goNextFloor 허용
  조건과 대칭. UI가 core canAdvanceFloor를 직접 판정하던 것을 셀렉터 소유로 이관
- ali-0804c **연출 방출은 별도 FxEvent 채널 대신 로그 스트림 확장으로 제안** (ali-0803c
  구체화 — khai-0804b 로그 모델을 보니 스토어는 이미 구조화 사실 스트림을 방출 중이라,
  같은 사실을 두 채널로 이중 방출하면 방출 지점마다 동기화 부담이 생김). 합의 요청 3건:
  ① **태그 토큰에 구조화 필드 추가** — dice 토큰에 roll/modifier/dc/success 숫자,
     damage/heal에 amount (text는 유지 — 렌더는 기존 폴백 그대로, 데이터만 동봉)
  ② **로그에 구조화 안 된 연출 계기를 엔트리/필드로 추가** — verdict(approve/reject),
     설득 주사위(현재 세션 서술 문장뿐), 보스 인트로. 초상화 표정·입력창 펄스·verdict
     스탬프의 훅이 필요
  ③ **UI 소비 규약** — 마지막 소비 로그 id 이후 diff만 FX 큐잉 (id 단조증가 활용),
     새 게임·로드 직후는 리플레이 방지로 소비 포인터 리셋
  어떤 연출로 표현할지의 매핑은 지금처럼 UI(GameScreen) 소유 유지. fx/fxEvents.ts의
  FxEvent 타입은 합의 결과에 따라 로그 엔트리→연출 매핑의 내부 표현으로 격하 가능
- ali-0803d **GenerateWorldResponse에 프롤로그 필드 필요** — 프롤로그 화면은 연결됐고
  폴백 문구(gameText.ts FALLBACK_PROLOGUE)로 동작 중. GM 인터페이스 변경(사전 승인 대상)이라
  khai 승인 + ray 프롬프트 반영 필요 (PrologueContent: title/paragraphs/objective)
- ali-0803e **설득 플로우에 '주사위 대기' 국면 필요 (ali 기획 결정)** — 승인 후 주사위를
  자동으로 굴리지 않는다: 승인 → 굴릴 수 있음 상태로 전이하고 **굴림 확정은 유저의 결정**
  (거절 → 굴림 불가). 현재 runPersuasion은 verdict→주사위→결과를 한 호출에 자동 진행하므로
  세션 분리 + 스토어 rollDice() 액션 필요. "승인 후 안 굴리면 사용횟수 차감?"은 규칙 보완
  필요 — RULES.md 3절 갱신도 함께 논의

## 최근 결정 사항 (최근 5개)
- **뷰모델 유도는 순수 함수** deriveViewModel(UI 계층, mapLayout과 동렬) — 국면·가능 액션은
  셀렉터 결과를 입력으로 받고 재판정하지 않는다. 시드 주입 게이트 테스트 동반
- **몬스터 턴 자동 진행은 컨테이너 소유** — combat.turn==='monster'면 600ms 후 attack() 재호출
  (UI-STORE-GUIDE 액션 규약), 몬스터 턴 동안 행동 선택지는 비운다
- **개체 살펴보기 = 씬 몬스터 클릭 → 전용 오버레이** (RULES.md 3절 공개 범위:
  이름/성격/말버릇/생명력/공격력/방어력. 말빨·운 비공개 문구 표기). 모달 색 = 몬스터 보라
- **게임 고정 문구는 gameText.ts 단일 저장소** — 층 이름(LORE 3절)·목표·프롤로그 폴백·
  층별 분위기 서술. GM 계약 확장 시 폴백부터 대체
- 타이틀 복귀·프롤로그 열람 완료 2개만 App 로컬 상태 — 나머지 화면 전환은 selectPhase 단일 기준

## 막힌 것 / 주의
- GM LLM 프로바이더 미정 — Lambda 구현 전 결정 필요 (결정 시 decisions/ 기록 대상)
- 검증 팁: 헤드리스(숨김) 탭에서는 rAF가 얼어 framer-motion 화면 전환이 완료되지 않는다 —
  브라우저 자동 검증 시 MotionGlobalConfig.skipAnimations + 타이머 심 필요 (앱 버그 아님)
- 실제 에셋 투입 시 씬 2× 크롭 범위·몬스터 배치 좌표 재검 필요 (플레이스홀더 기준 구현)
