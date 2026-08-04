# prompts/

게임 콘텐츠 프롬프트. **사람이 편집하고 버전 관리하는 텍스트**가 여기 있다.

## 무엇이 어디에 있는가

| 종류 | 위치 | 이유 |
|---|---|---|
| 엔진 구조 프롬프트 (출력 계약·판정 절차·룰셋 렌더·난이도 밴드) | `packages/prompt-engine/src/presets/d20/prompt.ts` | 룰셋에서 **파생**되므로 파일이 아니라 함수다. 룰셋을 바꾸면 프롬프트가 따라 바뀐다 |
| 스킬 지침 (전투/함정/교섭/보스설득/생성 축) | `packages/prompt-engine/src/presets/d20/skills.ts` | 지연 로드 메타데이터(match 조건·순서)와 본문이 한 몸이다 |
| 세계관·시나리오 | **여기** | 게임마다 다르고 사람이 고쳐 쓴다 |

엔진 패키지는 브라우저와 Lambda 양쪽에서 도는 순수 TS라 파일을 읽을 수 없다.
그래서 구조 프롬프트는 상수이고, 여기 있는 것은 **앱이 읽어서 엔진에 주입**한다.

## 파일

- `world.md` — 이 게임의 고정 세계관 (LORE.md에서 가져온 것, 단일 출처는 LORE.md)
- `scenario-sample.md` — 커스텀 시나리오 입력 예시. 사용자가 넣는 자유 텍스트의 형태

## 주입 방법

```ts
import world from '../prompts/world.md?raw'

const engine = createPromptEngine({
  stable: [...d20StableSections(TK), { id: 'world', title: '세계관', body: world }],
})
```

시나리오는 `buildWorld({ scenario })`로 넘긴다 — 해석 결과가 안정 구간에 들어가
이후 모든 호출이 같은 세계를 공유한다.

## 주의

- 안정 구간에 들어가므로 **타임스탬프·랜덤 값을 넣지 않는다.** 캐시가 매번 깨진다
- 세계관 서술의 단일 출처는 `docs/LORE.md`다. 여기 파일은 그것을 프롬프트 형태로 옮긴 사본이며,
  내용을 바꿀 일이 생기면 LORE.md를 먼저 고친다
