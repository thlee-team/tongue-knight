// 호출 타임라인 — 시작 생성 40초 안에서 **무엇이 언제 얼마나** 걸리는지 본다.
//
// 단계 합계만 보면 "해석 20초 + 생성 20초"까지밖에 모른다. 줄일 곳을 찾으려면
// 개별 호출의 시작 시각과 소요가 필요하다(대기열에 갇힌 호출 vs 실제로 느린 호출).
// 드라이버를 감싸 모든 호출을 기록하고 간트로 출력한다.
//
// 실행:
//   LIVE=1 pnpm vitest run scripts/live-timeline.test.ts --disableConsoleIntercept
//   LIVE=1 TL_CONCURRENCY=16 TL_EFFORT=low TL_THINKING=0 ...

import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  createAnthropicDriver,
  createPromptEngine,
  kindRule,
  resolveAnthropicAuth,
  type AnthropicLike,
  type Driver,
  type DriverRequest,
  type DriverResponse,
} from '@tongue-knight/prompt-engine'
import { buildWorld, d20Skills, d20StableSections, type WorldSkeleton } from '@tongue-knight/prompt-engine/presets/d20'
import { TONGUE_KNIGHT_RULESET as TK } from '@/gm/ruleset'

function cred(): string | undefined {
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
const CRED = cred()
const ENABLED = process.env.LIVE === '1' && Boolean(CRED)
const MODEL = process.env.TL_MODEL ?? 'claude-sonnet-5'
const CONCURRENCY = Number(process.env.TL_CONCURRENCY ?? 8)
const EFFORT = process.env.TL_EFFORT ?? 'medium'
const THINKING = process.env.TL_THINKING !== '0'
const CHUNK = Number(process.env.TL_CHUNK ?? 1)

const SCENARIO = `
버려진 소금 광산. 반년 전부터 몬스터들이 자리를 잡고 나름의 질서로 광산을 "운영"한다.
근무표도 있고 휴식 시간도 있지만 하는 짓은 대체로 엉성하다.
이들을 이끄는 건 자칭 '광산장'이다. 부하들에게 일자리를 줬다고 진심으로 믿는다.
주인공은 말로 먹고사는 떠돌이다. 검술은 형편없지만 혀는 잘 돌아간다. 마법은 이 세계에 없다.
`.trim()

const SKELETON: WorldSkeleton = {
  floors: 3,
  monsters: [
    { id: 'm-f1-1', floor: 1 },
    { id: 'm-f1-2', floor: 1 },
    { id: 'm-f1-3', floor: 1 },
    { id: 'm-f2-1', floor: 2 },
    { id: 'm-f2-2', floor: 2 },
    { id: 'm-f2-3', floor: 2 },
  ],
  boss: { id: 'boss-1', crackCount: 3 },
  encounters: [
    { nodeId: 'f1-n2', floor: 1, kind: 'negotiation' },
    { nodeId: 'f1-n5', floor: 1, kind: 'combat' },
    { nodeId: 'f1-n8', floor: 1, kind: 'trap' },
    { nodeId: 'f1-n9', floor: 1, kind: 'negotiation' },
    { nodeId: 'f2-n1', floor: 2, kind: 'combat' },
    { nodeId: 'f2-n4', floor: 2, kind: 'trap' },
    { nodeId: 'f2-n6', floor: 2, kind: 'negotiation' },
    { nodeId: 'f3-n1', floor: 3, kind: 'boss' },
  ],
  descriptions: [
    { nodeId: 'f1-n1', floor: 1, steps: 2 },
    { nodeId: 'f1-n3', floor: 1, steps: 2 },
    { nodeId: 'f1-n6', floor: 1, steps: 3 },
    { nodeId: 'f2-n2', floor: 2, steps: 2 },
    { nodeId: 'f2-n5', floor: 2, steps: 3 },
  ],
  clues: [
    { id: 'clue-1', floor: 1 },
    { id: 'clue-2', floor: 2 },
  ],
}

interface CallRecord {
  task: string
  startMs: number
  endMs: number
  outTokens: number
  cacheRead: number
  ok: boolean
}

/** 드라이버를 감싸 호출 하나하나의 시각을 기록한다 (엔진·프리셋은 손대지 않는다) */
function instrument(inner: Driver, t0: () => number, out: CallRecord[]): Driver {
  return {
    id: inner.id,
    caps: inner.caps,
    async send(req: DriverRequest): Promise<DriverResponse> {
      // aux.task는 프롬프트에 JSON으로 실려 나간다 — 본문 낱말로 추정하면 틀린다
      // (해석 프롬프트에 '단서'가 섞여 clue로 찍혔다)
      const last = req.messages.at(-1)?.content ?? ''
      const task = /"task":\s*"([^"]+)"/.exec(last)?.[1] ?? 'other'
      const startMs = t0()
      try {
        const res = await inner.send(req)
        out.push({
          task,
          startMs,
          endMs: t0(),
          outTokens: res.usage?.outputTokens ?? 0,
          cacheRead: res.usage?.cacheReadTokens ?? 0,
          ok: true,
        })
        return res
      } catch (e) {
        out.push({ task, startMs, endMs: t0(), outTokens: 0, cacheRead: 0, ok: false })
        throw e
      }
    },
  }
}

