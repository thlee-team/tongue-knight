#!/usr/bin/env bash
# SessionStart 훅: session-state/STATE-*.md를 세션 컨텍스트로 주입한다.
# 규칙은 docs/SESSION-STATE.md 참조. 160줄 초과분은 잘라내고 경고를 남긴다.
set -euo pipefail
cd "${CLAUDE_PROJECT_DIR:-.}"

MAX=160
shopt -s nullglob
files=(session-state/STATE-*.md)
[ ${#files[@]} -eq 0 ] && exit 0

# 체크섬 기준점 기록 — UserPromptSubmit 훅(check-session-state.sh)이 변경 감지에 사용
[ -d .git ] && cksum "${files[@]}" >.git/claude-state-checksum

echo "# 세션 상태 자동 복원 (session-state/STATE-*.md, 규칙: docs/SESSION-STATE.md)"
for f in "${files[@]}"; do
  echo
  echo "## $f"
  echo
  head -n "$MAX" "$f"
  lines=$(wc -l <"$f")
  if [ "$lines" -gt "$MAX" ]; then
    echo
    echo "[STATE 경고] $f 가 ${lines}줄로 ${MAX}줄 제한을 초과해 뒷부분이 잘렸습니다." \
      "이 경고를 사용자에게 그대로 전달하고, docs/SESSION-STATE.md 규칙대로 스냅샷 정리를 제안할 것."
  fi
done
