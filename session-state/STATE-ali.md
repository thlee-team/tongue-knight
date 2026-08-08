# STATE-ali

마지막 갱신: 2026-08-08 (**SFX 도입 + UI 폴리싱 마이너 소진** — 브랜치 ui-polish.
표시 계층 재설계분은 PR #61로 main 병합 완료)

## 지금 하는 일
**SFX 도입 (2026-08-08, 브랜치 ui-polish).** 효과음은 CC0 외부 팩, BGM은 AI 생성으로
분업 (ali 결정). 효과음 정본은 Juhani Junkala 512팩(CC0, OpenGameArt) — 슬롯별 청취
선별 2라운드로 19종 확정, 출처·원본 파일명은 ASSETS.md 외부 에셋 절.
- **재생 계층** `src/components/game/sfx/sfxPlayer.ts` — Web Audio 단일 컨텍스트 +
  버퍼 캐시 (신규 의존성 없음). 첫 유저 제스처에서 컨텍스트 해제·전량 선로드
  (App 마운트가 리스너 설치). 음소거는 MenuBar 토글 + localStorage 보존
- **소리 계기는 표시 계층 신호를 그대로 쓴다** — ① `playFxSfx` FX 이벤트 매핑
  (데모 재생도 같은 경로라 FxDemoBar에서 소리 검증 가능) ② 굴림 스팅은 연출
  컴포넌트 내부 ③ 타이핑 블립·▼ 진행은 인풋 지점. 별도 상태 없음
- **굴림 스팅 시점 규약** — 성공/실패 소리는 **스탬프가 찍히는 순간**에만 낸다.
  굴림 시작에 내면 애니메이션보다 결과가 새고, 결과 서술 낭독에 걸면 스탬프와
  어긋난다 (둘 다 실제로 겪은 실패 — 게이트 테스트 rollSting.test.tsx가 양쪽을 막는다)
- **소리의 기준은 플레이어 관점의 득실** (ali 리포트) — 몬스터 공격 굴림은 성공이
  곧 내가 맞은 것이라 톤이 뒤집힌다. 스탬프 글자는 굴림의 성패 그대로 두고 소리만 반전
- 이동 발소리는 FX 이벤트가 아니라 **이동 인풋 시점**에 낸다 — 일반 이동은 arrival
  cue뿐이라 매핑 경로에 계기가 없다 (move-transition은 teleport·데모 전용)
- 무음으로 남은 FX 이벤트는 boss-intro 하나 (배너 전용 — 등장음은 뒤따르는 팝인이 낸다)

**UI 폴리싱 마이너 2건 완료 (같은 브랜치).** ① 이어하기 로그 연속 중복 — 이어하기
줄이 방출 즉시 저장에 실려 꼬리에 쌓이던 것을 복원 시 꼬리 판정으로 생략 ②
모달 포커스 트랩 `src/lib/useFocusTrap` 신설 (Tab 순환·초기 포커스·닫을 때 복원,
document 캡처 단계) — 노트·살펴보기·접근 코드·dev 지시 모달 적용 + aria-modal.
그 밖에 전역 텍스트 선택 차단(모험 기록 패널·입력 필드만 예외), GM 글쓰기 삽화
타이틀 프리로드(LLM 모드 로딩 화면 팝인 지연 해소).

## 이전 작업 (표시 계층 재설계 — main 병합 완료)
**cue 실플레이 검증 중 P0 교착 발견·수정 (2026-08-08, 브랜치 display-cue-verify).**
재방문 노드 도착에서 재생기가 `typing`에 영구 정지 — 씬 암전 유지·▼ 미표시·모든 입력
무효(새로고침 외 복구 불가)였다. 원인은 **완료 통지가 edge인데 수신 측이 조건부로
버린 것**: TypewriterText의 통지 effect는 deps가 그대로면 재발화하지 않는데,
재생기는 `phase !== 'typing'`이면 통지를 폐기했다 (실측 유실 24회). 수정 2단:
- **A. 즉시 표시(instant) 발화는 typing 단계를 만들지 않는다** — 타이핑이 없는데
  typing에 머무르면 통지가 유일한 탈출구가 된다 (`phaseAfterPrelude`)
- **B. 통지를 레벨로** — `onDone(text, runSeq)`로 발화 식별자를 싣고, 훅은 보관만 한 뒤
  렌더 중 조정 ③a에서 (seq 일치 + 표시 텍스트 일치)일 때 적용한다. 시점이 어긋난
  통지도 유실되지 않는다. `__uttState.done`으로 진단 가능
- 회귀 테스트 2건 추가(instant 경로·통지 선도착), 실환경 왕복 22회 무교착 확인

**보스 처치 대역 스프라이트 수정 (2026-08-08, ali 3층 완주 리포트).** 보스가 죽을 때
붕괴 연출의 대역이 고블린으로 바뀌었다. 대역(SceneFxLayer)은 `MonsterSprite`에
monsterId만 넘겼고 그 안에서 id 해시로 종을 배정하는데, **보스 예외가 구현되지
않았다** (monsterVisual 주석엔 "보스는 이 배정을 타지 않는다"고 이미 적혀 있었다 —
실물 ScenePanel만 자체 분기로 BOSS_SPRITE를 그리고 있었다). 수정:
- **보스 분기를 `MonsterSprite` 한 곳으로** — 실물·대역이 같은 함수를 탄다.
  ScenePanel의 인라인 분기는 제거 (호출부 분기는 한쪽 누락이 곧 외형 불일치다)
- `monster-defeat` FX 이벤트에 `isBoss` 동봉 (logFx ctx에 조회 추가 — monsterName과
  같은 층위). 컨테이너가 `game.boss.monsterId` 비교로 공급
- FX 데모에 **보스 처치** 항목 추가 — 이 자리가 없어서 데모 검증에서 놓쳤다
- 게이트 테스트 1건 추가. 실환경 확인: 붕괴 전 구간 boss.png 256 유지

**cue 계약 검증 완료 (같은 세션)**: arrival·floor·trap-found·encounter-start·defeat·
item-gain·note-gain 전부 정상 (floor는 ali 3층 완주에서 확인). `defeat.hpLoss`는
오버킬(막타 10 / 실감소 6)에서 실제 감소분만 실렸다. 기록 공개·발화 중 행동 잠금·
굴림 prelude도 사양대로.

**`arrival`의 정의를 사양에 맞췄다 (ali 확정 2026-08-08 — DISPLAY-SPEC 5절).**
후속 인카운터 인트로에도 arrival이 붙는 것을 확인 요청했는데, 코드가 하는 일은
**씬 렌더 경계 표시**였다 (소비처는 ARRIVAL_CUES → 베일 해제 하나뿐, 연출 없음).
인카운터 돌입 서술이 그 노드의 도착 서술을 겸하므로 이동이 아닌 진입도 같은 경로를
탄다. 전투 해소 뒤 씬 묘사 복귀는 이 신호와 무관하다(스냅샷 파생). 코드 변경 없이
사양 문구를 실제에 맞추는 쪽으로 정리했다.

**재설계 후처리 문서 정리 완료 (2026-08-08, 브랜치 display-cue-verify).**
- DISPLAY-FLOW-ANALYSIS.md 폐기 — 문서 자신이 명시한 규약(재설계 구현 후 사실과 어긋남).
  경위는 git 이력에 남는다. DISPLAY-SPEC 8절의 참조 한 줄도 함께 정리
- UI-STORE-GUIDE 4절 갱신 — LogCue를 표로 10종 전수(신설 4종 포함), 페이로드 원칙
  (표기는 UI 조회·조회로 못 얻는 값만 탑재), `cue === undefined` 금지 조항,
  heal 토큰 stat 필드. **"나머지 계기는 상태 diff로 유도" 조항 폐기** — 이 문장이
  임시 어댑터의 근거였다. 상태는 스냅샷 표시 근거일 뿐 사건의 계기가 아니다
- 남은 검증 2건(cue 실플레이·3층 완주)은 같은 브랜치에서 이어간다

**신설 cue 정식화 완료 (2026-08-08, 브랜치 display-cue-followup).** 사양은 ali 단독
결정으로 확정 — khai 협의 항목에서 내렸다. 정본은 DISPLAY-SPEC 5절:
- **신설 4종**: arrival / floor{floor} / encounter-start{monsterId} /
  defeat{monsterId, hpLoss}. item-gain은 GM stateChanges 지급 경로에 방출 지점 추가
- **move 폐기** — 이동 암전은 UI 인풋 시점이 액션→방출→렌더보다 빠르고 정확하다.
  해제는 arrival이 담당하므로 계약은 완결된다
- **encounter-end 폐기** — 비처치 해소에 무대 정리 연출을 두지 않는다
- 페이로드 원칙: 표시 문구(층 이름·몬스터 이름)는 UI 조회, 상태 조회로 대신할 수 없는
  값만 싣는다 (defeat.hpLoss는 UI가 알 수조차 없다 — 스토어 HP는 이미 0)
- 빈 노드 앰비언트도 스토어가 방출 → 모험 기록에 남는다. UI 합성 발화 경로 폐지,
  도착 서술 계산은 store/arrivalText 단일 소스 (씬 묘사와 로그 발화가 같은 문장)
- **함께 고친 것**: isAttachmentLine의 "cue 없음 = 수치 라인" 판정 — 신설 cue가 붙는
  순간 뒤집히는 자리였다. isFloorLine·isInitiativeLine(토큰 개수 추론)은 삭제
- 선행 정리: fx 죽은 코드 제거(collectNewLogFx·isNarrationGatedFx·pendingHpAdjust),
  fxQueue를 DEV 데모 전용으로 축소 (게이트·공개 마커 경로 삭제)

**재검증 완료 (2026-08-07, 브랜치 display-recheck).** 5R 수정분·Codex P1 3건·미검증
흐름(자유행동 승인→굴림·몬스터 턴 자동 진행·보스 배너·엔딩 진입) 전부 정상 확인.
재검증에서 나온 수정 2건:
- **씬 중앙 액션도 발화 진행 중 숨긴다** — 처치 붕괴 연출 중에 "떨어진 것을 줍는다"가
  먼저 떴다. 인카운터 패널과 같은 자리·근거(1절)로 통합. 방위 이동 버튼은 상시 노출
  유지 (ali 결정 — 실드가 클릭을 삼켜 오작동은 없다)
- **전투 "회복 물약을 마신다"가 말빨의 비약을 포함**했다. 노출 조건과 슬롯 해석이
  둘 다 `usable` 전체를 훑어, 비약이 앞 슬롯이면 비약을 태우고 회복 0. core에
  `isHealingItem` 헬퍼를 두고 derive·컨테이너가 공유

**표시 계층 재설계 — PR #55 병합 (2026-08-07).** 경위 정본은
docs/DISPLAY-SPEC.md·decisions/0022·git log. 요지:
- 나레이션 패널 = **GM 발화** 모델: 발화 사이클 말→▼대기→연출(유저 인풋이 연출 발사),
  수치 라인은 직전 서술 발화에 부착(1a절), 승인 서술은 판정 대기 카드 전담,
  이동 암전은 도착 서술 발화의 발사가 해제
- 구현: `src/components/game/narration/` — utterancePlayer(순수 상태 기계) +
  useUtterancePlayer 훅. 기존 나레이션 게이트·R1~R3·useLiveFx 전부 삭제
  (임시 상태 diff 어댑터도 2026-08-08 cue 정식화로 함께 삭제됐다)
- 실플레이 1R~5R + Codex 리뷰 P1 3건 반영 완료: 주사위 선반영 해소(공개 게이트),
  공급 정지(fedUpTo 단일 소스), 씬 몬스터 표시 정비, 픽스처 묘사 체인 길이 적응,
  능력치 상승 stat-gain FX 분리, 처치 주석 틈 봉합(유령 대역 제거), 베일 해제를
  도착 발화 기준으로, 발화 진행 중 자유행동·아이템 잠금, 오버킬 역보정 상한
- 컴포넌트 테스트 환경 도입(jsdom + @testing-library/react, 파일 단위 docblock) —
  표시 타이밍 버그를 브라우저 없이 검증. 통합 회귀 스위트(containerFlow·combatSequence)
- main 병합(PR #52~54: 아이템 정의·소모·재화·전투 밸런스·굴림 표기) + 목업 픽스처
  재캡처 (현 팩: 페르소나 3+보스, 인트로 전투 5·함정 3, 묘사 체인 7)
- 용어 합의: 한글 표기에서 cue = "신호(cue)", "큐"는 queue(대기열) 전용

## 다음 할 일 (우선순위순)
- [ ] UI 폴리싱 잔여 계속
- [x] 마이너 2건 완료 (2026-08-08, 브랜치 ui-polish): ① 이어하기 로그 중복 —
  이어하기 줄이 저장에 실려 꼬리에 연달아 쌓이던 것을 복원 시 꼬리 판정으로 생략
  (gameStore resumeGame). ② 모달 포커스 트랩 — `src/lib/useFocusTrap` 신설
  (Tab 순환·초기 포커스·닫을 때 복원, document 캡처), 노트·살펴보기·접근 코드·
  dev 지시 모달 적용 + aria-modal. 각 회귀 테스트 포함

## khai에게 전달
- ali-0807a **전투 이탈 규칙 개정 — ali 지시로 직접 구현 완료 (공유)** — 도망 =
  운 판정(d20+운 ≥ DC 10) 성공 시에만 이탈, 실패는 2 AP만 소모·전투 지속.
  보스전 이탈 불가(fleeCombat 가드). RULES 2·4·9절 개정 반영 — core 변경분 리뷰
  요망 (CheckKind 'flee' 추가, fleeCombat 시그니처에 rng 주입)
- ali-0807b **신설 cue — ali 단독 결정으로 확정·구현 완료 (공유)** — 협의 항목에서
  내렸다. LogCue에 4종 추가(arrival/floor/encounter-start/defeat), move·encounter-end
  폐기, item-gain 방출 지점 추가. 계약·방출 지점이 늘었으니 리뷰 요망 (core/log.ts
  LogCue, store/arrivalText 신설 — 도착 서술 계산이 UI에서 스토어로 왔다)
- ali-0807c **노드 내부 위치 묘사 논의 폐기 (ali 결정 2026-08-07)** — khai-0806b
  답변 확인. 조사·획득의 노드 내 위치 배치는 계약 필드·서술 규율 어느 쪽으로도
  진행하지 않는다 (해당 항목 수신 완료 — 지워도 된다)
- ali-0806b **GM stateChanges 아이템 획득 라인 — ali가 직접 구현 완료 (해소)** —
  인벤토리 슬롯 합계 diff로 증가분만 획득 라인으로 방출하고 item-gain cue를 붙인다
  (HP 변동과 같은 원칙). 해당 항목 수신 완료 — 지워도 된다
- ali-0806a **판정 대기 카드 실연동 방식 공유** — persuade 왕복 추적을 스토어가 아니라
  UI 경계(GameScreenContainer awaitingVerdict)에 뒀다 (busy가 rollDice·newGame과
  공유라서). 스토어에 별도 대기 상태를 둘 계획이 있으면 그 셀렉터로 교체 환영
- ali-0804e **맵 격자 제약 — core 구현 검토 요청만 잔여** (decisions/0007 — mapGenerator
  격자 재작성, 기존 8절 게이트 전부 유지 통과). RULES.md 8절 명문화는 완료 (2026-08-07)
- ali-0804d **전투 중 아이템 사용 턴 비용 확인 요청** — 현재 무비용 (RULES 4·7절
  규정 없음). 턴 소모로 바꾸려면 core/스토어 변경 필요 (khai 결정 사항)

## 최근 결정 사항 (최근 5개)
- **씬 행동은 발화가 끝나야 뜬다 — 이동 버튼은 예외** (2026-08-07 ali) — 중앙 액션
  (줍기·살펴본다·단서·아래층)도 인카운터 패널과 같이 발화 진행 중 숨긴다. 방위 이동
  버튼만 상시 노출 (발화마다 사라졌다 나타나는 깜빡임이 더 크다)
- **노드 내부 위치 묘사 폐기** (2026-08-07 ali) — 노드 안의 위치(구석·벽 쪽·상자 위)는
  core에 개념이 없고 GM 지도 인지로도 해소되지 않음(khai-0806b). 계약 필드·서술 규율
  어느 쪽으로도 진행하지 않는다
- **표시 계층 전면 재설계** (2026-08-06 ali) — 부분 수정 중단, 사양 재명세부터.
  확정 사양은 docs/DISPLAY-SPEC.md — Claude Code가 수정 중 임의 변경 금지 (사양은 ali 소유)
- **서술이 빌드업, 연출이 결말** (2026-08-06 ali) — 경고·팝인·획득은 서술 뒤 재생,
  이동만 반대(도착 암전 중 서술). 스킵 클릭 = 빨리 감기
- **액션 결과 노출은 나레이션 패널** (2026-08-06 ali) — 씬 휘발성 텍스트 기각.
  휘발성 오버레이는 수치·아이콘 전용 유지

## 막힌 것 / 주의
- 검증 팁: 헤드리스(숨김) 탭에서는 rAF가 얼어 framer-motion 전환이 완료되지 않는다 —
  자동 검증 시 MotionGlobalConfig.skipAnimations + 타이머 심 필요 (앱 버그 아님).
  dev 보조: `?skip-anim`·`window.__gameStore`·`window.__uttState` (전부 IS_DEV 게이트)
