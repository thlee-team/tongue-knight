# UI-STORE-GUIDE — 게임 화면 ↔ 스토어 연결 가이드

대상: `src/components/` 게임 화면 작업. 스토어는 `src/store/gameStore.ts`(`useGameStore`),
셀렉터는 `src/store/selectors.ts`.

**원칙: 화면은 스토어를 읽고(셀렉터), 액션만 호출한다.**
"지금 어떤 국면인가 / 무엇이 가능한가" 같은 게임 규칙 판단을 UI에서 구현하지 않는다 —
전부 셀렉터가 제공한다 (AGENTS.md 아키텍처 경계: 컴포넌트에 게임 로직 금지).

## 1. 화면 국면 — selectPhase 하나로 전환한다

```tsx
const phase = useGameStore(selectPhase)
```

| phase | 화면 | 주요 표시 | 가능한 액션 |
|---|---|---|---|
| `title` | 타이틀 | 시작·이어하기 버튼 | `newGame(seed)`, `resumeGame(seed)` (활성 조건 `hasSavedRun`) |
| `loading` | 로딩 | GM 시작 생성 대기 | — |
| `explore` | 탐사 | 맵·인접 노드 | `move(id)`, `goNextFloor()`, `pickup()`, `collectClue()`, `persuade(text)`, `rollDice()` |
| `description` | 묘사 | 서술 로그·리액션 | `advanceDescription()` (+ explore 액션) |
| `combat` | 전투 (보스 포함) | 몬스터·HP | `attack()`, `defend()`, `waitTurn()`, `flee()`, `useInventoryItem(slot)`, `persuade(text)`, `rollDice()` |
| `trap-choice` | 함정 (진입 = 발견) | 해제 시도 여부 선택지 2개 | `resolveTrapHere(true/false)`, `persuade(text)`, `rollDice()` |
| `ending` | 엔딩 | 에필로그(`epilogue`) | 사망 시 `loadFrom(point)` 3종 |

> `persuasion` 국면과 `leaveEncounter()`는 **삭제**됐다 (khai 결정 2026-08-05 —
> 교섭 인카운터 폐지, RULES.md 6절). 몬스터 조우는 전부 전투로 개시되고,
> 교섭은 전투 중 설득(자유행동)으로 한다.

- 국면 판별을 직접 하지 말 것: `combat !== null`·`node.content.type` 조합 해석은 스토어/셀렉터 몫.
- 세부 데이터 셀렉터: `selectCurrentNode`, `selectAdjacentNodeIds`, `selectPlayer`,
  `selectCanPersuade`, `selectCanMove`.

## 2. 연결 예시

```tsx
import { useGameStore } from '@/store/gameStore'
import { selectAdjacentNodeIds, selectCanPersuade, selectPhase } from '@/store/selectors'

function GameScreen() {
  const phase = useGameStore(selectPhase)
  const hp = useGameStore((s) => s.game?.player.hp ?? 0) // 프리미티브 구독 OK
  const adjacent = useGameStore(selectAdjacentNodeIds) // 안정 참조 — 그대로 구독 OK
  const move = useGameStore((s) => s.move)
  // phase로 화면 분기...
}
```

## 3. 액션 규약

- **비동기 액션은 `newGame`·`persuade`·`rollDice` 셋.** 진행 중엔 `busy`가 true — 입력을 잠근다.
  늦게 온 GM 응답은 스토어가 turnSeq로 알아서 폐기하므로 UI는 신경 쓰지 않는다.
- **전투 진행은 두 액션으로 나뉜다 (decisions/0017)**: `attack()` = **플레이어 공격 전용**
  (3 AP — 턴 전체), `monsterAct()` = **몬스터 턴 전체** (행동은 성격 수치 추첨 —
  공격/방어/우물쭈물, LLM 미경유). **몬스터 턴은 UI가 `monsterAct()`를 호출해야
  진행된다** — 연출 페이스를 UI가 소유하기 위한 설계다. `combat.turn === 'monster'`일 때
  연출 후 이어서 호출하면 된다 (컨테이너 타이머 배선 완료).
