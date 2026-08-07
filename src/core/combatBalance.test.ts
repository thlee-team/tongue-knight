// 전투 밸런스 스펙 게이트 (RULES.md 1·4절, decisions/0027 — khai 2026-08-07)
//
// 밸런싱은 수치라서 "왜 이 값인가"가 코드에 안 남는다. 이 파일이 그 자리다 —
// 실플레이 증상("몬스터한테 잘못 맞으면 두 대에 끔살")에서 출발한 결정 세 개를
// 각각 게이트로 잠근다:
//   ① 플레이어 방어력 1 → 6   (피해 스케일을 내리는 유일한 실효 레버)
//   ② 몬스터 공격력 8~12 → 6~14 (살펴보기로 읽는 공격력에 의미를 준다)
//   ③ 플레이어 피해·몬스터 생명력은 불변 (처치 속도는 건드리지 않는다)
//
// 피해 분포는 **실제 resolveAttack에 20면을 전수로 통과시켜** 얻는다. 공식을 여기
// 베껴 쓰면 구현이 바뀌어도 게이트가 웃으며 통과한다 (죽은 게이트).

import { describe, expect, it } from 'vitest'
import { resolveAttack } from './combat'
import { createBalancedMonster } from './contentPlacement'
import { initializeGame } from './initializeGame'
import { createSeededRng } from './rng'

/** 굴림 n이 나오도록 고정한 RNG — rollD20 = randomInt(rng,1,20) = 1 + ⌊rng()×20⌋ */
const fixedRoll = (n: number) => () => (n - 1) / 20

interface Profile {
  /** 20면 전수의 평균 피해 */
  avg: number
  /** 최대 피해 (자연 20) */
  max: number
  /** 무피해(회피)로 끝나는 눈의 비율 */
  zeroRate: number
}

/** 공격력 대 방어력의 피해 분포 — 20면을 전수로 실제 공식에 통과시킨다 */
function profile(attack: number, defense: number): Profile {
  const damages: number[] = []
  for (let roll = 1; roll <= 20; roll++) {
    const result = resolveAttack(fixedRoll(roll), attack, defense)
    expect(result.roll).toBe(roll) // RNG 고정이 실제로 그 눈을 냈는지 — 게이트의 전제
    damages.push(result.damage)
  }
  return {
    avg: damages.reduce((sum, d) => sum + d, 0) / damages.length,
    max: Math.max(...damages),
    zeroRate: damages.filter((d) => d === 0).length / damages.length,
  }
}

/** 절차 생성 몬스터의 스탯 범위 (contentPlacement) — 게이트가 참조하는 설계 상수 */
const MONSTER_ATTACK = { min: 6, max: 14 }
const MONSTER_VITALITY = { min: 8, max: 15 }
const MONSTER_DEFENSE = { min: 0, max: 2 }

