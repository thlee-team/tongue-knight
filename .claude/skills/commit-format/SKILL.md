---
name: commit-format
description: 커밋 메시지를 저장소 규칙([영역] 요약)에 맞게 생성해 커밋한다. commit-msg 훅이 형식 위반으로 커밋을 거부했을 때, 또는 커밋 메시지를 새로 작성할 때 사용.
---

# 커밋 메시지 형식 생성·재시도

이 저장소의 커밋은 commit-msg 훅(`.githooks/commit-msg`)이 형식을 강제한다.
형식: `[영역] 요약` (AGENTS.md 커밋 규칙) — 훅에 거부되면 이 절차로 메시지를
재생성해 다시 커밋한다.

## 절차

1. **변경 내용 파악**: `git diff --cached --stat`으로 스테이징된 파일 확인
   (스테이징이 없으면 `git status --porcelain`으로 확인 후 의도한 파일만 `git add`)
2. **영역 결정** — 변경 파일 경로 기준. 여러 영역에 걸치면 변경의 본질이 속한 영역
   하나를 고르고, 판단이 애매하면 사용자에게 확인:
   | 경로 | 영역 |
   |---|---|
   | `src/core/` (게임 규칙·판정·상태 전이) | game-core |
   | `src/components/`, `src/App.tsx`, `src/index.css` | ui |
   | `src/gm/` (GM 계약·mock GM·session), `lambda/` | gm |
   | `packages/prompt-engine/`, `prompts/`, 엔진 실증 스크립트(`scripts/live-*`, `scripts/stress-*`) | prompt |
   | `src/assets/`, `ASSETS.md` | assets |
   | `docs/`, `decisions/`, `session-state/`, 그 밖의 `*.md` | docs |
   | `.claude/`, `.githooks/`, `.github/`, 빌드·린트·패키지 설정 | infra |
3. **제목 작성**: `[영역] 요약`
   - 한국어, 마침표 없음, 무엇을 왜 바꿨는지 핵심만
   - 세부 항목이 여럿이면 `—` 뒤에 요점 나열
     (예: `[game-core] 맵 생성기 추가 — RULES 8절 층당 10~15칸·최소 5칸 경로`)
4. **트레일러**: AI 작성 커밋이면 본문 끝에 정확히
   `Co-authored-by: Claude <noreply@anthropic.com>` (CLAUDE.md 규칙)
5. **커밋 게이트**: 커밋 확인 요청 전에 WORKFLOW.md「커밋 게이트」를 수행한다
   (STATE 갱신 여부 확인 → `pnpm build` + `pnpm test` → P0 자체 점검).
   커밋 전 사용자 확인 필수 (이미 확인받은 재시도면 생략).
6. **재시도**: 훅이 또 거부하면 stderr의 안내(허용 영역 목록)에 맞춰 제목만 수정해
   다시 커밋한다. 훅 우회(`--no-verify`)는 금지.

## 주의

- PR·이슈·리뷰 코멘트와 마찬가지로 커밋 메시지에서도 팀원 지칭 시 `@` 멘션 금지
  (AGENTS.md — 팀 핸들은 GitHub 계정이 아니라서 외부 동명 사용자가 태그된다)
- rewrite / force push / squash 금지. 형식 위반 커밋을 이미 만들었다면 되돌리지 말고
  다음 커밋부터 형식을 지킨다
- 기능 하나당 커밋 하나. 빌드 깨진 상태로 커밋 금지
