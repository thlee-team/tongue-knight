# 게임씬 표시 방식 — 현재 구현 흐름 분석 (재설계 전 스냅샷)

재설계 입력용 현황 분석 (2026-08-07, `display-redesign` 브랜치 = 최신 main 기준).
사양 제안 없음 — 지금 코드가 실제로 동작하는 방식만 기술. **확정 사양은
docs/DISPLAY-SPEC.md** — 재설계 구현이 끝나면 이 문서는 사실과 어긋나므로 폐기한다.

## 1. 전체 데이터 흐름

표시의 단일 사실 소스는 **스토어 로그 스트림**이고, 여기서 세 갈래(연출 큐 → 공개
포인터 → 두 텍스트 영역)로 갈라진다. 씬 묘사는 로그와 **별개 경로**(게임 상태 파생)로
같은 나레이션 패널에 흘러들며 — 이 합류 지점이 꼬임의 중심이다.

```mermaid
flowchart TB
  subgraph store["스토어 (Zustand)"]
    LOG["log: LogEntry[]<br/>(kind·tokens·신호(cue), append-only)"]
    GS["게임 상태<br/>(노드·층·combat·HP)"]
    CUT["fxCutoffId<br/>(새 게임·로드 경계)"]
  end

  subgraph livefx["useLiveFx (layout effect — 큐잉만)"]
    LDIFF["로그 diff 소비<br/>logFx: 신호(cue)·check·token → FxEvent"]
    SDIFF["상태 diff 소비<br/>층/노드 전환·팝인·처치 판별"]
  end

  subgraph queue["fxQueue (순차 재생)"]
    ITEMS["FxItem[] = 연출 이벤트 + 공개 마커(revealUpTo)"]
    GATE{"나레이션 게이트<br/>(경고·팝인·보스·획득만)"}
    REVEAL["revealedLogId 전진<br/>(라인의 연출 종료 = 그 라인 공개)"]
  end

  subgraph areas["표시 영역"]
    SCENE["① 씬 스테이지<br/>배경·몬스터·팻말·행동 버튼<br/>+ SceneFxLayer(칩·배너·주사위)<br/>+ moveVeil 암전"]
    NARR["② 나레이션 패널<br/>TypewriterText (타이핑)"]
    LOGP["③ 모험 기록 (LogPanel)"]
    CARD["④ 판정 대기 카드<br/>(GmPendingCard)"]
  end

  LOG --> LDIFF
  GS --> SDIFF
  LDIFF --> ITEMS
  SDIFF --> ITEMS
  ITEMS --> GATE
  GATE -->|"재생"| SCENE
  GATE -->|"마커 소화"| REVEAL

  REVEAL -->|"revealUpTo 필터"| LOGP
  REVEAL -->|"R1: 공개 라인 묶음"| NARR
  GS -->|"deriveViewModel<br/>scene.description<br/>(인트로/묘사 스텝/앰비언트)"| NARR
  NARR -->|"onNarrationDone<br/>(타이핑 완료 텍스트)"| GATE
  LOG -->|"verdict 신호(cue)"| CARD
```

핵심 순환: **연출이 끝나야 로그가 공개**되고(스포일러 방지), **공개된 서술의 타이핑이
끝나야 다음 게이트 연출이 재생**된다(빌드업). 이 상호 대기가 게이트·베일·타이핑
세 곳에서 각각 판정된다.

## 2. 대표 시퀀스 — 이동 → 인카운터 도착

```mermaid
sequenceDiagram
  participant U as 유저
  participant C as 컨테이너
  participant S as 스토어
  participant Q as fxQueue
  participant N as 나레이션 패널
  participant SC as 씬 스테이지

  U->>C: 이동 클릭 (또는 WASD)
  C->>C: markNarrationBurst (묶음 경계 = 마지막 로그 id)<br/>sceneResetArmed·instantArmed(재방문) 무장
  C->>S: move(nodeId)
  S->>S: 상태 전이 + 도착 로그 방출<br/>(인트로·전투 개시·주도권 …)
  Note over C,Q: 같은 커밋의 layout effect에서 큐잉
  C->>Q: [move-transition, 경고, 팝인, …로그 마커·연출]
  Q->>SC: move-transition 재생 → moveVeil 암전 ON
  Q->>Q: 선두 마커 소화 (revealedLogId 전진)
  Q->>Q: 게이트 검사: 기대 텍스트(공개 라인∥씬 빌드업)<br/>≠ narrationDone → 보류
  C->>N: R1/R3로 표시 목표 확정 → 타이핑 시작 (암전 유지)
  N-->>C: onNarrationDone (전문 타이핑 완료)
  C->>C: narrationPending 해제 → moveVeil OFF (씬 렌더)
  C->>Q: 게이트 식별자 갱신 → 600ms 여운 후 resume
  Q->>SC: 경고 배너 → 몬스터 팝인 → 주도권 굴림 FX …
  Q->>Q: 각 연출 종료마다 해당 라인 공개
  Q->>N: 공개 라인이 묶음에 append → 이어 타이핑 (R1)
  Note over N: 인트로 + 전투 개시! + 주도권 라인이<br/>한 묶음으로 패널에 누적 — ali 사양 불일치 지점
  Q->>C: 큐 소진 (fxIdle) → 몬스터 턴 자동 진행 450ms
```

