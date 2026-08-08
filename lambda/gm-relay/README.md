# gm-relay — GM 중계 Lambda

브라우저와 Anthropic API 사이의 **정책 게이트**. 키 은닉과 남용 차단을 함께 맡는다.

공개 배포(GitHub Pages)라 중계 URL은 번들에서 그대로 읽힌다. 그냥 통과시키는 프록시는
"누구나 쓰는 무료 Anthropic API"가 되고, **CORS Origin 제한은 브라우저만 지키므로 방어가
아니다**(curl에는 무의미). 그래서 이 중계는 본문을 정형화하고 총량을 센다.

## 방어 층

| 층 | 수단 |
|---|---|
| 접근 | 접근 코드 → 세션 토큰(HMAC, 기본 3시간) |
| 본문 | 모델 화이트리스트 · `max_tokens` 상한 · 필드 화이트리스트 6종 |
| 판당 | 세션별 호출 수 · 출력 토큰 예산 |
| 일별 | **등급별** 일일 세션 수 (심사용 예산을 따로 예약) |
| 계정 | Anthropic spend limit · Lambda reserved concurrency (콘솔에서 설정) |
| 기간 | `RELAY_ENABLED=false` 킬 스위치 |

IP 기반 제한은 **의도적으로 넣지 않았다**. 심사자가 사내 공유 IP로 몰려 들어오면 서로를
막게 되고, 방어력은 코드+등급별 상한과 겹친다.

무차별 대입에 잠금(lockout)도 걸지 않는다 — 잠금 자체가 심사자를 막는 공격 수단이 된다.
코드 길이(12자 이상 랜덤)로 막고, 실패는 로그로만 남긴다. 실패한 요청은 LLM을 태우지
않으므로 비용은 0이다.

## 왜 등급을 나누는가

최악의 사고는 요금 폭탄이 아니라 **심사자가 들어왔는데 예산이 소진돼 mock 폴백을 보는
것**이다. AI 활용이 심사 포인트인 대회에서 그건 치명적이다. 전역 상한 하나로 관리하면
개발·공유분이 다 써버린 뒤 이 사고가 난다.

등급은 3종이고, 각 등급의 일일 카운터가 DynamoDB에서 분리되어 서로를 침범하지 않는다.

| 등급 | 용도 | 성질 |
|---|---|---|
| `submission` | 제출용 — 제출 문서(PDF)에 박힌다 | **접수 마감 후 교체 불가.** 예산을 예약받는다 |
| `dev` | 개발용 — 팀 내부 개발·테스트 | 개발하다 제출용 예산을 먹지 않게 분리 |
| `public` | 공개용 — 사내 공유·시연 | 유출되면 목록에서 빼면 된다 |

## 엔드포인트

```
POST /session      { code }  →  { token, expiresAt, tier, limits }
POST /v1/messages  (Anthropic Messages API 본문)  →  상류 응답 그대로
```

세션 토큰은 `x-gm-session` 또는 `x-api-key`로 보낸다. 후자를 받는 이유는 Anthropic SDK가
이미 그 헤더에 자리표시 값(`apiKey: 'relay'`)을 싣기 때문이다 — 클라이언트는 커스텀 fetch
없이 값만 갈아끼우면 된다.

상한에 걸리면 `429` + `{"error":{"type":"gm_relay_limit"}}`. 클라이언트는 이걸 **폴백(mock
GM) 전환 신호**로 쓴다. 에러 화면 대신 게임이 계속되어야 한다.

## 환경변수

비밀 값은 여기에도, 리포 어디에도 적지 않는다. 콘솔이나 배포 도구로만 넣는다.

