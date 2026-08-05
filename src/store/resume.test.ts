// localStorage 세이브 영속화 스토어 게이트 (khai 결정 2026-08-05) —
// 새로고침(스토어 초기화) 후 resumeGame이 판을 복원하고, 클리어 엔딩은 세이브를 지운다.
// 스토어 모듈은 localStorage 스텁 **이후에** 로드한다 (subscriber가 기본 저장소를 쓰므로)

import { describe, expect, it, vi } from 'vitest'
import { loadPersistedSave, persistSave, type SaveStorage } from './persistence'
import type { GameState } from '@/core/types'

const map = new Map<string, string>()
const fakeStorage: SaveStorage = {
  getItem: (key) => map.get(key) ?? null,
  setItem: (key, value) => void map.set(key, value),
  removeItem: (key) => void map.delete(key),
}
vi.stubGlobal('localStorage', fakeStorage)

const { useGameStore } = await import('./gameStore')

/** 새로고침 시뮬레이션 — 메모리 상태만 초기화 (localStorage는 남는다) */
function resetStoreMemory() {
  useGameStore.setState({
    game: null,
    narrative: null,
    combat: null,
    trapSession: null,
    freeAction: null,
    pendingRoll: null,
    log: [],
    busy: false,
    ending: null,
    epilogue: null,
  })
}

