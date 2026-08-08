// 시작 생성 실측 — **모델별 비용·시간·실패 비교** (MEASURE=1일 때만 돈다).
//
// 실호출이다. 로컬 자격증명(.env ANTHROPIC_API_KEY)으로 **직접** 부른다 — 람다를 거치지
// 않으므로 크레딧이 아니라 그 자격증명의 청구처(OAuth면 구독)로 나간다. 자동으로 돌면
// 안 되는 이유가 그것이다.
//
//   MEASURE=1 npx vitest run scripts/measure-worldbuild-cost.test.ts
//   MEASURE=1 MEASURE_RUNS=1 MEASURE_MODELS=claude-haiku-4-5 npx vitest run …
//
// 세 가지를 함께 잰다 — 하나만 보면 판단이 틀린다:
//   비용  캐시 회계까지 나눠 센다. 총 토큰만 세면 캐시가 잘 도는 판이 비싸 보인다
//   시간  벽시계. 로딩 화면이 이만큼 붙잡는다
//   실패  폴백으로 떨어진 호출 + 정합성 문제. 싼 모델이 싼 만큼 여기서 되돌려준다
//
// **반복 실행은 캐시를 공유한다.** 프리픽스 캐시 TTL이 5분이라 연달아 돌리면 2회차부터
// 캐시 읽기가 늘어 싸진다 — 플레이어가 겪는 것은 1회차(콜드)다. 그래서 회차별로 찍는다.
//
// 다만 **1회차가 콜드라고 단정하지 않는다.** 5분 안에 앞선 실행이 있었으면 그 캐시를
// 물려받아 이미 웜이다 — 실제로 그렇게 재고 $0.32라 보고했는데, 운영 실측은 $0.6이었다.
// 회차 번호가 아니라 `read`가 0에 가까운지로 판정한다. 데이터가 있는데 위치로 추측할
// 이유가 없다.
//
// 구성은 운영(src/gm/llmGmSetup.ts)과 같게 맞춘다 — 정확도 레벨이 라우팅과 엔진 정책을
// 함께 정하므로, 여기서 다르게 잡으면 잰 값이 운영 비용이 아니다.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  createAnthropicDriver,
  createPromptEngine,
  kindRule,
  resolveAnthropicAuth,
  type AnthropicLike,
  type Driver,
  type DriverUsage,
} from '@tongue-knight/prompt-engine'
import {
  buildWorld,
  d20Skills,
  d20StableSections,
  qualityPolicy,
  qualityProfile,
  qualityRoutes,
  type WorldSkeleton,
} from '@tongue-knight/prompt-engine/presets/d20'
import { TONGUE_KNIGHT_RULESET as TK } from '../src/gm/ruleset'
import { PROLOGUE_REFERENCE } from '../src/gm/prologue'
import { costOf } from '../vite/usageMeter'

function credential(): string | undefined {
  if (process.env.ANTHROPIC_API_KEY) return process.env.ANTHROPIC_API_KEY
  try {
    for (const line of readFileSync('.env', 'utf8').split('\n')) {
      const m = /^ANTHROPIC_API_KEY=(.+)$/.exec(line.trim())
      if (m && m[1].trim().length > 0) return m[1].trim()
    }
  } catch {
    /* 없음 */
  }
  return undefined
}
const CRED = credential()
const ENABLED = process.env.MEASURE === '1' && Boolean(CRED)

const MODELS = (process.env.MEASURE_MODELS ?? 'claude-sonnet-5,claude-haiku-4-5').split(',').map((m) => m.trim())
const RUNS = Number(process.env.MEASURE_RUNS ?? 3)

const SCENARIO = readFileSync('prompts/scenario-sample.md', 'utf8').replace(/^<!--[\s\S]*?-->\s*/, '').trim()

/**
 * 생성물을 파일로 남긴다 — **숫자만으로는 품질을 못 본다.**
 *
 * 싼 모델은 비용·시간에서 이기고 품질에서 되돌려주는데, 그 되돌림은 정합성 검사로
 * 안 잡힌다. 규칙을 다 지키면서도 밋밋할 수 있고, 그건 사람이 읽어야 안다.
 * 커밋하지 않는다 (.gitignore).
 */
const OUT_DIR = process.env.MEASURE_OUT ?? '.measure'