| 이름 | 필수 | 설명 |
|---|---|---|
| `ANTHROPIC_API_KEY` | ✅ | **API 키(`sk-ant-api…`)를 쓴다** — 아래 참고 |
| `SESSION_SECRET` | ✅ | 세션 토큰 서명 키. 32자 이상 랜덤 |
| `ACCESS_CODES` | ✅ | `{"<코드>":"submission","<코드>":"dev","<코드>":"public"}` |
| `TIER_LIMITS` | | 등급별 상한. 아래 참고 |
| `USAGE_TABLE` | | DynamoDB 테이블명. **비우면 총량 집계가 꺼진다** (로컬 확인용) |
| `ALLOWED_MODELS` | | 기본 `claude-sonnet-5,claude-haiku-4-5` |
| `MAX_TOKENS_CAP` | | 기본 `8000` (엔진 craft 상한과 동일) |
| `SESSION_TTL_SECONDS` | | 기본 `10800` |
| `RELAY_ENABLED` | | `false`면 전부 폴백으로 내린다 |

```json
{"submission":{"dailySessions":150,"sessionCalls":400,
               "sessionOutputTokens":500000,"sessionInputTokens":12000000},
 "public":    {"dailySessions":30,"sessionCalls":250,
               "sessionOutputTokens":200000,"sessionInputTokens":6000000}}
```

제출용은 **하루 100판을 돌려도 남을 만큼** 잡는다. 심사 기간에 예산이 모자라 심사자가
폴백을 보는 것이 이 중계가 막으려는 최악이고, 그 등급만은 상한을 방어 수단이 아니라
**여유분**으로 쓴다. 나머지 등급이 다 써도 이 몫은 남는다(등급별 카운터가 분리된다).

세션은 판보다 조금 더 빨리 는다 — 새로고침 후 이어하기가 세션을 새로 발급받는다.
150은 100판에 그 여유를 얹은 값이다.

> ⚠️ **부분 지정하면 나머지는 조용히 기본값으로 메워진다** (`limitsFor`). 콘솔에서 몇
> 항목만 적어 두고 "상한을 다 정했다"고 믿기 쉬운데, 설정 실수는 실제로 상한에 걸리기
> 전까지 아무 신호도 내지 않는다. 콜드 스타트에 누락 키를 `console.warn`으로 남기므로
> 배포 후 CloudWatch에서 확인할 것.

미설정 기본값(`DEFAULT_LIMITS`)은 하루 20세션 / 판당 300호출 / 20만 출력 토큰 /
600만 입력 토큰이다.

### 판당 비용을 재는 것은 `sessionCalls`다

입력 토큰 상한은 **거대 프롬프트 공격 전용**이고, 판당 총량은 호출 수가 잡는다.
둘이 같은 것을 두 번 재면 낮은 쪽이 먼저 걸리는데, 그 실패는 "정상 플레이인데 폴백"
으로 나타나 원인이 안 보인다. 그래서 입력 상한은 **정상 플레이 최악보다 위**에 둔다:
250호출이 전부 캐시 미스여도 250 × 21.5k ≈ 537만이다.

안정 구간 21.5k는 실측이다. **시작 생성 15호출에 입력 322,527** — `buildWorld`가
배치를 동시에 열어 첫 응답이 프리픽스 캐시를 세우기 전에 전부 출발하므로, 같은 안정
구간을 각자 새로 쓴다. 캐시 읽기는 안 세지만 **쓰기는 센다.** 초기 추정치 20만은 시작
생성 도중에 소진돼 판을 통째로 폴백으로 떨어뜨렸다 (2026-08-08 dev 첫 relay 플레이).

그래서 현재 상한이 허용하는 **판당 최악 비용**은 이렇다 (Sonnet 5, 캐시 쓰기 1.25배):

| 등급 | 입력 최악 | 출력 최악 | 판당 | × 일일 세션 |
|---|---|---|---|---|
| 제출용 | 400호출 × 21.5k ≈ 860만 | 50만 | 약 $40 | 150 → **약 $6,000** |
| 공개용 | 250호출 × 21.5k ≈ 537만 | 20만 | 약 $23 | 30 → 약 $690 |

**이 표는 상한이 허용하는 천장이지 예상 비용이 아니다.** 캐시가 살아 있는 정상 플레이는
한 자릿수 달러 수준이고, 제출용 천장이 큰 것은 심사 중 예산 소진을 막으려고 일부러
여유를 잡았기 때문이다.