describe('localStorage 세이브 영속화', () => {
  it('newGame 완주 시 세이브가 기록된다', async () => {
    await useGameStore.getState().newGame(11)
    expect(useGameStore.getState().game).not.toBeNull()
    expect(loadPersistedSave(fakeStorage)).not.toBeNull()
    expect(useGameStore.getState().hasSavedRun).toBe(true)
  })

  it('resumeGame — 스토어 초기화 후 저장된 판을 복원한다', () => {
    const before = useGameStore.getState().game!
    const logBefore = useGameStore.getState().log
    expect(logBefore.length).toBeGreaterThan(0)
    resetStoreMemory()
    expect(useGameStore.getState().game).toBeNull()

    useGameStore.getState().resumeGame(22)
    const s = useGameStore.getState()
    expect(s.game).not.toBeNull()
    expect(s.game!.currentNodeId).toBe(before.currentNodeId)
    expect(s.game!.currentFloor).toBe(before.currentFloor)
    expect(s.narrative).not.toBeNull()
    expect(s.ending).toBeNull()
    // 복원 직후에도 "내 턴" — 재발동 규약이 세션 또는 자유행동을 복구한다
    expect(s.freeAction !== null || s.combat !== null || s.trapSession !== null).toBe(true)
    // 모험 로그 복원 — 이전 기록 + 이어가기 라인 (Codex 리뷰 P1 PR #34 2차).
    // 새 라인의 id는 복원 로그 최대 id보다 커야 한다 (React key·FX 포인터 단조 증가 규약)
    expect(s.log.length).toBe(logBefore.length + 1)
    const maxRestoredId = Math.max(...logBefore.map((entry) => entry.id))
    expect(s.log[s.log.length - 1].id).toBeGreaterThan(maxRestoredId)
    // 복원된 백로그는 FX 재생 대상이 아니다 — 경계가 복원 로그를 전부 덮는다
    expect(s.fxCutoffId).toBeGreaterThanOrEqual(maxRestoredId)
  })

  it('승인 굴림 대기(awaiting-dice)가 세이브에 실려 복원된다', async () => {
    await useGameStore.getState().persuade('바닥의 돌판을 지렛대로 들어 올린다 !승인 15')
    const before = useGameStore.getState()
    expect(before.freeAction?.phase).toBe('awaiting-dice')
    expect(before.pendingRoll).not.toBeNull()
    const savedRoll = before.pendingRoll
    resetStoreMemory()

    useGameStore.getState().resumeGame(55)
    const s = useGameStore.getState()
    // 세션 상태가 그대로 — 사용횟수가 차감된 승인 굴림을 잃지 않는다 (Codex 리뷰 P1 PR #34)
    expect(s.freeAction?.phase).toBe('awaiting-dice')
    expect(s.pendingRoll).toEqual(savedRoll)
    // 복원된 굴림을 그대로 확정할 수 있다
    await useGameStore.getState().rollDice()
    expect(useGameStore.getState().pendingRoll).toBeNull()
  })

  it('GM 대화 스냅샷이 세이브에 실리고 이어하기 때 복원된다 (decisions/0013 후속)', () => {
    const original = useGameStore.getState().gm
    const restored: unknown[] = []
    try {
      useGameStore.setState({
        gm: {
          ...original,
          snapshotConversation: () => ({ marker: 'gm-conv' }),
          restoreConversation: (snap) => void restored.push(snap),
        },
      })
      // 상태 확정 1회 — subscriber가 대화 스냅샷을 세이브에 싣는다
      useGameStore.setState({ log: [...useGameStore.getState().log] })
      expect(loadPersistedSave(fakeStorage)!.gmConversation).toEqual({ marker: 'gm-conv' })

      resetStoreMemory()
      useGameStore.getState().resumeGame(66)
      expect(restored).toEqual([{ marker: 'gm-conv' }]) // 복원 시점에 되돌려준다
    } finally {
      useGameStore.setState({ gm: original })
    }
  })

  it('사망 상태로 저장된 판은 마지막 노드 진입 지점으로 되감는다', () => {
    const alive = useGameStore.getState().game!
    const narrative = useGameStore.getState().narrative!
    const dead: GameState = { ...alive, player: { ...alive.player, hp: 0 } }
    // 되감기 경로 검증 — 사망 시점 세션(굴림 대기)은 폐기되어야 한다
    persistSave(
      {
        game: dead,
        narrative,
        combat: null,
        trapSession: null,
        freeAction: { phase: 'awaiting-dice', usesLeft: 1, retriesLeft: 1 },
        pendingRoll: {
          dc: 10,
          turnId: 't9',
          turnType: 'free-action',
          userInput: '유언',
          outcomes: { success: { narration: 's' }, failure: { narration: 'f' } },
        },
        log: useGameStore.getState().log,
        gmConversation: null,
        dialogue: null,
        gmSaves: null,
      },
      fakeStorage,
    )
    resetStoreMemory()

    useGameStore.getState().resumeGame(33)
    const s = useGameStore.getState()
    expect(s.ending).toBeNull()
    expect(s.game!.player.hp).toBe(dead.saves.lastNodeEntry.player.hp)
    expect(s.game!.player.hp).toBeGreaterThan(0)
    expect(s.pendingRoll).toBeNull() // 사망 시점 세션은 폐기 — 재발동 규약이 재구성
  })

  it('클리어 엔딩은 세이브를 지운다 (사망 엔딩은 유지)', () => {
    expect(loadPersistedSave(fakeStorage)).not.toBeNull()
    useGameStore.setState({ ending: { type: 'gameover', cause: 'player-death' } })
    expect(loadPersistedSave(fakeStorage)).not.toBeNull() // 사망은 유지 — 이어하기로 되감기

    useGameStore.setState({ ending: null })
    useGameStore.setState({ ending: { type: 'clear', cause: 'boss-persuaded' } })
    expect(loadPersistedSave(fakeStorage)).toBeNull()
    expect(useGameStore.getState().hasSavedRun).toBe(false)

    // 클리어 **직후의 로그 추가**(클리어 라인·에필로그)가 지운 세이브를 되살리면 안 된다
    // — 전환 순간만 지우는 구조의 회귀 (Codex 리뷰 P1 3차 PR #34)
    const log = useGameStore.getState().log
    useGameStore.setState({
      log: [...log, { id: (log[log.length - 1]?.id ?? 0) + 1, channel: 'player', kind: 'event', tokens: ['— 클리어! —'] }],
    })
    expect(loadPersistedSave(fakeStorage)).toBeNull()
    expect(useGameStore.getState().hasSavedRun).toBe(false)
  })

  it('세이브가 없으면 resumeGame은 아무것도 하지 않는다', () => {
    resetStoreMemory()
    useGameStore.getState().resumeGame(44)
    expect(useGameStore.getState().game).toBeNull()
    expect(useGameStore.getState().hasSavedRun).toBe(false)
  })
})
