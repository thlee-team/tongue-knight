# STATE-khai

마지막 갱신: 2026-08-05

## 지금 하는 일
**localStorage 세이브 영속화 구현 완료** (2026-08-05) — 새로고침해도 판이 유지되고
타이틀 "이어하기"가 마지막 상태를 복원한다.
- `src/store/persistence.ts` 신설: `game`(saves 슬롯 포함)+`narrative`+**세션 상태 4종**
  (`combat`·`trapSession`·`freeAction`·`pendingRoll` — Codex P1 PR #34: 빼면 선공·지각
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
- [ ] 주의: 현재 llmGmClient는 effects 미수신(RichAdjudication·turnAux — khai-0804j)이라
      ray 전환 전까지 GM 행위는 stateChanges 범위만 동작. **outcomes 재사용 경로는 정산이
      아예 없음**(서술만 재사용) — 갈래별 effects 사전 수령이 ray 전환에 걸려 있음
- [ ] ray의 stateChanges 제거 요청 대기 → 요청 오면 인터페이스·어댑터 제거로 전환 종료
      (decisions/0010 전환 절차 3)
- [ ] mock 지시 문법의 effects 확장 검토 — 테스터가 소환·텔레포트·엔딩도 지정 가능하게
      (`!승인 / 성공: 이동(f2-n3)` 등). 필요해지면 MOCK-GM-GUIDE와 함께 갱신
- [ ] effects 미구현 후속 후보(권한 필요 시 스키마+구현 동시 추가 — decisions/0010):
      판정 보정(축복/저주), 자유행동 횟수 증감, 함정 설치/해제, 몬스터 스탯 변경, 페르소나 변화
- [ ] 시나리오 정적 콘텐츠 반영 (2026-08-04 합의된 설정: 페르소나 2종 추가(덜컹·무르),
      균열별 단서 텍스트, 유형별 인트로 다양화 — mock generateWorld 쪽. 지시 입력과 별개 커밋)
- [ ] 게임 시작 시 생성 항목 정리 계속 — 남은 빈칸: 아이템 종류(회복 물약뿐, RULES 7절 대조),
      묘사 후속 비율(25×4 mock), 밸런싱 수치(몬스터·함정·보스·보물 — 밸런싱 시점으로 미룸)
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
- GM 행위 채널(effects) 전환 (khai 2026-08-04, decisions/0010): 스키마가 곧 권한 —
  판별 유니온 11종, 상태 기준 검증·±5 일반화·흐름형 1개 제한·candidates 동봉.
  stateChanges는 ray 전환 완료 후 제거 (전환 절차: khai-0804j → ray 완료 통지 →
  ray가 khai에게 제거 요청 → 제거로 종료)
- 엔딩 통합 (khai 2026-08-04, decisions/0011): 종료 상태는 ending 단일,
  `type: clear|gameover`는 삽화 구분·`cause`는 사유. GM은 effects의 ending으로 임의
  시점·임의 사유 종료 가능 (core 판정보다 우선). GM 약화로 몬스터 처치 불가(HP 하한 1),
  보스 소환 불가, 전투 중 spawn/teleport 불가
- 자유행동 가능 시점(RULES 3절 확정, khai 2026-08-04): 선택 가능한 모든 "내 턴"에 열림
  (탐사 포함). 컨텍스트당 3회·재시도 2회·승인 시 주사위 예외 없음 유지
- 설득 주사위 대기(RULES 3절 확정): approve 시점에 사용횟수 즉시 차감(승인 낚시 파밍
  방지), 굴림 확정은 유저 결정(rollDice), 대기 중 남은 횟수로 재제안 가능·이탈/이동/공격
  시 대기 굴림 파기(환불 없음)
- 복잡한 교섭 정산 규약(확정): reject = 행동 미발생·무비용, 비용·보상 정산은 dice-result
  응답에서만 — 주사위 실패 시에도 적용됨 (물약은 던져졌다). RULES 10절에 effects 기준으로
  명문화 완료

## 막힌 것 / 주의
- GM LLM 프로바이더 미정 — Lambda 구현 전 결정 필요 (STATE-ali와 공통)
- 교섭 물러서기(leaveEncounter)는 GM 미경유 무비용 종결 — RULES 6절 "결렬 핸디캡은
  GM 제시"와의 해석 차이는 **보류 결정** (khai, 2026-08-03). 리뷰 지적 시 보류 근거로 반박
- **dice-await 머지 시점부터 UI에 굴림 버튼(rollDice) 없으면 승인 후 진행 불가** —
  ali의 core 연동 화면에 반영 전까지는 데모 플레이 시 유의 (khai-0804f)
