# STATE-khai

마지막 갱신: 2026-08-04

## 지금 하는 일
mock-gm-directive 브랜치 — 전체 게임 흐름 테스트용 mock GM 지시 입력 (khai 결정):
자유행동 입력에 `!승인 DC / 성공: 정산 / 실패: 정산 / 멘트: 문구` 형태 지시를 쓰면
mock GM이 그대로 응답한다 (승인 시점에 양 갈래 정산 확정, 주사위가 갈래 선택).
테스터 가이드 docs/MOCK-GM-GUIDE.md 신설. **임시 도구 — LLM 연동 시 제거 예정, DEV
게이트 없음(khai 결정)**. PR 예정. (free-action-anywhere PR #25는 머지 완료)

## 다음 할 일
- [ ] mock-gm-directive PR 생성·머지 → 팀 전체 흐름 테스트
- [ ] 시나리오 정적 콘텐츠 반영 (2026-08-04 합의된 설정: 페르소나 2종 추가(덜컹·무르),
      균열별 단서 텍스트, 유형별 인트로 다양화 — mock generateWorld 쪽. 지시 입력과 별개 커밋)
- [ ] 게임 시작 시 생성 항목 정리 계속 — 남은 빈칸: 아이템 종류(회복 물약뿐, RULES 7절 대조),
      묘사 후속 비율(25×4 mock), 밸런싱 수치(몬스터·함정·보스·보물 — 밸런싱 시점으로 미룸)
- [ ] **복잡한 교섭(아이템을 거는 시도) 지원 4건** — 2026-08-04 설계 논의 결과, 시기 미정:
      ① GM 턴 요청에 인카운터 내 대화 이력 구조화 (GM 역제안을 다음 시도가 기억 — ray 합의 대상)
      ② stateChanges items.remove 인벤토리 실재 검증 → 없는 아이템이면 rejudge
         (환각 방어 — 현재는 조용히 무시되어 서사·상태 불일치. core + 게이트 테스트)
      ③ 정산 시점 규약 명문화 — stateChanges는 dice-result 응답에서만 적용(현 구현),
         verdict 응답의 것은 버려짐. reject = 무비용. RULES 10절 + 프롬프트 규칙에 명시
      ④ 비소모 아이템(칼 등) 종류 추가 — 위 "아이템 종류 정리"와 동일 작업
      참고: 인벤토리는 이미 GM 턴 요청에 전달됨, items add/remove 채널·실패 시 정산도 이미 동작
- [ ] GM 인터페이스 열린 결정 ray와 합의 (khai-0803a)
- [ ] 몬테카를로 밸런싱 목표 밴드(생존율·전투 턴 수) 결정 — 밸런싱 시점에, decisions/ 기록

## ali에게 전달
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
- 자유행동 가능 시점(RULES 3절 확정, khai 2026-08-04): 선택 가능한 모든 "내 턴"에 열림
  (탐사 포함). 컨텍스트당 3회·재시도 2회·승인 시 주사위 예외 없음 유지. GM의 몬스터 소환
  반응은 미지원 — 프롬프트 구체화 때 고민 (기록 불요 결정)
- 설득 주사위 대기(RULES 3절 확정): approve 시점에 사용횟수 즉시 차감(승인 낚시 파밍
  방지), 굴림 확정은 유저 결정(rollDice), 대기 중 남은 횟수로 재제안 가능·이탈/이동/공격
  시 대기 굴림 파기(환불 없음)
- 복잡한 교섭 정산 규약(방향 확정, 구현 시기 미정): reject = 행동 미발생·무비용,
  비용·보상 정산은 dice-result 응답의 stateChanges로만 — 주사위 실패 시에도 적용됨
  (물약은 던져졌다). 현 session.ts 구현과 일치, 문서 명문화만 남음
- 교섭 인카운터에도 배치 시점에 상대 몬스터 배정 (전투와 동일 밴드·드랍 — 결렬 후 전투
  전환 대비). 교섭 판정은 6절대로 GM 제시 DC 기반 유지, 상대 스탯은 GM 참고 정보 (PR #16)
- 교섭은 leaveEncounter(물러서기)로 언제든 결렬 종결 — 해소·재발동 없음(전투 도망과 동형),
  자유행동 소진 소프트락 방지. 판정 스탯은 GM 제안 무관 core가 종류로 고정(설득=말빨),
  재판단 실패는 최종 reject로 전파 (Codex 리뷰 PR #12 반영)
- 스토어는 얇은 위임 계층 (게임 로직은 core/session 소유), 비동기 GM 응답은 turnSeq로
  도착 시점 검증 — 늦은 응답이 지나간 턴을 덮어쓰지 않음

## 막힌 것 / 주의
- GM LLM 프로바이더 미정 — Lambda 구현 전 결정 필요 (STATE-ali와 공통)
- 교섭 물러서기(leaveEncounter)는 GM 미경유 무비용 종결 — RULES 6절 "결렬 핸디캡은
  GM 제시"와의 해석 차이는 **보류 결정** (khai, 2026-08-03). 리뷰 지적 시 보류 근거로 반박
- **dice-await 머지 시점부터 UI에 굴림 버튼(rollDice) 없으면 승인 후 진행 불가** —
  ali의 core 연동 화면에 반영 전까지는 데모 플레이 시 유의 (khai-0804f)
