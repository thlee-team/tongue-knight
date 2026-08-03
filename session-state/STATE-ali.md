# STATE-ali

마지막 갱신: 2026-08-03

## 지금 하는 일
판정·연출 시스템 (judgement-fx 브랜치) — 구현·피드백 반영 완료, PR #17 제출.
병합 후 core 연동(수직 슬라이스) 브랜치 시작 예정

## 다음 할 일 (우선순위순)
- [ ] judgement-fx PR #17 → main 병합
- [ ] **core 연동 수직 슬라이스** (새 브랜치) — GameState → GameScreenVM 유도 +
      App 화면 플로우(title→loading→prologue→game→ending) + 스토어 액션 연결
      (+ 개체 살펴보기 UI, 인벤토리 사용 동선 포함)
- [ ] 에셋 파일럿 병렬 트랙 — 몬스터 회색조 1종·씬 배경 1종 프롬프트 준비(ali 생성) →
      틴트 시스템·2× 크롭 실측 검증 후 양산
- [ ] **스토어 FxEvent 방출** — khai와 조율 후 (ali-0803c 참조), 화면 플로우 연결
      (App: title→loading→prologue→game→ending, useGameStore 기반 — UI-STORE-GUIDE)
- [ ] **개체 살펴보기 UI** — 몬스터 클릭 → 이름/성격/말버릇/생명력/공격/방어 (RULES.md 3절)
- [ ] **core 연동** — GameState → GameScreenVM 유도 함수 (스토어·mock GM은 머지됨)
- [ ] 인벤토리 아이템 사용 동선 (회복 물약 — 스토어 useInventoryItem 연결)
- [ ] 에셋 교체 + 몬스터 틴트 시스템 (씬 배경·회색조 스프라이트·초상화 표정 — ART.md #3~6)
- [ ] 마이너: 모달 포커스 트랩, 자유행동 IME 조합 중 Enter 처리 검증, 씬 묘사 vs 로그 역할 규칙

## khai에게 전달
- ali-0803c **연출 이벤트 계약 협의 요청** — src/components/game/fx/fxEvents.ts의 FxEvent를
  스토어 액션이 로그와 함께 방출해 주면 연출이 구동됨 (필드는 core 반환값에 맞춰 설계).
  방출 지점: 판정 직후(dice-roll)·인카운터 발동(encounter-start)·verdict·피해/회복·
  층 이동·보스·엔딩. src/store 소유권이 khai라 구현 주체·방식 협의 필요
- ali-0803d **GenerateWorldResponse에 프롤로그 필드 필요** — 새 게임 시작 시 세계관
  컨셉·스토리를 보여주는 프롤로그 화면을 만들었는데(PrologueContent: title/paragraphs/
  objective — screens/PrologueScreen.tsx) GM 시작 생성물에 해당 필드가 없음.
  GM 인터페이스 변경(사전 승인 대상)이라 khai 승인 + ray 프롬프트 반영 필요
- ali-0803e **설득 플로우에 '주사위 대기' 국면 필요 (ali 기획 결정)** — 승인 후 주사위를
  자동으로 굴리지 않는다: 승인 → 굴릴 수 있음 상태로 전이하고 **굴림 확정은 유저의 결정**
  (거절 → 굴림 불가). 현재 runPersuasion은 verdict→주사위→결과를 한 호출에 자동 진행하므로
  세션 분리 + 스토어 rollDice() 액션 필요. "승인 후 안 굴리면 사용횟수 차감?"은 규칙 보완
  필요 — RULES.md 3절 갱신도 함께 논의

## 최근 결정 사항 (최근 5개)
- 연출은 **FxEvent 계약 + 순차 재생 큐**(fx/fxQueue, 순수 로직+게이트 테스트)로 구동 —
  스토어 수정 없이 계약·DEV 데모 트리거로 선행 구현, 방출은 khai 조율 (ali-0803c)
- 새 게임 플로우에 **로딩 화면**(GM 생성 진행 라인 티커)과 **프롤로그 화면**(스토리
  타이핑 + 의뢰 표기) 신설 — 프롤로그 데이터는 GM 계약 확장 필요 (ali-0803d)
- 엔딩 화면이 **사망 후 로드 3지점 선택**을 겸한다 (RULES.md 9절 — 별도 화면 아님)
- 게임 UI는 **FHD(1920×1080) 디자인 상한** — 초과 해상도에선 UI 전체 중앙 배치 +
  화면 전체 레터박스. 씬 비주얼은 조건 충족 시 2× 크롭(바닥 정렬)
- **버튼 위상 4단계**(strong/accent/기본/ghost) · **Esc는 모달 닫기 전용** ·
  모달은 딤 백드롭 + 전용 색 + 닫기 버튼

## 막힌 것 / 주의
- GM LLM 프로바이더 미정 — Lambda 구현 전 결정 필요 (결정 시 decisions/ 기록 대상)
- AGENTS.md 확정 명세 인덱스의 frontend-design 스킬이 현 세션 환경에 미설치 —
  스킬 설치 또는 표 갱신 필요 (이번 작업은 기존 index.css·TitleScreen 관례를 따름)
- 실제 에셋 투입 시 씬 2× 크롭 범위·몬스터 배치 좌표 재검 필요 (플레이스홀더 기준 구현)
