# CLAUDE.md

프로젝트 개요·명령어·스택·구조·공통 규칙·커밋 규칙은 AGENTS.md를 따른다 (모든 AI 도구 공통):

@AGENTS.md

아래는 Claude Code 전용 인스트럭션.

## 커밋

- 커밋 전 사용자에게 확인 필수 (AGENTS.md 공통 규칙 — Claude도 동일)
- AI 작성 커밋의 Co-authored-by는 정확히 `Co-authored-by: Claude <noreply@anthropic.com>` 사용

## 세션 상태 (STATE)

- SessionStart 훅이 `session-state/STATE-*.md`를 자동 로드한다 (규칙: docs/SESSION-STATE.md)
- 큰 작업이 끝나면 STATE 갱신을 먼저 제안하고, 갱신은 해당 작업 커밋에 포함한다

## 컨텍스트 관리

- 긴 작업은 60~70% 컨텍스트 사용 시점에 선제 압축, 무관한 작업 전환 시 `/clear`
  (docs/WORKFLOW.md 컨텍스트 관리 절)
- 압축·세션 종료 직전에는 STATE부터 갱신한다
