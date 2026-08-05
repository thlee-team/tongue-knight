// persistence 게이트 테스트 — localStorage 직렬화 계층 (khai 결정 2026-08-05).
// 스키마 버전 불일치·손상 데이터는 조용히 폐기되어야 한다 (구버전 마이그레이션 없음)

import { describe, expect, it } from 'vitest'
import { createSeededRng } from '@/core/rng'
import { initializeGame } from '@/core/initializeGame'
import { buildGenerateWorldRequest, createMockGm } from '@/gm/mockGm'
import {
  clearPersistedSave,
  hasPersistedSave,
  loadPersistedSave,
  persistSave,
  SAVE_SCHEMA_VERSION,
  type PersistedRun,
  type SaveStorage,
} from './persistence'

function createFakeStorage(): SaveStorage & { map: Map<string, string> } {
  const map = new Map<string, string>()
  return {
    map,
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, value),
    removeItem: (key) => void map.delete(key),
  }
}

async function makeRun(): Promise<PersistedRun> {
  const game = initializeGame({ rng: createSeededRng(7), log: () => {} })
  const world = await createMockGm().generateWorld(buildGenerateWorldRequest(game))
  // WorldNarrative = Omit<GenerateWorldResponse, 'personas'> — personas만 떼어낸다
  const { personas, ...narrative } = world
  void personas
  return {
    game,
    narrative,
    combat: null,
    trapSession: null,
    // 세션 상태·로그도 저장 대상 — 대표 값을 실어 왕복을 검증 (Codex 리뷰 P1 PR #34)
    freeAction: { phase: 'awaiting-dice', usesLeft: 2, retriesLeft: 1 },
    pendingRoll: {
      dc: 13,
      turnId: 't3',
      turnType: 'free-action',
      userInput: '바닥을 파본다',
      // 갈래 번들도 세이브 대상 (decisions/0013) — 복원 후 굴림이 LLM 호출 없이 이걸 딛는다
      outcomes: {
        success: { narration: '흙 속에서 반짝임이 보인다.', effects: [{ type: 'items', add: ['은 조각'] }] },
        failure: { narration: '흙먼지만 날린다.' },
      },
    },
    log: [{ id: 7, channel: 'player', kind: 'event', tokens: ['새로운 모험이 시작되었다.'] }],
    // GM 대화 스냅샷은 불투명 값 — 왕복 보존만 검증한다 (decisions/0013 후속)
    gmConversation: { brief: null, conversation: { turns: [{ role: 'user', content: '판정 요청' }] } },
    // 컨텍스트 대화 이력 (khai-0804a) — 역제안 흐름의 왕복 보존 검증
    dialogue: {
      key: 'f1-n1',
      entries: [
        { role: 'player', text: '비켜달라고 부탁한다' },
        { role: 'gm', text: '칼이면 인정하지.', verdict: 'reject' },
      ],
    },
    // 슬롯별 대화 스냅샷 (RULES 9절 되감기 정합) — 왕복 보존 검증
    gmSaves: { gameStart: { n: 1 }, floorStart: { '1': { n: 2 } }, lastNodeEntry: { n: 3 } },
  }
}

