// 특징 없는 노드의 씬 묘사 배분 게이트 (decisions/0022).
//
// 규칙(khai 2026-08-06): ① 전 맵 공용 3줄 ② 한번 노드에 배정된 줄은 바뀌지 않는다
// — 재방문했을 때 같은 멘트가 나와야 한다.
//
// ②를 상태 저장 없이 지키는 것이 이 모듈의 존재 이유다. 그래서 "같은 입력이면 같은 출력"을
// 시드 대량 주입으로 잠근다.

import { describe, expect, it } from 'vitest'
import { ambientIndexOf, ambientTextFor } from './ambient'

const TEXTS = ['먼지 쌓인 통로가 이어진다.', '눈에 걸리는 것이 없다.', '발소리만 낮게 울린다.']

/** 실제 맵의 노드 id 형태 — f<층>-n<번호> (core/exploration) */
function nodeIds(floors: number, perFloor: number): string[] {
  const out: string[] = []
  for (let f = 1; f <= floors; f++) for (let n = 0; n < perFloor; n++) out.push(`f${f}-n${n}`)
  return out
}

describe('ambientIndexOf — 결정론', () => {
  it('같은 노드는 언제나 같은 인덱스 (재방문 시 같은 멘트)', () => {
    for (const id of nodeIds(3, 15)) {
      const first = ambientIndexOf(id, 3)
      for (let again = 0; again < 50; again++) expect(ambientIndexOf(id, 3)).toBe(first)
    }
  })

  it('항상 후보 범위 안이다', () => {
    for (const id of nodeIds(3, 15)) {
      const i = ambientIndexOf(id, 3)
      expect(i).toBeGreaterThanOrEqual(0)
      expect(i).toBeLessThan(3)
    }
  })

  it('후보가 없으면 -1 — 호출자가 폴백으로 내려간다', () => {
    expect(ambientIndexOf('f1-n0', 0)).toBe(-1)
    expect(ambientIndexOf('f1-n0', -1)).toBe(-1)
  })

  // 3줄이 한 줄로 쏠리면 "매 씬 같은 문구"라는 원래 문제가 그대로 남는다
  it('맵 전체에서 세 줄이 모두 쓰인다 — 한쪽으로 쏠리지 않는다', () => {
    const ids = nodeIds(3, 15)
    const used = new Set(ids.map((id) => ambientIndexOf(id, 3)))
    expect(used.size).toBe(3)

    const counts = [0, 0, 0]
    for (const id of ids) counts[ambientIndexOf(id, 3)]++
    // 균등(15개)에서 크게 벗어나지 않는지만 본다 — 해시 분포에 정밀도를 요구하지 않는다
    for (const c of counts) expect(c).toBeGreaterThanOrEqual(ids.length / 6)
  })
})

describe('ambientTextFor — 후보 선택', () => {
  it('인덱스에 해당하는 줄을 돌려준다', () => {
    for (const id of nodeIds(1, 15)) {
      expect(ambientTextFor(id, TEXTS)).toBe(TEXTS[ambientIndexOf(id, 3)])
    }
  })

  it('후보가 없거나 비면 null — 구세이브·mock 실패 경로', () => {
    expect(ambientTextFor('f1-n0', undefined)).toBeNull()
    expect(ambientTextFor('f1-n0', [])).toBeNull()
  })

  it('공백뿐인 후보는 없는 것으로 본다 (부분 누락된 생성물)', () => {
    expect(ambientTextFor('f1-n0', ['  ', ''])).toBeNull()
    const partial = ['먼지 쌓인 통로가 이어진다.', '   ', '']
    for (const id of nodeIds(1, 15)) expect(ambientTextFor(id, partial)).toBe(partial[0])
  })
})
