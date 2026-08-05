# 0013 — 판정 응답 통합: outcomes 갈래 번들(서술+effects) + dice-result 턴 폐지

날짜: 2026-08-05 / 결정: khai / 구현: khai + Claude
(원래 ray 몫이던 khai-0804j 프롬프트 전환을 khai가 인수해 함께 수행)

## 상황

decisions/0010의 effects 채널은 "정산은 dice-result·rejudge 응답에서만"이라는 규약으로
설계됐는데, 속도 최적화(판정 응답의 outcomes 서술 재사용 — 왕복 2→1회, ray-0804f)가
dice-result 호출 자체를 생략하면서 **재사용 경로에 정산이 아예 없는 구멍**이 생겼다.
또 서술(outcomes)과 정산(effects)이 다른 응답에 나뉘어 실려, GM의 원자적 판단
("성공하면 이 일이, 실패하면 저 일이 일어난다")이 스키마에서 쪼개져 있었다.

## 선택지

1. dice-result 호출을 되살려 정산을 싣는다 — 턴당 왕복 2회로 회귀 (+7~29초)
2. **판정 응답에 갈래 번들을 통합하고 dice-result 턴을 폐지** (채택)

## 결정 (khai)

- `GMResponse.outcomes = { success, failure }`, 각 갈래는 `{ narration, effects? }` —
  서술과 정산이 한 몸. GM의 판단은 원자적이고, 주사위는 갈래를 고를 뿐이다.
  처리 레이어가 다른 것(서술→로그, effects→core 검증·적용)은 소비 시점 이야기일 뿐
  전송 스키마를 쪼갤 이유가 아니다.
- **dice-result 턴 타입을 프로토콜에서 제거.** 굴림 후 core가 갈래를 선택해 서술
  출력·effects 적용 — GM 재호출 없음. 굴림 눈금 반영 서술(useOutcomes:false 모드)은
  포기한다 (판정 라인이 눈금을 따로 보여준다).
- **번들을 세이브에 싣는다**: PendingRoll에 outcomes 보관 → localStorage 세이브에 포함
  (SAVE_SCHEMA_VERSION 2). 새로고침 복원 후의 굴림도 LLM 호출 0.
- 정산 규약 일반화: "effects는 **갈래가 확정된 뒤에만** 적용된다" — 판정 응답의 갈래
  effects는 굴림 후 해당 갈래만, 최상위 effects는 rejudge 응답(갈래 확정 후 정산 교정)
  에서만. verdict 시점 최상위 정산은 계속 읽지 않는다 (승인 낚시 방지 유지).
- 안전망 재배치: 판정 응답에 outcomes 누락 시 session이 폴백 번들(중립 서술·정산 없음)로
  보정. 적용 시점 core 검증 실패(승인~굴림 사이 상태 드리프트)는 판정 턴을 앵커로
  rejudge 1회 → 재실패 시 최종 reject (기존 규약 유지). 준비 폴백·mock GM도 번들 형태.

### effects 전송 표현 (스키마 복잡도 실측 결과)

- 목표는 "평평한 초집합 + type enum" 객체 스키마였으나, **`$defs` 공유로도
  `400 "Schema is too complex."`** (실호출, 244초 컴파일 후 거부 — live-schema.test.ts).
  구조화 출력은 스키마 전체를 문법으로 컴파일하므로(constrained decoding) GM이 실제로
  몇 개만 출력하는지와 무관하게 **정의 크기 자체**가 한계에 걸린다.
- 그래서 effects는 **JSON 문자열 배열**로 전송한다: 각 항목이 effect JSON 객체 하나를
  문자열로 담는다. 문법 비용이 사실상 0이라 유형이 늘어도 스키마가 커지지 않는다.
- 형태 강제는 3중: ① `normalizeAdjudication`이 파싱(실패 항목은 원문 유지) →
  ② 엔진 `effectsWithinRuleset` 검증기(형태·한도·candidates ID, 위반 시 재요청) →
  ③ core `validateEffects`(상태 기준 최종선, 위반 시 rejudge). "모델을 믿지 않는" 원칙
  그대로 — 강제 지점만 스키마에서 검증기로 옮겼다.
- effect의 정확한 JSON 형태는 프롬프트 안정 구간(`effectsChannelSection`)이 가르친다.

## 결과

- gm: `GMOutcome`/`GMOutcomes` 계약 신설, GMTurnType에서 dice-result 제거,
  session의 갈래 선택·폴백 번들 보정, mock GM 무상태화(지시 정산이 번들에 직접 실림),
  llmGmClient의 pendingOutcomes 캐시·isResult 분기 제거 + candidates 동봉
- store: PendingRoll.outcomes 영속화 (SAVE_SCHEMA_VERSION 2 — 구버전 조용히 폐기),
  로더에 번들 골격 가드(부분 손상 시 대기 굴림만 폐기)
- prompt: adjudicationSchema에 갈래 번들 + effects 문자열 배열, diceResultSchema·
  d20ResultValidators 제거, effectsWithinRuleset·effectsChannelSection 신설
- 실호출 검증: 스키마 수용(live-schema) + 풀 플레이스루 완주(live-playthrough,
  갈래 서술 정상 채택)
- 남은 것: stateChanges 인터페이스 제거(decisions/0010 전환 절차 종결 — LLM·mock 모두
  effects로 전환됐으므로 잔여는 계약 정리뿐), 프롬프트의 effects 출력 품질 튜닝

## 셀프리뷰 조치 (2026-08-05, 서브에이전트 리뷰 P1×4·P2×4 — 전건 수정)

- **restore를 set() 이전으로** (P1×2, 재현 실증): 복원 액션(resumeGame·loadFrom)의 set()이
  저장 subscriber를 동기 실행하므로, 대화 복원이 그 뒤면 빈 스냅샷이 세이브를 파괴하거나
  (이어하기 직후 재새로고침 시 대화 전량 소실) 되감기 전 대화가 슬롯에 박제된다
- **거울 슬롯 기록을 subscriber 휴리스틱 → 전이 액션 명시 기록으로** (P1·P2): 노드 diff
  휴리스틱은 되감기를 진입으로 오인하고, core의 층 슬롯 시맨틱(advanceFloor 항상 덮어쓰기 /
  teleport 부재 시만)과 어긋났다. newGame·move·goNextFloor·teleport 4곳에서 core 기록과
  같은 시점에 명시적으로 찍는다 (captureEntrySlots)
- **rejudge 교정 effects 어댑터 통과** (P1): RichAdjudication에 effects가 없어 GM의 교정
  정산이 항상 "철회"로 처리되던 죽은 채널 복구
- **엔진 1차 컷 보강** (P2): stun turns 정수 검사(core와 기준 일치), 전투 중
  (aux.turnType=combat-persuasion) spawn/teleport 반려 — 굴림 전 재요청이 굴림 후
  rejudge보다 싸다
- **세이브 크기 추정 게이트** (P2): 대화 스냅샷 최악 5사본(각 ~120KB 근사) 포함 총
  ~650KB — localStorage 5MB 한도의 40%(2MB) 게이트를 두었다. 쿼터 초과 시 persistSave는
  false 반환·hasSavedRun만 꺼짐(조용한 실패 — 의도)
- dialogue 컨텍스트 키는 해소 후에도 유지됨을 주석에 명시 (의도된 연속성 — 상한 20줄)
