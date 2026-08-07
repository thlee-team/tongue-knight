// @vitest-environment jsdom
// 씬 행동 노출 게이트 — 발화 진행 중에는 씬 행동(중앙 액션·인카운터 패널)이 화면에
// 없어야 한다 (DISPLAY-SPEC 1절: 대기열이 비어야 행동 가능). 처치 붕괴 연출 중에
// "떨어진 것을 줍는다"가 먼저 뜨던 회귀의 게이트 (ali 리포트 2026-08-07).
// 실드가 클릭을 삼키므로 오작동은 없었지만, 표시가 결과를 앞지르는 것이 결함이다.

import { cleanup, render } from '@testing-library/react'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { initializeGame } from '@/core/initializeGame'
import { createSeededRng } from '@/core/rng'
import type { GameState } from '@/core/types'
import GameScreen, { type NarrationVM } from './GameScreen'
import { deriveGameScreenVM, type DeriveGameScreenInput } from './deriveViewModel'

beforeAll(() => {
  // jsdom 폴리필 — ScenePanel의 스테이지 스케일 관측·모션 감소 질의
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

// globals 미사용 설정이라 자동 cleanup이 붙지 않는다 — 이전 케이스의 DOM이 남으면
// document 전역 조회가 그 버튼을 잡아 게이트를 통과시켜 버린다
afterEach(cleanup)

/** 현재 노드에 처치 드랍을 깔아 둔 상태 — 줍기 액션의 노출 근거 (RULES.md 7절) */
function stateWithTreasure(seed: number): GameState {
  const game = initializeGame({ rng: createSeededRng(seed), log: () => {} })
  const node = game.map[game.currentFloor - 1].nodes.find((n) => n.id === game.currentNodeId)!
  node.treasure = [{ id: 'i-ore', name: '수정 조각', type: 'normal', stackable: false }]
  return game
}

function baseInput(game: GameState): DeriveGameScreenInput {
  return {
    game,
    phase: 'explore',
    narrative: null,
    combat: null,
    freeAction: null,
    log: [],
    showDevLog: false,
    revealUpToId: Number.MAX_SAFE_INTEGER,
    playerHpAdjust: 0,
    monsterHpAdjust: 0,
    lingeringMonsterId: null,
    canMove: true,
    canPersuade: false,
    canAdvanceFloor: false,
    canRollDice: false,
    hasUnseenNotes: false,
    pendingRollDc: null,
  }
}

const narration = (over: Partial<NarrationVM> = {}): NarrationVM => ({
  text: '뭉투리를 쓰러뜨렸다!',
  instant: false,
  seq: 1,
  typing: false,
  awaitingNext: false,
  idle: true,
  onNext: () => {},
  ...over,
})

const noop = () => {}
const actions = {
  onMove: noop,
  onAction: noop,
  onFreeAction: noop,
  onRollDice: noop,
  onDeclineRoll: noop,
  onUseItem: noop,
  onNotesSeen: noop,
}

const buttonTexts = () => [...document.querySelectorAll('button')].map((b) => b.textContent ?? '')

describe('씬 행동 노출 게이트 — 발화 진행 중 숨김', () => {
  it('처치 연출(발화 진행) 중에는 줍기가 뜨지 않고, 유휴가 되면 나타난다', () => {
    const vm = deriveGameScreenVM(baseInput(stateWithTreasure(7)))
    expect(vm.scene.centerActions.map((a) => a.id)).toContain('pickup') // 뷰모델 근거는 존재

    // ③ 연출 재생 중 (idle 아님) — 화면에는 없어야 한다
    const view = render(
      <GameScreen vm={vm} narration={narration({ idle: false })} liveFx={{ event: null, seq: 0 }} actions={actions} onBack={noop} />,
    )
    expect(buttonTexts().some((t) => t.includes('떨어진 것을 줍는다'))).toBe(false)

    // 유휴 전환 — 같은 뷰모델로 버튼이 나타난다 (게이트가 표시 계층에만 걸린다는 확인)
    view.rerender(
      <GameScreen vm={vm} narration={narration({ idle: true })} liveFx={{ event: null, seq: 0 }} actions={actions} onBack={noop} />,
    )
    expect(buttonTexts().some((t) => t.includes('떨어진 것을 줍는다'))).toBe(true)
  })

  // 도착 발화가 없는 경로는 안전판(컨테이너 600ms)이 걷을 때까지 유휴와 베일이 공존한다
  // — 그동안 진행 인풋 실드가 없어 암전 화면 위 클릭이 버튼에 닿았다 (Codex 리뷰 P2 PR #58)
  it('유휴여도 이동 암전 중이면 씬 행동은 뜨지 않는다', () => {
    const vm = deriveGameScreenVM(baseInput(stateWithTreasure(21)))
    render(
      <GameScreen
        vm={vm}
        narration={narration({ idle: true })}
        liveFx={{ event: null, seq: 0 }}
        moveVeil
        actions={actions}
        onBack={noop}
      />,
    )
    expect(buttonTexts().some((t) => t.includes('떨어진 것을 줍는다'))).toBe(false)
  })
})
