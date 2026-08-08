// dev 중계 사용량 계측 — **로컬에서 돌린 한 판이 람다에서 얼마일지**를 알려준다.
//
// 개발 중에는 local 모드로 부담 없이 돌린다(구독 청구). 하지만 배포는 람다이고 그쪽은
// API 키라 크레딧을 태운다 — 같은 호출인데 청구처만 다르다. 그래서 로컬 실측으로
// 람다 비용을 **유추**할 수 있어야 한다. 그러라고 있는 계측기다.
//
// 여기서 나오는 달러는 "지금 낸 돈"이 아니라 **"람다였다면 냈을 돈"**이다.
// local 모드에서는 실제로 구독에서 나간다.
//
// 로컬과 람다의 차이는 OAuth system 접두 한 문장(약 15토큰)뿐이고, 그것도 프리픽스가
// 캐시되면 read로 붙는다 — 유추값을 흔들 크기가 아니다.

interface Price {
  input: number
  output: number
  /** 한시 도입가 — 만료일이 지나면 위 정가로 돌아간다 */
  intro?: { until: string; input: number; output: number }
}

/**
 * API 키 기준 단가 ($/MTok).
 *
 * 도입가는 **날짜로 가른다.** 값만 박아 두면 만료일이 지난 뒤에도 그 값을 쓰면서
 * 조용히 낮게 잡는다 — 비용을 재려고 만든 도구가 비용을 틀리게 말하는 것이 가장 나쁘다.
 */
const PRICES: Record<string, Price> = {
  'claude-opus-5': { input: 5, output: 25 },
  'claude-sonnet-5': { input: 3, output: 15, intro: { until: '2026-08-31', input: 2, output: 10 } },
  'claude-sonnet-4-6': { input: 3, output: 15 },
  'claude-haiku-4-5': { input: 1, output: 5 },
}

/** 그 시점에 유효한 단가 */
function rateAt(p: Price, at: Date): { input: number; output: number; intro: boolean } {
  if (p.intro && at <= new Date(`${p.intro.until}T23:59:59Z`)) {
    return { input: p.intro.input, output: p.intro.output, intro: true }
  }
  return { input: p.input, output: p.output, intro: false }
}

/** 캐시 쓰기는 1.25배, 읽기는 0.1배로 청구된다 */
const CACHE_WRITE = 1.25
const CACHE_READ = 0.1

export interface Call {
  model: string
  input: number
  write: number
  read: number
  output: number
}

/** 이 호출이 **API 키 경로였다면** 들었을 비용($). 모르는 모델이면 0 */
export function costOf(c: Call, at: Date = new Date()): number {
  const p = PRICES[Object.keys(PRICES).find((k) => c.model.startsWith(k)) ?? '']
  if (!p) return 0
  const rate = rateAt(p, at)
  const input = c.input + c.write * CACHE_WRITE + c.read * CACHE_READ
  return (input * rate.input + c.output * rate.output) / 1_000_000
}

const fmt = (n: number) => n.toLocaleString('en-US')

/**
 * 한 묶음 = **호출 한 무리**. 프록시는 "지금이 자유행동인지 시작 생성인지" 알 수 없어
 * 호출이 끊긴 자리를 경계로 삼는다.
 *
 * **이 경계는 어림짐작이다.** 시작 생성은 한 덩어리인데도 중간에 침묵이 생긴다 —
 * 배치의 첫 항목이 캐시를 세우는 동안 나머지가 기다리므로, 그 사이가 호출 한 번의
 * 지연(실측 7초 안팎)만큼 빈다. 2.5초로 잡았더니 한 판이 네댓 묶음으로 쪼개져
 * 묶음별 비용이 판당 비용보다 작게 보였다 (Codex 리뷰 P1).
 *
 * 그래서 두 가지를 함께 한다: 창을 그 지연보다 넉넉히 잡고, **누적 합계를 따로 센다.**
 * 묶음은 참고용이고 판당 비용의 정본은 누적이다 — 어림짐작에 예산 판단을 맡기지 않는다.
 */
const QUIET_MS = 20_000

/** 파싱 실패를 알릴 때 본문 앞부분을 이만큼 보여준다 */
const PEEK = 80

