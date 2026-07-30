# 혓바닥 전사

AI 게임마스터 기반 인터랙티브 픽션 RPG. D&D 스타일 d20 판정으로 던전을 돌파한다. (저장소명: tongue-knight)

> NHN NAN 2026 (Next AI Network, Game × AI 해커톤) 출품작

## 게임 소개

- 3층 구조 던전을 한 턴에 한 칸씩 이동하며 보스를 처치하면 클리어
- 인카운터(전투 / 함정 / 교섭) 발생 시 제시된 선택지를 고르거나, **선택지 밖 행동을 자유 텍스트로 입력해 GM을 설득**
- GM은 승인 / 거절 / "좀 더 말해봐"로 응답하고, 타당성 검토 + d20 주사위로 결과가 판정된다
- 인카운터마다 AI가 생성한 상황 디테일이 주어지며, 이를 활용해 돌파하는 것이 재미의 축

## 실행 방법

```bash
pnpm install
pnpm dev       # 개발 서버
pnpm build     # 프로덕션 빌드
pnpm test      # 테스트
pnpm lint      # 린트
```

## 기술 스택

- React + TypeScript + Vite (pnpm)
- Zustand (상태 관리), Framer Motion (애니메이션)
- Tailwind CSS v4 + shadcn/ui (UI)
- LLM 호출: 클라이언트 → AWS Lambda 중계 → LLM API (Lambda는 키 은닉용 얇은 중계층)

## 문서

- 기획·범위·해커톤 제약: [docs/PROJECT.md](docs/PROJECT.md)
- 기술 결정 기록: [decisions/](decisions/)
- 외부·AI 생성 에셋 출처: `ASSETS.md` (에셋 추가 시 상시 관리)
