# 0009 — 엔딩 상태 통합: clear/death 2종 → ending 단일 + type 구분

날짜: 2026-08-04 / 결정: khai / 구현: khai + Claude

## 상황

GM 행위 채널(decisions/0008)에 "엔딩 발동"을 넣으려는데, 기존 엔딩은
`'clear' | 'death'` 2종의 고정 종료 상태였다. GM이 임의 사유로 게임을 끝내는 경우
(예: 시작하자마자 "무서워서 도망가고 싶어"를 승인 → 엔딩) 기존 2종 어느 쪽에도
자연스럽게 들어맞지 않고, 사유(cause)를 실을 자리도 없었다.

## 선택지

1. 제3 엔딩 신설 — 확정 범위(엔딩 2종) 초과, 삽화·화면 분기도 늘어남
2. **종료 상태를 '엔딩' 하나로 통합하고 type 필드로 삽화만 구분** (채택)

## 결정 (khai)

- 게임 종료 상태는 **ending 단일**. 엔딩 정보에 `type: 'clear' | 'gameover'` 필드를 두어
  **삽화(엔딩 화면 연출) 구분에만** 사용한다 — 상태 종류가 아니라 표현 구분
- `cause` 필드에 종료 사유를 남긴다 (boss-defeated / boss-persuaded / player-death /
  GM 자유 문자열) — 에필로그 생성·폴백 선택의 입력
- GM은 effects의 ending 행위로 **type과 cause를 자유롭게 지정해 게임을 끝낼 수 있다**
  ("GM은 무엇이든 가능" — khai). core 판정(보스 해소·HP 0)보다 GM 지정이 우선
- 엔딩 화면의 로드 지점 선택은 type=gameover에서 제공 (기존 사망 엔딩과 동일 UX)

## 근거

- 엔딩 2종이라는 확정 범위(PROJECT.md)를 삽화 기준으로는 유지하면서, GM의 서사적
  자유(도망 엔딩, 자비 엔딩, 즉사 선고 등)는 cause + 에필로그 문구로 무한히 표현 가능
- EpilogueRequest가 이미 ending 종류를 받고 있어 type+cause로 바꾸면 그대로 흘러간다

## 결과

- core: `Ending` 문자열 → `EndingInfo { type, cause }` 객체, `GameState.gmEnding` 필드
  (GM 강제 엔딩 저장소 — checkEnding이 최우선으로 반환)
- gm: `EpilogueRequest.ending`이 EndingInfo를 받는다 (ray 스키마 전환 통지에 포함)
- ui: EndingScreen 분기 기준이 `ending === 'clear'` → `ending.type === 'clear'`로
  기계적 치환 (화면 구조 무변경 — ali 통지)
