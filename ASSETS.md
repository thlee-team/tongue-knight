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
| `src/assets/sfx/*.wav` (19종, 아래 표) | The Essential Retro Video Game Sound Effects Collection [512 sounds] — Juhani Junkala (SubspaceAudio), [OpenGameArt](https://opengameart.org/content/512-sound-effects-8-bit-style) | **CC0** (퍼블릭 도메인) | 2026-08-08 | 512개 팩에서 슬롯별 선별 (ali 청취 선택 2026-08-08, 2라운드 포함). 파일명은 게임 슬롯 기준으로 개명 — 원본 파일명은 아래 표 |

**SFX 선별 대장** (원본 팩 내 경로 → 리포 파일):

| 리포 파일 | 원본 파일명 (팩 내 폴더) | 용도 |
|---|---|---|
| `sfx/dice_roll.wav` | sfx_sounds_interaction12 (General Sounds/Interactions) | 주사위 굴림 |
| `sfx/check_success.wav` | sfx_sounds_powerup2 (General Sounds/Positive Sounds) | 판정 성공 스팅 |
| `sfx/check_fail.wav` | sfx_sounds_error11 (General Sounds/Negative Sounds) | 판정 실패 스팅 |
| `sfx/monster_hit.wav` | sfx_sounds_impact12 (General Sounds/Impacts) | 타격 (내 공격 적중) |
| `sfx/damage.wav` | sfx_damage_hit1 (General Sounds/Simple Damage Sounds) | 피격 |
| `sfx/heal.wav` | sfx_sounds_powerup4 (General Sounds/Positive Sounds) | 회복 |
| `sfx/monster_defeat.wav` | sfx_exp_short_soft9 (Explosions/Short) | 몬스터 처치 |
| `sfx/boss_defeat.wav` | sfx_exp_long1 (Explosions/Long) | 보스 처치 |
| `sfx/typing_blip.wav` | sfx_sounds_Blip4 (General Sounds/Simple Bleeps) | 타이핑 블립 |
| `sfx/advance.wav` | sfx_menu_move3 (General Sounds/Menu Sounds) | ▼ 진행 인풋 |
| `sfx/item_gain.wav` | sfx_coin_cluster5 (General Sounds/Coins) | 아이템 획득 |
| `sfx/move_steps.wav` | sfx_movement_footsteps1b (Movement/Footsteps) | 맵 이동 발소리 (반복 재생) |
| `sfx/floor_stairs.wav` | sfx_movement_stairs1loop (Movement/Climbing Stairs) | 층 전환 (연출 길이만큼 루프) |
| `sfx/alert.wav` | sfx_alarm_loop5 (General Sounds/Alarms/Alarms) | 조우 경고·함정 발견 공용 (연출 길이 루프) |
| `sfx/encounter_popin.wav` | sfx_movement_jump19 (Movement/Jumping and Landing) | 전투·보스 팝인 등장 |
| `sfx/trap_spring.wav` | sfx_exp_shortest_hard6 (Explosions/Shortest) | 함정 발동 |
| `sfx/verdict_approve.wav` | sfx_sounds_powerup6 (General Sounds/Positive Sounds) | GM 승인 스탬프 |
| `sfx/verdict_reject.wav` | sfx_sounds_error8 (General Sounds/Negative Sounds) | GM 거절 스탬프 |
| `sfx/note_gain.wav` | sfx_sounds_interaction5 (General Sounds/Interactions) | 단서 획득 |
| _(파일 없음 — 재사용)_ | 능력치 상승 = `sfx/check_success.wav` 재사용 (ali 선택, 둘 다 sfx_sounds_powerup2) | 능력치 상승 |

## AI 생성 에셋

**라이선스·권리 처리 (이 절의 모든 행 공통)**: ChatGPT(GPT 이미지 생성) 산출물은
[OpenAI 이용약관](https://openai.com/policies/terms-of-use/)에 따라 산출물에 대한
OpenAI의 권리·이익이 사용자(생성자)에게 양도된다 — 본 프로젝트는 이를 **프로젝트
자체 저작물로 취급**하며 리포 라이선스를 따른다. 상표·실존 인물·타 저작물 모사가
없는 오리지널 프롬프트 생성물만 투입한다. 다른 생성 도구를 쓰게 되면 그 도구의
산출물 조건을 이 절에 별도 행으로 추가로 기재한다.

**ElevenLabs(BGM) 산출물 조건** — 이미지와 조건이 달라 따로 적는다. 근거는
[이용약관](https://elevenlabs.io/terms-of-use) 본문이다:

- **소유권**: "you retain all rights in and to your Output" (§4(c)(ii)) — 산출물의
  권리는 생성자에게 남는다. 이미지와 같은 취급(프로젝트 자체 저작물)이 가능하다
- **요금제 제약 (중요)**: "if you access or use our Services free of charge …
  you may only use the Services for **non-commercial purposes**" (§1(c)).
  **무료 요금제 산출물은 상업적 사용이 불가**하다 — 해커톤 제출·공개 리포 배포가
  비상업적 범위인지는 생성 계정의 요금제에 달려 있다. 유료 요금제 생성분이면 이
  제약이 없다. **생성 계정 요금제를 아래 표 비고에 반드시 남긴다** — 현재 투입된
  BGM 5종은 전부 **유료 요금제 생성분**이라 이 제약에 해당하지 않는다 (ali 확인 2026-08-08)
- **저작권 등록 한계**: AI 산출물은 사람의 창작 기여가 충분하지 않으면 저작권 보호
  대상이 아니다 (프롬프트 입력만으로는 부족). 즉 "우리 것"이라 주장할 수는 있어도
  제3자의 동일 사용을 막을 수는 없다 — 게임 내 사용에는 영향 없다
- **금지**: 음원 자체를 스트리밍 플랫폼에 배포하거나 재판매·재라이선스하는 것.
  게임에 삽입해 배포하는 것은 여기 해당하지 않는다

| 파일 경로 | 생성 도구(버전) | 프롬프트 | 생성일 | 비고 |
|---|---|---|---|---|
| `src/assets/title.png` | ChatGPT (GPT 이미지 생성) | 아래 "타이틀 삽화 프롬프트" 전문 | 2026-08-03 | 원본 1672×941 → 1664×936 중앙 크롭(16:9) → 최근접 이웃 640×360 축소 |
| `src/assets/scene/1f_scene_f.png` | ChatGPT (GPT 이미지 생성) | 아래 "씬 배경 프롬프트 — 1층 입구 갱도" 전문 | 2026-08-04 | 원본 1672×941 → 1664×936 중앙 크롭(16:9) → 최근접 이웃 640×360 축소. 씬 파일명 규칙: `{층}f_scene_{출구코드}` — f=전진, l=좌, r=우 (f→l→r 순), dead=막힘, stairs=계단. **fr·r은 파일 없음** — 코드가 fl·l을 좌우 반전해 파생 |
| `src/assets/scene/1f_scene_flr.png` | ChatGPT (GPT 이미지 생성) | 아래 "씬 배경 변형 프롬프트" 베이스 + 삼거리 구조 지시 | 2026-08-04 | 후처리는 1f_scene_f와 동일 (이하 같음) |
| `src/assets/scene/1f_scene_lr.png` | ChatGPT (GPT 이미지 생성) | 상동 + 좌우 통로(정면 벽) 구조 지시 | 2026-08-04 | |
| `src/assets/scene/1f_scene_fl.png` | ChatGPT (GPT 이미지 생성) | 상동 + 좌+직진 구조 지시 | 2026-08-04 | 좌우 반전으로 fr 겸용 |
| `src/assets/scene/1f_scene_l.png` | ChatGPT (GPT 이미지 생성) | 상동 + 좌 통로(정면 벽) 구조 지시 | 2026-08-04 | 좌우 반전으로 r 겸용 |
| `src/assets/scene/1f_scene_dead.png` | ChatGPT (GPT 이미지 생성) | 상동 + 붕괴 막다른 길 구조 지시 | 2026-08-04 | |
| `src/assets/scene/1f_scene_stairs.png` | ChatGPT (GPT 이미지 생성) | 상동 + 하강 계단 구조 지시 | 2026-08-04 | end 노드 전용 |
| `src/assets/scene/2f_scene_flr.png` | ChatGPT (GPT 이미지 생성) | 아래 "씬 배경 프롬프트 — 2층 중앙 갱도" 원래 기본 프롬프트 전문 | 2026-08-05 | 기본(f) 의도로 생성했으나 삼거리 구조가 나와 flr로 선채택 (해당 절 생성 경위 참조). 후처리는 1f_scene_f와 동일 (이하 같음) |
| `src/assets/scene/2f_scene_f.png` | ChatGPT (GPT 이미지 생성) | 아래 "2f_scene_f 전용 프롬프트" (flr 레퍼런스 첨부) | 2026-08-05 | |
| `src/assets/scene/2f_scene_lr.png` | ChatGPT (GPT 이미지 생성) | "씬 배경 변형 프롬프트" 베이스(mid level) + 좌우 통로 구조 지시 | 2026-08-05 | |
| `src/assets/scene/2f_scene_fl.png` | ChatGPT (GPT 이미지 생성) | 상동 + 좌+직진 구조 지시 | 2026-08-05 | 좌우 반전으로 fr 겸용 |
| `src/assets/scene/2f_scene_l.png` | ChatGPT (GPT 이미지 생성) | 상동 + 좌 통로(정면 벽) 구조 지시 | 2026-08-05 | 좌우 반전으로 r 겸용 |
| `src/assets/scene/2f_scene_dead.png` | ChatGPT (GPT 이미지 생성) | 상동 + 붕괴 막다른 길 구조 지시 | 2026-08-05 | |
| `src/assets/scene/2f_scene_stairs.png` | ChatGPT (GPT 이미지 생성) | 상동 + 하강 계단 구조 지시 | 2026-08-05 | end 노드 전용 |
| `src/assets/scene/3f_scene_f.png` | ChatGPT (GPT 이미지 생성) | 아래 "3f_scene_f (심층 통로)" 전문 | 2026-08-05 | |
| `src/assets/scene/3f_scene_boss.png` | ChatGPT (GPT 이미지 생성) | 아래 "3f_scene_boss (보스방 — 거대 공동)" 전문 | 2026-08-05 | 프롬프트에 없던 왕좌·깃발이 생성됐으나 채택 — "광산 주인 자처·인정욕구"(LORE 5절)와 부합한다고 판단 (ali 확인) |
| `src/assets/monster/goblin.png` | ChatGPT (GPT 이미지 생성) | 아래 "몬스터 종별 컬러 프롬프트" 베이스 + goblin 지시 | 2026-08-05 | 원본 1024 → 최근접 이웃 128×128, 투명 배경 유지 (몬스터 6종 공통 — 이하 같음) |
| `src/assets/monster/kobold.png` | ChatGPT (GPT 이미지 생성) | 상동 + kobold 지시 | 2026-08-05 | 보스와 종·배색 연결 (러스트 레드 + 모래색 배) |
| `src/assets/monster/slime.png` | ChatGPT (GPT 이미지 생성) | 상동 + slime 지시 | 2026-08-05 | |
| `src/assets/monster/bat.png` | ChatGPT (GPT 이미지 생성) | 상동 + bat 지시 | 2026-08-05 | |
| `src/assets/monster/mushroom.png` | ChatGPT (GPT 이미지 생성) | 상동 + mushroom 지시 | 2026-08-05 | |
| `src/assets/monster/golem.png` | ChatGPT (GPT 이미지 생성) | 상동 + golem 지시 | 2026-08-05 | |
| `src/assets/monster/boss.png` | ChatGPT (GPT 이미지 생성) | 아래 "보스 일러스트 프롬프트" 전문 (kobold 완성본 레퍼런스 첨부) | 2026-08-05 | 원본 1024 → 최근접 이웃 256×256, 투명 배경 유지 |
| `src/assets/portrait/hero_neutral.png` | ChatGPT (GPT 이미지 생성) | 아래 "주인공 초상화 프롬프트" 기본 전문 | 2026-08-05 | 원본 1254 → 최근접 이웃 96×96 (배경 포함 — 초상화 3종 공통) |
| `src/assets/portrait/hero_pleased.png` | ChatGPT (GPT 이미지 생성) | 상동 변형 베이스(neutral 레퍼런스 첨부) + pleased 지시 | 2026-08-05 | GM 승인 리액션 표정 |
| `src/assets/portrait/hero_flustered.png` | ChatGPT (GPT 이미지 생성) | 상동 + flustered 지시 | 2026-08-05 | GM 거절 리액션 표정 |
| `src/assets/item/potion.png` | ChatGPT (GPT 이미지 생성) | 아래 "아이템 카테고리 아이콘 프롬프트" 베이스 + potion 지시 | 2026-08-05 | 원본 1024 → 최근접 이웃 64×64, 투명 배경 유지 (아이콘 6종 공통 — 이하 같음) |
| `src/assets/item/ore.png` | ChatGPT (GPT 이미지 생성) | 상동 + ore 지시 | 2026-08-05 | |
| `src/assets/item/key.png` | ChatGPT (GPT 이미지 생성) | 상동 + key 지시 | 2026-08-05 | |
| `src/assets/item/lantern.png` | ChatGPT (GPT 이미지 생성) | 상동 + lantern 지시 | 2026-08-05 | |
| `src/assets/item/gold.png` | ChatGPT (GPT 이미지 생성) | 상동 + gold 지시 (개정 — 주머니·바닥선 배제) | 2026-08-05 | 1차 생성물의 전폭 반투명 가로줄(바닥선 잔재)로 재생성 |
| `src/assets/item/misc.png` | ChatGPT (GPT 이미지 생성) | 상동 + misc 지시 | 2026-08-05 | |
| `src/assets/portrait/gm_neutral.png` | ChatGPT (GPT 이미지 생성) | 아래 "AI GM 초상화 프롬프트" 기본 전문 | 2026-08-06 | 원본 1254 → 최근접 이웃 128×128 (배경 포함 — GM 초상 공통). 나레이션 패널 슬롯 노출 |
| `src/assets/portrait/gm_thinking.png` | ChatGPT (GPT 이미지 생성) | 상동 변형 베이스(neutral 레퍼런스 첨부) + thinking 지시 | 2026-08-06 | GM 응답 대기 표정 — 전환 연동은 세트 완성 후 |
| `src/assets/portrait/gm_approve.png` | ChatGPT (GPT 이미지 생성) | 상동 + approve 지시 | 2026-08-06 | GM 승인 리액션 표정 — 상동 |
| `src/assets/portrait/gm_reject.png` | ChatGPT (GPT 이미지 생성) | 상동 + reject 지시 | 2026-08-06 | GM 거절 리액션 표정 — 상동 (표정 4종 세트 완성) |
| `src/assets/portrait/gm_writing.png` | ChatGPT (GPT 이미지 생성) | 아래 "글쓰기 삽화 (gm_writing)" 전문 (neutral 레퍼런스 첨부) | 2026-08-06 | 원본 1254 → 최근접 이웃 256×256. 로딩·에필로그 화면용 (GM 초상 5종 세트 완성) |
| `src/assets/ending_clear.png` | ChatGPT (GPT 이미지 생성) | 아래 "엔딩 삽화 프롬프트" ending_clear 전문 (사유 중립 개정판) | 2026-08-05 | 원본 1672×941 → 1664×936 중앙 크롭 → 최근접 이웃 640×360 (엔딩 2종 공통) |
| `src/assets/ending_gameover.png` | ChatGPT (GPT 이미지 생성) | 상동 ending_gameover 전문 | 2026-08-05 | |
| `src/assets/prop/trap_sign.png` | ChatGPT (GPT 이미지 생성) | 아래 "함정 경고 팻말 프롬프트" 전문 | 2026-08-06 | 원본 1024 → 최근접 이웃 96×96, 투명 배경 유지 (씬 소품 `prop/` 디렉토리 신설). trap-choice 씬 마커 — 경고 연출 후 몬스터 팝인과 같은 스프링 물리로 등장, 상주 앰버 글로우가 발밑 받침 |
| `src/assets/bgm/*.mp3` (5종) | **ElevenLabs (Music)** — 유료 요금제 | 아래 "BGM (5종)" 절의 슬롯별 프롬프트 전문 | 2026-08-08 | 타이틀·탐사·보스 각 2:00(루프) + 엔딩 2종 각 0:30(종결형, 루프 없음), 193kbps 합계 9.7MB. 권리 처리는 이 절 상단 **ElevenLabs 산출물 조건** 참조 — 이미지(ChatGPT)와 조건이 다르다 |

### BGM (5종)

ElevenLabs 생성 MP3 (**유료 요금제 생성분** — 위 라이선스 절의 무료 요금제 제약
비해당). **경로 규칙: `src/assets/bgm/{슬롯}.mp3`** — 효과음(`src/assets/sfx/`)과
형제 디렉토리이고, 파일명은 효과음과 같이 **게임 슬롯 기준**이다 (엔딩 2종은 이미 같은
이름의 삽화 `ending_clear.png`·`ending_gameover.png`가 있어 표기가 맞물린다).
Vite가 mp3를 기본 에셋으로 처리하므로 추가 설정은 없다.

| 파일 경로 | 슬롯 | 길이 | 재생 구간 |
|---|---|---|---|
| `src/assets/bgm/title.mp3` | 타이틀 | 2:00 | 타이틀 화면 (프롤로그 진입 시 교체) |
| `src/assets/bgm/explore.mp3` | 게임 플레이 | 2:00 | 탐사·일반 전투·함정 — 게임 화면 기본 |
| `src/assets/bgm/boss.mp3` | 보스전 | 2:00 | 보스 노드 진입~보스 해소 |
| `src/assets/bgm/ending_clear.mp3` | 클리어 엔딩 | 0:30 | 엔딩 화면 (type=clear) — **루프 없음** |
| `src/assets/bgm/ending_gameover.mp3` | 게임오버 엔딩 | 0:30 | 엔딩 화면 (type=gameover) — **루프 없음** |

합계 9.7MB (193kbps). 엔딩 2종은 프롬프트부터 종결형(`no loop, no fade-out`)이라
한 번만 재생하고, 나머지 3종은 루프한다.

**효과음과 재생 방식이 다르다**: 효과음은 전량을 AudioContext 버퍼로 디코드해 두지만
(짧고 즉시 재생이 생명), BGM은 길어서 같은 방식이면 트랙당 수십 MB로 부풀고 첫 재생이
늦다. BGM은 스트리밍 재생(`<audio>`)에 루프를 걸고, 화면 전환에서 크로스페이드로
교체한다. 음소거 토글은 효과음과 공유한다.

프롬프트 (생성 시 입력 전문):

- `title` — Whimsical spooky-cute title theme for a pixel-art dungeon adventure game. Minor key but playful: sneaky low pizzicato strings and bassoon carrying a mischievous tiptoe rhythm, music-box and glockenspiel melody glinting on top like lantern light in a dark mine. Cautious curiosity with a hint of suspense — monsters are lurking, but they're more silly than scary. Never horror, never cheerful-sunny. Moderate-slow tempo, loopable, instrumental.
- `explore` — Laid-back retro pixel-game dungeon BGM, chiptune blended with soft acoustic textures. Minor key, sneaky and unhurried: a mellow 8-bit bassline walking at a relaxed pace, minimal muted percussion just keeping time, a quiet square-wave lead that mostly rests, dropping in only short lazy phrases, faint glockenspiel echoes. Low-key tension of wandering a monster-occupied mine — cautious, a little mischievous, never energetic or upbeat. Medium-slow tempo, restrained energy, hypnotic groove that fades into the background under text. Never horror, never exciting. Seamless loop, instrumental.
- `boss` — Comedic boss battle theme for a retro pixel-game RPG, driving chiptune with orchestral touches. Minor key, fast and punchy: pounding 8-bit bassline, energetic lo-fi drums, a pompous march-like square-wave fanfare that sounds self-important and slightly ridiculous — the boss is a kobold chief who thinks he's a mighty mine owner, all bluster and no real menace. Big theatrical swagger, tension with a wink, fun to fight to. Never truly dark or epic-serious, never horror. Fast tempo, high energy, seamless loop, instrumental.
- `ending_clear` — Short victory ending theme for a cute retro pixel-game RPG, 30 seconds, chiptune with warm acoustic touches. Major key at last: a bright triumphant 8-bit fanfare opening, blooming into a warm, heartfelt glockenspiel and strings melody — the little knight solved the mine's monster problem and everyone's oddly happy about it. Cheerful, proud, a bit tender, like closing a storybook with a smile. Clear beginning and a proper conclusive ending with a final resolving chord, no loop, no fade-out. Instrumental.
- `ending_gameover` — Short comedic game-over jingle for a cute retro pixel-game RPG, chiptune style. Minor key mock-sad: a slow exaggerated 8-bit funeral march begins with droopy square-wave and a sighing tuba-like bass, then stumbles and shrugs into a silly, lighthearted little resolution — "oh well, try again" rather than tragedy. Playfully melodramatic, never grim or sorrowful. Clear ending on a wry final note, no loop, no fade-out. Instrumental.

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

### 몬스터 종별 컬러 프롬프트 (6종 — 생성 예정)

ART.md "몬스터 종별 스프라이트" 절의 확정 6종. 회색조 파일럿(goblin.png)은 삭제됨 —
틴트 폐기로 종별 컬러 재작업 (고블린 광부는 회색조 베이스 형태를 컬러로 재생성,
**헬멧 랜턴 유지**). 아래 공통 베이스에 종별 지시를 끼워 1종씩 생성한다
(씬 배경 변형 프롬프트와 같은 문법). 파일명 규칙: `src/assets/monster/{종코드}.png`
(goblin / kobold / slime / bat / mushroom / golem), 후처리: 투명 배경 유지,
128×128 최근접 이웃 리사이즈.

공통 베이스:

```
cute chibi pixel art, 128x128 sprite, dark fantasy abandoned mine setting,
humorous and friendly expression, thick dark outline,
limited palette, flat shading, transparent background,
{종별 지시}
big expressive eyes, looks more negotiable than menacing,
saturated character accent colors over a dark-toned base,
simple 2-3 step shading,
avoid large pure black or pure white areas except the outline,
full body visible, centered, feet near the bottom edge,
no text, no watermark, no background elements
```

종별 지시:

- **goblin (고블린 광부)**: `small round goblin mine worker standing upright, front view, mossy green skin, wearing a tiny mining helmet with a glowing amber lantern lamp, worn leather vest, holding a small pickaxe, slightly dopey grin, tiny arms`
- **kobold (코볼트 부하)**: `small kobold minion standing upright, front view, rust-red scales with a pale sandy belly, big pointed ears, tiny snout with a nervous toothy grin, tattered dark cloth scrap tied around the waist, tiny arms` — 보스(코볼트 대장)와 같은 종으로 보이는 배색 유지 (보스 일러스트 제작 시 이 배색을 레퍼런스로 사용)
- **slime (동굴 슬라임)**: `translucent teal cave slime blob, front view, low round jelly silhouette, glowing ore shards (violet and amber) visible swallowed inside the body, glossy highlight on top, simple wide-eyed face` — "feet near the bottom edge"는 몸체 바닥으로 해석
- **bat (동굴 박쥐)**: `small cave bat hovering low with spread wings, front view, dusty purple-gray fur, oversized ears, tiny fangs in a goofy smile, wings raised mid-flap, compact round body` — 실루엣 변화 담당 (소형·날개), 발 대신 몸체 하단 기준
- **mushroom (버섯 몬스터)**: `chubby mushroom creature standing upright, front view, wide muted red-brown cap with pale spots, pale beige stem body, half-closed sleepy eyes with a drowsy yawning expression, faint glowing spores drifting around the cap, tiny arms`
- **golem (바위 정령)**: `bulky rock golem spirit standing upright, front view, body of stacked dark stone chunks with veins of glowing teal ore crystal, large heavy silhouette filling the frame, small glowing eyes on a big round head, stubby stone arms, grumpy but harmless expression` — 대형 실루엣 담당

### 주인공 초상화 프롬프트 (3종 — 생성 예정)

ART.md 필요 에셋 6번 (초상 96×96, GM 판정 리액션용 표정 변형). 코드는 3종 표정을
이미 기다린다 (`viewModel.ts` portrait: neutral/pleased/flustered — 승인=pleased,
거절=flustered, StatusPanel 플레이스홀더). **기본(neutral)을 먼저 생성**하고, 표정
변형 2종은 기본을 레퍼런스 이미지로 첨부해 표정 지시만 바꿔 생성한다 (씬 배경 변형과
같은 방식 — 동일 인물 유지). 파일명 규칙: `src/assets/portrait/hero_{표정코드}.png`
(neutral / pleased / flustered), 후처리: 96×96 최근접 이웃 리사이즈 (배경 포함 정방형
버스트 — 스프라이트가 아니므로 투명 배경 아님, ART.md 형식 규칙).

기본(neutral) 프롬프트 — 타이틀 삽화의 기사(자신만만한 능글 미소)와 같은 인물:

```
cute chibi pixel art, 96x96 character portrait, bust shot,
the hero of a comedy dungeon crawler: a smooth-talking wandering knight
who fights with words instead of swords,
front view, head and shoulders centered and filling most of the frame,
confident smug grin, relaxed eyebrows, bright expressive eyes,
short tousled hair, simple worn traveler's armor with a scarf,
thick dark outline, limited palette, flat shading,
saturated character accent colors over a dark-toned base,
simple dark mine rock background kept plain and out of focus,
simple 2-3 step shading,
avoid large pure black or pure white areas except the outline,
no text, no watermark
```

표정 변형 프롬프트 (완성된 neutral을 레퍼런스 이미지로 첨부):

```
same character as the attached reference image:
keep the exact same art style, palette, hair, armor, scarf and background,
only change the facial expression as follows —
{표정별 지시}
cute chibi pixel art, 96x96 character portrait, bust shot, front view,
thick dark outline, limited palette, flat shading,
no text, no watermark
```

표정별 지시:

- **pleased (만족 — GM 승인 리액션)**: `a bright pleased expression: wide satisfied grin, eyebrows raised, sparkling eyes — the face of someone whose words just worked perfectly`
- **flustered (당황 — GM 거절 리액션)**: `a flustered panicked expression: wavering open mouth, wide unsettled eyes, a single sweat drop on the temple, eyebrows tilted up — the face of someone whose words just fell flat`

### AI GM 초상화 프롬프트 (4종 — 생성 예정)

ART.md 필요 에셋 9번 (2026-08-06 ali 결정 — 나레이션 패널 좌측 화자, 유머 톤 강화).
나레이션 패널의 GM 초상 슬롯(ScenePanel `gm-portrait-slot`)이 플레이스홀더로 기다린다.
표정 4종: **neutral**(평소 나레이션) / **thinking**(GM 응답 생성 대기 표시용 — 연동은
수령 후 별도 작업) / **approve**(승인 리액션) / **reject**(거절 리액션) + **글쓰기 삽화
1장**(gm_writing — 로딩·에필로그 화면용, 절 하단). 주인공 초상화와
같은 방식 — **기본(neutral)을 먼저 생성**하고, 표정 변형 3종은 기본을 레퍼런스 이미지로
첨부해 표정 지시만 바꿔 생성한다 (동일 인물 유지).

파일명 규칙: `src/assets/portrait/gm_{표정코드}.png` (neutral / thinking / approve /
reject), 후처리: **128×128** 최근접 이웃 리사이즈 (배경 포함 정방형 버스트 — 투명 배경
아님). 96이 아닌 128인 이유: 표시 슬롯이 패널 높이 연동(FHD 기준 약 137px)이라 96 원본은
확대 시 픽셀이 뭉개진다.

기본(neutral) 프롬프트 — 던전을 읽어주고 주인공의 말빨을 심판하는 화자. 컨셉:
**마법사 차림의 AI 로봇** (판타지 세계에 AI GM이라는 유머 — 2026-08-06 ali 결정).
표정은 발광 눈 + 입 디스플레이로 표현해 변형 생성 시 읽기 쉽게 한다:

```
cute chibi pixel art, 128x128 character portrait, bust shot,
the game master of a comedy dungeon crawler: a friendly little AI robot
storyteller dressed like a fantasy wizard,
front view, head and shoulders centered and filling most of the frame,
round polished bronze-and-iron robot head with big expressive glowing amber eyes,
a tiny antenna poking through a pointed dark wizard hat with warm amber trim,
dark hooded wizard robe draped over boxy metal shoulders,
calm all-knowing expression, a gentle smile on a simple glowing mouth display,
simple dark mine rock background kept plain and out of focus,
thick dark outline, limited palette, flat shading,
saturated character accent colors over a dark-toned base,
simple 2-3 step shading,
avoid large pure black or pure white areas except the outline,
no text, no watermark
```

표정 변형 프롬프트 (완성된 neutral을 레퍼런스 이미지로 첨부):

```
same character as the attached reference image:
keep the exact same art style, palette, wizard hat, robe,
robot head design and background,
only change the facial expression as follows —
{표정별 지시}
cute chibi pixel art, 128x128 character portrait, bust shot, front view,
thick dark outline, limited palette, flat shading,
no text, no watermark
```

표정별 지시:

- **thinking (생각중 — GM 응답 대기)**: `a pondering expression: glowing eyes
  narrowed and looking up to one side, mouth display showing a small wavy line,
  one metal hand stroking the chin — the face of a game master weighing whether
  to allow a clever plea`
- **approve (승인 리액션)**: `a delighted approving expression: glowing eyes curved
  into happy arcs, mouth display showing a wide entertained grin, antenna perked
  straight up — the face of a game master genuinely amused by a clever plea`
- **reject (거절 리액션)**: `an unimpressed rejecting expression: flat half-lidded
  glowing eyes, mouth display showing a deadpan flat line, antenna drooping to
  one side — the face of a game master who has just heard a terrible excuse`

**글쓰기 삽화 (gm_writing)** — 로딩 화면·에필로그 등 "GM이 글을 쓰는 중" 화면용.
표정 변형이 아니라 구도가 다른 별도 삽화(허리 위, 책상)라 프롬프트를 분리한다.
완성된 neutral을 레퍼런스 이미지로 첨부해 동일 인물 유지. 파일명:
`src/assets/portrait/gm_writing.png`, 후처리: **256×256** 최근접 이웃 리사이즈
(배경 포함 정방형 — 화면 중앙 삽화라 표정 초상보다 큰 원본):

```
same character as the attached reference image:
keep the exact same art style, palette, wizard hat, robe and robot head design,
cute chibi pixel art, 256x256 illustration, waist-up shot at a slight 3/4 view,
the little robot game master hunched over a small wooden writing desk,
writing on a parchment scroll with a big feather quill
held in a clumsy metal claw,
free hand stroking the chin in deep thought,
glowing eyes narrowed at the page,
a few crumpled paper balls and an ink pot on the desk,
a small lantern casting warm amber light over the desk,
simple dark mine rock background kept plain and out of focus,
thick dark outline, limited palette, flat shading,
saturated character accent colors over a dark-toned base,
simple 2-3 step shading,
avoid large pure black or pure white areas except the outline,
only abstract scribble lines on the parchment, no readable text, no watermark
```

### 보스 일러스트 프롬프트 — 코볼트 대장 (생성 예정)

ART.md 필요 에셋 4번. **256×256 투명 스프라이트** (일반 몬스터 128의 2배 — 씬 배경
위에 직접 올려 압도감, 2026-08-05 ali 결정). **코볼트 부하(kobold) 스프라이트를
레퍼런스 이미지로 첨부**해 같은 종·배색으로 생성한다 (시각 연결 — ART.md).
LORE 5절: 광산 주인 자처, 겉은 당당·속은 인정욕구. 파일명: `src/assets/monster/boss.png`,
후처리: 투명 배경 유지, 256×256 최근접 이웃 리사이즈.

```
cute chibi pixel art, 256x256 sprite, dark fantasy abandoned mine setting,
the boss of a comedy dungeon crawler: a kobold chief who claims to be
the rightful owner of the mine,
large kobold standing upright, front view,
rust-red scales with a pale sandy belly, big pointed ears
(same species and colors as the small kobold in the attached reference image),
proud puffed chest but slightly anxious insecure eyes,
wearing a tattered dark-red cape and a dented oversized foreman helmet,
holding a worn ledger book under one arm and a pickaxe like a scepter,
thick dark outline, limited palette, flat shading, transparent background,
big expressive eyes, looks more pompous than terrifying,
saturated character accent colors over a dark-toned base,
simple 2-3 step shading,
avoid large pure black or pure white areas except the outline,
full body visible, centered, feet near the bottom edge,
no text, no watermark, no background elements
```

### 엔딩 삽화 프롬프트 (2종 — 생성 예정)

ART.md 필요 에셋 2번 (640×360). type만 삽화를 가른다 — cause(처치/설득/GM 자유 사유)
불문으로 쓰이므로 **사유 중립** 구도 (decisions/0011). 파일명:
`src/assets/ending_{clear|gameover}.png`, 후처리: 타이틀과 동일 (1672×941 →
1664×936 중앙 크롭 → NN 640×360).

`ending_clear` (클리어 — 광산을 나서는 아침. 몬스터 배웅 없음 — 설득 클리어에만
어울리는 구도가 되므로 처치·설득 모두에 맞게 인물 외 크리처 배제, ali 2026-08-05):

```
640x360 pixel art, ending illustration for a comedy dungeon crawler,
the tiny chibi knight walking out of an abandoned mine entrance
into warm morning light, seen from behind, hand on hip,
the dark tunnel mouth lying quiet behind,
weathered wooden support beams framing the scene,
minecart rails leading out toward rolling hills in soft dawn haze,
warm amber and soft dawn tones over dark moss-green rocks,
thick dark outlines, limited palette, flat shading,
relieved lighthearted mood, no creatures, no text, no letters, no watermark
```

`ending_gameover` (사망 — 유머 유지, 고어 금지):

```
640x360 pixel art, ending illustration for a comedy dungeon crawler,
game over scene: the tiny chibi knight slumped sitting against
a dark mine tunnel wall, dizzy swirl eyes and tongue sticking out,
helmet tilted over the face, a single lantern casting a dim amber pool of light,
goofy monster silhouettes peeking from the darkness with awkward concern,
cold blue-gray rock tones with sparse warm lantern accents,
thick dark outlines, limited palette, flat shading,
gloomy but humorous mood, not gory, no blood, no text, no watermark
```

### 아이템 카테고리 아이콘 프롬프트 (6종 — 생성 예정)

아이템 이름은 GM이 자유 지급하는 오픈엔드라 아이템별 이미지는 불가 — **이름 키워드 →
카테고리 매칭**(UI 순수 함수, 수령 후 와이어링) 방식의 카테고리 아이콘 6종
(2026-08-05 ali 결정, ART.md 필요 에셋 8번 신설). 파일명:
`src/assets/item/{카테고리}.png`, 후처리: 투명 배경 유지, 64×64 최근접 이웃 리사이즈.

> 구성 개정 (2026-08-05 ali): **weapon 제외** — 장비 시스템이 없어 무기는 기계 효과
> 없는 서사 소품, 무기류 이름은 misc로 흡수. 대신 **gold(재화)** 추가 — 시작 골드
> 지급·교섭에서 골드 사용 기획 제안과 연동 (core 규칙 협의: STATE ali-0805a).
> **tool → lantern 개명** — 카테고리명은 그려진 사물 기준 (다른 카테고리와 일관).
> 최종 6종: potion / ore / key / lantern / gold / misc.

공통 베이스:

```
cute chibi pixel art, 64x64 game item icon, dark fantasy abandoned mine theme,
{카테고리 지시}
single object centered, filling most of the frame, slight 3/4 view,
thick dark outline, limited palette, flat shading, transparent background,
saturated accent colors over a dark-toned base, simple 2-3 step shading,
avoid large pure black or pure white areas except the outline,
no text, no watermark, no background elements
```

카테고리 지시:

- **potion (회복 물약)**: `a small round glass potion bottle with a cork stopper, glowing warm red-pink healing liquid, a tiny sparkle highlight on the glass`
- **ore (광석·보석·귀중품)**: `a rough chunk of dark rock studded with glowing teal and violet ore crystals`
- **key (열쇠·통행증)**: `an old brass key with a round bow and simple teeth, slightly rusty`
- **lantern (등불 — 횃불·랜턴 등 빛 도구)**: `a small hand lantern with a warm amber flame inside a worn metal frame` — 카테고리명은 그려진 사물 기준 (tool은 추상 분류라 개명, 2026-08-05 ali). 밧줄·곡괭이 등 그 외 도구류는 misc로
- **gold (골드 — 재화)**: `a short neat stack of shiny gold coins with two loose coins lying beside it, warm yellow glint, coins only, no pouch, no bag, no sack, no container` — 재화 표시 겸용 (교섭 재료 기획 제안 — ali-0805a). 주머니 배제 지시는 misc(주머니 아이콘)와의 시각 구분 목적 — 1차 생성에서 주머니가 함께 나와 개정 (2026-08-05)
- **misc (잡동사니 — 기본값)**: `a small tied burlap pouch with a rope knot and patched fabric` — 무기류·일반 도구류 이름도 여기로 흡수

### 함정 경고 팻말 프롬프트

함정 발견(trap-choice) 국면의 씬 마커 — 행동 패널 외에 함정임을 보여주는 시각 단서가
없다는 지적(ali 2026-08-06)의 후속. GM이 함정을 매번 다르게 서술하므로 구체적 함정
기물 대신 **몬스터들이 세워둔 삐뚤빼뚤한 경고 팻말**(범용 마커)로 서술 충돌을 피한다 —
'함정 점검: 담당자 없음' 낙서 같은 근무규정 세계관의 유머 톤과 정합. 몬스터 팝인과
같은 스프링 물리로 등장하되 크기는 한 단계 작게(96), 상주 앰버 글로우(구현 완료)가
발밑 받침이 된다. 파일명: `src/assets/prop/trap_sign.png` (씬 소품 디렉토리 신설),
후처리: 투명 배경 유지, 96×96 최근접 이웃 리사이즈.

```
cute chibi pixel art, 96x96 sprite, dark fantasy abandoned mine setting,
a crooked handmade wooden warning sign planted in the ground,
roughly nailed weathered planks on a tilted wooden stake,
a big clumsy amber exclamation mark painted on the plank with dripping paint,
as if a goofy monster scribbled it in a hurry,
a frayed rope loosely tied around the stake, a few pebbles at the base,
humorous but slightly ominous mood,
thick dark outline, limited palette, flat shading, transparent background,
saturated amber accent over a dark wood-toned base, simple 2-3 step shading,
avoid large pure black or pure white areas except the outline,
full object visible, centered, base near the bottom edge,
no words, no letters, no watermark, no background elements
```

> 문구 금지 지시(no words, no letters)와 페인트 느낌표는 공존한다 — 느낌표는 기호라
> 글자 왜곡 리스크가 없고, 씬 경고 배너·발견 '!' 어휘와 통일된다. 팻말 안에 글씨가
> 생성되면 반려하고 재생성한다 (AI 글씨는 뭉개진다).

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

### 씬 배경 프롬프트 — 2층 중앙 갱도 (생성 예정 — flr 선채택, 이후 f부터)

LORE.md 3절: 미로 같은 분기·광차 선로·붕괴된 구간. 1층과 무드 차별: 더 어둡고 차가운
청회색 암반 + 드문 랜턴.

**생성 경위**: 아래 원래 기본 프롬프트의 `maze-like branching tunnels` 무드 묘사를
생성 모델이 화면 구조로 그려 좌·중·우 삼거리 이미지가 나왔다 → 그 결과물을
`2f_scene_flr`로 **선채택** (flr 구조 지시와 사실상 일치). 이후 `2f_scene_f`는
flr 이미지를 레퍼런스로 첨부하고 아래 f 전용 프롬프트(구조 지시 명시)로 재생성한다.
나머지 5종(lr/fl/l/dead/stairs)은 **1층과 같은 변형 방식** — flr(또는 완성된 f)를
레퍼런스로 첨부해 위 "씬 배경 변형 프롬프트"의 구조 지시를 그대로 재사용한다
(`entrance level` 문구만 `mid level`로 교체). 후처리·파일명 규칙 동일
(`2f_scene_{출구코드}`)

원래 기본 프롬프트 (→ 결과물 `2f_scene_flr`로 채택):

```
640x360 pixel art, first-person view inside an abandoned mine tunnel,
wooden support beams, minecart rails, dark rock walls, lantern-lit,
vanishing point perspective,
mid level of the mine: maze-like branching tunnels, dense crossing minecart
rails on the floor, partially collapsed sections with rubble and tilted
support beams along the walls,
cold blue-gray rock tones with sparse warm amber lantern accents,
noticeably darker than an entrance level,
center floor in the lower third kept clear and readable,
top quarter of the image kept simple with plain rock ceiling,
thick dark outlines, limited palette, flat shading,
dark but slightly humorous mood, no creatures, no text, no watermark
```

`2f_scene_f` 전용 프롬프트 (flr 이미지를 레퍼런스로 첨부, 구조 지시 명시):

```
same abandoned mine tunnel as the attached reference image:
keep the exact same art style, palette, lighting, wall texture,
wooden support beam design and lantern design,
only change the tunnel structure as follows —
the tunnel continues straight ahead into darkness,
both side walls solid rock, no side passages, no junctions,
a single minecart rail track running straight to the vanishing point,
640x360 pixel art, first-person view, mid level of the mine,
center floor in the lower third kept clear and readable,
top quarter kept simple with plain rock ceiling,
no creatures, no text, no watermark
```

### 씬 배경 프롬프트 — 3층 심층 갱도 (생성 예정 — 필요 세트는 2종뿐)

3층은 시작→보스 2칸 구조 (RULES.md 8절): 시작 노드 = `3f_scene_f`(심층 통로),
보스방 = `3f_scene_boss`(거대 공동 — SceneBackgroundKind 'boss' 전용, 출구 코드 아님).
LORE.md 3절: 희귀 광석·거대한 공동·몬스터 거점, 보스 직전 긴장감

`3f_scene_f` (심층 통로):

```
640x360 pixel art, first-person view inside a deep mine tunnel,
wooden support beams, dark rock walls, vanishing point perspective,
deepest level of the mine: walls studded with clusters of glowing rare ore
crystals (teal and violet glow), faint cold crystal light mixed with a single
warm lantern, larger and rougher cavern-like passage,
tense quiet mood before a boss lair,
center floor in the lower third kept clear and readable,
top quarter of the image kept simple with plain rock ceiling,
thick dark outlines, limited palette, flat shading,
dark but slightly humorous mood, no creatures, no text, no watermark
```

`3f_scene_boss` (보스방 — 거대 공동):

```
640x360 pixel art, first-person view of a huge underground cavern,
the boss lair at the deepest level of an abandoned mine,
wide open chamber with a high ceiling fading into darkness,
walls studded with glowing rare ore crystals (teal and violet),
piles of hoarded mining loot and shiny trinkets at the edges,
a cleared central floor like a makeshift throne room,
faint crystal glow mixed with warm lantern light,
center floor in the lower third kept clear and readable
(the boss sprite overlays there),
thick dark outlines, limited palette, flat shading,
imposing but slightly humorous mood, no creatures, no text, no watermark
```

## 폰트

| 폰트 | 출처 | 라이선스 | 용도 |
|---|---|---|---|
| Geist Variable | @fontsource-variable/geist (shadcn 기본) | SIL OFL 1.1 | UI 본문 |
| Galmuri11 (`src/assets/fonts/Galmuri11.woff2`) | [quiple/galmuri](https://github.com/quiple/galmuri) dist, 2026-08-03 다운로드 | SIL OFL 1.1 — 사본 동봉(`src/assets/fonts/OFL.txt`), 예약 폰트 이름 "Galmuri" (변형·서브셋 시 이름 변경 필요) | 타이틀·화면 제목 |
| Galmuri9 (`src/assets/fonts/Galmuri9.woff2`) | 상동 | 상동 | 버튼·라벨·수치·키 힌트 |
