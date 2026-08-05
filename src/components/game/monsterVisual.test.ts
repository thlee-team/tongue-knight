// 몬스터 종 배정 게이트 (ART.md 종별 스프라이트 절) — 결정성·분포·에셋 정합

import { describe, expect, it } from 'vitest'
import { MONSTER_SPECIES, monsterVisualOf } from './monsterVisual'
import { MONSTER_SPRITES } from './gameAssets'

describe('monsterVisualOf — 종 배정 해시', () => {
  it('같은 id는 항상 같은 종·반전 (렌더 안정·세션 내 고정)', () => {
    for (const id of ['m-f1-n5', 'm-f2-n3', 'boss', 'spawn-1']) {
      expect(monsterVisualOf(id)).toEqual(monsterVisualOf(id))
    }
  })

  it('id 다수를 넣으면 6종이 모두 배정된다 (분포 확인)', () => {
    const seen = new Set<string>()
    for (let floor = 1; floor <= 3; floor++) {
      for (let node = 0; node < 40; node++) {
        seen.add(monsterVisualOf(`m-f${floor}-n${node}`).species)
      }
    }
    expect([...seen].sort()).toEqual([...MONSTER_SPECIES].sort())
  })

  it('배정된 종은 항상 스프라이트 맵에 존재한다 (gameAssets 정합)', () => {
    for (let i = 0; i < 100; i++) {
      const visual = monsterVisualOf(`m-any-${i}`)
      expect(MONSTER_SPRITES[visual.species]).toBeTruthy()
    }
  })
})
