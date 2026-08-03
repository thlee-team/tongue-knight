# STATE-khai

마지막 갱신: 2026-08-03

## 지금 하는 일
gm-hardening 브랜치 — PR #12(머지됨) 자체 점검 후속 5건 조치 완료:
① 자유행동 사용횟수 노드별 영속(freeActionUsed — 재진입 리필 파밍 차단, 세이브/로드 일관)
② 사망 에필로그 deathContext(층·원인) 전달 ③ mock 보스 intro·준비 폴백
④ GM 턴 node.kind pending 우선 정합 ⑤ 가이드에 attack() 턴 진행 규약. PR 생성 예정

## 다음 할 일
- [ ] gm-hardening PR 생성·머지
- [ ] GM 인터페이스 열린 결정 ray와 합의 (khai-0803a — ④ 추가됨)
- [ ] 게임 화면(ali)과 useGameStore 연결 지점 조율 — khai-0803b
- [ ] 게임 시작 시 생성 항목 정리 (GM 연동으로 새 게임 생성 진행하며 확정)
- [ ] 몬테카를로 밸런싱 목표 밴드(생존율·전투 턴 수) 결정 — 밸런싱 시점에, decisions/ 기록

## ali에게 전달
- ali-0803a 해결 — src/core 테스트 스펙 게이트 보강(절 번호 인용 + 시드 fan-out +
  실패 시드 컨텍스트 메시지), 커밋 ce5e277. 몬테카를로 목표 밴드는 밸런싱 시점에 결정 예정
- khai-0803b 게임 화면 작업용 스토어 + 연결 가이드 준비됨 — **docs/UI-STORE-GUIDE.md 필독**
  (AGENTS.md 확정 명세 인덱스에 등록). 화면 국면은 selectPhase(src/store/selectors.ts)
  하나로 전환 — 국면 판별을 UI에서 직접 하지 말 것. 셀렉터는 안정 참조만 반환(P1 함정 차단).
  액션: newGame/move/goNextFloor/attack/flee/resolveTrapHere/persuade/advanceDescription/
  collectClue/pickup/useInventoryItem/loadFrom. 서사 텍스트는 narrative, 진행 로그는 log.
  참고: core `useItem`은 `consumeItem`으로 개명 (react-hooks 린트가 훅으로 오인)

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

## 최근 결정 사항 (최근 5개)
- 교섭은 leaveEncounter(물러서기)로 언제든 결렬 종결 — 해소·재발동 없음(전투 도망과 동형),
  자유행동 소진 소프트락 방지. 판정 스탯은 GM 제안 무관 core가 종류로 고정(설득=말빨),
  재판단 실패는 최종 reject로 전파 (Codex 리뷰 PR #12 반영)
- 스토어는 얇은 위임 계층 (게임 로직은 core/session 소유), 비동기 GM 응답은 turnSeq로
  도착 시점 검증 — 늦은 응답이 지나간 턴을 덮어쓰지 않음
- 보스전 도망: 해소하지 않고 직전 노드로 후퇴, 재진입 시 재발동 (4절 도망=해소는 일반 전투만
  — 소프트락 방지, Codex 리뷰 반영)
- 미해결 인카운터 위에서는 core가 이동 차단 (encounter-unresolved), 층 재진입 시
  floorStart 스냅샷 덮어쓰기 (Codex 리뷰 반영)
- stateChanges: GMResponse 초안의 items·flags 수용(형태 검증), 스탯 ±5 위반 시 미승인
  사유 생성(재판단 요청), 스탯 하한 0, 생명력 감소 시 HP 상한 동반 하향

## 막힌 것 / 주의
- GM LLM 프로바이더 미정 — Lambda 구현 전 결정 필요 (STATE-ali와 공통)
- 교섭 인카운터에 대상 몬스터 미생성 (전투만 몬스터 생성) — 교섭 페르소나가 필요하면
  콘텐츠 배치에서 교섭에도 몬스터를 붙여야 함 (게임 시작 생성 항목 정리 때 결정)
- 교섭 물러서기(leaveEncounter)는 GM 미경유 무비용 종결 — RULES 6절 "결렬 핸디캡은
  GM 제시"와의 해석 차이는 **보류 결정** (khai, 2026-08-03). 리뷰 지적 시 보류 근거로 반박
