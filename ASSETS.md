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
| `src/assets/monster/goblin.png` | ChatGPT (GPT 이미지 생성) | 아래 "몬스터 베이스 프롬프트 — 고블린" 전문 | 2026-08-04 | 회색조 베이스 (틴트 시스템용 — ART.md). 원본 1024×1024(투명 배경) → 알파 bbox 실측 후 (126,88) 768×768 크롭(6:1 정수비) → 최근접 이웃 128×128 축소 |
| `src/assets/scene/1f_scene_f.png` | ChatGPT (GPT 이미지 생성) | 아래 "씬 배경 프롬프트 — 1층 입구 갱도" 전문 | 2026-08-04 | 원본 1672×941 → 1664×936 중앙 크롭(16:9) → 최근접 이웃 640×360 축소. 씬 파일명 규칙: `{층}f_scene_{출구코드}` — f=전진, l=좌, r=우 (f→l→r 순), dead=막힘, stairs=계단. **fr·r은 파일 없음** — 코드가 fl·l을 좌우 반전해 파생 |
| `src/assets/scene/1f_scene_flr.png` | ChatGPT (GPT 이미지 생성) | 아래 "씬 배경 변형 프롬프트" 베이스 + 삼거리 구조 지시 | 2026-08-04 | 후처리는 1f_scene_f와 동일 (이하 같음) |
| `src/assets/scene/1f_scene_lr.png` | ChatGPT (GPT 이미지 생성) | 상동 + 좌우 통로(정면 벽) 구조 지시 | 2026-08-04 | |
| `src/assets/scene/1f_scene_fl.png` | ChatGPT (GPT 이미지 생성) | 상동 + 좌+직진 구조 지시 | 2026-08-04 | 좌우 반전으로 fr 겸용 |
| `src/assets/scene/1f_scene_l.png` | ChatGPT (GPT 이미지 생성) | 상동 + 좌 통로(정면 벽) 구조 지시 | 2026-08-04 | 좌우 반전으로 r 겸용 |
| `src/assets/scene/1f_scene_dead.png` | ChatGPT (GPT 이미지 생성) | 상동 + 붕괴 막다른 길 구조 지시 | 2026-08-04 | |
| `src/assets/scene/1f_scene_stairs.png` | ChatGPT (GPT 이미지 생성) | 상동 + 하강 계단 구조 지시 | 2026-08-04 | end 노드 전용 |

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

### 몬스터 베이스 프롬프트 — 고블린

```
cute chibi pixel art, 128x128 sprite, dark fantasy abandoned mine setting,
humorous and friendly expression, thick dark outline,
limited palette, flat shading, transparent background,
grayscale monochrome shading, no color,
small round goblin-like mine creature standing upright, front view,
big expressive eyes, slightly dopey grin, tiny arms,
looks more negotiable than menacing,
bright mid-gray base tones with simple 2-3 step shading,
avoid large pure black or pure white areas except the outline,
full body visible, centered, feet near the bottom edge,
no text, no watermark, no background elements
```

### 씬 배경 프롬프트 — 1층 입구 갱도

```
640x360 pixel art, first-person view inside an abandoned mine tunnel,
wooden support beams, minecart rails, dark rock walls, lantern-lit,
vanishing point perspective,
entrance level of the mine: wide corridor, abandoned mining equipment
like pickaxes, broken crates and ore baskets along the walls,
dark moss-green rock tones with warm amber lantern accents,
center floor in the lower third kept clear and readable,
top quarter of the image kept simple with plain rock ceiling,
thick dark outlines, limited palette, flat shading,
dark but slightly humorous mood, no creatures, no text, no watermark
```

### 씬 배경 변형 프롬프트 (1f_scene_flr/lr/fl/l/dead/stairs 공통)

완성된 `1f_scene_f`를 레퍼런스 이미지로 첨부하고, 아래 베이스에 변형별 구조 지시를 끼워 생성:

```
same abandoned mine tunnel as the attached reference image:
keep the exact same art style, palette, lighting, wall texture,
wooden support beam design and lantern design,
only change the tunnel structure as follows —
{변형별 구조 지시}
640x360 pixel art, first-person view, entrance level of the mine,
center floor in the lower third kept clear and readable,
top quarter kept simple with plain rock ceiling,
no creatures, no text, no watermark
```

변형별 구조 지시:

- **flr (삼거리)**: `a T-junction: the tunnel continues straight ahead into darkness, with two dark side passage openings in the left and right walls at mid-distance, symmetrical composition`
- **lr (좌우 통로)**: `the tunnel ends at a rock wall ahead, with two dark passage openings in the left and right walls at mid-distance, symmetrical composition`
- **fl (좌+직진)**: `the tunnel continues straight ahead into darkness, with one dark side passage opening in the left wall at mid-distance, right wall solid rock`
- **l (좌 통로)**: `the tunnel ends at a rock wall ahead, with one dark passage opening in the left wall at mid-distance, right wall solid rock`
- **dead (막힌 갱도)**: `a dead end: the tunnel is blocked ahead by collapsed rocks and broken wooden beams, no passages, a single abandoned lantern on the rubble`
- **stairs (계단 하강)**: `a descending staircase: rough stone steps leading down into darkness at the center vanishing point, wooden support beams and a worn handrail, a hanging lantern casting warm amber light from above`

## 폰트

| 폰트 | 출처 | 라이선스 | 용도 |
|---|---|---|---|
| Geist Variable | @fontsource-variable/geist (shadcn 기본) | SIL OFL 1.1 | UI 본문 |
| Galmuri11 (`src/assets/fonts/Galmuri11.woff2`) | [quiple/galmuri](https://github.com/quiple/galmuri) dist, 2026-08-03 다운로드 | SIL OFL 1.1 — 사본 동봉(`src/assets/fonts/OFL.txt`), 예약 폰트 이름 "Galmuri" (변형·서브셋 시 이름 변경 필요) | 타이틀·화면 제목 |
| Galmuri9 (`src/assets/fonts/Galmuri9.woff2`) | 상동 | 상동 | 버튼·라벨·수치·키 힌트 |