describe('persistSave / loadPersistedSave', () => {
  it('왕복 — 저장한 판(세션 상태 포함)을 그대로 복원한다', async () => {
    const storage = createFakeStorage()
    const run = await makeRun()
    expect(persistSave(run, storage)).toBe(true)
    const loaded = loadPersistedSave(storage)
    expect(loaded).toEqual(run)
    expect(hasPersistedSave(storage)).toBe(true)
  })

  it('세션 필드가 없는 세이브도 복원된다 — null로 채워 재발동 규약에 맡긴다', async () => {
    const storage = createFakeStorage()
    const run = await makeRun()
    persistSave(run, storage)
    const key = [...storage.map.keys()][0]
    const raw = JSON.parse(storage.map.get(key)!) as Record<string, unknown>
    delete raw.combat
    delete raw.trapSession
    delete raw.freeAction
    delete raw.pendingRoll
    delete raw.log
    storage.map.set(key, JSON.stringify(raw))
    const loaded = loadPersistedSave(storage)
    expect(loaded).not.toBeNull()
    expect(loaded!.freeAction).toBeNull()
    expect(loaded!.pendingRoll).toBeNull()
    expect(loaded!.log).toEqual([])
  })

  it('log 필드가 배열이 아니면(부분 손상) 빈 배열로 폴백한다 — 이어하기 크래시 방지', async () => {
    const storage = createFakeStorage()
    persistSave(await makeRun(), storage)
    const key = [...storage.map.keys()][0]
    const raw = JSON.parse(storage.map.get(key)!) as Record<string, unknown>
    raw.log = '손상된 값' // 복원 즉시 reduce로 순회하는 필드 (Codex 리뷰 P2 PR #34)
    storage.map.set(key, JSON.stringify(raw))
    const loaded = loadPersistedSave(storage)
    expect(loaded).not.toBeNull() // 판 자체는 살린다 — 로그 없던 세이브와 같은 경로
    expect(loaded!.log).toEqual([])
  })

  it('pendingRoll의 갈래 번들 골격이 없으면(부분 손상) 대기 굴림·자유행동만 폐기하고 판은 살린다', async () => {
    const storage = createFakeStorage()
    persistSave(await makeRun(), storage)
    const key = [...storage.map.keys()][0]
    const raw = JSON.parse(storage.map.get(key)!) as { pendingRoll: Record<string, unknown> }
    delete raw.pendingRoll.outcomes // 복원 후 굴림이 즉시 딛는 필드 (decisions/0013)
    storage.map.set(key, JSON.stringify(raw))
    const loaded = loadPersistedSave(storage)
    expect(loaded).not.toBeNull() // 판 자체는 살린다
    expect(loaded!.pendingRoll).toBeNull()
    expect(loaded!.freeAction).toBeNull() // awaiting-dice 모순 방지 — 재발동 규약이 재구성
  })

  it('스키마 버전 불일치는 조용히 폐기한다 (항목 삭제)', async () => {
    const storage = createFakeStorage()
    const run = await makeRun()
    persistSave(run, storage)
    const key = [...storage.map.keys()][0]
    const raw = JSON.parse(storage.map.get(key)!) as { version: number }
    storage.map.set(key, JSON.stringify({ ...JSON.parse(storage.map.get(key)!), version: raw.version - 1 }))
    expect(loadPersistedSave(storage)).toBeNull()
    expect(storage.map.size).toBe(0) // 폐기됨
  })

  it('손상 JSON·형태 불량은 조용히 폐기한다', async () => {
    const storage = createFakeStorage()
    persistSave(await makeRun(), storage)
    const key = [...storage.map.keys()][0]

    storage.map.set(key, '{망가진 JSON')
    expect(loadPersistedSave(storage)).toBeNull()
    expect(storage.map.size).toBe(0)

    // 버전은 맞지만 골격이 없는 데이터
    storage.map.set(key, JSON.stringify({ version: SAVE_SCHEMA_VERSION, game: {}, narrative: {} }))
    expect(loadPersistedSave(storage)).toBeNull()
    expect(storage.map.size).toBe(0)
  })

  it('저장소가 없으면(node 환경) 전부 noop', async () => {
    expect(persistSave(await makeRun(), null)).toBe(false)
    expect(loadPersistedSave(null)).toBeNull()
    expect(hasPersistedSave(null)).toBe(false)
    clearPersistedSave(null) // throw하지 않으면 통과
  })

  it('세이브 크기 상한 추정 — 대화 스냅샷 5중 포함도 localStorage 한도(5MB)에 여유 (셀프리뷰 P2)', async () => {
    const run = await makeRun()
    // 대화 스냅샷 상한 근사: 엔진 historyTurns 12턴 × 메시지 2개 × 개당 ~5KB(aux JSON 포함)
    // ≈ 120KB. gmConversation + gmSaves 4슬롯 = 최대 5사본이 최악 케이스다
    const conv = {
      brief: null,
      conversation: {
        turns: Array.from({ length: 24 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: 'x'.repeat(5000) })),
      },
    }
    const inflated: PersistedRun = {
      ...run,
      gmConversation: conv,
      gmSaves: { gameStart: conv, floorStart: { '1': conv, '2': conv, '3': conv }, lastNodeEntry: conv },
    }
    const storage = createFakeStorage()
    expect(persistSave(inflated, storage)).toBe(true)
    const size = [...storage.map.values()][0].length
    // 실측 근사 ~650KB — 한도의 40%(2MB)를 넘으면 사본 축소(슬롯 공유 등)를 검토할 것.
    // 쿼터 초과 시 persistSave는 false를 반환하고 hasSavedRun만 꺼진다 (조용한 실패 — 의도)
    expect(size).toBeLessThan(2_000_000)
  })

  it('clearPersistedSave — 세이브 삭제', async () => {
    const storage = createFakeStorage()
    persistSave(await makeRun(), storage)
    clearPersistedSave(storage)
    expect(hasPersistedSave(storage)).toBe(false)
  })
})