그래서 **제출용 등급에서는 이 상한이 비용 방어선이 아니다.** 실제 방어선은 Anthropic
콘솔의 **spend limit**이고, 그것 없이 이 값을 쓰면 안 된다. 등급 상한이 막는 것은
"코드가 새어 나가 한 사람이 폭주하는 것"이고, 총액을 막는 것은 spend limit이다.

더 조일 일이 생기면 손댈 값은 입력 상한이 아니라 `sessionCalls`와 `dailySessions`다.

> **아직 1플레이 완주 실측이 없다.** 위 숫자는 시작 생성만 실측이고 턴 구간은 추정이다.
> 완주 비용을 재면 `sessionCalls`부터 실측에 맞춰 조인다.

근본 해결은 **캐시 프리픽스 워밍**(첫 1건을 먼저 보내고 나머지를 병렬로)이다. 안정
구간 재전송이 사라지면 입력 상한도 `sessionCalls`도 함께 조일 수 있다.

> ⚠️ **중계 자격증명은 API 키여야 한다 — 선택지가 아니라 제약이다.**
> OAuth 토큰(`sk-ant-oat…`)은 첫 system 블록에 전용 접두가 있어야 상위 모델이 열리는데
> (없으면 `429`), 그 블록은 **프롬프트**라 중계가 아니라 클라이언트가 만든다. 중계만
> OAuth로 바꾸면 어긋나고, 그 사고는 에러 없이 프롬프트만 조용히 오염시킨다. 공개
> 서비스에는 spend limit을 걸 수 있는 API 키가 어차피 더 맞다.
> (로컬 개발의 `local` 모드는 OAuth 토큰을 그대로 쓸 수 있다 — dev 서버가 판별한다)

## DynamoDB 테이블

```bash
aws dynamodb create-table \
  --table-name tongue-knight-gm-usage \
  --attribute-definitions AttributeName=pk,AttributeType=S \
  --key-schema AttributeName=pk,KeyType=HASH \
  --billing-mode PAY_PER_REQUEST \
  --region ap-northeast-2
```

```bash
aws dynamodb update-time-to-live \
  --table-name tongue-knight-gm-usage \
  --time-to-live-specification "Enabled=true,AttributeName=expiresAt" \
  --region ap-northeast-2
```

항목은 두 종류다.

- `day#<등급>#<YYYY-MM-DD>` — 등급별 일일 세션 수 (날짜 경계는 KST)
- `sess#<세션id>` — 판당 호출 수·출력 토큰

## 배포

런타임은 **Node.js 20 이상**. `@aws-sdk/client-dynamodb`는 Lambda 런타임에 이미 들어 있어
번들할 필요가 없다 — 그래서 이 디렉토리에는 `package.json`도, 리포에 새 의존성도 없다.

```bash
cd lambda/gm-relay && zip -r ../gm-relay.zip index.mjs
```

핸들러는 `index.handler`. 노출은 **API Gateway HTTP API**로 한다.

```bash
aws apigatewayv2 create-api --name tongue-knight-gm-relay --protocol-type HTTP \
  --target arn:aws:lambda:ap-northeast-2:<계정>:function:tongue-knight-gm-relay \
  --region ap-northeast-2
```

`--target`이 `$default` 라우트·AWS_PROXY 통합·`$default` 스테이지를 한 번에 만든다.
페이로드 형식 2.0이 `rawPath`·`requestContext.http.method`·`headers`·`body`를 그대로 주므로
핸들러는 손댈 것이 없다. **CLI로 만들면 호출 권한은 따로 붙여야 한다** (콘솔은 자동):

```bash
aws lambda add-permission --function-name tongue-knight-gm-relay \
  --statement-id apigw-invoke --action lambda:InvokeFunction \
  --principal apigateway.amazonaws.com \
  --source-arn 'arn:aws:execute-api:ap-northeast-2:<계정>:<apiId>/*/*' \
  --region ap-northeast-2
```

