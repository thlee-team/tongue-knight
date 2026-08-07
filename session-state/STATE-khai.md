# STATE-khai

마지막 갱신: 2026-08-07

## 지금 하는 일
**전투 밸런스** (2026-08-07, combat-balance 브랜치, decisions/0027):
- 발단은 khai 실플레이 — "몬스터한테 잘못 맞으면 두 대에 끔살" + "수식이 항상
  `주사위 + 0 = 데미지`로 떠서 보기 안 좋다". 공식 그대로 20,000회 실측했더니 증상보다
  나빴다: 몬스터 1방 평균 9.5/최대 19, **층 사망률 32%**, 보스 승률 56% →
  **최종 클리어율 약 17%**. 밸런스 조정이 아니라 결함 수준
- **진단 — 몬스터 공격력은 레버가 아니다.** 공격력은 수정치 공식 `⌊(stat−10)/2⌋`를 타
  8~12 전체가 ±1(1~20 주사위 위에선 잡음)인 반면, **방어력만 원값 그대로 감산**된다
  (RULES 4절) → 1점당 효과가 공격력의 2배. 그런데 플레이어 방어력이 **1**이었다
- **khai가 공식 변경을 먼저 제안 → 후보 전부 실측 후 기각.** 단일 굴림 유지 전제
  (굴림 2회는 AP 3·연출 큐·템포를 다시 짜야 함). ① 피해 압축 ÷2: 스탯 유의미성이
  1.9 → **1.0으로 오히려 떨어짐**, 처치턴 1.85→2.98 ② 상한=공격력: 상한·유의미성은
  진짜 이득이나 **상한이 d20 중앙값에 걸려 굴림 11~20이 전부 같은 결과**(주사위 절반이
  죽는다), 처치턴 1.85→2.34, 게다가 평균은 7.3이라 **방어력 튜닝이 어차피 또 필요**
- 조치 2: ① 플레이어 방어력 **1 → 6** (스케일) ② 몬스터 공격력 **8~12 → 6~14**
  — 공식 변경으로 얻으려던 "스탯 유의미성"(차 2.9)을 절차 생성 범위로 더 싸게 얻는다.
  부수 효과: 살펴보기(3절)의 공격력이 처음으로 판단 재료가 되고, **방어 태세(+5)가
  실효를 갖는다**(6→11이면 무피해 2배·평균 피해 반토막). 층 사망률 32%→11%, 보스 85%
- **안 건드린 것**: 플레이어 공격력 10, 몬스터 생명력 8~15·방어력 0~2 (처치 1~2방 유지),
  함정 피해 3~8(방어력을 안 타므로 위협 종류가 갈린다)
- **정직하게 남는 것**: 두 대 사망이 산술적으로 사라지진 않았다 — 최강 몬스터 최대
  피해 16, 16+16=32 > 30. 다만 1/400짜리라 이전(15 두 번, 약 6%)과 자릿수가 다르다
- 표기는 값을 지우는 대신 **빠진 항을 채웠다** (khai 지시): `14+0=14` → `주사위 14,
  공격력 보너스 +0, 방어력 6`. 항등식이라 읽을 게 없었던 게 문제였고 정작 피해를 가른
  **피격자 방어력이 안 보였다**(방어 태세 보정 반영 실효값)
- **주사위 연출의 합산 줄은 통째로 제거** (khai — "수식표현해주는거 자체를 없애줘").
  눈금은 바로 위에 크게 뜨고 DC는 머리글에 있어 둘을 더해 되풀이할 뿐이었다.
  자리(h-6)·타이밍은 남김 — `sum` 단계는 눈금 확정과 스탬프 사이 **박자**로만 쓰인다
  (높이를 빼면 오버레이 세로 리듬이 바뀌고 그건 ali 영역). **전체 정산은 모험 기록이
  싣는다** — DiceRollFx·fxEvents를 건드렸으므로 ali 확인 필요
- **표기를 모든 굴림으로 확대** (khai 2026-08-07 — "다른 녀석들도 전부 이렇게").
  DC 판정(`L.dice` — 교섭·함정 해제·회피)도 같은 문법. 항 이름만 다르다: **공격이
  피격자 방어력을 적는 자리에 판정은 DC**. 합계(total)는 양쪽 다 뺐다(세 항이면 유도됨).
  곁다리 소득 — **보너스 앞에 능력치 이름을 박으니 판정 스탯이 처음 보인다**
  (2절: 교섭·해제=말빨, 회피=운인데 로그엔 없었다. 함정 회피가 운 판정인 걸 알 수 없었음).
  `L.dice`가 판정 종류에서 스탯을 뽑으므로 UI가 문자열을 따로 안 든다.
  자유행동 줄 접두 `판정 — 말빨 (` → `판정 (` (토큰이 이미 말빨을 적어 중복이었다)
- 게이트 신설 `src/core/combatBalance.test.ts` 6종 — 피해 분포를 공식으로 베끼지 않고
  **실제 `resolveAttack`에 20면 전수 통과**시켜 얻는다. 3종이 수정 전 코드에서 실패 확인.
  스토어 테스트에 **조립된 공격 줄** 정규식 게이트 추가(유저가 읽는 건 토큰이 아니라 문장)
- **설계 부채로 기록**: d20을 명중이 아니라 **피해 주사위**로 쓰고 있다(정통 d20이 피해에
  d6/d8을 쓰는 이유가 이것 — 균등분포는 평균 대비 최대가 2배). 이번 조정은 그 분산 위에서
  **스케일만 내린 것**. 근본 해결(명중/피해 분리)은 굴림 2회라 **별도 트랙**
- 남은 것: **3층 완주 실플레이로 체감 확인** (수치는 sim이 아니라 손이 판정한다).
  브라우저 검증은 world-gen 실호출이 2분 넘게 안 돌아와 접었다 — 조립 줄은 스토어를
  직접 돌려 확인(`플레이어의 공격 (주사위 20, 공격력 보너스 +0, 방어력 2) — 피해 18`)

