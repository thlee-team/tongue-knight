# ASSETS.md — 에셋 출처·라이선스 대장

외부 에셋 또는 AI 생성 에셋을 추가할 때 **즉시** 이 파일에 기재한다.
스타일 규칙은 [docs/ART.md](docs/ART.md) 참조.

## 자체 제작 에셋

| 파일 경로 | 제작 방식 | 라이선스 | 추가일 | 비고 |
|---|---|---|---|---|
| `public/favicon.svg` | 자체 제작 — TitleScreen `.pixel-tongue`(src/index.css) 7×6 도트맵을 SVG `<rect>`로 옮겨 작성 (Claude Code 세션에서 작성, 이미지 생성 모델 미사용) | 프로젝트 자체 저작물 (리포 라이선스 따름) | 2026-08-03 | crispEdges, 팔레트는 도트맵과 동일 |
| `public/favicon.png` | `favicon.svg`를 32×32로 래스터화한 Safari 폴백 | 상동 | 2026-08-03 | |

## 외부 에셋

| 파일 경로 | 이름/출처(링크) | 라이선스 | 추가일 | 비고 |
|---|---|---|---|---|
| _(아직 없음)_ | | | | |

## AI 생성 에셋

| 파일 경로 | 생성 도구(버전) | 프롬프트 | 생성일 | 비고 |
|---|---|---|---|---|
| `src/assets/title.png` | ChatGPT (GPT 이미지 생성) | 아래 "타이틀 삽화 프롬프트" 전문 | 2026-08-03 | 원본 1672×941 → 1664×936 중앙 크롭(16:9) → 최근접 이웃 640×360 축소 |

### 타이틀 삽화 프롬프트

```
640x360 pixel art, title screen key visual for a comedy dungeon crawler,
dark fantasy abandoned mine entrance at night, cute chibi style,
weathered wooden support beams framing the scene, a single hanging lantern
casting warm amber glow from above, minecart rails leading into the dark tunnel,
small goofy monster silhouettes peeking from behind rocks at the edges
with glowing curious eyes, dark moss-green rock tones with warm lantern accents,
center of the image kept dark and empty for game title text overlay,
thick dark outlines, limited palette, flat shading,
humorous lighthearted mood, no text, no letters, no logo, no watermark
a tiny chibi knight with a confident smug grin standing at the mine entrance
in the lower third of the frame, seen from behind, hand on hip
```

## 폰트

| 폰트 | 출처 | 라이선스 | 용도 |
|---|---|---|---|
| Geist Variable | @fontsource-variable/geist (shadcn 기본) | SIL OFL 1.1 | UI 본문 |
| Galmuri11 (`src/assets/fonts/Galmuri11.woff2`) | [quiple/galmuri](https://github.com/quiple/galmuri) dist, 2026-08-03 다운로드 | SIL OFL 1.1 — 사본 동봉(`src/assets/fonts/OFL.txt`), 예약 폰트 이름 "Galmuri" (변형·서브셋 시 이름 변경 필요) | 타이틀·화면 제목 |
| Galmuri9 (`src/assets/fonts/Galmuri9.woff2`) | 상동 | 상동 | 버튼·라벨·수치·키 힌트 |
