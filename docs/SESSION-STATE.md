# SESSION-STATE.md — 세션 상태 추적 규칙

다른 컴퓨터에서 작업을 이어가기 위한 **단일 진실 파일** 규칙. STATE 파일은 Git에 커밋된다.

## 구현 위치

- 훅 설정: `.claude/settings.json` (SessionStart + UserPromptSubmit, 리포에 커밋 — 팀 전체 자동 적용)
- 훅 스크립트 (bash — macOS/Linux 기본, Windows는 Git Bash 필요):
  - `.claude/hooks/load-session-state.sh` — SessionStart: STATE 로드 + 체크섬 기준점 기록
  - `.claude/hooks/check-session-state.sh` — UserPromptSubmit: STATE 변경 감지 시에만 재로드

## 기본 동작

- 새 세션 시작 시 `./session-state/STATE-*.md`를 읽어 자동으로 컨텍스트를 복원한다 (이하 STATE.md로 설명)
- **세션 도중 STATE 파일이 바뀌면** (git pull, 브랜치 전환 등 — 바깥 터미널에서의 변경 포함)
  다음 사용자 메시지 시점에 자동으로 재로드된다. 매 메시지마다 체크섬 비교만 수행하며
  (수 ms 로컬 연산, 캐시: `.git/claude-state-checksum`), 변경이 없으면 아무것도 주입하지 않는다
- 주요 작업 완료 / 큰 결정 / 세션 종료 직전에 갱신한다 ("STATE.md 갱신해줘").
  Claude도 큰 작업이 끝나면 갱신을 먼저 제안한다
- STATE 파일명은 `STATE-<user>.md`로 적재한다 (예: `session-state/STATE-khai.md`)
- 흐름: 사용자가 커밋 → 다른 컴퓨터에서 `git pull` → 새 세션이 훅으로 자동 로드
- **STATE 갱신은 해당 작업 커밋에 포함**한다. 갱신이 커밋에 안 실리면
  다른 컴퓨터는 낡은 스냅샷을 복원하게 된다

## 소유권과 보안

- `STATE-<user>.md`는 **본인만 수정**한다. 타인 파일은 읽기 전용
  (유저별 파일 분리는 머지 충돌 방지가 목적)
- 훅은 모든 `STATE-*.md`를 로드하므로 팀원 상태도 자동으로 공유된다
- **비밀 값 금지**: 공개 리포에 커밋되는 파일이다. API 키·엔드포인트·토큰을
  절대 적지 않는다 (CLAUDE.md 공통 규칙과 동일)

## 스냅샷으로 유지 (로그 아님)

STATE.md는 매 세션 통째로 컨텍스트에 로드되므로 **작게 유지한다**.

- 완료된 `다음 할 일`은 체크가 아니라 **삭제**한다
- `최근 결정 사항`은 최근 **5개 정도**만 남긴다
- 길어질수록 매 세션 고정 비용이 커진다 (훅이 **160줄**에서 자르고 경고를 띄움)

## 오래된 결정 아카이브

보존할 가치가 있는 큰 결정은 STATE.md에 쌓지 말고 `decisions/`로 옮긴다
(이 리포의 기존 컨벤션: 1결정 1파일, 상황/선택지/근거/결과).
`decisions/`는 훅이 읽지 않으므로 매 세션 컨텍스트에 들어가지 않는다.

## STATE 파일 구조 (권장 템플릿)

```markdown
# STATE-<user>

마지막 갱신: YYYY-MM-DD

## 지금 하는 일
<현재 진행 중인 작업 한 줄>

## 다음 할 일
- [ ] ...

## 최근 결정 사항 (최근 5개)
- ...

## 막힌 것 / 주의
- ...
```
