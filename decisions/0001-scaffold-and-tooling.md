# 0001. 프로젝트 스캐폴드 및 도구 선정

- 날짜: 2026-07-30
- 결정자: 팀 (AskUserQuestion으로 확인) + Claude 제안

## 상황

해커톤(8/10 마감) 프로젝트 시작 시점. CLAUDE.md에 스택(React + TypeScript + Zustand + Framer Motion)은 확정되어 있으나 빌드 도구, 패키지 매니저, UI/CSS 프레임워크, 테스트·린트·배포 방식은 미정.

## 선택지

1. **패키지 매니저**: npm / pnpm / yarn
2. **UI·CSS**: Tailwind CSS 단독 / Tailwind + shadcn/ui / Mantine / CSS Modules
3. **배포**: GitHub Actions 자동 배포 / gh-pages 패키지 수동 배포
4. **테스트·린트**: vitest + eslint(typescript-eslint) / 보류

## 근거

- **pnpm**: 팀 선호. 설치 속도·디스크 효율. corepack `packageManager` 필드로 버전 고정(11.18.0)
- **Tailwind v4 + shadcn/ui**: 커스텀 UI를 빠르게 만들면서 다이얼로그·버튼 등 프리미티브는 복사-붙여넣기로 확보. 컴포넌트 룩 강제 없음
- **GitHub Actions 배포**: 추가 의존성 없음, main 푸시마다 자동 배포라 "심사 종료까지 링크 유지" 요구에 유리
- **vitest + eslint**: Vite 표준 조합, `src/core` 순수 함수 테스트에 바로 사용
- 빌드 도구는 Vite (React SPA 표준, GitHub Pages 정적 배포에 적합)

## 결과

- pnpm 11.18.0 (`packageManager` 고정), Vite 8, TypeScript 6, Tailwind v4, shadcn/ui(Base UI 기반), vitest 4, eslint 10
- TypeScript는 7.0.2가 설치됐으나 typescript-eslint가 TS 7 미지원이라 6.0.3으로 다운그레이드 (typescript-eslint의 TS 7.1+ 지원 시 재상향 검토)
- shadcn init이 함께 추가한 의존성: clsx, tailwind-merge, class-variance-authority, tw-animate-css, @base-ui/react, lucide-react, @fontsource-variable/geist(폰트)
- GitHub Pages 배포는 `.github/workflows/deploy.yml`에서 처리, `base: '/tongue-knight/'`
- 참고: `pnpm dlx shadcn init`은 CLI의 zod 해석 버그로 실패하여 `npx shadcn init` 사용