/** 운영 실측과 같은 규모 — 3층·몬스터 5·인카운터 11·묘사 6·단서 3 (2026-08-08) */
const SKELETON: WorldSkeleton = {
  floors: 3,
  monsters: Array.from({ length: 5 }, (_, i) => ({ id: `m${i + 1}`, floor: (i % 3) + 1 })),
  boss: { id: 'boss', crackCount: 3 },
  encounters: Array.from({ length: 11 }, (_, i) => ({ nodeId: `n${i + 1}`, floor: (i % 3) + 1, kind: 'combat' })),
  descriptions: Array.from({ length: 6 }, (_, i) => ({ nodeId: `d${i + 1}`, floor: (i % 3) + 1, steps: 2 })),
  clues: Array.from({ length: 3 }, (_, i) => ({ id: `c${i + 1}`, floor: (i % 3) + 1 })),
}

interface Run {
  calls: number
  input: number
  write: number
  read: number
  output: number
  usd: number
  seconds: number
  /** 폴백으로 떨어진 호출 — 재요청까지 실패해 생성물을 잃은 자리 */
  fallbacks: number
  /** 코드로 검사한 정합성 문제 (누락 등) */
  issues: string[]
  /** 반려 사유 — 무엇 때문에 재요청·손실이 났는가 */
  failReasons: string[]
  trims: number
}

/**
 * 호출별 usage를 모은다 — buildWorld의 stats는 캐시 쓰기를 세지 않는다.
 *
 * **아직 안 끝난 호출까지 기다린다.** 헤지가 발동하면 같은 요청이 두 번 나가고
 * `pooled`은 먼저 끝난 쪽으로 진행한다 — 늦은 원본은 buildWorld가 반환한 뒤에도 살아
 * 있는데, **상류는 그것도 청구한다.** 기다리지 않으면 그 회차만 비용이 조용히 낮게
 * 잡힌다 (Codex 리뷰 P1). 실측 6회는 호출 26건으로 헤지가 발동하지 않았지만,
 * 느린 판에서 발동하면 그때가 정작 비싼 판이다.
 */
function metering(inner: Driver, into: { u: DriverUsage[]; pending: Promise<unknown>[] }): Driver {
  return {
    ...inner,
    send(req) {
      const p = inner.send(req).then(
        (res) => {
          into.u.push(res.usage ?? {})
          return res
        },
        (err) => {
          // 실패한 호출도 입력은 청구될 수 있다 — usage를 못 받으므로 셀 수 없다.
          // 최소한 이 호출이 있었다는 사실은 남긴다
          into.u.push({})
          throw err
        },
      )
      into.pending.push(p.catch(() => undefined))
      return p
    },
  }
}

async function runOnce(model: string, runNo: number): Promise<Run> {
  const { mode, clientOptions } = resolveAnthropicAuth(CRED!)
  const mod = (await import('@anthropic-ai/sdk')) as unknown as {
    default: new (o: Record<string, unknown>) => AnthropicLike
  }
  const client = new mod.default(clientOptions as unknown as Record<string, unknown>)

  const collected = { u: [] as DriverUsage[], pending: [] as Promise<unknown>[] }
  const profile = qualityProfile('balanced')
  const engine = createPromptEngine({
    driver: metering(createAnthropicDriver({ client, model, maxTokens: 8000, authMode: mode }), collected),
    stable: d20StableSections(TK),
    skills: d20Skills(TK),
    routes: [
      kindRule('epilogue', ['epilogue'], { model, effort: 'medium', thinking: true, maxTokens: 8000 }),
      ...qualityRoutes(profile, { craft: model, turn: model }),
    ],
    policy: qualityPolicy('balanced'),
    onUnstable: 'throw',
  })

  const failReasons: string[] = []
  let trims = 0
  const t0 = Date.now()
  const world = await buildWorld({
    engine,
    ruleset: TK,
    scenario: SCENARIO,
    skeleton: SKELETON,
    extraStable: [{ id: 'prologue', title: '도입부', body: PROLOGUE_REFERENCE }],
    onProgress: (stage, detail) => {
      if (stage === 'craft-fail') failReasons.push(detail)
      if (stage === 'craft-trim') trims++
    },
  })
  const seconds = (Date.now() - t0) / 1000
  // 헤지 원본처럼 buildWorld가 기다리지 않은 호출까지 마저 거둔다
  await Promise.allSettled(collected.pending)

  mkdirSync(OUT_DIR, { recursive: true })
  writeFileSync(
    `${OUT_DIR}/${model}-${runNo}.json`,
    JSON.stringify(
      {
        model,
        run: runNo,
        brief: world.brief,
        personas: world.personas,
        encounters: world.encounters,
        descriptions: world.descriptions,
        clues: world.clues,
      },
      null,
      2,
    ),
  )

  const tally = collected.u.reduce(
    (a, u) => ({
      input: a.input + (u.inputTokens ?? 0),
      write: a.write + (u.cacheWriteTokens ?? 0),
      read: a.read + (u.cacheReadTokens ?? 0),
      output: a.output + (u.outputTokens ?? 0),
    }),
    { input: 0, write: 0, read: 0, output: 0 },
  )

  return {
    calls: collected.u.length,
    ...tally,
    usd: costOf({ model, ...tally }),
    seconds,
    fallbacks: world.stats.fallbacks,
    issues: world.issues.map((i) => `${i.code}${i.field ? `(${i.field})` : ''}`),
    failReasons,
    trims,
  }
}