describe('전투 밸런스 (RULES.md 1·4절 — decisions/0027)', () => {
  const player = initializeGame({ rng: createSeededRng(1), log: () => {} }).player

  it('① 방어력이 피해 스케일의 실효 레버다 — 1점당 효과가 공격력의 2배 (4절 원값 감산)', () => {
    // 4절: 방어력은 수정치 공식을 타지 않고 **원값 그대로** 감산된다 → 1점 = 피해 1.
    // 공격력은 ⌊(stat−10)/2⌋를 타므로 2점을 올려야 피해 1 → 1점 = 피해 0.5.
    // "몬스터가 너무 아프다"를 몬스터 공격력이 아니라 플레이어 방어력으로 푼 근거다
    const defenseStep = profile(10, 5).avg - profile(10, 6).avg
    const attackStep = (profile(12, 6).avg - profile(10, 6).avg) / 2
    expect(defenseStep).toBeGreaterThanOrEqual(attackStep * 1.8)
  })

  it('① 플레이어 방어력은 6 — 최강 몬스터에게도 평균 4대 이상 버틴다 (1절 고정 스탯)', () => {
    expect(player.stats.defense).toBe(6)

    const worst = profile(MONSTER_ATTACK.max, player.stats.defense)
    // 평균 피해가 최대 HP의 1/4을 넘지 않는다 — 넘으면 3대 컷이라 회복이 따라가지 못한다
    expect(worst.avg).toBeLessThanOrEqual(player.stats.vitality / 4)
    expect(Math.floor(player.stats.vitality / worst.avg)).toBeGreaterThanOrEqual(4)
    // 한 대 최대 피해가 최대 HP의 60% 미만 — 만피에서 한 대에 반 이상 날아가지 않는다.
    // (두 대 사망이 산술적으로 불가능하진 않다: 최강 몬스터가 자연 20을 연속으로 내면
    //  16+16=32 > 30. 그 확률이 1/400인 것과 이전 공식의 6%인 것은 자릿수가 다르다)
    expect(worst.max).toBeLessThan(player.stats.vitality * 0.6)
  })

  it('① 방어 태세(+5)가 실효를 갖는다 — 무피해가 2배, 평균 피해는 반토막 (4절)', () => {
    // 방어력 1 시절엔 태세를 켜도 1 → 6이라 체감이 없었다. 6 → 11이면 태세가 실제로
    // 턴을 사는 선택지가 된다 (2 AP를 쓸 이유). 기준은 가장 아픈 상대
    const bare = profile(MONSTER_ATTACK.max, player.stats.defense)
    const braced = profile(MONSTER_ATTACK.max, player.stats.defense + 5)
    // 태세 없이도 일부 눈은 튕겨야 한다 — 기본 방어력이 최강 몬스터 앞에서 무피해를
    // 한 눈도 못 만들면(방어력 1 시절이 그랬다) 방어 스탯이 죽은 것이다
    expect(bare.zeroRate).toBeGreaterThan(0)
    expect(braced.zeroRate).toBeGreaterThanOrEqual(bare.zeroRate * 2)
    expect(braced.avg).toBeLessThanOrEqual(bare.avg * 0.6)
  })

  it('② 몬스터 공격력은 6~14 — 살펴보기로 읽는 값이 판단 재료가 된다 (3절 공개 항목)', () => {
    const seen = new Set<number>()
    for (let seed = 0; seed < 500; seed++) {
      const stats = createBalancedMonster(createSeededRng(seed), `m-${seed}`).stats
      const ctx = `seed=${seed}`
      expect(stats.attack, ctx).toBeGreaterThanOrEqual(MONSTER_ATTACK.min)
      expect(stats.attack, ctx).toBeLessThanOrEqual(MONSTER_ATTACK.max)
      seen.add(stats.attack)
    }
    // 양 끝이 실제로 나와야 범위를 넓힌 의미가 있다 (하한만 나오면 그냥 약체 일색)
    expect(seen.has(MONSTER_ATTACK.min)).toBe(true)
    expect(seen.has(MONSTER_ATTACK.max)).toBe(true)
  })

  it('② 약체와 강체의 평균 피해가 2 이상 갈린다 — 8~12(차 1.5)로는 안 갈렸다', () => {
    const weak = profile(MONSTER_ATTACK.min, player.stats.defense)
    const strong = profile(MONSTER_ATTACK.max, player.stats.defense)
    expect(strong.avg - weak.avg).toBeGreaterThanOrEqual(2)
    // 최대 피해도 함께 갈린다 — "저 녀석은 한 방이 크다"가 성립해야 정보 게임이 산다
    expect(strong.max - weak.max).toBeGreaterThanOrEqual(4)
  })

  it('② 보스의 위압은 버티는 힘에서 온다 — 한 방은 일반 몬스터 상한을 안 넘는다 (9절)', () => {
    // 셀프리뷰에서 잡은 회귀: 공격력 상한을 12 → 14로 넓히면서 보스(14)가 일반 몬스터
    // 최강과 **같은 값**이 됐다. 보스를 더 아프게 만드는 건 답이 아니다 — 16이면
    // 평균 7.7이라 3대 컷이고 6턴짜리 보스전이 성립하지 않는다. 보스는 생명력·방어력,
    // 즉 **길이**로 갈라야 한다. 이 게이트가 그 방향을 고정한다
    const state = initializeGame({ rng: createSeededRng(1), log: () => {} })
    const boss = state.monsters[state.boss.monsterId]

    expect(boss.stats.attack).toBeLessThanOrEqual(MONSTER_ATTACK.max)
    expect(boss.stats.vitality).toBeGreaterThan(MONSTER_VITALITY.max * 2)
    expect(boss.stats.defense).toBeGreaterThan(MONSTER_DEFENSE.max)

    // 보스 앞에서도 평균 4대 이상 버틴다 — 일반 몬스터와 같은 잣대
    const hit = profile(boss.stats.attack, player.stats.defense)
    expect(Math.floor(player.stats.vitality / hit.avg)).toBeGreaterThanOrEqual(4)
    expect(hit.max).toBeLessThan(player.stats.vitality * 0.6)
  })

  it('③ 플레이어 피해·몬스터 생명력은 그대로 — 처치는 여전히 1~2방 (밸런싱 범위 밖)', () => {
    const seen = { vitality: new Set<number>(), defense: new Set<number>() }
    for (let seed = 0; seed < 500; seed++) {
      const stats = createBalancedMonster(createSeededRng(seed), `m-${seed}`).stats
      const ctx = `seed=${seed}`
      expect(stats.vitality, ctx).toBeGreaterThanOrEqual(MONSTER_VITALITY.min)
      expect(stats.vitality, ctx).toBeLessThanOrEqual(MONSTER_VITALITY.max)
      expect(stats.defense, ctx).toBeGreaterThanOrEqual(MONSTER_DEFENSE.min)
      expect(stats.defense, ctx).toBeLessThanOrEqual(MONSTER_DEFENSE.max)
      seen.vitality.add(stats.vitality)
      seen.defense.add(stats.defense)
    }
    expect(seen.vitality.size).toBeGreaterThan(1)
    expect(seen.defense.size).toBeGreaterThan(1)

    // 평균 방어력의 몬스터를 상대로 한 방 평균이 평균 생명력의 절반 이상 → 2방 이내 처치
    const midDefense = (MONSTER_DEFENSE.min + MONSTER_DEFENSE.max) / 2
    const midVitality = (MONSTER_VITALITY.min + MONSTER_VITALITY.max) / 2
    expect(profile(player.stats.attack, midDefense).avg).toBeGreaterThanOrEqual(midVitality / 2)
  })
})