- **전투 고정행동과 AP (RULES.md 4절, khai 결정 2026-08-06)**: 턴 시작 시 `combat.ap = 3`,
  비용은 공격 3 / 방어 2 / 아이템 1 / 도망 2 / 자유행동 3 / 대기 0 (`AP_COST` —
  `src/core/combat.ts`). `defend()`(방어 +5, `combat.defendActive`)는 **턴을 넘기지
  않는다** — 잔여 1 AP로 아이템 사용 여지가 남는다. AP가 0이 되면 스토어가 자동으로
  턴을 넘기고, `waitTurn()`(대기)은 즉시 턴 종료. 잔여 AP 미달 행동은 뷰모델이 이미
  목록에서 뺀다 (`deriveEncounterActions` — 죽은 버튼 없음). 전투 중 아이템 사용(1 AP)이
  턴을 넘기는 건 AP가 0이 됐을 때뿐이다.
- **설득은 2단계다 (RULES.md 3절 주사위 대기 — ali 기획)**: `persuade(text)`는 GM verdict
  까지만 진행한다. approve면 `freeAction.phase === 'awaiting-dice'`로 멈추며, **주사위는
  `rollDice()`로 유저가 확정**해야 굴러간다 (판정 라인·결과 서술·정산이 이때 방출).
  **`rollDice`는 이제 사실상 즉시 완료된다** (decisions/0013 — 성공/실패 결과가 승인
  응답에 사전 확정되어 굴림 후 GM 재호출이 없다. LLM 모드에서도 `busy`가 순간만 true —
  굴림 연출 페이스는 GM 대기가 아니라 UI가 정하면 된다. 예외: 정산이 규칙을 벗어난
  드문 경우만 재판단 호출로 수 초 걸릴 수 있다).
  굴림 버튼 활성 조건은 `selectCanRollDice`. **사용횟수는 승인 시점에 이미 차감**되어
  있고, 대기 중에도 남은 횟수가 있으면 `persuade`로 새 제안 제출 가능(기존 대기 굴림
  파기). 장면을 진행·전환하는 행동(이동·공격·방어·대기·`advanceDescription`·
  함정 해제)은 대기 굴림을 파기하고, 무비용 부가 행동(`pickup`·`collectClue`·
  `useInventoryItem`)은 유지한다 (RULES 3절 파기 기준 — 단 전투 중 `useInventoryItem`은
  1 AP 행동이라 예외로 파기한다, RULES 4절 개정).
  **전투 중 설득은 3 AP다 (RULES 4절, decisions/0017 개정 1)**: 잔여 AP < 3이면
  `persuade`가 무시되므로 입력창 비활성 조건에 반영할 것(아래 AP 가이드). **3 AP 차감은
  `rollDice`(굴림 확정) 시점**이다 — approve·굴림 파기는 AP 무비용이라 승인 후 굴리지
  않으면 턴이 그대로 유지된다. 굴림 해소 후 전투가 지속 중이면 스토어가 턴을 넘긴다
  ("설득에 혼신을 쏟았다" 로그). 판정 카드 굴림 버튼의 AP 비용 배지는
  `scene.dicePrompt.apCost`(전투 중에만 3)로 동봉된다 — 그 외 UI 추가 작업 없음.
- **자유행동 입력창은 상시 노출 + 비활성화 제어** (STATE-ali 결정): 활성 조건은
  `selectCanPersuade` 하나만 본다 (사용 3회·재시도 소진·busy·국면을 모두 반영 —
  주사위 대기 중 재제안 가능도 포함).
  **탐사 중에도 열린다 (RULES 3절 가능 시점, 2026-08-04)**: 인카운터·묘사만이 아니라
  빈 칸·시작·층 사다리·해소된 노드에서도 자유 입력이 가능하다 ("그냥 땅을 파본다").
  사용횟수는 컨텍스트(노드 체류·묘사·후속 인카운터 각각)당 3회 영속 — 재방문 리필 없음.
  흐름은 동일한 2단계(persuade → rollDice)이고, 몬스터 없는 장면이라는 것 외에 UI가
  따로 분기할 것은 없다.
