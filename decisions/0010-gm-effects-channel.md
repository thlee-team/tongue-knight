# 0010 — GM 행위 채널: stateChanges → effects 판별 유니온 전환

날짜: 2026-08-04 / 결정: khai / 구현: khai + Claude / 스키마 전환: ray (프롬프트 출력)

## 상황

LLM GM의 자유도를 넓히기로 함 — GM은 유저의 거의 모든 것을 결정할 수 있어야 한다
(HP/최대체력, 아이템, 스탯, 게임오버/엔딩, fog 제거, 강제 이동, 몬스터 소환·상태이상 등).
기존 `stateChanges` 평면 객체(스탯 ±5 / items / flags)로는 장면 조작·흐름 제어 행위를
표현할 수 없고, 필드를 계속 추가하면 검증·적용 코드가 필드마다 분기되어 커진다.

## 선택지

1. `stateChanges`에 필드 계속 추가 — 당장 싸지만 검증·적용이 평면 분기로 비대해짐
2. **`effects: GMEffect[]` 판별 유니온 배열로 일반화** (채택) — 행위마다 타입·검증 규칙이
   붙고, 스키마 자체가 GM 권한 범위가 된다

## 결정 (khai)

- `GMResponse`에 `effects?: GMEffect[]` 추가. **스키마가 곧 권한** — 유니온에 없는 행위는
  표현 불가, 검증 위반은 기존 재판단(rejudge) 루프로 반려 (±5 메커니즘의 일반화)
- 행위 3부류·적용은 core 고정 순서(정산 → 장면 조작 → 흐름 제어), 상세 한도는 RULES.md 10절:
  - 정산형: stats(±5) / items / flags / note
  - 장면 조작형: adjust-monster-hp / stun-monster / resolve-encounter / reveal-nodes
  - 흐름 제어형(**응답당 최대 1개**): spawn-encounter / teleport / ending
- 판단 근거 전달: `GMTurnRequest`에 **대상 후보 목록(candidates: 몬스터·노드 ID)** 동봉 —
  LLM은 후보 안에서만 고르고, core는 상태 기준으로 재검증 (환각 방어 이중화)
- 재량 가이드(승인 성향·명분 요구)는 프롬프트 몫(ray), core는 **상한만** 기계로 강제 —
  밸런스는 프롬프트 수정으로, 게임 붕괴 방지는 core로 분리
- 정산 규약 유지: effects는 **dice-result·rejudge 응답에서만** 적용 (verdict 응답의
  정산은 읽지 않음). 승인 시점 양 갈래 사전 확정 원칙도 유지 (mock 지시와 동형)

### 전환 절차 (khai 지시)

1. `stateChanges` 필드는 **유지한 채** `effects`를 추가하고, core는 stateChanges를
   effects로 변환하는 어댑터를 거쳐 **단일 적용 경로**로 처리한다
2. ray에게 프롬프트 출력 스키마를 effects로 전환 요청 (STATE-khai 통지)
3. ray가 전환을 완료하면 **ray가 khai에게 stateChanges 인터페이스 제거를 요청**한다
   (이 조항 자체를 요청에 포함) — khai가 제거를 수행하면 전환 완전 종료

## 근거

- 행위별 타입은 exhaustive switch로 누락이 컴파일에서 잡히고, 검증 규칙이 행위 옆에 붙는다
- 후보 목록 동봉은 LLM ID 환각을 원천 차단하면서 core 검증 코드도 단순하게 만든다
- 기존 rejudge 프로토콜·폴백 계층·주사위 주체(core) 원칙은 전부 재사용 — 프로토콜 무변경

## 결과

- core: `src/core/gmEffects.ts` (타입·검증·적용·전이 반환) + `Monster.stunnedTurns` +
  전투 기절 스킵. 스펙 게이트 테스트 포함
- gm: `GMResponse.effects` / `GMTurnRequest.candidates` 추가, session이 effects 기준으로
  검증·적용 (stateChanges는 어댑터 경유), 전이형은 스토어가 core 전이 함수로 소비
- 미구현 후속 후보(스키마에 넣지 않음 — 넣는 순간 권한이 생기므로 구현과 함께 추가):
  판정 보정(축복/저주), 자유행동 횟수 증감, 함정 설치/해제, 몬스터 스탯 변경, 페르소나 변화
- 엔딩 행위의 전제인 엔딩 상태 통합은 decisions/0011

## 추가 결정 (2026-08-04, PR #30 리뷰 중)

- **소환 몬스터는 GM 창조 신규 개체** (khai): spawn-encounter는 초기화 때 배치된 몬스터를
  참조(이동/재사용)하지 않는다 — 원본 인카운터와 HP·해소 상태를 공유해 "소환수를 처치하면
  원본 노드에 HP 0 몬스터가 남는" 모순이 생기기 때문 (Codex 지적 계기). GM은 소환수의
  **페르소나(서사)만 제시**하고 스탯·드랍은 core가 초기화와 같은 절차 생성으로 만든다
  (RULES.md 4절 "스탯은 코드, 페르소나는 LLM" 역할 분담 유지). 신규 개체는 전역 몬스터
  목록에 등록되어 살펴보기·설득·처치 기록·세이브가 기존 개체와 동일하게 동작한다
- **소환은 인카운터 전체가 독립이다** (khai 2026-08-05): 몬스터만이 아니라 돌입 서술(intro)도
  GM이 스폰 시점에 함께 창조한다 — 노드에 준비된 인트로·폴백(원래 배치 상대 전제)을
  일절 재사용하지 않는다 (TriggeredEncounter.spawned 표식으로 소비자 3곳 — 로그·장면
  서술·GM 실패 폴백 — 가 구분). 자유행동 컨텍스트도 소환 개체별로 분리해(`#spawn-<id>`)
  같은 노드 재소환이 이전 소환의 소비 횟수를 물려받지 않는다 (Codex 지적 계기)
- **소환 해소는 노드와 분리** (khai 2026-08-05): 소환에 하위 식별자(spawned.id — 소환수와
  1:1이라 monsterId 사용, null이면 노드 원래 이벤트)를 두고, 해소 경로(처치·도망·설득·
  resolve-encounter)는 소환 pending만 걷어낸다. 규칙: ① 소환 해소됨 → 다시 나타나지
  않고, 노드에 원래 배치된 조우는 미해소면 그대로 이어진다 ② 소환 미해소 → pending이
  이동을 막으므로 소환을 해결해야 원래 조우로 진행된다. teleport는 같은 노드 재진입도
  teleported 플래그로 이전 세션(함정 등)을 정리한다 (Codex 지적 계기)
- 수치 정산은 대상별 **합산 검증 + 합산 1회 적용** — 분할 제출의 한도 우회·클램프 순서
  의존을 모두 차단 (Codex 리뷰 2건)
