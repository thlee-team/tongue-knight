# STATE-khai

마지막 갱신: 2026-07-30

## 지금 하는 일
게임시스템 개발 관련 작업 가이드 문서 작성 중 (docs/)

## 다음 할 일
- [ ] src/core/ 게임 코어(맵·d20 판정·상태) 설계 시작
- [ ] 이 컴퓨터에 Node.js + pnpm 설치 (현재 미설치 — pnpm dev 불가)

## 최근 결정 사항 (최근 5개)
- SessionStart 훅을 프로젝트 공유 설정(.claude/settings.json)으로 구성 — 팀 전원 자동 적용
- 훅 스크립트는 Node 대신 bash로 작성 (이 컴퓨터에 Node 미설치 + 이식성)
- 세션 상태 추적 규칙 확정: docs/SESSION-STATE.md (STATE-<user>.md, 스냅샷 유지, 160줄 제한)
- 결정 아카이브는 기존 decisions/ 컨벤션으로 통일 (별도 ADR 디렉토리 안 만듦)

## 막힌 것 / 주의
- 이 컴퓨터에 Node/pnpm 미설치 상태. 개발 서버 실행 전 설치 필요