export function createUsageMeter() {
  let batch: Call[] = []
  let timer: ReturnType<typeof setTimeout> | null = null
  let warned = false
  /** dev 서버가 뜬 뒤 전부 — 묶음이 어떻게 쪼개지든 이 값은 맞는다 */
  const total = { calls: 0, usd: 0, write: 0, read: 0 }

  function flush() {
    timer = null
    if (batch.length === 0) return
    const calls = batch
    batch = []

    // **모델별로 나눠 센다.** WORLD와 TURN을 다르게 잡으면 한 묶음에 두 모델이 섞일 수
    // 있는데, 마지막 호출의 모델로 묶음 전체를 라벨하면 모델별 비용을 비교하려는 로그가
    // 거꾸로 거짓말을 한다 (Codex 리뷰 P2). 비용 자체는 호출마다 계산하므로 합계는 맞다
    const byModel = new Map<string, { calls: number; input: number; write: number; read: number; output: number; usd: number }>()
    for (const c of calls) {
      const e = byModel.get(c.model) ?? { calls: 0, input: 0, write: 0, read: 0, output: 0, usd: 0 }
      e.calls++
      e.input += c.input
      e.write += c.write
      e.read += c.read
      e.output += c.output
      e.usd += costOf(c)
      byModel.set(c.model, e)
    }

    const usd = [...byModel.values()].reduce((n, e) => n + e.usd, 0)
    total.calls += calls.length
    total.usd += usd
    total.write += [...byModel.values()].reduce((n, e) => n + e.write, 0)
    total.read += [...byModel.values()].reduce((n, e) => n + e.read, 0)

    const lines = [...byModel.entries()].map(([model, e]) => {
      const price = PRICES[Object.keys(PRICES).find((k) => model.startsWith(k)) ?? '']
      const intro = price?.intro && rateAt(price, new Date()).intro ? ` (도입가 · ${price.intro.until}까지)` : ''
      return (
        `  ${model} — 호출 ${e.calls}건\n` +
        `    입력  순수 ${fmt(e.input)} · 캐시쓰기 ${fmt(e.write)} · 캐시읽기 ${fmt(e.read)}   출력 ${fmt(e.output)}\n` +
        `    ≈ $${e.usd.toFixed(4)}${intro}`
      )
    })

    console.log(
      `\n[gm-usage] 묶음 종료 — 호출 ${calls.length}건${byModel.size > 1 ? ` · 모델 ${byModel.size}종` : ''}\n` +
        lines.join('\n') +
        `\n  람다(API 키)였다면 ≈ $${usd.toFixed(4)}\n` +
        `  ── 누적 ${total.calls}건 · $${total.usd.toFixed(4)} ` +
        `(쓰기 ${fmt(total.write)} / 읽기 ${fmt(total.read)}) ──\n`,
    )
    }

  return {
    /**
     * 상류 응답 본문 1건.
     *
     * **못 읽으면 말한다.** 조용히 넘기면 계측기가 죽어도 "비용이 0인가 보다"로 보인다 —
     * 실제로 압축 응답을 파싱 못 해 아무것도 안 찍혔고, 원인을 찾는 데 시간을 썼다.
     * 한 번만 알리고 그 뒤로는 잠자코 있는다 (호출마다 찍으면 그게 더 시끄럽다).
     */
    record(body: string) {
      let parsed: { model?: string; usage?: Record<string, unknown>; error?: unknown }
      try {
        parsed = JSON.parse(body)
      } catch {
        if (!warned) {
          warned = true
          console.warn(
            `[gm-usage] 응답 본문을 읽지 못했다 — 사용량 집계가 꺼진 상태다.` +
              ` 압축(content-encoding)이나 스트리밍 응답일 수 있다. 앞 ${PEEK}자: ${body.slice(0, PEEK)}`,
          )
        }
        return
      }
      // 에러 응답에는 usage가 없다. **조용히 넘기면 호출이 통째로 사라진다** —
      // 실제로 rate limit에 걸린 호출이 로그에서 안 보여 "왜 호출 수가 모자라지"가 됐다.
      // 비용은 거의 0이지만, 실패했다는 사실이 지금 알아야 할 정보다
      const u = parsed.usage
      if (!u) {
        const err = (parsed as { error?: { type?: string; message?: string } }).error
        if (err) console.warn(`[gm-usage] 호출 실패 — ${err.type ?? 'unknown'}: ${err.message ?? ''}`)
        return
      }

      const call: Call = {
        model: parsed.model ?? 'unknown',
        input: Number(u.input_tokens) || 0,
        write: Number(u.cache_creation_input_tokens) || 0,
        read: Number(u.cache_read_input_tokens) || 0,
        output: Number(u.output_tokens) || 0,
      }
      batch.push(call)

      // 같은 write 값이 여러 번 보이면 그 배치가 프리픽스를 중복해서 쓰고 있다는 뜻이다
      console.log(
        `[gm-usage] in=${fmt(call.input)} write=${fmt(call.write)} read=${fmt(call.read)} out=${fmt(call.output)}`,
      )

      if (timer) clearTimeout(timer)
      timer = setTimeout(flush, QUIET_MS)
      timer.unref?.() // dev 서버 종료를 막지 않는다
    },
  }
}
