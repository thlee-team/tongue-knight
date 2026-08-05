# 0016. 아이템 모델 일반화 + 골드 재화 도입 (카탈로그·중첩)

- 날짜: 2026-08-05
- 결정자: khai (기획: ali — STATE-ali ali-0805a)
- 상태: 확정 (gold-currency 브랜치)

## 상황

ali의 골드(재화) 도입 요청: 시작 시 일부 골드 지급 + 교섭에서 협상 재료로 소비.
별도 재화 필드 대신 기존 items add/remove 채널 재사용은 ali가 확정했으나,

1. 현재 `Item`(id/name/description/heal)에 **개수(중첩) 개념이 없어** 골드가 획득마다
   인벤 6칸을 하나씩 차지한다.
2. `"이름(N)"` 표기가 이미 회복량 파싱에 쓰여서 (`"골드(10)"` → heal 10 물약 오인)
   수량 표기는 다른 규칙이 필요하다.
3. 진행 중 GM 창작 아이템과 사전 배치 아이템의 ID 발급 규칙이 지급 경로마다 제각각이라
   (gm-이름 / item-potion-f1 / drop-xxx) "같은 물건"의 동일성 판정 근거가 없었다.

## 결정

### 1. Item 모델 일반화 (RULES.md 7절)

```
{ id, name, type: 'gold' | 'potion' | 'normal', stackable, description?, effect?, count? }
```

- **type**이 기계 효과의 분기 기준: potion만 사용(consume) 가능, effect = 회복량.
  gold는 effect 1(개당 가치). heal 필드 폐지.
- **description은 템플릿**: `{n}`이 effect로 치환된다 ("체력을 {n} 만큼 회복시킵니다").
  렌더는 `itemCatalog.itemDescription`.
- 슬롯은 정의+count 자기완결 (카탈로그 참조 없이 세이브에 그대로 실린다 — khai 선택:
  미정의 GM 창작 아이템의 복원에 별도 레지스트리가 필요 없다).

### 2. 사전 정의 카탈로그 (src/core/items.json)

- 골드(gold, effect 1)·회복 물약 소/중/대(potion-5/10/20, 회복량 5/10/20)의 ID를
  미리 발급해 둔다. 배치 코드는 `instantiateItem(id)`만 쓴다 (오타는 throw로 개발
  시점에 잡는다).
- **GM 채널 해석은 카탈로그 우선 + 자유 발급** (khai): 이름(+회복량)이 카탈로그와
  일치하면 그 ID, 아니면 결정적 규칙(`gm-<이름>[-<회복량>]`)으로 신규 발급 —
  같은 창작물은 턴이 달라도 같은 종류가 되어 스택된다.
- 프롬프트에 품목 목록을 안내한다 (D20Ruleset.itemCatalog — core 카탈로그에서 파생).

### 3. 중첩(스택) 규칙

- 병합 판정: **같은 ID + stackable=true** → 한 슬롯에 count로 쌓인다.
  (1차 안은 "이름+heal 동일"이었으나 ID 발급 일원화로 단순해짐 — khai 방향 전환)
- 사용은 1개 차감(소진 시 슬롯 비움), 만석이어도 병합 획득은 가능하다.
- GM 수량 표기는 `{name, count, heal?}` **객체로만** — `"이름(N)"` 문자열은 회복량
  해석과 충돌해 수량이 될 수 없다 (ali 지적 그대로). 문자열 remove는 1개 차감.
- remove 수량이 보유보다 크면 **있는 만큼 제거** (khai — GM 서사는 소비를 전제하므로
  통째 무시보다 서사·상태 불일치가 작다).

### 4. 골드 재화 (RULES.md 7절)

- 시작 지급 **10골드** (`STARTING_GOLD`, 인벤 슬롯 0 — 밸런싱 과정에서 변경 가능).
- 용도: 교섭 협상 재료. 프롬프트 지침 — 소액(1~5골드) 단위 소비 유도, 받으면 반드시
  effects items remove로 정산, 골드 대가의 판정 없는 통과·양보는 정당.
- 재화 이름은 '골드' 고정 (다른 이름은 별개 아이템로 스택이 갈라진다 — 프롬프트 명시).

### 5. 경계

- **UI 표시 개선(수량 배지·툴팁)은 ali 몫** — khai는 타입 호환의 기계적 수정만 하고
  가이드를 UI-STORE-GUIDE에 남긴다 (khai 지시).
- 구세이브: heal 개편으로 아이템이 사용 불가가 되므로 **SAVE_SCHEMA_VERSION 3 → 4**
  조용히 폐기 (기존 규약).

## 셀프리뷰 조치 (P0 없음, P1×2·P2×5 전건 조치 — khai 지시 2026-08-06)

1. **(P1) GM 잔량 동봉**: 턴 요청 aux 인벤토리가 이름만 실려 GM이 시작 소지금 기준으로
   잔액을 가정하던 결함 — `{name, count}` 객체로 확장 (llmGmClient turnAux).
2. **(P1) 스택 상한**: 수량 축만 한도가 없던 구멍 — **아이템 정의별 maxCount**
   (khai 결정: 포션 종류별 10, 골드 999, 미정의 기본 10 = DEFAULT_STACK_LIMIT).
   지급 검증은 core·엔진 양쪽(RULE_STACK_LIMIT), 병합은 상한 클램프.
3. (P2) heal 검증 정수화 — 객체 heal 1 이상 정수, 문자열 `"이름(0)"` 거부 (양쪽 검증기).
4. (P2) 문자열 remove도 `"이름(N)"` 해석 — 지급 표기 그대로 회수해도 매칭 (대칭 복원).
5. (P2) 엔진 stateChangesSchema items를 ItemSpec(anyOf 문자열/객체) 형태로 갱신.
6. (P2) 스택 사용 로그 — 소비 전 아이템의 ×N이 붙지 않게 count를 벗기고 기록.
7. (P2) types.ts의 heal 시대 죽은 주석 제거.

## 근거

- 카탈로그 ID 사전 발급은 "같은 물건" 동일성의 단일 근거를 만든다 — 스택 판정·아이콘
  매칭·GM 재지급이 전부 ID 하나로 정렬된다.
- 수량의 구조화 객체 표기는 "골드(10)" 오인을 원천 차단하고, 검증기(core·엔진 동일
  기준)가 형태를 기계로 지킨다.

## 결과

- 테스트 778건 통과 (itemCatalog 계약 게이트 신설, inventory·stateChanges·gmEffects·
  ruleMaster 게이트 새 모델 재작성).
- 문서: RULES.md 7절 (모델·중첩·재화 규정), UI-STORE-GUIDE 아이템 표시 가이드(ali 몫).
- 커밋 이력 주의: 브랜치 초반 3커밋은 1차 안(이름+heal 병합) 기준이고, khai 방향 전환
  으로 카탈로그 모델 커밋이 이를 대체한다 (rewrite 금지 규약에 따라 이력 보존).