/** 간트 한 줄 — 전체를 WIDTH칸에 눌러 그린다 */
function gantt(rows: CallRecord[], totalMs: number, width = 56): string[] {
  return rows.map((r) => {
    const from = Math.round((r.startMs / totalMs) * width)
    const to = Math.max(from + 1, Math.round((r.endMs / totalMs) * width))
    const bar = ' '.repeat(from) + (r.ok ? '█' : '×').repeat(to - from)
    const dur = `${((r.endMs - r.startMs) / 1000).toFixed(1)}s`
    return `  ${r.task.padEnd(11)} |${bar.padEnd(width)}| ${dur.padStart(6)} ` +
      `out ${String(r.outTokens).padStart(5)} cache ${String(r.cacheRead).padStart(6)}`
  })
}

describe.runIf(ENABLED)('시작 생성 타임라인', () => {
  it(
    '호출별 시작·소요',
    { timeout: 60 * 60 * 1000 },
    async () => {
      const { mode, clientOptions } = resolveAnthropicAuth(CRED!)
      const mod = (await import('@anthropic-ai/sdk')) as unknown as {
        default: new (o: Record<string, unknown>) => AnthropicLike
      }
      const client = new mod.default(clientOptions as unknown as Record<string, unknown>)

      const records: CallRecord[] = []
      let base = Date.now()
      const t0 = () => Date.now() - base
      const driver = instrument(
        createAnthropicDriver({ client, model: MODEL, maxTokens: 8000, authMode: mode }),
        t0,
        records,
      )

      const engine = createPromptEngine({
        driver,
        stable: [...d20StableSections(TK)],
        skills: d20Skills(TK),
        routes: [kindRule('craft', ['world', 'scenario'], { effort: EFFORT, thinking: THINKING, maxTokens: 8000 })],
        policy: { maxRetries: 2, concurrency: CONCURRENCY, hedge: { factor: 1.8, minMs: 20_000, max: 3 } },
      })

      base = Date.now()
      const result = await buildWorld({ engine, ruleset: TK, scenario: SCENARIO, skeleton: SKELETON, chunkSize: CHUNK })
      const total = t0()

      records.sort((a, b) => a.startMs - b.startMs)
      console.log(
        `\n──── ${MODEL} · 동시 ${CONCURRENCY} · effort ${EFFORT} · 사고 ${THINKING ? 'ON' : 'OFF'} · 청크 ${CHUNK} ────`,
      )
      for (const line of gantt(records, total)) console.log(line)

      // 작업별 집계 — 어느 종류가 꼬리를 만드는지
      const byTask = new Map<string, CallRecord[]>()
      for (const r of records) byTask.set(r.task, [...(byTask.get(r.task) ?? []), r])
      console.log('\n  작업별  호출  평균     최대     마지막 종료   출력토큰합')
      for (const [task, rs] of byTask) {
        const durs = rs.map((r) => r.endMs - r.startMs)
        const avg = Math.round(durs.reduce((a, b) => a + b, 0) / durs.length)
        console.log(
          `  ${task.padEnd(11)} ${String(rs.length).padStart(3)}  ${String(avg).padStart(6)}ms ` +
            `${String(Math.max(...durs)).padStart(6)}ms  ${String(Math.max(...rs.map((r) => r.endMs))).padStart(7)}ms  ` +
            `${String(rs.reduce((a, r) => a + r.outTokens, 0)).padStart(7)}`,
        )
      }

      const missing =
        SKELETON.encounters.length - result.encounters.length + (SKELETON.monsters.length + 1 - result.personas.length)
      console.log(
        `\n  총 ${total}ms · 호출 ${result.stats.calls} · 누락 ${missing} · 정합성 ${result.issues.length}` +
          ` · 캐시읽기 ${result.stats.cacheReadTokens}\n`,
      )
      expect(true).toBe(true)
    },
  )
})

describe.runIf(!ENABLED)('타임라인 (건너뜀)', () => {
  it('LIVE=1 필요', () => expect(true).toBe(true))
})
