#!/usr/bin/env bash
# UserPromptSubmit 훅: session-state/STATE-*.md 변경을 감지한 경우에만 STATE를 재주입한다.
# (git pull 등으로 파일이 바뀐 경우 커버. 규칙은 docs/SESSION-STATE.md 참조)
# 평상시에는 체크섬 비교만 수행하고 아무것도 출력하지 않는다 — 컨텍스트 비용 0.
set -euo pipefail
cd "${CLAUDE_PROJECT_DIR:-.}"

CACHE=.git/claude-state-checksum
[ -d .git ] || exit 0  # worktree 등 .git이 디렉토리가 아니면 감지 기능 없이 조용히 종료

shopt -s nullglob
files=(session-state/STATE-*.md)
[ ${#files[@]} -eq 0 ] && exit 0

current=$(cksum "${files[@]}")
cached=$(cat "$CACHE" 2>/dev/null || true)
[ "$current" = "$cached" ] && exit 0

echo "# 세션 상태 변경 감지 — session-state/ 파일이 세션 도중 갱신되어 다시 로드합니다 (git pull 등)"
echo
bash .claude/hooks/load-session-state.sh
