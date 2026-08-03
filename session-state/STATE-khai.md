# STATE-khai

마지막 갱신: 2026-08-03

## 지금 하는 일
core-init 브랜치 — 게임 코어(A 목록 11개) 전부 구현 완료, 커밋 단위 분리 완료.
모듈: dice / exploration / contentPlacement / combat / trap / freeAction /
inventory / snapshot / notes / stateChanges / ending (+ mapGenerator, initializeGame)

## 다음 할 일
- [ ] 몬테카를로 밸런싱 목표 밴드(생존율·전투 턴 수) 결정 — 밸런싱 시점에, decisions/ 기록
- [ ] 게임 시작 시 생성 항목 정리 (GM 연동으로 새 게임 생성 진행하며 하나씩 확정)
- [ ] GMResponse 타입 + mock GM (src/gm/) — 인터페이스 확정은 사전 승인 필요
- [ ] 폴백 응답 세트 (인카운터 생성 시 fallback + 하드코딩 최종 안전망)
- [ ] core-init 브랜치 PR #9 검토·머지

## ali에게 전달
- ali-0803a 해결 — src/core 테스트 스펙 게이트 보강(절 번호 인용 + 시드 fan-out +
  실패 시드 컨텍스트 메시지), 커밋 ce5e277. 몬테카를로 목표 밴드는 밸런싱 시점에 결정 예정

## 최근 결정 사항 (최근 5개)
- 함정은 1회 발동 후 해소 처리 (재발동 규칙 미정 — trap.ts에 명시, 변경 시 한 곳 수정)
- 지각 성공 후 해제 미시도 시 회피 판정으로 진행 (해제 성공만 무피해 확정)
- stateChanges: 위반 시 클램프 적용이 아니라 미승인 사유 생성(재판단 요청), 스탯 하한 0,
  생명력 감소 시 HP 상한 동반 하향
- 엔딩: 클리어·사망 동시 성립 시 클리어 우선
- 세이브 슬롯 3종(처음부터/층 처음/마지막 진입) — 진입 스냅샷은 인카운터 발동 전 상태

## 막힌 것 / 주의
- GM LLM 프로바이더 미정 — Lambda 구현 전 결정 필요 (STATE-ali와 공통)
- 자유행동·전투 설득의 GM 통신 연결은 mock GM 작업에서 (core는 상태기계·훅만 제공)