## 3. 나레이션 패널 텍스트 결정 (매 렌더 파생 — R1~R3)

```mermaid
flowchart TB
  START(["매 렌더"]) --> B["묶음 = burstStartId 이후의 패널 대상 라인<br/>(input 에코·승인 서술 제외)"]
  B --> C1{"공개된 라인 있음?"}
  C1 -->|"예"| R1["R1: 공개 라인 join 표시<br/>(추가 공개 = prefix 연장 → 이어 타이핑)"]
  C1 -->|"아니오"| C2{"묶음이 공개 대기 중?"}
  C2 -->|"예 (게이트 선두 아님)"| R2["R2: 직전 표시 유지<br/>(씬 묘사 후퇴 금지)"]
  C2 -->|"아니오 / 큐 선두가 게이트 대상"| C3{"씬 리셋 무장?<br/>또는 같은 렌더에 묘사 변경?"}
  C3 -->|"예"| R3["R3: 씬 묘사 표시<br/>(이동 도착·빌드업)"]
  C3 -->|"아니오"| KEEP["직전 표시 유지"]
```

씬 묘사(`scene.description`)의 소스 우선순위 (deriveViewModel):
활성 인카운터 인트로 → 소환 인트로 → 국면별 고정 문구 → 묘사 스텝(진행분) →
시작/사다리 문구 → **층 앰비언트 폴백** (core/ambient — khai 신설 반영 전 기준은
FLOOR_AMBIENT 고정 문구).

## 4. 컨테이너가 쥔 표시 상태 인벤토리 (재설계 시 대체 대상)

| 상태/ref | 역할 | 조작 시점 |
|---|---|---|
| `burstStartId` | 묶음 경계 (마지막 행동 이후 라인만 패널 대상) | 모든 행동 디스패치 직전 + 몬스터 턴 effect |
| `shownNarration` | 패널 현재 표시 텍스트 | R1~R3 파생 결과 적용 |
| `prevSceneText` | 씬 묘사 변경 감지 (같은 렌더 소비) | 매 렌더 |
| `sceneResetArmed` | 이동은 같은 문구여도 도착 표시 | 이동·층 이동 핸들러 |
| `instantArmed`/`narrationInstant` | 재방문 도착 타이핑 생략 | 이동 핸들러(방문 여부) |
| `narrationDone` | 타이핑 완료 텍스트 (게이트 열쇠) | TypewriterText onDone |
| `veilLatch`+`moveVeil` | 암전 유지 (전환 중 ∨ 타이핑 미완) | move-transition + narrationPending |
| `logRef`·`burstIdRef`·`panelTargetRef`·`sceneBuildupRef` | 게이트가 커밋 밖(타이머)에서 읽는 최신값 | layout effect 매 커밋 |
| `awaitingVerdict` | 판정 대기 카드 (persuade 왕복) | onFreeAction |
| fxQueue: `current`·`pending`·`seq`·`revealedLogId` | 연출 순차 재생 + 공개 포인터 | 타이머·게이트 resume(600ms 여운) |

이 외 표시 관련: HP 미터 역보정(pendingHpAdjust), 처치 잔류 표시(lingeringMonsterId),
몬스터 턴 자동 진행(fxIdle + 450ms), 엔딩 전환 게이팅(endingFxDone).

## 5. 구조 진단 — 왜 꼬였는가 (재설계에서 풀어야 할 매듭)

1. **한 패널에 두 좌표계가 합류**: 나레이션 패널 텍스트가 "로그 공개 묶음"(id 좌표)과
   "씬 묘사"(상태 파생, 텍스트 비교 좌표)라는 서로 다른 두 소스에서 오고, 우선순위·
   전환을 R1~R3 + 무장 플래그로 중재한다. 인트로처럼 **같은 내용이 양쪽에 다 있는**
   텍스트는 "동일 문자열이라 자연 합류"라는 우연에 기대고 있다.
2. **상호 대기 3자 협상**: 연출(큐) ↔ 공개(revealedLogId) ↔ 타이핑(narrationDone)이
   서로를 기다리며, 게이트·베일·몬스터 턴 진행이 각자 다른 조합의 조건을 본다.
   레이스가 나기 쉬운 지점이 구조적으로 많다 (실제로 게이트 기대 텍스트를 ref 4개로
   커밋 밖에 노출해야 했다).
3. **행동별 예외가 핸들러에 산재**: 이동(무장 2종+경계), 층 이동(경계를 로그 방출
   뒤에 찍어 묶음에서 제외), 몬스터 턴(자기 경계), 굴림/파기(경계만) — 어떤 텍스트가
   패널에 오르는지가 핸들러별 경계 찍기 순서에 의존한다.
4. **패널 대상 라인 선별이 코드에 박힘**: "전 kind 전수 − 입력 에코 − 승인 서술"이
   `isPanelLine` 하드코딩이며, 시스템 라인(전투 개시!·주도권 등)의 노출 여부 같은
   사양 차원이 코드 수정 없이는 조정 불가 — 몬스터 인카운터 사양 불일치가 여기서 남.

재설계 시작점은 STATE-ali 기록대로: **ali의 표시 사양 명세(텍스트 종류 × 영역 ×
순서·타이밍) → 그 사양을 데이터(매핑 테이블)로 두고 구동기는 새로 작성**.
