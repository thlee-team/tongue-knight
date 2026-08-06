// 증류 재실행 — 실호출 없이 live-capture.json에서 mockContent.ts를 다시 만든다.
//
// 증류 로직(fixtureContent — sanitizeResponse 등)이 바뀌었을 때, 캡처를 새로 뜨지
// 않고(비용 0) 저장된 원본 페어에 새 로직을 소급 적용하는 도구다. 최초 용례:
// Codex 리뷰 P1 (PR #44) — 캡처 narration에 박힌 effect JSON 정제.
// 출력 형식은 capture-mock-fixtures.test.ts의 쓰기 로직과 동일해야 한다.
//
// 실행:
//   REDISTILL=1 pnpm vitest run scripts/redistill-fixtures.test.ts --disableConsoleIntercept

import { readFileSync, writeFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { distillCapture, type CaptureLog } from '@/gm/fixtureContent'

const ENABLED = process.env.REDISTILL === '1'

describe.runIf(ENABLED)('픽스처 재증류 (live-capture.json → mockContent.ts)', () => {
  it('저장된 캡처 원본에 현재 증류 로직을 적용해 팩을 다시 쓴다', () => {
    const log = JSON.parse(readFileSync('src/gm/fixtures/live-capture.json', 'utf8')) as CaptureLog
    const pack = distillCapture(log)
    writeFileSync(
      'src/gm/fixtures/mockContent.ts',
      [
        '// 생성 파일 — scripts/capture-mock-fixtures.test.ts가 실호출 캡처를 증류해 덮어쓴다.',
        '// 손으로 고치지 말 것. 원본 페어는 src/gm/fixtures/live-capture.json.',
        `// 캡처: ${log.meta.model} · ${log.meta.capturedAt} · 시드 ${log.meta.seed}`,
        '',
        "import type { MockContentPack } from '../fixtureContent'",
        '',
        `export const MOCK_CONTENT: MockContentPack | null = ${JSON.stringify(pack, null, 2)}`,
        '',
      ].join('\n'),
      'utf8',
    )
    // 재증류가 팩을 비우면 fixtureGm이 통째로 mock 폴백이 된다 — 최소 재료 확인
    expect(pack.personas.length).toBeGreaterThan(0)
    expect(pack.judgeTurns.length).toBeGreaterThan(0)
    console.log(
      `  재증류 완료 — 페르소나 ${pack.personas.length} · 판정 턴 ${pack.judgeTurns.length} · 에필로그 ${pack.epilogues.length}`,
    )
  })
})

describe.runIf(!ENABLED)('픽스처 재증류 (건너뜀)', () => {
  it('REDISTILL=1 필요', () => expect(true).toBe(true))
})
