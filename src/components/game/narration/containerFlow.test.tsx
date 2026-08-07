// @vitest-environment jsdom
// 컨테이너+실스토어 통합 회귀 — 실플레이 전 구간(이동→전투→몬스터 턴→도망→이동)을
// 실제 유저처럼 Space 연타 + 타이머 진행으로 펌프하며 불변식을 검사한다:
//   유휴가 되면 (a) 기록은 마지막 로그까지 전달돼 있어야 하고
//              (b) 패널은 마지막 낭독 대상 라인의 텍스트를 유지해야 한다.

import { StrictMode } from 'react'
import { act, render } from '@testing-library/react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import GameScreenContainer from '../GameScreenContainer'
import { useGameStore } from '@/store/gameStore'
import { plainText } from '@/core/log'
import { formatNarration } from '../narrationFormat'

beforeAll(() => {
  // jsdom 폴리필 — ScenePanel의 스테이지 스케일 관측용
  window.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver
  window.matchMedia ??= ((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  })) as typeof window.matchMedia
})

beforeEach(() => {
  vi.useFakeTimers()
  window.localStorage.clear()
})
afterEach(() => {
  vi.useRealTimers()
})

const space = () =>
  window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space', key: ' ', bubbles: true, cancelable: true }))

const panelText = () => document.querySelector('.scene-description-text .sr-only')?.textContent ?? ''
const isIdleUi = () => !document.querySelector('.scene-description.cursor-pointer')

/** 성급한 플레이어 펌프 — 타이머를 조금씩 흘리며 Space를 연타해 유휴까지 진행 */
const pump = (maxSteps = 400) => {
  for (let i = 0; i < maxSteps; i++) {
    if (isIdleUi()) return
    act(() => {
      vi.advanceTimersByTime(250)
      space()
    })
  }
  throw new Error('펌프 한도 초과 — 사이클이 유휴에 도달하지 못함 (교착)')
}

/** 유휴 불변식 — 기록은 전부 전달, 패널은 마지막 낭독 대상 라인 유지 */
const expectIdleInvariant = (ctx: string) => {
  const { log } = useGameStore.getState()
  const items = [...document.querySelectorAll('li')].map((li) => li.textContent ?? '')
  const playerLines = log.filter((e) => e.channel === 'player')
  const last = playerLines[playerLines.length - 1]
  expect(items.some((t) => t.includes(plainText(last).slice(0, 12))), `${ctx}: 기록 마지막 라인 미전달`).toBe(true)
}

describe('컨테이너 통합 — 전투·도망 실플레이 재현', () => {
  it('이동→전투→몬스터 턴→도망까지 유휴 불변식이 유지된다', async () => {
    render(
      <StrictMode>
        <GameScreenContainer onBackToTitle={() => {}} onEndingFxDone={() => {}} />
      </StrictMode>,
    )
    await act(async () => {
      await useGameStore.getState().newGame(42)
    })

    const store = useGameStore.getState()
    const game = store.game!
    const fm = game.map.find((m) => m.floor === 1)!
    // 시작 노드에서 가장 가까운 전투 노드까지 BFS 경로
    const byId = new Map(fm.nodes.map((n) => [n.id, n]))
    const combatNode = fm.nodes.find(
      (n) => n.content.type === 'encounter' && n.content.kind === 'combat',
    )!
    const prev = new Map<string, string | null>([[game.currentNodeId, null]])
    const q = [game.currentNodeId]
    while (q.length) {
      const cur = q.shift()!
      if (cur === combatNode.id) break
      for (const a of byId.get(cur)!.adjacent) if (!prev.has(a)) { prev.set(a, cur); q.push(a) }
    }
    const path: string[] = []
    for (let c: string | null = combatNode.id; c && c !== game.currentNodeId; c = prev.get(c) ?? null) path.unshift(c)

    // 시작 발화("새로운 모험이 시작되었다") 소화
    pump()
    expectIdleInvariant('시작')

    // 전투 노드까지 이동 (중간 노드 포함 — 각 이동 후 사이클 소화)
    for (const nodeId of path) {
      act(() => {
        useGameStore.getState().move(nodeId)
      })
      pump()
    }
    expectIdleInvariant('전투 조우')
    expect(useGameStore.getState().combat?.status).toBe('ongoing')

    // 몬스터 턴이면 자동 진행(450ms) 포함해 소화, 플레이어 턴까지 펌프
    for (let i = 0; i < 20 && useGameStore.getState().combat?.turn !== 'player'; i++) {
      act(() => {
        vi.advanceTimersByTime(500)
      })
      pump()
    }
    expectIdleInvariant('플레이어 턴 도달')
    // 패널은 마지막 발화를 유지해야 한다 — 인트로로 후퇴하면 안 된다 (스크린샷 A 재현 검증)
    const lastNarratable = [...useGameStore.getState().log]
      .reverse()
      .find((e) => e.channel === 'player' && e.kind !== 'input')!
    expect(panelText(), '패널이 마지막 발화를 유지해야 한다').toContain(
      formatNarration(plainText(lastNarratable)).slice(0, 8),
    )

    // 도망 — 성공할 때까지 (실패 시 잔여 1 AP → 대기로 턴을 넘기고 몬스터 턴 소화 후 재시도)
    for (let attempt = 0; attempt < 60 && useGameStore.getState().combat; attempt++) {
      const btn = (label: string) =>
        [...document.querySelectorAll('button')].find((b) => b.textContent!.includes(label))
      const flee = btn('도망친다')
      const wait = btn('대기한다')
      if (flee) {
        act(() => {
          flee.click()
        })
      } else if (wait) {
        act(() => {
          wait.click()
        })
      } else {
        act(() => {
          vi.advanceTimersByTime(500)
        })
      }
      pump(600)
    }
    expect(useGameStore.getState().combat).toBeNull()
    pump()
    // ── 리포트 재현 검증: 도망 성공 라인이 기록에 전달되고 패널에 유지되는가 ──
    expectIdleInvariant('도망 후')
    expect(panelText()).toContain('도망 성공')

    // 다음 노드 이동 — UI 키 경로(WASD)로 이동해야 도착 앰비언트 합성이 무장된다
    const curId = useGameStore.getState().game!.currentNodeId
    const curNode = byId.get(curId)!
    const nextId = curNode.adjacent[0]
    const t = byId.get(nextId)!
    const dc = t.grid.col - curNode.grid.col
    const dr = t.grid.row - curNode.grid.row
    const [code, key] = dr > 0 ? ['KeyW', 'w'] : dr < 0 ? ['KeyS', 's'] : dc < 0 ? ['KeyA', 'a'] : ['KeyD', 'd']
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { code, key, bubbles: true, cancelable: true }))
    })
    expect(useGameStore.getState().game!.currentNodeId).toBe(nextId)
    pump()
    expect(panelText(), '이동 후에도 도망 표시가 잔류하면 안 된다').not.toContain('도망 성공')
  }, 30000)
})