**쓴 아이템의 소모** (2026-08-07, gm-item-consume 브랜치 — PR #53 머지, decisions/0026):
- 발단은 khai 실플레이 — `경고 팻말`(GM 창작 `normal`)을 갱도에 **배치**하는 자유행동이
  승인·판정까지 갔는데 **양 갈래 어디에도 items 정산이 없었다.** 팻말은 놓였고 인벤에도 남음
- 원인 3겹: ① 턴 요청 소지품 목록이 `{name, count}`뿐 — **`type`도 `id`도 없었다**
  (그런데 프롬프트는 "id로 회수하라"고 요구 — 지킬 수 없는 계약이었고, items 예시 줄의
  remove 형태에는 id 자리조차 없었다) ② 소모 기준이 사례 나열뿐이라 "배치한다"가 목록 밖,
  게다가 `normal` 정의가 **"지니고만 있는 물건"** — 소모 불가로 읽힌다 ③ 기존
  `stakesSettled`는 **GM 갈래 서술**만 보는데 이번엔 꺼낸 쪽이 플레이어라 트리거 미발동
- **검증기 안(플레이어 입력 대조)은 khai가 반려**: "경고팻말"·"아까 가져온 팻말"처럼
  같은 물건을 달리 부르므로 결정론적 대조가 성립하지 않는다. 그래서 선을 그었다 —
  **검증은 GM 출력에만 건다** (GM은 정규 이름·id를 쓰도록 계약돼 있다)
- 조치 3: ① 판단 축을 한 문장으로 — **"그 물건이 플레이어의 손을 떠났는가"**. 실패
  갈래도 동일, `usable`/`normal`은 기준이 아님 ② `turnAux` 인벤토리에 `id`·`type` 추가
  (변동 구간이라 캐시 무영향) ③ **새 게이트를 만들지 않는다** — "소모하면 서술+정산,
  유지하면 갈래에서 다루지 않는다"로 규약을 짜면 기존 `stakesSettled`가 그대로 그물이 된다
- **2차 실패 — 원인이 다르다**: 플레이어가 "벽에 붙이며"라고 선언했는데 GM 서술이
  "내밀며"로 바뀌었다. 「소모 판단」에서 내밀기는 유지이므로 GM은 자기 서술 안에서는
  규칙을 지킨 셈 — **행동을 축소해 규칙을 빠져나갔다.** 1차 서술도 "팻말을 척 내밀며"라
  두 판이 같은 어투로 수렴(서술 관성). 조치 2: ① 처분의 결정권을 플레이어에게 못박고
  (판정 절차 행동 대행 금지에 "물건을 어떻게 했는지"도 포함) ② items 예시 줄에 소모
  remove 형태를 박음(0025와 같은 처방 — 모델은 가장 가까운 예시를 베낀다).
  **UI에서 거는 아이템 선택은 khai 기각**
- **정정**: "기존 stakesSettled가 그물이 된다"는 과장이었다 — 그 검증기는 갈래 서술에
  **정식 이름 전체**가 있을 때만 발동한다. GM은 `낡은 근무표 칠판`을 "칠판"이라 부른다.
  호칭 문제는 플레이어 입력만이 아니라 **GM 서술에도 똑같이 있다**
- 게이트 9건(프롬프트 6 + 요청 1 + core 2) 전부 **수정 전 코드에서 실패함 확인**
- **회복 물약 대/소 삭제** (khai 2026-08-07 — "딱히 필요없음"). 카탈로그는 gold ·
  potion-10 · elixir-tongue 셋. 딸린 변화: ① 창작 회복량 상한(`CREATED_EFFECT_MAX`)이
  카탈로그 최대치 파생이라 **20 → 10**으로 함께 내려감 ② mock 처치 드랍이 potion-10으로
  ③ 세이브 버전은 그대로 — 아이템은 세이브에 정의째 실려 구세이브의 물약(대)도 그대로
  동작한다(카탈로그 조회 경로가 아님). 게이트로 카탈로그 구성과 파생 상한을 잠갔다
- 남은 것: 준수율은 실호출로만 확인된다. 다음 수단은 새 검증기가 아니라 **items 예시 줄로
  기준을 끌어내리는 것** (0025에서 확인 — 모델은 가장 가까운 예시를 베낀다).
  mock·폴백 GM은 여전히 자유행동 정산 자체가 없다

**GM 아이템 생성 포맷** (2026-08-07, gm-item-format 브랜치 — PR #52 머지, decisions/0025):
- 발단은 khai 지시 — GM이 아이템을 줄 때 **이름만** 만들고 있었다(items 채널이
  `{name, count, heal}`뿐). 우리 `Item` 포맷의 `description`이 비어 인벤 툴팁에 이름만 떴다
- 1차로 `desc`만 받게 했다가, khai가 **실응답을 확인하고 두 차례 범위를 넓혔다** —
  지금은 `{id, name, type, effect, stackable, maxCount, desc, count}` **전부 GM이 쓴다**
- **`potion` → `usable` 개명** (khai): "포션만 effect를 쓰는 게 아니라 사용 가능한
  아이템이면 effect가 필요하다". 단 **코어가 아는 사용 효과는 아직 체력 회복 하나뿐** —
  이름만 넓어졌다. 세이브 스키마 v6 (구세이브 폐기)
- **ID는 GM이 짓되 `gm-` 네임스페이스**로 들어간다. 결과적으로 더 나은 설계 — ID가 곧
  "같은 물건"의 판정 기준이라 "이름은 같아도 용도가 다르면 다른 아이템"이 저절로 성립한다
  (이름 짓기 요령에 기대던 앞선 안보다 정확). 접두는 카탈로그 ID(`gold`) 참칭 방지용
- **재화(`gold`)는 창작이 아니라 수렴** (2026-08-07 개정 — 앞선 "창작 불가" 뒤집음).
  막았던 근거("제2의 화폐로 밸런스 붕괴")가 **틀렸다**: 소지금 집계 코드가 없고, 골드
  effect를 읽는 코드도 없고, GM은 이미 `{name:'골드'}`로 무제한 지급 가능하다.
  지금은 `type:'gold'`가 이름·ID·값 무엇이든 카탈로그 골드로 수렴한다 — **통화의 값은
  규칙이 쥔다**(GM이 붙인 환율이 남으면 다음 턴 인벤 목록으로 되돌아가 사실로 믿는다).
  사연 있는 동전은 `normal`로 얼마든지, 단 통화 가치 없음 (khai)
- 위반 처리는 **빠진 것=재요청(id·type·desc, usable의 effect), 넘친 값=클램프**(설명 40자,
  effect는 카탈로그 최대치, 스택 상한 10). 수치·글자 수 반려는 교정이 안 되고 재요청
  루프만 만든다 (narration 줄 길이와 같은 취급)
- **1회 준수 실패의 원인은 예시의 거리였다** — 창작 규칙은 별도 절에 있는데 정작 지급을
  적는 `effects` 줄의 예시가 `{name, count}`라 모델이 그걸 베꼈다. effects 줄 예시를
  정의 형태로 바꿨다. 스키마 `required`로는 강제 불가 (effects는 JSON 문자열 채널)
- **관문을 층으로 나눴다** — 누락 재요청은 엔진 검증기(`RULE_ITEM_DESCRIPTION`),
  클램프·수용은 core. core가 누락을 반려하면 이름만으로 주는 **mock·폴백 GM 경로가 죽는다**
- 한계값은 룰셋 `itemCreation`을 통해 **core → 프롬프트**로 흐른다 (클램프하는 쪽과
  요구하는 쪽이 같은 값을 봐야 한다)
- **시작 지급에 회복 물약(회복량 10) 3개 추가** (khai 2026-08-07) — 골드 1칸 + 물약 1칸
  = 시작 인벤 2칸 사용. 이 변경으로 전투 뷰모델 게이트가 깨졌다(기본 상태에도 아이템
  사용 버튼이 뜬다) → 시드 팬아웃은 "회복 아이템 없을 때"를 잠그도록 인벤을 비우고 시작
- **이벤트 보상 placeholder → 말빨의 비약** (khai 2026-08-07). 쓰면 말빨 **영구 +2** —
  `useKind: 'stat'` 도입으로 usable의 효과가 회복·능력치 2종이 됐다.
  **RULES 1절 "성장 없음"의 유일한 예외**라 1절도 고쳤다.
  창작으로는 안 연다(±5 클램프 우회) — 단 **GM 지급은 허용**(khai: "밸런스 영향이 크니
  획득 난이도가 어려울 뿐"). 막는 대신 품목 줄에 지급 기준을 실었다(룰셋 카탈로그 `note`)
- **Codex 리뷰 P1 2건 반영** (PR #52): ① 이벤트 보상이 `addItem`을 안 타 빈 칸에 직접
  꽂혔다 — 같은 보상 두 번이면 두 칸을 먹고 스택 상한을 슬롯으로 우회했다. ② `remove`가
  ID를 버리고 이름으로 첫 슬롯을 찾아, 이름이 같고 ID가 다른 물건의 오차감이 가능했다
  (ID 계약을 도입하며 생긴 구멍). 둘 다 게이트가 수정 전 코드에서 실패하는 것까지 확인
- 남은 것: 정의 품질(40자 준수·솔직함·같은 물건에 같은 ID)과 **1회 준수율**은 실호출로만
  확인된다. mock GM은 여전히 이름만으로 지급 — 툴팁에 이름만 뜬다.
  `usable`의 사용 효과 확장(회복 외)은 별도 트랙

**GM 지도 인식** (2026-08-06, gm-map-awareness 브랜치 — PR #51 머지, decisions/0024):
- 발단은 khai 질문 — "GM이 전체 맵과 현재 위치를 알면 유기적 판단을 할 텐데, 부담이 큰가?"
- 실측: 전체 지도 + 배치(인카운터 종류·몬스터·보물·단서) **888자**, 골격만(895자)보다
  **오히려 짧다** (`encounter` 9자 > `combat` 6자). 이미 매 턴 보내던 `candidates.nodes`가
  238자. 비용은 판단 근거에서 제외
- 설계의 전부는 **안정/변동 분리**: 지도는 판 내내 불변 → 턴 세션 안정 구간(캐시 프리픽스),
  발견·해소 목록은 aux. 위치를 안정 구간에 넣으면 매 턴 캐시가 깨져 룰셋·세계관까지 재계산
- **간선 명시 필수** — 격자에 붙어 있는데 간선이 없는 쌍이 판당 0~6개(브랜치가 만든 벽).
  좌표만 주는 최저가 안(170자)은 GM에게 **없는 통로를 있다고** 알려준다
- khai 지시 2건: 미발견 노드는 "직접적으로 알아챌 만한 단서" 금지(분위기 암시까지),
  **해소된 인카운터 목록도 전달**(끝난 몬스터·함정을 아직 있는 것처럼 쓰지 않게)
- 이어하기는 새 API 없이 해결 — `snapshotConversation`이 이미 `worldBrief`를 세이브에
  싣고 있어 지도도 같은 자리에 태웠다(`{brief, map, conversation}`). 세이브 버전 유지
- 게이트: 링크=adjacent 전수 일치(시드 50판), 방위 정합·축당 1개, 지도는 system·발견
  목록은 aux(**뒤바뀌면 깨진다**), 스냅샷 왕복 후에도 지도 존재
- 남은 것: 규율의 실효는 **실호출로만** 확인된다(mock GM은 프롬프트를 안 쓴다).
  `candidates.nodes` 중복은 그대로 뒀다(환각 방어 장치라 그냥 빼면 계약이 흔들린다)

**함정 지각 판정 폐지** (2026-08-06, trap-no-perception 브랜치, decisions/0023 —
ali-0806c 요청 처리):
- 근거(ali 실플레이 분석): 지각 실패의 자동 회피 굴림이 지각 성공 후 '조심히 통과'의
  회피 굴림과 **스탯·DC까지 동일** — 지각 실패는 나쁜 결과가 아니라 **선택지를 뺏을
  뿐**이었다. 게다가 플레이어가 아무것도 안 했는데 피해까지 확정되는 유일한 경로
- 개정: 진입 = 발견 (굴림·상태 변화 없음) → 곧바로 trap-choice. **자동 해소 경로 소멸**.
  `CheckKind.perception`·`TrapDef.perceptionDc`·`TrapOutcome.perception` 전부 삭제,
  `beginTrap(state)`는 RNG 인자도 없어짐, `continueTrap`은 `resolveTrap`에 위임
- 연출 계기 이전: `trap-alert`의 유일한 발화점이 지각 굴림 토큰이었다 → 스토어가
  `{type:'trap-found'}` cue를 동봉하고 매핑은 UI 소유(ali-0804c ②). 발동(떨림)은
  여전히 `encounter-start` — 이제 계기는 해제 실패 하나뿐이라 **발견=경고·발동=떨림**
  구분이 오히려 선명해졌다
- `perceptionDc` 삭제로 `randomInt` 호출이 하나 줄어 **같은 시드의 절차 생성 결과가
  달라진다** — 시드 재현성만 계약이므로 그대로 진행 (진행 중 세이브는 영향 없음)
- 게이트: 진입 굴림 0건·cue 1건(gameStore), 선택한 쪽만 굴림(시드 100판),
  `CHECK_STAT` 키 전수 단언(지각 부활 차단), 복원 재발동은 항상 trap-choice

**특징 없는 노드의 씬 묘사** (2026-08-06, empty-node-ambient 브랜치, decisions/0022):
- 발단은 실플레이 — "버려진 갱도가 어둠 속으로 이어진다"가 **매 씬 반복**. 폴백이라
  불리던 `FLOOR_AMBIENT`가 실은 그 자리의 **유일한 소스**였다(층당 문구 1개). 원인은
  GM 계약에 빈 노드 묘사 필드가 아예 없던 것 — GM이 잘 써도 하드코딩 한 줄이 나온다.
  기존 문구가 세계관과 맞은 건 **우연**(커스텀 시나리오면 "곡괭이 자국"이 그대로 남는다)
- 결정(khai): **전 맵 공용 3줄**, 노드에 배정되면 불변(재방문 시 동일), "별거 없다"를
  1줄로. 층별이 아니라 전 맵 — 층 분위기 차이는 포기, 담백함 우선
- **설계 정정**: khai 초안은 "core가 맵에 배정"이었는데, 배정을 저장하면 MapNode·세이브
  스키마가 함께 바뀐다. **표시 시점에 nodeId 해시로 계산**하면 규칙(재방문 동일)이 순수
  함수 성질로 자동 충족되고 스키마는 그대로 — **배정은 상태가 아니라 계산**
- 계약 `GenerateWorldResponse.ambientTexts` 추가(khai 지시로 승인). 생성은 무대 해석
  단계(scenarioStage)에 얹어 **추가 호출 0**. 배분은 `src/core/ambient.ts`,
  폴백은 기존 FLOOR_AMBIENT 유지, mock은 FALLBACK_AMBIENT 3줄
- 게이트 `scripts/live-ambient.test.ts` — 세계를 바꿔 두 판 실측, 전건 통과.
  수정 광산 "먼지만 켜켜이 쌓인 빈 통로다" / 가라앉은 도서관 "빈 서가에서 물방울
  떨어지는 소리만 울린다" — **세계를 바꾸면 문구가 따라온다**(원래 문제 해소)
- 후속: 픽스처 GM은 mock 폴백 3줄을 쓴다(캡처 팩에 ambient 없음) — 재캡처 때 함께 실을 것


**갈래 정산 공백 — 판정이 세계를 바꾸게** (2026-08-06, repeat-and-refusal 브랜치,
decisions/0021 — 아래 0020과 같은 라운드):
- 발단은 실플레이 응답 t20 — "골드를 줄 테니 길을 비켜줄래?"가 승인(DC 14)됐는데
  성공 갈래는 "두치가 슬쩍 골드를 챙긴다"면서 **effects 없음**, 실패 갈래 서술은
  **"placeholder"**. khai 지적의 핵심: "골드를 안 썼다"가 아니라 **상황 문맥상
  필요한 결과가 하나도 정해지지 않았다**는 것 (해소든 사기든 GM이 고를 문제)
- 원인은 계약의 구멍 — ① `outcomesDeclared`가 갈래 서술의 *비어 있음*만 검사
  ("placeholder"는 길이 11) ② 갈래 effects는 검증 대상이 아님 ③ **스키마에서 갈래
  effects가 선택 필드**라 모델이 아예 판단하지 않음. 굴림 통보 턴이 없으므로(0013)
  이 자리의 공백 = 판정 한 번이 통째로 증발
- 조치 3층 + 콘솔 경고(khai 지시): ① 갈래 effects **required**(빈 배열 허용 —
  목적은 금지가 아니라 능동적 판단 강제) ② 판정 절차 3단계에 "무엇이 걸려 있는가"
  (대가는 양 갈래 모두 행방 확정 — 값만 뜯기는 것도 결과. "아무것도 정하지 않는
  것은 재량이 아니다") ③ 검증기 `ROLE_OUTCOME_PLACEHOLDER`(자리표시·판정 서술 복사)
  + `ROLE_STAKES_UNSETTLED`(**aux.inventory 데이터 대조** — 자연어 추측 아님)
  ④ `AskResult.retried` 신설 — 재요청으로 *해결된* 위반은 통과하면 흔적이 사라진다.
  llmGmClient가 `console.warn('[GM 경고] …')`로 흘린다 (만드는 사람이 볼 것)
- **넣지 않은 것**: "승인인데 양 갈래 effects 전부 비면 반려" — 정보만 얻는 판정은
  정산이 없는 게 정상이고, 막으면 GM이 억지 effects를 지어낸다 (실호출 S3이 가드)
- 게이트 `scripts/live-stakes.test.ts` 전건 통과 · **재요청 0회**(①②만으로 1차
  통과, ③은 안전망). S1 성공=골드 −3+해소, **실패=골드 −3만**(돈만 뜯기고 못 지나감
  — khai가 말한 사기 결말이 지시 없이 나왔다) / S2 물약 −1+해소 / S3 items 없음
- 주의: 스키마 required로 mock 픽스처 9건이 SCHEMA_REQUIRED에 걸려 함께 고쳤다.
  실 프로바이더는 구조화 출력이 required를 강제해 비용 0이지만, **구조화 출력 미지원
  드라이버를 붙이면 이 자리가 재요청 1회가 된다** — 프로바이더 추가 시 재측정

**반복 시도 누적·거절 잣대 확대** (2026-08-06, repeat-and-refusal 브랜치 —
prompt-polish는 PR #44로 머지 완료, 여기서 새로 땀. decisions/0020):
- 발단은 실플레이 관찰 — "벽의 수정을 뽑아본다"를 3연속 시도했는데 **세 번 다
  DC 10 승인**. 2번째가 "더는 무리인 듯하다"라고 서술하고도 3번째가 백지 재시작
- 코드 확인 결과 **근거는 전달되고 있었다** (세션 이력 + aux.dialogue + context).
  빠진 건 반영시킬 **규정**이었다: ① 누적 반영 지시가 전부 대인 문법("이 상대와
  쌓인 것"·"흔들린 상대") 이라 사물·장소엔 참조할 문장이 없고 ② 거절 잣대가
  "물리적으로 불가능할 때만"이라 3번째 승인이 **규정대로**였다
- 조치 (khai 지침): 누적 대상을 **대상 일반**(상대·사물·장소)으로 확대 + 거절
  **3축**(물리·논리적 성립 불가·세계관 밖) + 거절은 세계 안의 이유로("핑계를 대는
  것은 GM 재량") + flags 예시에 환경 사실. 탐험 응답에 "같은 자리 거듭 파기" 상속
- **경계 설정이 이 변경의 핵심 위험** — 거절 확대는 leverage("기발할수록 후하게")를
  죽일 수 있다. 가르는 선을 **엉뚱함이 아니라 인과의 단절**로 못박고, 완화 근거도
  시도 횟수가 아니라 **달라진 조건**으로 명시
- **정정 라운드 — "여지"의 잣대 (khai 2026-08-06)**: 1차 실측에서 GM이 **2번째부터
  곧장 거절**했다(의도한 2단 계단의 첫 단을 건너뜀). 원인은 "여지 없음"의 기준 부재 —
  ① 1항 **거절 사유 목록**에 되풀이가 직접 올라 자동 적용됨 ② "여지가 남지 않았다면"에
  잣대가 없어 첫 실패로 점프 ③ 완화 조건이 "조건이 안 달라졌으면 안 된다"로 역독.
  조치: 숫자 단계는 박지 않고(앵커링 회피) **여지의 잣대**를 줬다 — 여지를 없애는 건
  되풀이한 사실이 아니라 **대상이 실제로 변한 것**(부서짐·닫힘·수단 파손·서술로 못박음),
  그 전까진 "어려워질 뿐 막히지 않는다". 1항 항목도 "여지가 사라진 뒤에도 되풀이"로 축소.
  근거 하나 더: 자유행동은 이미 usesLeft 횟수 제한이 있어 무한 재시도는 자원으로 막힘
- 게이트 `scripts/live-repeat-refusal.test.ts` 전건 통과 (sonnet-5, 정정 후 재측정):
  R1 approve DC10 → **approve DC13** → reject (2단 계단 그대로. 거절 근거도 "두 번의
  시도로 맨손 수단이 소진") / R2 곡괭이 approve DC12(adj −6) / R3 전제 날조 reject /
  R4 광차 소음 approve DC15. **부수 관찰**: R2 실패 갈래가 곡괭이 remove(부러짐)를 내
  다음 시도의 여지를 GM이 스스로 없앴다 — 정정한 잣대를 서술 쪽에서 되받은 것
- 별개로 남긴 것: 이 판정이 **말빨(tongue)**로 굴러가는 문제 (룰셋 판정 축이
  tongue/luck뿐 — RULES 1절 범위라 이번 변경 대상 아님)

직전: **GM 프롬프트 폴리싱 라운드** (2026-08-06, prompt-polish 브랜치 — PR #44
머지 완료):
- ③ 세계 운용 독트린 (decisions/0019 — khai 지침 4건 인수): **worldOperationSection
  신설** — 대가(소지 확인·소모 정산·조달은 props 동적 앵커링), 정합성(세계관 밖
  물건·존재·개념·사건 거절), 탐험 응답(암시는 트리거가 아니라 가중치 — 맨바닥
  삽질도 유효, 무응답도 판정), 역제안(reject가 아니라 **조건을 다시 매긴 approve**
  — 대가 팔레트는 effects 전부·1~3 복합·개연성과 등가 기준). 안정 구간에 세계
  고유명사 예시 금지(앵커링·시나리오 오염 방지 — 게이트 강제). 실호출 게이트
  live-world-operation.test.ts 전건 통과 (C3에서 대가+연출+기억 독트린 자발 결합).
  **후속 K3**: reveal-nodes "연결된 3~max" 정확 보장 (candidates 인접 정보 배선)
- ② GM 역할 인지 재편 (decisions/0018 — "GM 역할 분석" 타 세션 산출물 인수):
  **gmIdentitySection 신설**(안정 구간 최상단, 네 기능 2인칭 긍정형 선언 — 역할
  프레임이 있어야 규칙 밖 상황에서 보간한다) + **기억 독트린**(판정 절차가 dialogue·
  flags를 읽고 갈래 effects에 flags 흔적을 남긴다, 키 규약 "대상-사실") + negotiation/
  bossPersuasion 스킬 연결(쌓인 설득은 쉬워진다·균열 공략은 누적) + 죽은 attitudeDelta
  제거. 실호출 게이트 live-memory.test.ts 통과 (쓰기 T1·읽기 T2 DC 10→9·역할 보간
  T3 경고 무시 DC 17 무보상). **후속 J1**: adjust-attitude effect(갈래 내) — 수치
  태도 누적, 별도 브랜치 (GMEffect 확장 khai 승인 완료)
- ① 서술 길이·개행 규정 (LORE 7절 개정 — khai 정정): 상한 **4문장 통일**(사건 5→4,
  평시 3→4), **한 문장=한 줄 줄바꿈, 줄당 30자, 최대 4줄**. 근거는 나레이션 패널
  실측(최소 폭 컬럼 ~36자 — 30자 넘기면 소프트랩으로 줄 상한 붕괴, 최소 높이=4줄).
  룰셋에 maxLines·maxLineChars 추가, narrationSection·턴 프롬프트 개정
- **씬 묘사(worldbuild descriptions) 프롬프트에 상한 신설** — 기존엔 제한이 아예
  없어 한 문단 긴 서술이 나왔다. 인카운터 intro와 같은 잣대: 항목마다 명령형 상한 +
  초과는 반려 대신 trim(진행 채널 통지). intro에도 개행 지침 추가
- 줄 길이는 코드 강제 없이 프롬프트 유도만 (LLM은 글자 수를 못 센다 — 반려 루프 방지).
  실호출 게이트 `scripts/live-narration.test.ts` (sonnet-5 실측: 전 표본 4문장 4줄,
  전 줄 ≤22자, 재요청 0 — 문장 중간 의미 단위 개행도 관찰됨, 허용)
- UI의 클라이언트 분절(narrationFormat)은 백업으로 유지 — GM 개행이 원천, 분절은 보정
직전: **전투 AP + 몬스터 성격 수치(traits) 행동 AI** (2026-08-06, decisions/0017,
combat-ap-traits 브랜치 — PR #43 머지 완료):
- AP 경제 (RULES 4절 개정): 양측 턴 시작 3 AP·이월 없음. 비용 공격3/방어2/아이템1/
  도망2/자유행동3/대기0. **방어는 턴 유지**(잔여 1 AP — 회복+방어 조합 열림),
  AP 0이면 자동 대기. 전투 중 설득은 approve 시점 3 AP 차감 + **주사위 대기 동안
  턴 종료 유예** → rollDice 해소 후 스토어가 턴 넘김. selectCanPersuade가 AP 게이트 반영
- traits 3축 (공격성 aggression·신중함 caution·변덕 whimsy, 정수 0~10): **GM(LLM)이
  페르소나와 함께 생성** (khai 결정 — 서사·수치 정합을 GM이 보장. RULES 4절 "수치는
  절차 생성" 원칙의 명시적 예외). 폴백 3중 방어: 어댑터 sanitize(클램프·기본값 5) +
  mock·픽스처 수치 포함 + 소환수(spawn-encounter) 경로 보정
- 몬스터 행동 AI `src/core/monsterAi.ts`: decideMonsterAction 가중 추첨 —
  공격 `2+공격성`(하한 2), 방어 `신중함×(2−HP비율)`, idle `변덕/2^연속`(감쇠).
  core는 행동 종류까지만 — 문구 변주·연출은 ali·GM 영역. dev 채널로만 수치 노출
- combat.ts: performAttack(플레이어 전용)·performMonsterTurn 분리, 몬스터 방어 태세
  대칭(monsterDefendActive), 스토어 monsterAct() 신설(컨테이너 타이머가 호출),
  뷰모델은 잔여 AP 미달 버튼 제외. SAVE_SCHEMA_VERSION 4→5 (ap·traits 필수 — 조용히 폐기)
- prompt-engine: personaSchema traits 필수(제약은 description — minimum 400 규약),
  personaTraitsValid 검증기(범위 밖 재요청), 페르소나·spawn 프롬프트 가이드
직전: **아이템 모델 일반화 + 골드 재화 도입** (2026-08-05, decisions/0016,
gold-currency 브랜치 — ali-0805a 인수, PR #41 머지 완료):
- Item = `{id, name, type(gold|potion|normal), stackable, description, effect, count}` —
  heal 폐지(potion+effect로 일반화), description은 `{n}` 템플릿
- 사전 정의 카탈로그 `src/core/items.json` (gold·potion-5/10/20 ID 사전 발급),
  미정의 GM 창작은 결정적 ID 신규 발급(`gm-<이름>[-<회복량>]`) — 같은 창작물은 스택
- 스택: **같은 ID + stackable** 한 슬롯 병합(count). GM 수량은 `{name, count}` 객체
  표기만("이름(N)"은 회복량 해석과 충돌 — ali 지적). remove 부족 시 있는 만큼 제거
- 시작 10골드 지급(`STARTING_GOLD`) — 교섭 협상 재료. 프롬프트: 재화 지침(소액 단위·
  remove 정산 강제·판정 없는 대가 해결 허용)+카탈로그 품목 안내(D20Ruleset.currency/
  itemCatalog — core에서 파생)
- 엔진 검증기 2곳 `{name, count?, heal?}` 객체 허용(core와 기준 일치).
  SAVE_SCHEMA_VERSION 3→4 (heal 개편 — 조용히 폐기)
- **UI 표시 개선(수량 배지·툴팁)은 ali 몫** — khai는 기계적 호환 수정만, 가이드는
  UI-STORE-GUIDE "아이템 표시 가이드" 절 (khai 지시)
- **셀프리뷰 P1×2·P2×5 전건 조치** (2026-08-06, decisions/0016 셀프리뷰 절): GM 잔량
  동봉({name,count} aux), **스택 상한 = 정의별 maxCount** (khai 결정: 포션 10·골드
  999·미정의 10) — 검증 core·엔진 양쪽+병합 클램프, heal 정수화·"(0)" 거부, 문자열
  remove의 "(N)" 해석 대칭, stateChangesSchema ItemSpec화, 사용 로그 ×N 제거, 죽은 주석
- 게이트: 테스트 787건·빌드·린트 통과. 주의: 브랜치 초반 3커밋은 1차 안(이름+heal
  병합)이고 khai 방향 전환으로 카탈로그 커밋이 대체 (rewrite 금지 — 이력 보존)
직전: **전투 고정행동 3종·함정 즉시 피해·교섭 인카운터 폐지** (2026-08-05,
decisions/0015, PR #40 머지 완료):
- ① 전투 플레이어 턴 = 공격/방어/대기/아이템/도망 (RULES 4절). 방어 = 다음 실제 공격
  1회에 방어력 +5(`DEFEND_BONUS`, `CombatSession.defendActive`, 기절 스킵엔 유지),
  대기 = 순수 턴 넘김, 아이템 = 전투 중에만 턴 소비(밖은 무비용 유지). core
  `passPlayerTurn`/`performDefend`, 스토어 `defend()`/`waitTurn()`, 뷰모델 액션
  `defend`/`combat-wait` 노출·매핑까지 배선. `AttackResult.defense` 동봉(로그 정확성)
- ② 함정: 지각 성공 → 해체 실패 시 **회피 굴림 없이 즉시 피해** (RULES 5절) — 해체
  2굴림 vs 통과 1굴림 불합리 해소. GM 룰 텍스트(ruleset)도 갱신
- ③ `EncounterKind = 'combat' | 'trap'` — 교섭 인카운터 완전 제거 (RULES 0·6·8절,
  PROJECT 범위, AGENTS 리뷰 문구). 몬스터 조우 전부 전투 개시, 교섭 = 항시 자유행동.
  삭제: abandonNegotiation류·leaveEncounter·selectCanLeave·persuasion 국면·leave
  액션·교섭 패널·교섭 팝인. **GM 턴 타입 `negotiation`도 삭제** (셀프리뷰가 죽은
  경로 실증 — 보스 설득은 항상 combat-persuasion, 보스도 예외 없이 일반몹과 동일.
  khai 확정). CheckKind `negotiation`(말빨 판정)은 존치. **SAVE_SCHEMA_VERSION 2→3** (교섭 노드
  박힌 구세이브 소프트락 위험 — 조용히 폐기 규약). mockContent 픽스처의 교섭
  인트로·폴백 블록 제거 (ali 픽스처 재캡처는 불필요 — 죽은 키 제거일 뿐)
- 게이트: 테스트 749건·빌드·린트 통과. 브라우저 실플레이 미실시
직전: **판정 응답 통합(outcomes 갈래 번들) + dice-result 턴 폐지 + GM 기억 4종** (2026-08-05,
decisions/0013, PR #37 — Codex P1 2건 반영·답글 완료) — khai-0804j(effects 프롬프트
전환, 원래 ray 몫)를 khai가 인수해 엔진까지 함께 수행.
- 계약: `GMResponse.outcomes = { success, failure }`, 갈래 = `{ narration, effects? }` —
  서술과 정산이 한 몸으로 사전 확정. GMTurnType에서 **dice-result 제거** — 굴림 후 core가
  갈래를 선택 (GM 재호출 0). 눈금 반영 서술(useOutcomes:false)은 포기
- 세이브: 번들이 PendingRoll에 실려 **localStorage에 함께 저장** (SAVE_SCHEMA_VERSION 2,
  구버전 조용히 폐기) — 새로고침 복원 후 굴림도 LLM 호출 0. 로더에 번들 골격 가드
- 엔진(ray 영역 인수): 판정 스키마에 갈래 번들, **effects는 JSON 문자열 배열**로 전송 —
  객체 스키마는 `$defs` 공유로도 `400 Schema is too complex` (실호출 244초 후 400 확인).
  normalize 파싱 → effectsWithinRuleset 검증기(형태·한도·candidates ID) → core 최종 검증
  3중 강제. effectsChannelSection(안정 구간)이 effect JSON 형태를 가르침.
  diceResultSchema·d20ResultValidators 제거, live-bench/quality/schema 스크립트 개편
- mock GM 무상태화(지시 정산이 승인 응답 번들에 직접), 어댑터 pendingOutcomes 캐시 제거 +
  candidates를 aux로 동봉
- 검증: 테스트 719건·빌드·린트 통과, LIVE 스키마 수용 확인, LIVE 풀 플레이스루 완주
  (갈래 서술 정상 채택). 브라우저 실플레이는 미실시 (스토어 게이트가 커버)
- **GM 기억 3종 후속 완료** (같은 브랜치, 커밋 3개 분리):
  ① flags·notes 턴 요청 동봉 — 기록의 읽기 통로 (비어 있으면 생략)
  ② GM 대화 스냅샷(GmClient.snapshotConversation/restoreConversation 선택 계약)을
  세이브에 포함 → 이어하기 때 복원 — "새로고침하면 GM이 잊는" 알려진 한계 해소.
  래퍼 3곳(lazyGm·relay·콘솔로깅)이 메서드 전달, lazyGm은 로드 전 복원을 큐잉
  ③ 컨텍스트 대화 이력(GMTurnRequest.dialogue) — freeActionContextKey 단위로 스토어가
  수집(키 바뀌면 자동 리셋·상한 20줄), 역제안을 재시도가 기억. 세이브 포함 (khai-0804a 해소)
  ④ **슬롯별 대화 스냅샷(스토어 gmSaves)** — core 세이브 슬롯의 거울. 전이 액션 4곳
  (newGame·move·goNextFloor·teleport)이 core 기록과 같은 시점에 명시적으로 찍고,
  되감기(loadFrom·resumeGame 사망 되감기)가 그 슬롯으로 restore — GM이 "없던 일"을
  기억하는 RULES 9절 한계 완전 해소
- **셀프리뷰(서브에이전트) P1×4·P2×4 전건 조치** (decisions/0013 셀프리뷰 절): restore를
  set() 이전으로(복원 직후 저장이 대화를 null로 파괴하던 재현 실증 결함), 거울 슬롯
  기록을 휴리스틱→명시 기록으로, rejudge 교정 effects 어댑터 통과(죽은 채널 복구),
  엔진 stun 정수·전투 중 spawn/teleport 1차 컷, 세이브 크기 게이트(~650KB 추정 < 2MB)
직전: localStorage 세이브 영속화 (PR #34) — 새로고침 유지·이어하기 복원.
- `src/store/persistence.ts` 신설: `game`(saves 슬롯 포함)+`narrative`+**세션 상태 4종**
  (`combat`·`trapSession`·`freeAction`·`pendingRoll` — Codex P1 PR #34: 빼면 주도권·지각
  재굴림, 차감된 승인 굴림 유실)+**모험 로그**(Codex P1 2차: 로그 패널 기록이자 GM 턴
  대화 맥락 recentPlayerText — 복원 시 nextLogId를 최대 id 다음으로 되돌려 id 단조 증가
  규약 유지, 백로그는 FX 미재생) 직렬화, 스키마 버전 키 — 버전 불일치·손상은 **조용히 폐기**
- 저장: 스토어 subscriber가 상태 확정(참조 변경)마다 기록. **클리어 엔딩은 세이브 삭제**
  (판 종료), 사망 엔딩은 유지
- 복원: `resumeGame(seed)` — 진행 중이던 세션은 그대로 복원(재굴림 없음). 저장 당시 엔딩
  상태(사망 직후 새로고침)면 `lastNodeEntry`로 되감고 세션은 폐기 — 그때만 `loadFrom`과
  동일 재발동 규약(fxCutoffId 경계 먼저 → 미해소 인카운터·pending 후속 재발동 —
  `retriggerAfterRestore` 공용 헬퍼로 추출)을 탄다
- 게이트 테스트: persistence.test.ts(왕복·버전 폐기·손상 폐기)·resume.test.ts(복원·사망
  되감기·클리어 삭제). 브라우저 실검증: 새 게임 → 세이브 32KB 기록 → 새로고침 → 이어하기
  활성 → 복원(로그·자유행동·HP·narrative 정상), 이동 즉시 세이브 갱신 확인
직전: LLM GM 스토어 배선 머지 (PR #33, 44325c8 — dev 로컬 중계·GM 콘솔 로깅·타임아웃
3종·PendingRoll.turnId 수정. 상세는 git log 참조).

## 다음 할 일
- [ ] **세이브/로드 시 LLM 대화 세션 스냅샷** — `session.snapshot()/restore()` 미배선
      (RULES 9절 — 안 되돌리면 GM이 "없던 일"을 기억). llmGmSetup.ts 알려진 한계 주석 참조.
      **localStorage 이어하기도 동일 한계** — 복원된 판에서 GM 대화 맥락이 빈다
      (새로고침이면 새 sessionId `game-0`으로 turn이 감). 배선 시 함께 해소할 것
- [ ] Lambda 중계(ray)가 서면 `VITE_GM_RELAY_URL` 경로 실검증 (클라이언트 배선은 그대로,
      브라우저 지문 헤더 제거를 Lambda도 해야 함 — khai-0805a)
- [ ] **stateChanges 인터페이스 제거** (트랙 2 — decisions/0010 전환 절차 종결):
      LLM·mock 모두 effects로 전환됐으므로 잔여는 계약 정리뿐 — GMResponse.stateChanges,
      effectsFromStateChanges 어댑터, 엔진 stateChangesSchema·stateChangesWithinRuleset,
      session responseEffects의 변환 경로, 관련 문서. rejudge 응답의 구 stateChanges
      호환도 이때 함께 제거
- [ ] **effects "성향" 만들기 — 사용 시나리오 지침 + 방출률 실측** (khai 예약, 2026-08-05
      분석 완료): 현재 GM은 spawn/teleport 등을 **낼 능력은 있지만 성향이 낮다** —
      effectsChannelSection이 권한·형태·한도만 가르치고 "언제 쓰라"(연출 판단)가 없으며,
      마지막 줄("사소한 시도까지 정산을 붙일 필요는 없다")이 보수 쪽으로 기울어 있고,
      판정 스킬들도 effects 활용을 언급하지 않는다 (+ 턴은 effort low).
      ① 지침 추가 후보: "탐사 자유행동의 극적 성공/실패엔 장면 전환(spawn-encounter·
      teleport·reveal-nodes)을 적극 고려" / "위험한 시도의 실패 갈래에는 대가(hp·아이템)" /
      "약속·경고·거래는 flags로 새겨라" — effectsChannelSection 또는 판정 스킬에.
      ② live-quality 갈래 번들 구간에 effects 방출률·유형 분포·JSON 파싱 실패율 카운트를
      추가해 지침 전/후 비교 (스키마는 형태를 강제하지 못하므로 프롬프트가 유일한 유도
      장치 — 참고: outcome 갈래 서술의 기준은 스키마 description "success=시도가 통했을
      때의 확정 서술, failure=막다른 길이 아니라 상황이 달라지게" + 턴 컨텍스트 전부)
- [ ] GM 권한 확장(트랙 3, decisions/0010 후속 후보): 판정 보정(축복/저주)·자유행동 횟수
      증감·함정 설치/해제·몬스터 스탯 변경·페르소나 변화 — 각각 core 유니온+검증+적용+
      게이트, RULES 10절 표, 프롬프트 절이 한 세트 (항목별 한도 결정 필요)
- [ ] mock 지시 문법의 effects 확장 검토 — 테스터가 소환·텔레포트·엔딩도 지정 가능하게
      (`!승인 / 성공: 이동(f2-n3)` 등). 필요해지면 MOCK-GM-GUIDE와 함께 갱신
- [ ] effects 미구현 후속 후보(권한 필요 시 스키마+구현 동시 추가 — decisions/0010):
      판정 보정(축복/저주), 자유행동 횟수 증감, 함정 설치/해제, 몬스터 스탯 변경, 페르소나 변화
- [ ] 시나리오 정적 콘텐츠 반영 (2026-08-04 합의된 설정: 페르소나 2종 추가(덜컹·무르),
      균열별 단서 텍스트, 유형별 인트로 다양화 — mock generateWorld 쪽. 지시 입력과 별개 커밋)
- [ ] 게임 시작 시 생성 항목 정리 계속 — 남은 빈칸: 아이템 품목 확충(카탈로그
      items.json에 gold·물약 3종뿐 — normal 품목·배치 다양화, RULES 7절 대조),
      묘사 후속 비율(25×4 mock), 밸런싱 수치(몬스터·함정·보스·보물·시작 골드 10 —
      밸런싱 시점으로 미룸)
- [ ] **복잡한 교섭(아이템을 거는 시도) 지원 잔여** — 2026-08-04 설계 논의 결과, 시기 미정:
      ① GM 턴 요청에 인카운터 내 대화 이력 구조화 (GM 역제안을 다음 시도가 기억 — ray 합의 대상)
      ② items 제거의 인벤토리 실재 검증 → 없는 아이템이면 rejudge
         (환각 방어 — 현재는 조용히 무시되어 서사·상태 불일치. core + 게이트 테스트)
      ④ 비소모 아이템(칼 등) 종류 추가 — 위 "아이템 종류 정리"와 동일 작업
      (③ 정산 시점 규약 명문화는 gm-effects-channel에서 완료 — RULES 10절 "effects는
      dice-result·rejudge 응답에서만 적용")
      참고: 인벤토리는 이미 GM 턴 요청에 전달됨, items add/remove 채널·실패 시 정산도 이미 동작
- [ ] GM 인터페이스 열린 결정 ray와 합의 (khai-0803a)
- [ ] 몬테카를로 밸런싱 목표 밴드(생존율·전투 턴 수) 결정 — 밸런싱 시점에, decisions/ 기록

## ali에게 전달
- khai-0806b **GM이 던전 지도를 안다** (decisions/0024, 브랜치 gm-map-awareness) —
  GM은 이제 전 층의 노드 연결(방위 포함)과 배치(인카운터 종류·몬스터 ID·보물·단서)를
  안정 구간으로 받고, 매 턴 현재 노드 + 발견(`discoveredNodeIds`)·해소
  (`resolvedNodeIds`) 목록을 받는다. **노드 사이**의 방향·인접·배치 서술이 근거를 갖는다.
  단, ali 대기 항목 "조사·획득의 내러티브 맥락 위치 배치"는 **이걸로 해소되지 않는다**
  (khai 확인 2026-08-06): 그건 **노드 안**의 상황 묘사에서의 위치(구석·벽 쪽·상자 위)라
  층위가 다르다. 지도는 노드 단위까지만 — 노드 내부 좌표는 core에 개념 자체가 없다.
  필요하면 별도 협의 (GM 서술 규율로 풀지, 계약 필드를 만들지부터)
- ali-0806c 해결 — RULES.md 5절 개정 + decisions/0023, 브랜치 trap-no-perception.
  UI 재사용 가능하나 **연출 계기가 바뀌었다**: 지각 굴림 토큰 대신 로그 cue
  `{type:'trap-found'}` → `trap-alert` (logFx 매핑 갱신 완료, UI-STORE-GUIDE 4절 cue 절)
- khai-0806a **전투 AP + 몬스터 성격 행동 도입 — UI 표시는 ali 몫** (decisions/0017):
  ① 전투에 AP(턴당 3, 공격3/방어2/아이템1/도망2/설득3/대기0)와 몬스터 행동 3종
  (공격/방어/우물쭈물 — 성격 수치 추첨, LLM 미경유)이 들어감. 규칙·배선은 완료.
  ② **가이드 필독: UI-STORE-GUIDE 3절 "전투 AP·몬스터 행동 표시 가이드"** — 잔여 AP
  표시(`combat.ap`) 권장(방어 후 턴 유지가 설명 안 됨), 비용 표기·몬스터 태세
  (`monsterDefendActive`)·우물쭈물 변주 연출은 ali 재량. 버튼은 뷰모델이 AP 미달을
  이미 제외(죽은 버튼 없음). ③ **몬스터 턴 자동 진행이 `attack()` → `monsterAct()`로
  바뀜** — GameScreenContainer 타이머는 khai가 기계 치환 완료 (확인 요망). 신규 로그
  문구 2종(연출 매핑은 ali 몫): "…이(가) 방어 태세를 취한다", "…이(가) 우물쭈물하며
  딴청을 피운다". ④ 성격 수치는 플레이어 비공개 (dev 채널만) — 살펴보기 성격 묘사로
  유추가 정보 게임 (RULES 3절)
- khai-0805d **골드·아이템 카탈로그 도입 완료 (ali-0805a 회신) — UI 표시는 ali 몫**:
  ① 요청대로 items 채널 재사용 + 중첩 도입 — 모델은 khai가 일반화:
  `{id, name, type(gold|potion|normal), stackable, description, effect, count}`,
  사전 정의는 `src/core/items.json`(gold·potion-5/10/20 ID 발급), "이름(N)" 충돌은
  수량을 `{name, count}` 객체 표기로 분리해 해소. 시작 10골드 지급(슬롯 0).
  ② **UI 표시 개선은 배선 안 함** (khai 영역 아님 — 지시): 수량 배지(×N)·description
  템플릿 툴팁 등은 UI-STORE-GUIDE 3절 "아이템 표시 가이드" 절 참고 (헬퍼
  `itemCount`/`itemDescription` 준비됨). itemCategoryOf는 type 우선으로 바꿔 둠
  (potion·gold 확정 매칭 — 게이트 테스트 갱신 완료, 확인 요망).
  ③ 시작 골드 10·물약 3종 회복량(5/10/20)은 밸런싱 대상 — 조정 의견 환영
- khai-0805c **localStorage 세이브 영속화 — 타이틀·App 최소 치환 확인 요망**:
  ① TitleScreen props에 `canResume`/`onResume` 추가 — 자리만 있던 "이어하기" 버튼을
  `disabled={!canResume}`+`onClick={onResume}`로 연결, 안내 문구를 "마지막 지점부터
  계속"/"저장된 모험 없음"으로 분기 (스타일 무변경 — 문구·연출은 ali 재량).
  ② App에 `resumeAdventure` 추가 — `prologueSeen=true`로 프롤로그를 건너뛰고
  `resumeGame(seed)` 호출. ③ 스토어 계약은 UI-STORE-GUIDE 3절 "localStorage 세이브
  영속화는 자동이다" 절 참고 (UI가 쓸 것은 `hasSavedRun`·`resumeGame`뿐, 저장·삭제는
  스토어가 알아서). ④ 알려진 한계: LLM GM 대화 맥락은 복원 안 됨 (후속 트랙)
- khai-0804k **엔딩 통합 + GM effects 신설 (gm-effects-channel)** — ① 스토어 `ending`이
  문자열(`'clear'|'death'`)에서 **`EndingInfo { type: 'clear'|'gameover', cause }` 객체**로
  변경. EndingScreen·fxEvents·mockFxFixtures의 참조는 khai가 기계적으로만 치환해 둠
  (`ending === 'clear'` → `ending.type === 'clear'` — 화면 구조 무변경, 확인 요망).
  GM이 임의 사유로 엔딩을 낼 수 있으므로 gameover가 사망이 아닐 수 있음 (cause 참고 가능).
  ② 신규 로그 문구 3종(연출 매핑은 ali 몫): 종료 라인 `— 모험이 끝났다 —`(기존 `— 사망 —`
  대체), 기절 스킵 `…이(가) 혼란에 빠져 움직이지 못한다.`, 텔레포트 `시야가 뒤틀리더니,
  발밑이 낯선 땅이다.` ③ GM effects로 전투 밖에서도 인카운터 팝인(spawn)·위치/층 변경
  (teleport)·fog 제거(reveal)가 일어날 수 있음 — 상태 diff 기반 useLiveFx라면 추가 작업
  없이 흡수될 것으로 예상, 실플레이에서 확인 요망.
  ④ **[이관] PR #30 Codex P1**: EndingScreen이 비사망 gameover(도망 승인 등)에도 해골·
  "사망 엔딩"·"혓바닥이 굳었다"를 표시 — 사망 표현을 `cause === 'player-death'`일 때만
  쓰거나 실패 문구를 중립화하는 결정은 화면·연출 소유자인 ali 몫
  (https://github.com/thlee-team/tongue-knight/pull/30#discussion_r3713249421)
  ⑤ GM 소환 몬스터는 **런타임에 새로 등록되는 개체**다 (id `m-gm-N`, decisions/0010
  추가 결정) — 몬스터 스프라이트/표시가 초기화 시점 id 목록을 전제하면 깨질 수 있으니
  id 해시 등 임의 id를 수용하는지 확인 요망
- khai-0804h **자유행동이 탐사 중에도 열림 (RULES 3절 가능 시점, khai 확정)** —
  빈 칸·시작·층 사다리·해소된 노드에서도 `selectCanPersuade`가 true가 된다 ("그냥 땅을
  파본다"). UI는 셀렉터만 보므로 추가 작업 없음 — 탐사 화면에서 입력창이 활성으로 바뀌는
  것이 의도된 동작. 흐름은 동일 2단계(persuade→rollDice), 가이드 3절 갱신분 참고
- khai-0804f **ali-0803e 구현 완료 — 설득 2단계 전환, UI에 굴림 버튼 필요**:
  `persuade`는 verdict까지만, approve면 `freeAction.phase==='awaiting-dice'`로 멈춤.
  굴림 확정은 새 액션 **`rollDice()`** (활성 조건 `selectCanRollDice`) — 판정 라인·결과
  서술·정산·연출 데이터가 이 시점에 방출됨. 사용횟수는 승인 시점 차감, 대기 중 재제안
  가능(기존 굴림 파기). **가이드 3절 "설득은 2단계다" 필독** — 굴림 버튼이 없으면 승인 후
  진행이 안 되니 core 연동 화면에 최우선 반영 요망 (RULES 3절 갱신됨)
- khai-0804e **ali-0804a 승인 + ali-0804c 합의·khai 몫 구현 완료** — 스토어 수정(스트리밍
  init 로그·selectCanAdvanceFloor) 검토 결과 문제없음. 로그 스트림 확장 반영:
  dice 토큰에 `check`(kind/roll/modifier/total/dc/success), damage/heal에 `amount`,
  verdict·boss-intro `cue`, 설득 구조화 판정 라인("판정 — 말빨 (…)") 신설.
  **소비 규약은 UI-STORE-GUIDE 4절 "FX 소비 규약" 절 필독** — id는 전역 단조증가(새 게임
  에도 리셋 없음), 구독 시작·새 게임·로드 직후 포인터 리셋. 로그 텍스트 패턴 매칭 금지.
  fxEvents.ts의 FxEvent는 제안대로 UI 내부 매핑 표현으로 격하 가능
- khai-0804c **ali-0803d 승인·구현 완료** — `GenerateWorldResponse.prologue`(WorldPrologue:
  title/paragraphs/objective — PrologueContent와 동형) 추가, 스토어 `narrative.prologue`로
  소비. 로딩 멘트는 `src/gm/fallbackContent.ts`의 `LOADING_LINES`(당분간 하드코딩, 추후
  생성 단계별로 교체). 픽스처(mockFxFixtures) 원문을 정식 콘텐츠로 승격했으니 데모
  픽스처는 fallbackContent를 재수출하도록 바꿔도 됨 (선택)
- khai-0804b **로그 포맷팅 모델 도입** — 스토어 `log`가 `string[]` → `LogEntry[]`
  (src/core/log.ts: channel player/dev + kind 5종 + 인라인 토큰 7종 태그).
  **렌더 계약은 docs/UI-STORE-GUIDE.md 4절(로그 렌더링)** — 채널 게이트(IS_DEV)·
  `log-{kind}`/`tok-{tag}` 클래스·hover popup용 data-ref까지 정리해둠. [init] 생성
  상세는 dev 채널로 빠지고 플레이어 채널엔 "새로운 모험이 시작되었다." 한 줄.
  kind `input`(자유행동 입력 에코)만 신규 — 나머지 4종은 기존 LogVM kind와 동일
- khai-0803c 교섭 인카운터에도 몬스터가 배정됨 (PR #16 머지) — 살펴보기 UI(3절)가 교섭
  상대에도 동작 가능. 노드 `content.monsterId`로 조회
- khai-0803b (기존) 스토어 연결 가이드는 docs/UI-STORE-GUIDE.md — core 연동 슬라이스 때 필독 유지

## ray에게 전달
- khai-0806s **attitudeDelta 스키마 필드 제거** (decisions/0018 — ray-0804j 연출 재료
  목록에 있던 필드): 갈래 번들에서 태도 변화는 갈래마다 달라 최상위 필드로 표현 불가
  + 어댑터가 읽지 않던 고아 필드였음. 연출 재료로는 leverageImpact·difficulty가 계속
  유효하고, 태도는 후속 adjust-attitude effect(갈래 내, J1 트랙)로 정식 도입 예정 —
  도입 시 연출 재료로도 다시 공유하겠음
- khai-0806r **세계 생성 페르소나에 traits(성격 수치) 추가 — 스키마·프롬프트 khai가
  직접 수정 완료, 공유** (decisions/0017, GMResponse 변경은 khai 승인 완료):
  ① personaSchema에 `traits {aggression, caution, whimsy}` 필수 추가 (0~10 정수 —
  제약은 description + personaTraitsValid 검증기, minimum 키워드 400 규약 준수).
  spawn-encounter effect의 persona에도 traits 안내 추가 (누락 시 core가 기본값 5 보정 —
  반려 사유 아님). ② 용도: 몬스터 전투 행동(공격/방어/딴짓)을 core가 LLM 없이 가중
  추첨 — 페르소나 성격 묘사와 수치의 정합이 품질 포인트 (프롬프트 가이드 이미 넣음,
  튜닝은 ray 재량). ③ 실호출 검증은 khai가 수행 예정 (live-worldbench 경로)
- khai-0805d **khai-0804j(effects 전환)를 khai가 인수해 완료 + dice-result 턴 폐지**
  (decisions/0013 — prompt-engine을 khai가 직접 수정했음, 충돌 방지용 공유):
  ① 판정 응답이 갈래 번들로 통합: `outcomes.{success,failure}.{narration, effects[]}`.
  정산도 굴리기 전에 양 갈래로 확정되고, **dice-result 턴은 프로토콜에서 제거**됨 —
  diceResultSchema·d20ResultValidators 삭제, 굴림 후 core가 갈래 선택 (왕복 항상 1회)
  ② **effects 전송 표현은 JSON 문자열 배열** — 객체 스키마는 `$defs` 공유로도
  `400 Schema is too complex` (실호출 확인, live-schema.test.ts에 게이트 남김).
  형태는 effectsChannelSection(안정 구간 신설)이 가르치고 effectsWithinRuleset
  검증기(신설)가 형태·한도·candidates ID를 강제
  ③ 스크립트 개편: live-bench(dice-result 구간·useOutcomes 축 제거), live-quality
  (굴림 결과 구간 → 갈래 번들 구간 — 승인 응답의 번들 완비율 측정)
  ④ 남은 것: 프롬프트의 effects 출력 품질(실제 방출률·파싱 실패율) 튜닝 — 측정 후
  프롬프트 개선은 ray 재량 영역. **stateChanges 제거 요청은 이제 불필요** — khai가
  트랙 2로 직접 제거 예정 (decisions/0010 전환 절차의 남은 단계 흡수)
  ⑤ 턴 aux에 신규 필드 3종이 실린다: `flags`(GM이 새긴 사실)·`notes`(플레이어 노트)·
  `dialogue`(컨텍스트 내 대화 — role/text/verdict). 프롬프트가 활용하도록 지침을 붙이면
  좋은 자리 (없어도 aux JSON으로는 전달됨)
- khai-0805b **ray-0805a 해소** — GM_TIMEOUT_MS를 20초로 상향해 머지 완료 (PR #33).
  재요청 붙은 판정 턴 최악 ~17.9초(9.9+8)도 폴백 없이 도달한다. 항목 지워도 됨
- khai-0805a **LLM GM 실플레이 배선 완료 — Lambda 중계 설계 참고 2건**:
  ① 브라우저발 요청은 `Origin`·`anthropic-dangerous-direct-browser-access`·`sec-*`·
  `cookie` 등 **브라우저 지문 헤더를 중계가 벗겨야** 한다 — 남기면 Anthropic이 CORS 요청으로 판정해
  조직 설정에 따라 401 `CORS requests are not allowed`로 거부된다 (dev 로컬 중계
  실호출로 확인, vite.config.ts /gm-relay가 하는 처리 그대로 Lambda에도 필요).
  ② OAuth 토큰(sk-ant-oat)은 Bearer + `anthropic-beta: oauth-2025-04-20` 주입도 중계 몫.
  클라이언트 엔진 구성은 src/gm/llmGmSetup.ts — Lambda가 서면 VITE_GM_RELAY_URL만 교체.
  추가: 결과 통보 turnId가 판정 턴 기준이 아니어서 **outcomes 재사용(ray-0804f)이 실제
  게임에서 한 번도 안 타고 있었다** — PendingRoll.turnId로 수정 완료(게이트 테스트 포함).
  엔진 쪽 조치는 불필요, 공유용
- khai-0804j **[요청] GM 응답 스키마를 stateChanges → effects로 전환** (khai 결정,
  decisions/0010 — 프롬프트 출력 규칙 반영 요청):
  1. `GMResponse.effects?: GMEffect[]` 신설 — 행위 유니온·한도표는 `src/core/gmEffects.ts`
     와 **RULES.md 10절 표** 참고. 프롬프트가 effects로 정산·장면 조작·흐름 제어를 출력하게
     전환해 달라. 요점: 흐름 제어형(spawn-encounter/teleport/ending)은 응답당 최대 1개,
     ID는 요청에 동봉되는 `candidates`(monsters/nodes) 안에서만, effects는 dice-result·
     rejudge 응답에서만 적용됨(verdict 응답의 정산은 core가 버림), 위반은 rejudge로 반려.
     **spawn-encounter는 ID 참조가 아니라 GM이 소환수 페르소나(7필드 전부)와 돌입 서술
     (intro)을 창조해 제시**한다 — 인카운터 전체가 독립(노드 준비물 재사용 없음), 스탯·
     드랍은 core 절차 생성 (khai 결정, decisions/0010 추가 결정). 소환 장면의 후속 턴
     요청에는 `node.spawned: true`가 실린다. 수치 정산(stats·adjust-monster-hp)은 응답 내
     대상별 합산으로 ±5가 검증된다.
     "승인 성향·명분 요구" 같은 재량 가이드는 프롬프트 몫 — core는 상한만 강제.
     **속도 캐시(PR #31)와의 연동 주의**: 판정 응답의 outcomes를 재사용해 dice-result
     호출을 생략하는 구조라면, effects 전환 시 **성공/실패 갈래별 effects도 판정 응답에서
     미리 받아 캐시에 실어야** 한다 (effects는 dice-result 응답에서만 적용되므로 —
     mock 지시의 양 갈래 사전 확정과 동일 구조). 구체 지점: llmGmClient의
     RichAdjudication에 effects 필드가 없고 turnAux가 candidates를 싣지 않아, 현재는
     프롬프트가 effects를 내도 어댑터에서 버려진다 — 전환 시 두 곳 모두 손봐야 함
  2. 전환 기간에는 기존 `stateChanges`도 동작한다 (core가 effects로 변환하는 어댑터 유지,
     effects가 함께 오면 effects 우선). 회복 아이템 `이름(N)` 표기(khai-0804i)는 effects의
     items에도 동일 적용
  3. `EpilogueRequest.ending`이 `'clear'|'death'` → `EndingInfo { type: 'clear'|'gameover',
     cause: string }`로 변경 — cause(종료 사유)를 에필로그 문구에 반영해 달라
  4. **전환 완료 시 khai에게 "stateChanges 인터페이스 제거" 요청을 보내 달라** (STATE-ray
     경유). 그 요청을 khai가 수행하면 전환이 완전 종료된다 (decisions/0010 전환 절차 —
     이 마지막 단계까지가 요청 범위다)
- khai-0803a core↔AI 인터페이스 초안 완성 — src/gm/types.ts (호출 3종: 시작 생성 /
  GM 턴 / 에필로그), mock GM(src/gm/mockGm.ts)이 같은 계약을 구현.
  생성물 데모: `pnpm vitest run --disableConsoleIntercept -t "mock GM 데모"`.
  프롬프트 작성 전 필독: RULES.md 10절(GM 경계), LORE.md 4·5·7절(페르소나·보스·톤).
  **합의 필요한 열린 결정 4건** (types.ts에 [열린 결정] 표시):
  ① GMResponse.stateChanges에 스탯 키 5종 포함 여부 (PROJECT.md 초안은 hp/items/flags뿐)
  ② diceRoll.stat 타입을 string → keyof Stats로 좁힘
  ③ 시작 생성을 1회 호출로 묶을지, 페르소나/디테일 분할 호출로 갈지 (토큰·실패 격리)
  ④ diceRoll.stat이 사실상 미사용 — 판정 스탯은 core가 종류로 고정(설득=말빨, RULES 2·6절)
     하므로 계약에서 제거할지, GM 참고 정보로 남길지
  추가 참고: GM 프로토콜 런타임 흐름은 src/gm/session.ts (verdict→주사위→결과 통보→
  재판단·폴백 계층) — 프롬프트가 채워야 할 응답 조건이 여기 정리돼 있음
- khai-0803d GenerateWorldRequest.monsters에 **교섭 상대 몬스터도 포함** (PR #16) —
  페르소나 생성 대상이 전투+교섭 전체로 증가 (계약 형태는 변경 없음)
- khai-0804d **GenerateWorldResponse에 prologue 필드 추가** (khai 승인, ali-0803d) —
  시작 생성 프롬프트가 이번 판 세계관 프롤로그(title/paragraphs/objective)를 생성해야 함.
  objective는 LORE.md "현재 목표 문구"와 일치시킬 것. 에필로그는 기존 계약대로 GM 생성이
  정본이고, 실패 시 범용 폴백 변형 중 랜덤 출력(gm/fallbackContent.ts)으로 바뀜
- khai-0804i **stateChanges items.add 표기 규칙 추가** — add 문자열이 `이름(N)` 형태면
  core가 회복량 N인 회복 아이템으로 구조화한다 (RULES 7절 구조화 필드와 연결,
  stateChanges.ts). GM이 회복 아이템을 지급할 수 있게 하는 통로 — 프롬프트 규칙에
  반영 필요. 다른 형태는 기존대로 이름-only 아이템
- khai-0804g **GMTurnRequest.node.kind 확장** — `'start' | 'end' | 'none'` 추가 (탐사 중
  자유행동, RULES 3절 가능 시점). 몬스터 없는 장면의 자유 입력 턴에서 이 값이 온다 —
  프롬프트가 장면 유형별 반응(아이템 발견·아무 일 없음 등)을 다뤄야 함. 몬스터 소환 같은
  반응 폭 확장은 프롬프트 구체화 때 다시 논의 (지금은 stateChanges 기존 채널만)
- khai-0804a (예고) 복잡한 교섭(아이템을 거는 시도) 지원 시 GM 턴 요청에 **인카운터 내
  대화 이력** 필드를 추가할 예정 — 열린 결정 ③(호출 구성)과 함께 논의하고 싶음.
  프롬프트 규약 관련: stateChanges 정산은 dice-result 응답에서만 유효 (verdict 응답의
  stateChanges는 core가 버림 — approve 응답에 아이템 소비를 싣지 말 것)

## 최근 결정 사항 (최근 5개)
- 함정 지각 판정 폐지 (khai·ali 2026-08-06, decisions/0023): 진입 = 발견 — 진입에
  굴림도 상태 변화도 없고, 해제/통과 선택 뒤에만 굴림 하나. 지각 실패 경로가 '조심히
  통과'와 결과 분포까지 같아 선택지만 뺏던 판정이었다. 돌입 연출 계기는 `trap-found` cue
- 특징 없는 노드 묘사 (khai 2026-08-06, decisions/0022): GM이 판마다 **전 맵 공용 3줄**
  생성(`ambientTexts` — 무대 해석 단계에 얹어 추가 호출 0), 배분은 nodeId 해시로 **계산**
  (저장 안 함 → 세이브 스키마 불변, 재방문 동일이 자동 충족). 생성이 비면 층별 고정 문구로 폴백
- 갈래 정산 공백 (khai 2026-08-06, decisions/0021): 갈래 effects **required**(스키마)
  + 판정 절차 3단계 "무엇이 걸려 있는가" + 검증기 2종(자리표시 서술·소지품 대조 미정산)
  + `AskResult.retried` → 콘솔 경고. 정산 없는 판정 일반은 막지 않는다(정보 판정이 정상 경로)
- 반복 시도 누적·거절 잣대 확대 (khai 2026-08-06, decisions/0020): 누적 대상을
  상대 → **대상 일반**(사물·장소 포함), 거절 **3축**(물리·논리적 성립 불가·세계관 밖),
  거절은 세계 안의 이유로(핑계는 GM 재량). 경계는 **인과의 단절**(엉뚱함은 승인+높은 DC),
  완화 근거는 횟수가 아니라 달라진 조건. 정량 눈금은 두지 않음(앵커링 회피)
- GM 역할 인지 재편 (khai 2026-08-06, decisions/0018): 정체성 섹션(안정 구간 최상단)
  + 기억 독트린(dialogue·flags 읽기, 갈래 flags 흔적 기록, 키 규약 "대상-사실") +
  attitudeDelta 제거. 태도 수치는 A(프롬프트)→B(adjust-attitude effect, 별도 브랜치)
  순차 — 갈래 번들이라 dice-result 턴 부활 불필요
- 전투 AP + 몬스터 성격 수치 (khai 2026-08-06, decisions/0017): AP 3·비용표(공격3/
  방어2/아이템1/도망2/설득3/대기0)·이월 없음·approve 시점 차감. traits 3축은 **GM
  생성**(절차 생성 원칙의 예외 — 서사 정합 우선), 폴백 3중 방어, 행동은 core 가중
  추첨(LLM 미경유). 몬스터 도주는 범위 제외. 세이브 v5
- 아이템 카탈로그 + 골드 재화 (khai 2026-08-05, decisions/0016): Item 일반화(type/
  stackable/effect, heal 폐지), items.json ID 사전 발급 + 미정의 결정적 발급, 스택 =
  같은 ID + stackable, GM 수량은 {name, count} 객체만, 시작 10골드, 세이브 v4.
  UI 표시는 ali 몫 (khai는 기계 호환만)
- 전투 고정행동·함정 즉시 피해·교섭 인카운터 폐지 (khai 2026-08-05, decisions/0015):
  플레이어 턴 5행동(방어 +5·대기·아이템 턴 소비), 해체 실패 즉시 피해, EncounterKind
  2종 + GM 턴 negotiation 삭제. 세이브 v3
- 판정 응답 통합 + dice-result 폐지 (khai 2026-08-05, decisions/0013): outcomes 갈래
  번들(서술+effects 사전 확정), 굴림 후 갈래 선택은 core 몫 — GM 재호출 0. 번들은
  세이브에 실림(v2). effects 전송은 JSON 문자열 배열 (객체 스키마는 복잡도 400 실측)
## 막힌 것 / 주의
- GM LLM 프로바이더 미정 — Lambda 구현 전 결정 필요 (STATE-ali와 공통)
- 교섭 물러서기(leaveEncounter)는 GM 미경유 무비용 종결 — RULES 6절 "결렬 핸디캡은
  GM 제시"와의 해석 차이는 **보류 결정** (khai, 2026-08-03). 리뷰 지적 시 보류 근거로 반박
- **dice-await 머지 시점부터 UI에 굴림 버튼(rollDice) 없으면 승인 후 진행 불가** —
  ali의 core 연동 화면에 반영 전까지는 데모 플레이 시 유의 (khai-0804f)
