// 특징 없는 노드의 씬 묘사 배분 — 스펙 게이트 (RULES.md 8절 "특이사항 없는 노드의 씬 묘사",
// decisions/0022. 게이트 방식은 decisions/0004).
//
// RULES 8절이 요구하는 것:
//   ① 전 맵 공용 3줄을 core가 **노드 ID에서 결정론적으로** 배분한다 (배정은 저장하지 않는다)
//   ② 같은 노드는 재방문·되감기·이어하기에서 **항상 같은 줄**을 쓴다
//   ③ 각 줄은 한 줄·30자 이내이고 서로 다르다 — 어긴 줄은 채택 시점에 버린다
//   ④ 유효한 줄이 3개 미만이면 호출자가 준비된 문구로 메운다 (여기서는 "고를 것 없음"까지)
//
// ②는 저장 없이 지켜야 하므로 실제 생성 맵의 노드 ID를 시드 대량 주입해 잠근다.

import { describe, expect, it } from 'vitest'
import { generateFloorMap } from './mapGenerator'
import { createSeededRng } from './rng'
import { AMBIENT_COUNT, ambientIndexOf, ambientTextFor, sanitizeAmbient } from './ambient'

const TEXTS = ['먼지 쌓인 통로가 이어진다.', '눈에 걸리는 것이 없다.', '발소리만 낮게 울린다.']
/** LORE 7절 줄 상한 (룰셋 narration.maxLineChars와 같은 값) */
const MAX_LINE = 30

/** 실제 맵의 노드 id 형태 — f<층>-n<번호> (core/exploration) */
function nodeIds(floors: number, perFloor: number): string[] {
  const out: string[] = []
  for (let f = 1; f <= floors; f++) for (let n = 0; n < perFloor; n++) out.push(`f${f}-n${n}`)
  return out
}

/** 절차 생성이 실제로 만드는 노드 ID 전부 (시드 주입) */
function generatedNodeIds(seed: number): string[] {
  const out: string[] = []
  for (const floor of [1, 2, 3] as const) {
    const { map } = generateFloorMap(createSeededRng(seed), floor)
    for (const node of map.nodes) out.push(node.id)
  }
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

  // RULES 8절 ①② — 실제 절차 생성이 만드는 ID로 잰다. 시드마다 노드 수·배치가 달라지므로
  // 손으로 만든 ID 목록만으로는 생성기 변경(ID 규칙 변화)을 놓친다
  it('절차 생성 맵 전수(시드 200판)에서 결정론·범위·전 줄 사용이 유지된다', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const ids = generatedNodeIds(seed)
      expect(ids.length, `seed=${seed} 노드가 생성되지 않음`).toBeGreaterThan(0)
      const used = new Set<number>()
      for (const id of ids) {
        const i = ambientIndexOf(id, AMBIENT_COUNT)
        expect(i, `seed=${seed} ${id} 범위 밖`).toBeGreaterThanOrEqual(0)
        expect(i, `seed=${seed} ${id} 범위 밖`).toBeLessThan(AMBIENT_COUNT)
        expect(ambientIndexOf(id, AMBIENT_COUNT), `seed=${seed} ${id} 재호출 불일치`).toBe(i)
        used.add(i)
      }
      // 한 판(22~32칸)에서 세 줄이 모두 등장해야 "나눠 쓴다"가 성립한다
      expect(used.size, `seed=${seed} 쓰인 줄이 ${used.size}종뿐`).toBe(AMBIENT_COUNT)
    }
  })
})

// RULES 8절 ③ — 스키마 description은 런타임 제약이 아니다. 규약을 어긴 생성물이
// 그대로 채택되면 반복 문제가 재현되거나 나레이션 패널이 깨진다 (Codex 리뷰 P1 PR #48)
describe('sanitizeAmbient — 채택 전 정제', () => {
  it('규약을 지킨 줄은 순서대로 통과한다', () => {
    expect(sanitizeAmbient(TEXTS, MAX_LINE)).toEqual(TEXTS)
  })

  it('중복은 버린다 — 같은 문장 3개면 나눠 쓰는 의미가 없다', () => {
    const same = ['눈에 걸리는 것이 없다.', '눈에 걸리는 것이 없다.', '눈에 걸리는 것이 없다.']
    expect(sanitizeAmbient(same, MAX_LINE)).toEqual(['눈에 걸리는 것이 없다.'])
  })

  it('30자를 넘긴 줄은 버린다 (LORE 7절)', () => {
    const long = '가'.repeat(MAX_LINE + 1)
    expect(sanitizeAmbient([long, ...TEXTS], MAX_LINE)).toEqual(TEXTS)
  })

  it('개행은 한 줄로 합쳐 살려 본다 — 합친 뒤에도 길면 버린다', () => {
    expect(sanitizeAmbient(['먼지가 쌓여 있다.\n빈 통로다.'], MAX_LINE)).toEqual(['먼지가 쌓여 있다. 빈 통로다.'])
    expect(sanitizeAmbient([`${'가'.repeat(20)}\n${'나'.repeat(20)}`], MAX_LINE)).toEqual([])
  })

  it('빈 값·문자열 아닌 값·undefined를 걸러낸다', () => {
    expect(sanitizeAmbient(['  ', '', null, 3, TEXTS[0]] as unknown[], MAX_LINE)).toEqual([TEXTS[0]])
    expect(sanitizeAmbient(undefined, MAX_LINE)).toEqual([])
  })

  // ④ 정제 결과가 모자라면 호출자(llmGmClient missingOf)가 준비된 문구로 메운다.
  // 여기서는 "고를 것이 없다"까지가 계약이다
  it('정제로 다 걸러지면 배분이 폴백으로 내려간다', () => {
    const junk = ['가'.repeat(MAX_LINE + 1), '  ']
    const usable = sanitizeAmbient(junk, MAX_LINE)
    expect(usable).toEqual([])
    expect(ambientTextFor('f1-n3', usable)).toBeNull()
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
