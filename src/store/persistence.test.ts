// persistence 게이트 테스트 — localStorage 직렬화 계층 (khai 결정 2026-08-05).
// 스키마 버전 불일치·손상 데이터는 조용히 폐기되어야 한다 (구버전 마이그레이션 없음)

import { describe, expect, it } from 'vitest'
import { createSeededRng } from '@/core/rng'
import { initializeGame } from '@/core/initializeGame'
import { buildGenerateWorldRequest, createMockGm } from '@/gm/mockGm'
import type { WorldNarrative } from '@/gm/session'
import type { GameState } from '@/core/types'
import {
  clearPersistedSave,
  hasPersistedSave,
  loadPersistedSave,
  persistSave,
  SAVE_SCHEMA_VERSION,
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

async function makeRun(): Promise<{ game: GameState; narrative: WorldNarrative }> {
  const game = initializeGame({ rng: createSeededRng(7), log: () => {} })
  const world = await createMockGm().generateWorld(buildGenerateWorldRequest(game))
  // WorldNarrative = Omit<GenerateWorldResponse, 'personas'> — personas만 떼어낸다
  const { personas, ...narrative } = world
  void personas
  return { game, narrative }
}

describe('persistSave / loadPersistedSave', () => {
  it('왕복 — 저장한 판을 그대로 복원한다', async () => {
    const storage = createFakeStorage()
    const { game, narrative } = await makeRun()
    expect(persistSave(game, narrative, storage)).toBe(true)
    const loaded = loadPersistedSave(storage)
    expect(loaded).not.toBeNull()
    expect(loaded!.game).toEqual(game)
    expect(loaded!.narrative).toEqual(narrative)
    expect(hasPersistedSave(storage)).toBe(true)
  })

  it('스키마 버전 불일치는 조용히 폐기한다 (항목 삭제)', async () => {
    const storage = createFakeStorage()
    const { game, narrative } = await makeRun()
    persistSave(game, narrative, storage)
    const key = [...storage.map.keys()][0]
    const raw = JSON.parse(storage.map.get(key)!) as { version: number }
    storage.map.set(key, JSON.stringify({ ...JSON.parse(storage.map.get(key)!), version: raw.version - 1 }))
    expect(loadPersistedSave(storage)).toBeNull()
    expect(storage.map.size).toBe(0) // 폐기됨
  })

  it('손상 JSON·형태 불량은 조용히 폐기한다', async () => {
    const storage = createFakeStorage()
    const { game, narrative } = await makeRun()
    persistSave(game, narrative, storage)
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
    const { game, narrative } = await makeRun()
    expect(persistSave(game, narrative, null)).toBe(false)
    expect(loadPersistedSave(null)).toBeNull()
    expect(hasPersistedSave(null)).toBe(false)
    clearPersistedSave(null) // throw하지 않으면 통과
  })

  it('clearPersistedSave — 세이브 삭제', async () => {
    const storage = createFakeStorage()
    const { game, narrative } = await makeRun()
    persistSave(game, narrative, storage)
    clearPersistedSave(storage)
    expect(hasPersistedSave(storage)).toBe(false)
  })
})
