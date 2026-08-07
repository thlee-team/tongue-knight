# STATE-khai

마지막 갱신: 2026-08-07 (STATE 슬림화 — 완료 라운드 경위는 decisions/ 각 문서가 정본.
정리는 ali 요청으로 대행 — khai 확인 요망)

## 지금 하는 일
직전 라운드 전부 머지 완료. 경위는 decisions/가 정본, 여기는 **잔여 꼬리**만:
- **전투 밸런스** (PR #54, decisions/0027): 플레이어 방어력 1→6·몬스터 공격력 6~14,
  굴림 표기 개정(합산 제거·세 항 나열 — 모든 굴림 공통 문법, 보너스에 능력치 이름).
  잔여 — **3층 완주 실플레이 체감 확인** (수치는 sim이 아니라 손이 판정한다).
  설계 부채: d20을 피해 주사위로 쓰는 분산 문제 — 명중/피해 분리는 별도 트랙
- **쓴 아이템의 소모** (PR #53, decisions/0026): 판단 축 "손을 떠났는가", turnAux
  인벤토리에 id·type, items 예시 줄에 소모 remove 처방, 회복 물약 1종화(카탈로그
  gold·potion-10·elixir-tongue). 잔여 — 준수율은 실호출로만 확인, mock·폴백 GM은
  여전히 자유행동 정산 없음
- **GM 아이템 정의** (PR #52, decisions/0025): GM이 정의 전부를 쓴다(gm- ID·클램프·
  누락 재요청), type:gold는 카탈로그 골드로 수렴, 이벤트 보상 = 말빨의 비약(영구 +2,
  RULES 1절 유일 예외). 잔여 — 정의 품질·1회 준수율 실호출 확인, usable 효과 확장
  별도 트랙, mock GM은 이름만 지급(툴팁에 이름만)
- **GM 지도 인식** (PR #51, decisions/0024): 전 층 지도+배치 안정 구간, 발견·해소
  목록 aux, 간선 명시. 잔여 — 규율 실효 실호출 확인, candidates.nodes 중복은 의도 유지
- 함정 지각 폐지(0023)·빈 노드 앰비언트(0022 — **픽스처 캡처 팩에 ambient 싣기 잔여**,
  현 픽스처 GM은 mock 폴백 3줄)·갈래 정산 공백(0021)·반복·거절 잣대(0020)·
  프롬프트 폴리싱(0018·0019 — 후속: K3 reveal-nodes "연결된 3~max" 정확 보장,
  J1 adjust-attitude effect 별도 브랜치)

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
      추가해 지침 전/후 비교 (스키마는 형태를 강제하지 못하므로 프롬프트가 유일한 유도 장치)
- [ ] GM 권한 확장(트랙 3, decisions/0010 후속 후보): 판정 보정(축복/저주)·자유행동 횟수
      증감·함정 설치/해제·몬스터 스탯 변경·페르소나 변화 — 각각 core 유니온+검증+적용+
      게이트, RULES 10절 표, 프롬프트 절이 한 세트 (항목별 한도 결정 필요)
- [ ] mock 지시 문법의 effects 확장 검토 — 테스터가 소환·텔레포트·엔딩도 지정 가능하게
      (`!승인 / 성공: 이동(f2-n3)` 등). 필요해지면 MOCK-GM-GUIDE와 함께 갱신
- [ ] 시나리오 정적 콘텐츠 반영 (2026-08-04 합의된 설정: 페르소나 2종 추가(덜컹·무르),
      균열별 단서 텍스트, 유형별 인트로 다양화 — mock generateWorld 쪽. 지시 입력과 별개 커밋)
- [ ] 게임 시작 시 생성 항목 정리 계속 — 남은 빈칸: 아이템 품목 확충(카탈로그
      items.json에 gold·물약·비약뿐 — normal 품목·배치 다양화, RULES 7절 대조),
      묘사 후속 비율(25×4 mock), 밸런싱 수치(몬스터·함정·보스·보물·시작 골드 10 —
      밸런싱 시점으로 미룸)
- [ ] **복잡한 교섭(아이템을 거는 시도) 지원 잔여** — 시기 미정:
      ① GM 턴 요청에 인카운터 내 대화 이력 구조화 (ray 합의 대상)
      ② items 제거의 인벤토리 실재 검증 → 없는 아이템이면 rejudge (환각 방어)
      ③ 비소모 아이템(칼 등) 종류 추가 — "아이템 품목 확충"과 동일 작업
- [ ] GM 인터페이스 열린 결정 ray와 합의 (khai-0803a)
- [ ] 몬테카를로 밸런싱 목표 밴드(생존율·전투 턴 수) 결정 — 밸런싱 시점에, decisions/ 기록

## ali에게 전달
(2026-08-07 정리 — 기존 공유 항목은 전부 구현·소비 확인되어 삭제. khai-0806b
노드 내부 위치 건은 ali-0807c 폐기 결정으로 종결)

## ray에게 전달
- khai-0805a **Lambda 중계 설계 참고 2건** — ① 브라우저발 요청의 지문 헤더(`Origin`·
  `anthropic-dangerous-direct-browser-access`·`sec-*`·`cookie`)를 중계가 벗겨야 한다.
  남기면 CORS 판정으로 401 거부 (dev 로컬 중계 실호출 확인 — vite.config.ts /gm-relay가
  하는 처리 그대로 Lambda에도 필요). ② OAuth 토큰(sk-ant-oat)은 Bearer +
  `anthropic-beta: oauth-2025-04-20` 주입도 중계 몫. 클라이언트는 VITE_GM_RELAY_URL만
  교체하면 된다 (src/gm/llmGmSetup.ts)
- khai-0803a **core↔AI 인터페이스 열린 결정 합의 필요** — src/gm/types.ts의
  [열린 결정] 표시 항목 (스탯 키 5종 포함 여부, diceRoll.stat 타입·존치, 시작 생성
  호출 구성). 프롬프트 런타임 흐름은 src/gm/session.ts 참조
- (공유) 프롬프트 엔진은 khai가 직접 수정 중 — 페르소나 traits 추가(decisions/0017),
  attitudeDelta 제거·기억 독트린(0018), 갈래 번들·effects 문자열 채널(0013).
  프롬프트 품질 튜닝 재량은 ray 유지

## 최근 결정 사항 (최근 5개)
- 전투 밸런스 (khai 2026-08-07, decisions/0027): 공식 변경 후보 실측 기각(단일 굴림
  유지), 방어력 1→6·몬스터 공격력 6~14 — 층 사망률 32%→11%, 보스 승률 85%.
  굴림 표기는 값 삭제 대신 빠진 항(피격자 방어력·DC·판정 스탯)을 채움
- 쓴 아이템의 소모 (khai 2026-08-07, decisions/0026): 소모 판단 축 = "그 물건이
  플레이어의 손을 떠났는가" (실패 갈래 동일, type은 기준 아님). 검증은 GM 출력에만.
  처분 축소(내밀며)는 판정 절차 금지 조항 + 예시 줄로 차단
- GM 아이템 정의 (khai 2026-08-07, decisions/0025): 정의 전체를 GM이 쓴다 —
  gm- 네임스페이스 ID가 "같은 물건" 판정 기준. 빠진 것=재요청, 넘친 값=클램프.
  재화는 창작이 아니라 type:gold 수렴 (통화의 값은 규칙이 쥔다)
- GM 지도 인식 (khai 2026-08-06, decisions/0024): 지도+배치는 안정 구간(캐시),
  발견·해소는 aux. 간선 명시 필수 (좌표만 주면 없는 통로를 있다고 알린다)
- 함정 지각 판정 폐지 (khai·ali 2026-08-06, decisions/0023): 진입 = 발견, 선택 뒤에만
  굴림 하나. 돌입 연출 계기는 `trap-found` cue

## 막힌 것 / 주의
- GM LLM 프로바이더 미정 — Lambda 구현 전 결정 필요 (STATE-ali와 공통)