- `move`는 인접 노드만 성공한다. 실패 사유는 `log`에 쌓인다 — 버튼 자체를
  `selectCanMove`+`selectAdjacentNodeIds`로 제한하면 실패 UX가 없다.
- **함정은 2단계다 (RULES.md 5절)**: 진입하면 **판정 없이 항상 발견**하고 곧바로
  `trap-choice` 국면이 된다 (지각 판정 폐지 2026-08-06 — 자동 해소로 끝나는 경로가 없다).
  진입 로그는 굴림 토큰 없이 `trap-found` cue만 싣는다 — 돌입 연출의 유일한 계기다.
  `resolveTrapHere(attemptDisarm)`를 "해제를 시도한다 / 조심히 지나간다" 두 버튼에
  true/false로 연결한다. **해제 실패는 회피 굴림 없이 즉시 피해다** (khai 결정
  2026-08-05 — RULES.md 5절, 로그에 회피 굴림 라인이 없다).
  자유행동(persuade)으로 우회 시도도 가능 — 성공하면 함정이 해소된다.
- 인카운터 이탈은 `flee()` 하나다 — 교섭 인카운터·`leaveEncounter()`·`selectCanLeave`는
  삭제됐다 (위 국면 표 참조). 보스 설득은 전투 세션 안의 `persuade`.
- `loadFrom('encounter-entry' | 'floor-start' | 'game-start')`: 사망 엔딩 화면의
  로드 선택 3종. 로드 직후 해당 노드 인카운터는 자동 재발동된다 (별도 처리 불필요).
- **localStorage 세이브 영속화는 자동이다** (`src/store/persistence.ts`) — 상태가 확정될
  때마다 스토어가 기록하고(진행 세션·모험 로그 포함), 클리어 엔딩에서 지운다. 복원된
  로그는 전부 백로그(fxCutoffId 이전)라 FX가 재생되지 않고, id 단조 증가 규약도 유지된다. UI가 쓸 것은 둘뿐: 타이틀 이어하기
  버튼의 활성 조건 `hasSavedRun`, 클릭 시 `resumeGame(seed)` (시드는 UI 경계에서 생성 —
  `newGame`과 동일). 진행 중이던 세션(전투·함정 선택·승인 굴림 대기)은 그대로 복원되고,
  세션 없이 되감긴 경우(사망 상태로 저장된 판)만 인카운터가 자동 재발동된다(`loadFrom`과
  동일 규약, FX는 fxCutoffId 경계로 보존). 이어하기 판은 프롤로그를 다시 틀지 않는 게
  자연스럽다.
  LLM GM의 대화 맥락도 세이브에 함께 실려 복원되고, 인게임 되감기(loadFrom)도 슬롯별
  스냅샷으로 같은 시점의 대화로 되돌아간다 (decisions/0013 후속 — UI 추가 작업 없음).
- 진행 텍스트는 전부 `log: LogEntry[]`에 순서대로 쌓인다 (append-only) — 대화·서술 로그는
  이것만 렌더하면 된다. GM 서술 원문을 UI에서 조립하지 않는다. 렌더 방법은 아래 4절.

### 전투 AP·몬스터 행동 표시 가이드 — AP 도입분 (ali 작업 대상, khai는 배선 안 함)

전투에 AP와 몬스터 성격 행동이 들어왔다 (RULES.md 4절, decisions/0017).
규칙·배선은 완료됐고 아래 **표시 개선은 UI 몫**으로 남긴다:

- **잔여 AP 표시**: 플레이어 턴 동안 `combat.ap`(0~3)를 씬 어딘가에 노출 권장 —
  없으면 "방어했는데 왜 아직 내 턴이지?"가 설명되지 않는다. 상수는 `TURN_AP`·`AP_COST`
  (`src/core/combat.ts`). 점 3개 게이지든 숫자든 표현은 ali 재량.
