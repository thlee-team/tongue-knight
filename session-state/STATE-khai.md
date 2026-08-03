# STATE-khai

마지막 갱신: 2026-08-03

## 지금 하는 일
gm-mock 브랜치 — GM 인터페이스 3종(시작 생성/GM 턴/에필로그) 정의 + mock GM 구현.
core-init(PR #9)은 Codex 지적 10건 검증·조치 완료, 머지 대기

## 다음 할 일
- [ ] GM 인터페이스 열린 결정 3건 ray와 합의 (khai-0803a — 아래)
- [ ] mock GM을 게임 플로우에 연결 (스토어 작업과 함께)
- [ ] 게임 시작 시 생성 항목 정리 (GM 연동으로 새 게임 생성 진행하며 확정)
- [ ] 몬테카를로 밸런싱 목표 밴드(생존율·전투 턴 수) 결정 — 밸런싱 시점에, decisions/ 기록
- [ ] core-init PR #9 · gm-mock PR 검토·머지

## ali에게 전달
- ali-0803a 해결 — src/core 테스트 스펙 게이트 보강(절 번호 인용 + 시드 fan-out +
  실패 시드 컨텍스트 메시지), 커밋 ce5e277. 몬테카를로 목표 밴드는 밸런싱 시점에 결정 예정

## ray에게 전달
- khai-0803a core↔AI 인터페이스 초안 완성 — src/gm/types.ts (호출 3종: 시작 생성 /
  GM 턴 / 에필로그), mock GM(src/gm/mockGm.ts)이 같은 계약을 구현.
  생성물 데모: `pnpm vitest run --disableConsoleIntercept -t "mock GM 데모"`.
  프롬프트 작성 전 필독: RULES.md 10절(GM 경계), LORE.md 4·5·7절(페르소나·보스·톤).
  **합의 필요한 열린 결정 3건** (types.ts에 [열린 결정] 표시):
  ① GMResponse.stateChanges에 스탯 키 5종 포함 여부 (PROJECT.md 초안은 hp/items/flags뿐)
  ② diceRoll.stat 타입을 string → keyof Stats로 좁힘
  ③ 시작 생성을 1회 호출로 묶을지, 페르소나/디테일 분할 호출로 갈지 (토큰·실패 격리)

## 최근 결정 사항 (최근 5개)
- 보스전 도망: 해소하지 않고 직전 노드로 후퇴, 재진입 시 재발동 (4절 도망=해소는 일반 전투만
  — 소프트락 방지, Codex 리뷰 반영)
- 미해결 인카운터 위에서는 core가 이동 차단 (encounter-unresolved), 층 재진입 시
  floorStart 스냅샷 덮어쓰기 (Codex 리뷰 반영)
- stateChanges: GMResponse 초안의 items·flags 수용(형태 검증), 스탯 ±5 위반 시 미승인
  사유 생성(재판단 요청), 스탯 하한 0, 생명력 감소 시 HP 상한 동반 하향
- 함정은 1회 발동 후 해소 처리, 지각 성공 후 해제 미시도 시 회피 판정으로 진행
- 엔딩: 클리어·사망 동시 성립 시 클리어 우선

## 막힌 것 / 주의
- GM LLM 프로바이더 미정 — Lambda 구현 전 결정 필요 (STATE-ali와 공통)
- 자유행동·전투 설득의 GM 통신 연결은 mock GM 작업에서 (core는 상태기계·훅만 제공)
