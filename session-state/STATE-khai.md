# STATE-khai

마지막 갱신: 2026-07-31

## 지금 하는 일
세션 도중 STATE 변경 자동 재로드 훅 추가 (UserPromptSubmit + 체크섬 비교)

## 다음 할 일
- [ ] src/core/ 게임 코어(맵·d20 판정·상태) 설계 시작
- [ ] 이 컴퓨터에 Node.js + pnpm 설치 (현재 미설치 — pnpm dev 불가)

## 최근 결정 사항 (최근 5개)
- 세션 도중 STATE 변경(바깥 git pull 포함)은 UserPromptSubmit 훅 + 체크섬 비교로 감지·재로드. git hook 방식은 세션 주입 채널이 없어 기각
- 작업 요청은 4요소(목표/완료 기준/확정·미정 구분/커밋 1개 단위)로 해석, 미흡분은 질문·위임 시 결정 통보 (docs/WORKFLOW.md)
- 커밋 게이트 확정: build+test+P0 자체 점검 항상, 민감 영역만 /security-review. 코드 리뷰는 PR 단계 codex 담당, 리뷰 agent는 요청 시에만
- Sub Agent 운영 룰 확정: 탐색·검증은 위임, 구현은 메인 세션. 독립 영역 큰 작업만 병렬 개발(계약 우선→파일 소유권 분할→통합 게이트). sub agent 커밋 금지
- SessionStart 훅을 프로젝트 공유 설정(.claude/settings.json)으로 구성 — 팀 전원 자동 적용

## 막힌 것 / 주의
- 이 컴퓨터에 Node/pnpm 미설치 상태. 개발 서버 실행 전 설치 필요