- **행동 버튼별 비용 표기(선택)**: 라벨이나 배지에 비용(공격 3·방어 2·아이템 1·도망 2)
  병기 여부는 ali 재량. 잔여 AP 미달 버튼은 뷰모델이 이미 목록에서 빼므로(죽은 버튼
  없음) 비활성 스타일 작업은 불필요 — 항상 노출하고 싶으면 `canAfford(combat, action)`로
  직접 판정할 것.
- **자유행동 입력창**: 전투 중 잔여 AP < 3이거나 몬스터 턴이면 `selectCanPersuade`가
  false를 돌려준다 (배선 완료) — 기존처럼 이 셀렉터 하나만 보면 된다. 비활성 사유
  안내 문구("행동력이 부족하다" 등)를 붙일지는 ali 재량.
- **몬스터 방어 태세**: `combat.monsterDefendActive`가 태세 노출 근거 (플레이어
  `defendActive`와 대칭 — 실드 아이콘 등 표현은 ali 재량).
- **몬스터 우물쭈물 연출**: 스토어 로그는 기본 문구 하나("우물쭈물하며 딴청을 피운다")만
  찍는다. "뒤를 돌아본다" 같은 변주·모션 연출 매핑은 ali 영역 — 행동 종류는
  `monsterAct` 후의 로그·`combat.monsterIdleStreak`로 식별 가능.
- **성격 수치는 비공개**: traits는 dev 채널 로그로만 노출된다 (전투 개시 시 1줄).
  플레이어 UI에 수치를 보여주지 말 것 — 살펴보기 성격 묘사로 유추하는 것이 정보 게임
  (RULES.md 3절).

### 아이템 표시 가이드 — 재화·중첩 도입분 (ali 작업 대상, khai는 배선 안 함)

아이템 모델이 일반화되었다 (RULES.md 7절, 2026-08-05):
`{ id, name, type: 'gold'|'potion'|'normal', stackable, description?, effect?, count? }`.
core·계약은 완료됐고 아래 **표시 개선은 UI 몫**으로 남긴다:

- **수량 배지**: `count`(없으면 1)가 2 이상인 슬롯에 수량 표기 (예: `×10`).
  헬퍼 `itemCount(item)` (`src/core/inventory.ts`). 시작 시 골드 10이 슬롯 0에 있다.
  폭 주의: 골드 상한이 999라 배지가 최대 `×999`(3자리)까지 커진다.
- **스택 상한 표기(선택)**: 정의별 상한은 `stackLimit(item)` (`src/core/itemCatalog.ts` —
  포션 10·골드 999·미정의 10). `×N/상한` 병기나 상한 도달 시 강조 여부는 ali 재량.
- **설명 툴팁**: `itemDescription(item)` (`src/core/itemCatalog.ts`) — description의
  `{n}` 템플릿을 effect로 치환해 돌려준다. InventoryPanel title에 이미 기계 배선만 해둠.
- **카테고리 아이콘**: `itemCategoryOf`가 구조화 `type` 우선으로 바뀜 (potion·gold는
  이름 무관 확정, 키워드 매칭은 normal의 보조). gold 아이콘은 준비돼 있음.
