// 룰셋 → 프롬프트 섹션. 안정 구간에 들어가므로 **입력이 같으면 바이트가 같아야 한다**
// (Object 순회 순서에 의존하지 않고 배열 순서만 쓴다).

import type { PromptSection } from '../../prompt/layers'
import type { D20Ruleset } from './ruleset'

/** d20 판정 절차 — GM의 역할 경계를 명시한다 */
export function adjudicationProcedureSection(): PromptSection {
  return {
    id: 'd20-procedure',
    title: '판정 절차',
    body: [
      '너는 규칙의 심판이지 결과의 결정자가 아니다. 매 판정은 아래 순서로만 처리한다.',
      '',
      '1. 제시된 행동이 이 세계에서 시도할 만한가를 판단한다 — 승인(approve) 또는 거절(reject).',
      '2. 승인했다면 어떤 능력치로 겨룰지와 난이도(DC)를 지정한다.',
      '3. 상황을 서술한다. **성공과 실패를 서술로 확정하지 않는다.** 주사위는 시스템이 굴린다.',
      '',
      '- 승인했는데 주사위를 요구하지 않는 것은 규칙 위반이다. 아주 쉬운 행동이면 낮은 DC를 주되 절차는 지킨다.',
      '- 거절했다면 주사위를 요구하지 않는다.',
      '- 판정 결과를 통보받은 뒤에만 성패를 확정해 서술할 수 있다.',
      '- 플레이어의 행동이나 선택을 대신 정하지 않는다.',
    ].join('\n'),
  }
}

/** 룰셋 요약 — 능력치·판정·해소 공식·상태 변화 한계 */
export function rulesetSection(r: D20Ruleset): PromptSection {
  const abilities = r.abilities.map((a) => `- ${a.key}: ${a.label}${a.hidden ? ' (비공개)' : ''}`)
  const checks = r.checks.map((c) => `- ${c.label}: ${c.ability}`)
  const off = (Object.keys(r.features) as (keyof typeof r.features)[]).filter((k) => !r.features[k])

  return {
    id: 'd20-ruleset',
    title: '규칙',
    body: [
      `판정은 20면 주사위 + 수정치가 난이도(DC) 이상이면 성공이다. 수정치는 ⌊(능력치 − ${r.modifier.base}) / ${r.modifier.divisor}⌋.`,
      '',
      '능력치:',
      ...abilities,
      '',
      '판정 종류와 사용 능력치:',
      ...checks,
      '',
      `DC 유효 범위: ${r.dc.min} ~ ${r.dc.max} (정수).`,
      '',
      '해소 규칙:',
      ...r.resolution.map((line) => `- ${line}`),
      '',
      `상태 변화는 한 번에 ±${r.stateChange.clamp}을 넘길 수 없다. 넘기면 승인되지 않는다.`,
      `인벤토리는 ${r.inventory.slots}칸이다.`,
      '',
      off.length > 0
        ? `이 게임에 존재하지 않는 규칙: ${off.join(', ')}. 언급하거나 적용하지 않는다.`
        : '',
    ]
      .filter((l) => l !== '')
      .join('\n'),
  }
}

/** 난이도 밴드 — DC 제시의 판 간 편차를 줄이는 캘리브레이션 기준 */
export function difficultyBandSection(r: D20Ruleset): PromptSection {
  return {
    id: 'd20-dc-bands',
    title: '난이도 기준',
    body: [
      'DC는 아래 기준에 맞춰 제시한다. 같은 난이도의 행동에는 매번 비슷한 DC를 준다.',
      '',
      ...r.dc.bands.map((b) => `- DC ${b.dc}: ${b.label}`),
    ].join('\n'),
  }
}

/** 출력 계약 — 호출자가 요구하는 기술 포맷 준수 */
export function outputContractSection(): PromptSection {
  return {
    id: 'output-contract',
    title: '출력 형식',
    body: [
      '지정된 JSON 스키마에 정확히 맞는 JSON 객체 하나만 출력한다.',
      '설명, 머리말, 코드펜스, 주석을 붙이지 않는다.',
      '스키마에 없는 필드를 추가하지 않는다.',
    ].join('\n'),
  }
}

/** 서술 규약 */
export function narrationSection(r: D20Ruleset): PromptSection {
  return {
    id: 'narration-rules',
    title: '서술 규약',
    body: [
      `평상시 서술은 ${r.narration.maxSentences}문장 이내, 새로운 장소·사건·전투 결과는 ${r.narration.maxSentencesEvent}문장 이내.`,
      '항상 플레이어가 다음 행동을 정할 수 있는 상태에서 끝맺는다.',
      r.metaTerms.length > 0
        ? `서술에 다음 용어를 노출하지 않는다: ${r.metaTerms.join(', ')}. 세계 안의 말로 표현한다.`
        : '',
    ]
      .filter((l) => l !== '')
      .join('\n'),
  }
}

/** 안정 구간에 넣을 d20 섹션 전체 (순서 고정) */
export function d20StableSections(r: D20Ruleset): PromptSection[] {
  return [
    outputContractSection(),
    adjudicationProcedureSection(),
    rulesetSection(r),
    difficultyBandSection(r),
    narrationSection(r),
  ]
}