> Lambda 함수 URL은 쓰지 않는다 — 이 계정에서는 익명 접근이 계정 차원에서 차단되어
> 리소스 정책이 정확해도 `403 AccessDeniedException`이 난다 (환경변수 없는 최소 함수로도
> 재현). SCP·RCP·선언적 정책은 모두 비활성 상태였고 API로 보이는 범위에 원인이 없었다.

**CORS는 API Gateway가 붙인다 — 핸들러에는 없다.**

```bash
aws apigatewayv2 update-api --api-id <apiId> --region ap-northeast-2 \
  --cors-configuration AllowOrigins=<배포 도메인>,AllowMethods=POST,OPTIONS,AllowHeaders='*',MaxAge=86400
```

핸들러가 붙이면 **핸들러에 닿지 못한 응답에는 헤더가 없다** — 동시성 스로틀, 통합 실패가
그렇다. 브라우저는 그걸 전부 "No 'Access-Control-Allow-Origin'"으로 보고하므로 진짜 상태
코드가 가려진다. 실제로 스로틀 503을 CORS 문제로 오진하는 데 시간을 썼다. 게이트웨이가
붙이면 그런 응답에도 헤더가 붙어 503이 503으로 보인다(실측 확인).

`AllowHeaders`는 `*`다. Anthropic SDK가 `x-stainless-*` 진단 헤더를 붙이고 그 목록이 SDK
버전마다 늘어나서, 열거하면 SDK가 오를 때마다 프리플라이트가 조용히 깨진다. 쿠키를 쓰지
않으므로 `*`가 유효하다.

> 보안은 이 배치와 무관하다. CORS는 브라우저만 지키는 규약이라 애초에 접근 통제가 아니다 —
> 통제는 접근 코드와 세션 토큰이 한다. `curl`은 이 헤더를 그냥 무시한다.

설정에서 반드시 함께 잡을 것:

- **Reserved concurrency는 넉넉히.** 운영 100 / 개발 50.

  `policy.concurrency: 8`(src/gm/llmGmSetup.ts)을 상한으로 착각하기 쉬운데, 그 값은
  **`batch()` 호출마다 따로** 적용된다(prompt-engine engine.ts). 시작 생성은 페르소나·묘사·
  인카운터 배치를 `Promise.all`로 **동시에** 열므로 실제 피크는 `8 × 배치 수 + 개별 ask`,
  대략 **28**이다. 10으로 잡았다가 한 판 시작에 호출의 43%가 스로틀됐다
  (Throttles 27 / Invocations 36, ConcurrentExecutions 최대 10 — CloudWatch 실측).

  스로틀된 호출은 핸들러에 닿지 않아 CORS 헤더가 없으므로, 증상이 "CORS 폭풍"으로
  나타나 원인을 가린다. 비용 통제의 주력은 이 값이 아니라 판당 예산·일일 상한이다
- 타임아웃 60초 이상 (시작 생성은 호출이 길다)
- 실행 역할에 해당 테이블 `dynamodb:UpdateItem` 권한
- Anthropic 콘솔에서 **이 프로젝트 전용 키 + spend limit**. 사고가 나면 이 키만 폐기한다
- AWS Budgets 알람

## 클라이언트 연결

`.env`의 `VITE_GM_RELAY_URL`에 API 엔드포인트를 넣는다. 값 자체는 비밀이 아니지만 공개
리포에 커밋하지 않는다 — 배포는 GitHub Actions secret으로 주입한다.

접근 코드는 `?k=<코드>`로 받고, 받은 즉시 `history.replaceState`로 주소창에서 지운다.
심사자가 플레이 영상(제출물 2번)을 녹화할 때 주소창에 코드가 남으면 안 된다.
쿼리가 없으면 코드 입력 화면을 띄우되, 코드 없이도 mock GM 체험은 가능하게 하고 화면에
"AI 미연결 체험 모드" 배지를 상시 노출한다 — 심사자가 mock을 AI 결과로 오해하는 것이
가장 위험한 실패 모드다.