- **로그 수량 표기**: `L.item()`이 스택이면 "골드 ×10" 형태로 찍는다 — 렌더 쪽 추가 작업 없음.
- **줍기 잔류 안내는 로그가 처리**: 만석이거나 스택이 상한이면 보물이 노드에 남는데
  (Codex 리뷰 PR #41 — 상한 잔류·부분 회수), `pickup()`이 "가방에 자리가 없어
  남겨두었다: …" 로그를 찍는다 — UI 추가 작업 없음. 남은 보물은 재방문 시 다시 주울 수 있다.

## 4. 로그 렌더링 — LogEntry 계약 (`src/core/log.ts`)

로그 한 줄 = `LogEntry`. 줄 수준 톤(`kind`)과 인라인 강조(`tokens`)가 분리되어 있다.

```ts
interface LogEntry {
  id: number                    // 세션 내 전역 단조 증가 (새 게임에도 리셋 안 됨) — React key·FX 포인터
  channel: 'player' | 'dev'     // dev는 개발 모드 전용 (아래 게이트)
  kind: LogEntryKind            // 줄 톤: narration | event | check-success | check-fail | input
  tokens: LogToken[]            // 순서대로 이어 붙이면 한 줄
  cue?: LogCue                  // 연출 계기 10종 (아래 FX 소비 규약) — 이 줄이 무슨 사건인가
}
type LogToken = string | {
  text: string; tag: LogTag; ref?: string
  check?: DiceTokenData              // dice 토큰 — 굴림 상세
  amount?: number                    // damage/heal 토큰 — 피해·회복량
  target?: 'player' | 'monster'      // damage 토큰 — 피해를 받은 쪽
  stat?: keyof Stats                 // heal 토큰 — 능력치 영구 상승 (HP 회복이 아니다)
}
type LogTag = 'monster' | 'item' | 'damage' | 'heal' | 'dice' | 'node' | 'clue'
```

### 렌더 절차

1. **채널 필터**: `IS_DEV`(`src/lib/dev.ts`)가 아니면 `channel === 'player'`만 렌더.
   dev 항목을 보여줄 땐 시각적으로 구분한다 (모노스페이스·회색 등 — 스타일은 ali 재량).
2. **줄 톤**: 기존 `log-{kind}` 클래스 체계 그대로 — `narration`·`event`·`check-success`·
   `check-fail`은 현행 CSS 유지, `input`(플레이어 자유행동 입력 에코, `> ` 접두 포함)만 신규.
3. **토큰 렌더**: 문자열 토큰은 텍스트 그대로, 태그 토큰은 span으로:

```tsx
<li key={entry.id} className={`log-${entry.kind}`}>
  {entry.tokens.map((t, i) =>
    typeof t === 'string' ? t : (
      <span key={i} className={`tok-${t.tag}`} data-ref={t.ref}>{t.text}</span>
    ),
  )}
</li>
```

- 토큰 배열은 append-only 데이터라 index key로 충분하다 (항목 내에서 재배열 없음).
- 태그별 색·볼드는 `tok-{tag}` CSS로. 태그는 늘어날 수 있으니 **모르는 태그는 기본
  스타일로 폴백**되도록 작성한다 (태그별 클래스가 없어도 깨지지 않게).
- `ref`는 엔티티 id (몬스터·아이템·단서). **hover popup 확장용** — `data-ref`로 붙여두면
  나중에 `game.monsters[ref]` 조회로 살펴보기 팝업(RULES.md 3절)을 달 수 있다.
  지금 단계에서 렌더에 필수는 아니다.
4. **평문이 필요하면** `plainText(entry)` (토큰 join) — 접근성 라벨·복사 등.

### FX 소비 규약 — 로그 스트림이 연출의 단일 사실 소스다 (ali-0804c 합의)

별도 FxEvent 채널은 없다. 스토어는 사실(로그)만 방출하고, **어떤 연출로 표현할지의
매핑은 UI(GameScreen) 소유**다. 표시 계층 사양의 정본은 **docs/DISPLAY-SPEC.md**이며,
소비 구현은 발화 재생기(`src/components/game/narration/`)와 매핑 테이블
(`src/components/game/fx/logFx.ts`)이다 — 이 절은 그 둘이 읽는 **스토어 쪽 계약**만 정의한다.

- **구조화 데이터의 의미** (어떤 연출로 쓸지는 전적으로 UI 소유 — 여기는 해석 정의만):
  - `dice.check` = 굴림 상세 (kind/roll/modifier/total/dc/success). 모든 kind에서
    `success === (total >= dc)` 관례가 성립한다. 판정 종류는 `kind`로 구분:
    `kind='attack'`(전투 공격)은 굴림 주체가 공격자(플레이어/몬스터 — 같은 줄의 문맥으로
    구분), `dc` = 명중 최소치(피격자 방어력 + 1 — 공격치 == 방어력은 회피), `success` =
    명중. 그 외 kind는 굴림 주체가 항상 플레이어. check 없는 dice 토큰(주도권 굴림)은
    기준값 없는 비교 굴림이다
  - `damage.amount` = 피해량, `damage.target` = **피해를 받은 쪽** ('player' | 'monster')
  - `heal.amount` = **실제 회복량** — 현재 HP 표시 토큰에는 amount가 없다 (절대 HP와
    혼동 방지)
  - `heal.stat` = 능력치 영구 상승 (RULES.md 7절 stat 아이템). 같은 heal 태그를 쓰지만
    **HP가 아니다** — 회복 연출·HP 미터 반영에 섞으면 안 된다 (stat 동봉 여부가 분기 근거)
  - GM stateChanges로 인한 HP 변동(설득의 대가·보상)도 damage/heal 토큰 라인으로
    방출된다 — 클램프 반영된 실제 변화량
  - `text`는 렌더 폴백 — 구조화 데이터를 안 써도 줄은 항상 읽힌다
- **cue** = 토큰으로 못 나르는 사실 — "이 줄이 무슨 사건인가". 10종이며 **한 줄에 하나뿐**이다
  (`src/core/log.ts` `LogCue`, 신설 4종은 DISPLAY-SPEC 5절 확정 2026-08-08):

  | cue | 이 줄이 무엇인가 | 비고 |
  |---|---|---|
  | `{ verdict }` | GM 판정 서술 + approve/reject | 재판단으로 최종 거절이면 마지막 안내 줄에 reject가 따로 붙는다 (첫 줄 cue는 최초 판정) |
  | `{ boss-intro }` | 보스 등장 서술 | 도착 서술을 겸한다 (씬 렌더 경계) |
  | `{ trap-found }` | 함정 발견 | 지각 판정 폐지로 굴림 토큰이 없어 **돌입의 유일한 계기** (RULES.md 5절). 도착 서술을 겸한다 |
  | `{ item-gain }` | 이 줄의 item 토큰이 인벤토리에 실제로 들어왔다 | GM stateChanges 지급 경로도 이 cue로 방출된다 |
  | `{ note-gain }` | 이 줄의 clue 토큰이 노트에 실제로 기록됐다 | |
  | `{ teleport }` | GM teleport의 위치 변경 서술 | 같은 노드 재진입 포함 |
  | `{ arrival }` | 도착 장소 묘사 | **씬 렌더 경계** — 여러 줄이면 마지막 줄에만. 빈 노드 앰비언트도 스토어가 방출한다 |
  | `{ floor, floor: 1\|2\|3 }` | 층 이동 + 도착 층 | |
  | `{ encounter-start, monsterId }` | 전투 개시 + 상대 | **전투 전용** — 함정은 `trap-found`, 보스는 `boss-intro`가 맡는다 |
  | `{ defeat, monsterId, hpLoss }` | 처치 + 이번 처치로 **실제 감소한** HP | `hpLoss`는 미터 역보정 상한 (오버킬 막타의 원시 피해로 되감으면 체력바가 피격 전 너머로 차오른다) |

  - **페이로드는 사실만, 최소 필드로**: 표시 문구(층 이름·몬스터 이름)는 UI가 상태에서
    조회한다 — `FLOOR_NAMES[floor]`, `game.monsters[id].persona.name`. cue는 표기를 나르지 않는다.
  - **상태 조회로 대신할 수 없는 값만 싣는다**: 발화는 지연 재생되므로 재생 시점의
    "지금 상태"(`game.currentFloor`·`combat.monsterId`)는 그 줄의 사실과 어긋난다.
    `defeat.hpLoss`는 UI가 알 수조차 없다 (스토어 HP는 이미 0).
  - **`cue === undefined`를 판정 근거로 삼지 말 것**: "cue가 없으면 수치 라인" 같은
    조건은 신설 cue가 붙는 순간 오분류한다. 부착·경계 판정은 **cue 목록을 명시적으로
    열거**한다 (DISPLAY-SPEC 5절 — `isAttachmentLine`·`ARRIVAL_CUES`가 그 형태다).
  - 설득 판정은 별도 판정 라인(dice 토큰 포함)으로 방출된다 — cue 불요.
  - 판정·피해·회복 연출은 토큰(check·amount·target·stat)에서 매핑한다 — cue 불요.
- **소비 포인터**: `id`는 세션 내 전역 단조 증가라(새 게임·로드에도 리셋되지 않음)
  마지막 소비 id 이후의 diff만 발화 재생기에 공급하면 된다. **포인터 초기값·리셋 기준은
  스토어의 `fxCutoffId`** — `id ≤ fxCutoffId`인 로그는 백로그로 간주하고 재생하지
  않는다. 스토어가 새 게임·로드 시점에 갱신하며, 경계를 재발동 로그 방출 전에 긋기
  때문에 로드가 재발동시킨 인카운터 로그(보스 등장·함정 판정)의 FX는 보존된다.
  ("현재 마지막 id로 리셋"하면 로드 재발동 연출이 삼켜진다 — 반드시 fxCutoffId 기준)
- **사건 계기는 전부 로그에서 온다 — 상태 diff 추론은 폐지됐다** (DISPLAY-SPEC 4절,
  2026-08-08). 이동·층 전환·인카운터 돌입·처치를 게임 상태 diff로 유도하던 경로는
  신설 cue 4종으로 대체됐다: 상태 diff는 방출 순서를 모르기 때문에 같은 커밋에 쌓인
  사건들의 재생 순서가 로그 순서와 어긋난다. **방출 순서 = 발화 순서 = 표시 순서**이고,
  스토어는 사실과 순서만 책임진다.
  - 상태(`selectPhase`·HP·인벤토리)는 **지금 무엇을 보여줄지**(스냅샷 표시)의 근거로만
    쓴다 — 사건의 **계기**로 쓰지 않는다.
  - 로그 텍스트 패턴 매칭은 여전히 금지 (문구는 바뀐다). 해석은 cue·토큰 구조화
    데이터로만 한다.
  - 예외는 이동 암전뿐이다: UI가 이동 인풋 시점에 켠다 (`move` cue는 폐기 — 액션→방출→
    렌더보다 인풋이 한 박자 빠르고 정확하다). 해제는 `arrival` 계열 cue가 담당한다.

### 태그 의도 (스타일 방향 참고)

| tag | 내용 | 예 |
|---|---|---|
| `monster` | 몬스터 이름 (ref=몬스터 id) | 전투 개시! **골골이** |
| `item` | 아이템 이름 (ref=아이템 id) | 획득: **회복 물약** |
| `damage` | 피해량 | — **피해 7** |
| `heal` | HP·회복 수치 | 사용 — **HP 24** |
| `dice` | 판정·굴림 수치 | (**주사위 12, 말빨 보너스 +2, DC 10**) |
| `node` | 층·위치 | **2층**으로 내려간다 |
| `clue` | 단서 문구 (ref=단서 id) | 단서 획득 — **…** |

## 5. 렌더 함정 (AGENTS.md 리뷰 규칙 P1·P2)

- **셀렉터가 매 호출 새 객체/배열을 반환하면 무한 리렌더** (P1). 제공 셀렉터는 전부
  프리미티브 또는 안정 참조를 반환한다. 여러 값을 묶어 새 객체로 만들고 싶으면
  `useShallow`를 쓰거나 개별 구독으로 쪼갠다.
- 파생 값은 렌더 중 계산한다 — `useEffect`+`setState` 동기화 금지 (P2).

## 6. 하지 말 것

- core 함수를 직접 호출해 상태를 바꾸는 것 (`moveToNode`, `performAttack` 등) —
  상태 변경은 반드시 스토어 액션 경유. 읽기 전용 유틸(`currentFloorMap` 등)은 사용 가능
- `useGameStore.setState`로 `game`을 직접 교체하는 것
- 오토맵 표시 판단에 내부 콘텐츠를 직접 읽는 것 — 발견 후 표시 규칙은
  `game.discoveredNodeIds` 기준 (RULES.md 8절, STATE-ali 마커 결정)