const fmt = (n: number) => Math.round(n).toLocaleString('en-US')
const avg = (ns: number[]) => ns.reduce((a, b) => a + b, 0) / ns.length

describe.runIf(ENABLED)('시작 생성 모델별 실비·시간·실패', () => {
  for (const model of MODELS) {
    it(
      `${model} × ${RUNS}회`,
      { timeout: 30 * 60 * 1000 },
      async () => {
        const runs: Run[] = []
        for (let i = 0; i < RUNS; i++) {
          const r = await runOnce(model, i + 1)
          runs.push(r)
          console.log(
            `\n──── ${model} ${i + 1}/${RUNS}${i === 0 ? ' (콜드)' : ' (웜 — 앞 회차 캐시 공유)'} ────\n` +
              `  호출 ${r.calls}건 · ${r.seconds.toFixed(1)}초 · $${r.usd.toFixed(4)}\n` +
              `  입력  순수 ${fmt(r.input)} · 쓰기 ${fmt(r.write)} · 읽기 ${fmt(r.read)}   출력 ${fmt(r.output)}\n` +
              `  폴백 ${r.fallbacks}건 · 잘라냄 ${r.trims}건 · 정합성 문제 ${r.issues.length}건` +
              (r.issues.length > 0 ? ` — ${r.issues.join(', ')}` : '') +
              (r.failReasons.length > 0 ? `\n  반려 사유: ${r.failReasons.join(' · ')}` : ''),
          )
        }

        // 콜드는 **읽기가 없는 회차**다. 앞선 실행이 5분 안에 있었으면 1회차도 웜이다
        const isCold = (r: Run) => r.read < r.write
        const cold = runs.find(isCold)
        const warm = runs.filter((r) => !isCold(r))
        console.log(
          `\n════ ${model} 요약 ════\n` +
            (cold
              ? `  콜드         $${cold.usd.toFixed(4)} · ${cold.seconds.toFixed(1)}초 · 호출 ${cold.calls}\n`
              : `  콜드         없음 — 전 회차가 앞선 실행의 캐시를 물려받았다.\n` +
                `               판당 실비는 이 값보다 높다. 5분 이상 띄우고 다시 재라\n`) +
            (warm.length > 0
              ? `  웜 평균      $${avg(warm.map((r) => r.usd)).toFixed(4)} · ` +
                `${avg(warm.map((r) => r.seconds)).toFixed(1)}초 · 호출 ${fmt(avg(warm.map((r) => r.calls)))}\n`
              : '') +
            `  전체 평균    $${avg(runs.map((r) => r.usd)).toFixed(4)} · ${avg(runs.map((r) => r.seconds)).toFixed(1)}초\n` +
            `  실패 합계    폴백 ${runs.reduce((n, r) => n + r.fallbacks, 0)}건 · ` +
            `정합성 ${runs.reduce((n, r) => n + r.issues.length, 0)}건 · ` +
            `잘라냄 ${runs.reduce((n, r) => n + r.trims, 0)}건`,
        )

        // **파일로도 남긴다.** 콘솔만 쓰면 리포터 설정에 따라 통째로 사라진다 —
        // 실제로 한 번 그렇게 잃고 재실행했다 (5분 + 실호출 6판)
        mkdirSync(OUT_DIR, { recursive: true })
        writeFileSync(`${OUT_DIR}/stats-${model}.json`, JSON.stringify({ model, runs }, null, 2))

        expect(runs.length).toBe(RUNS)
      },
    )
  }
})
