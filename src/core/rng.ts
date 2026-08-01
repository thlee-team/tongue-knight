// 주입식 RNG — core 로직은 Math.random()을 직접 호출하지 않는다 (AGENTS.md 리뷰 규칙).

/** [0, 1) 난수를 반환하는 함수. 게임 코어는 항상 이 타입을 주입받는다. */
export type Rng = () => number

/** mulberry32 — 시드 재현 가능한 경량 PRNG */
export function createSeededRng(seed: number): Rng {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** min 이상 max 이하 정수 */
export function randomInt(rng: Rng, min: number, max: number): number {
  return min + Math.floor(rng() * (max - min + 1))
}
