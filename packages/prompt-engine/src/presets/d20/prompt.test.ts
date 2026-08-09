// 서술 규약 섹션 게이트 — 문장 상한 + 줄 규정 (LORE.md 7절: 상한 4문장, 한 문장=한 줄,
// 줄당 30자·최대 4줄). 값은 룰셋에서 파생되므로 여기서도 주입해 확인한다.

import { describe, expect, it } from 'vitest'
import {
  adjudicationProcedureSection,
  d20StableSections,
  effectsChannelSection,
  gmIdentitySection,
  narrationSection,
  worldOperationSection,
} from './prompt'
import { d20Skills } from './skills'
import type { D20Ruleset } from './ruleset'

function rulesetWith(narration: D20Ruleset['narration']): D20Ruleset {
  return {
    id: 'test-d20',
    abilities: [{ key: 'tongue', label: '말빨' }],
    checks: [{ id: 'persuade', ability: 'tongue', label: '설득' }],
    modifier: { base: 10, divisor: 2 },
    dc: { min: 5, max: 30, bands: [{ dc: 15, label: '보통' }] },
    stateChange: { clamp: 5, numericKeys: ['hp'], objectKeys: ['items', 'flags'] },
    inventory: { slots: 6 },
    narration,
    freeAction: { uses: 3, retriesPerUse: 1 },
    features: { advantage: false, criticals: false, proficiency: false, conditions: false },
    resolution: ['해소는 인카운터를 끝내는 것이다.'],
    forbiddenConcepts: [],
    metaTerms: [],
  }
}

// GM 정체성 — 역할 프레임이 안정 구간의 우산이어야 개별 규약이 "왜"를 갖는다
// (khai 2026-08-06: 역할 인지 → 규칙에 없는 상황에서도 역할에 맞는 보간)
describe('gmIdentitySection — 역할 선언', () => {
  it('네 기능이 긍정형으로 선언된다', () => {
    const body = gmIdentitySection().body
    for (const duty of ['판정한다', '서술한다', '세계를 움직인다', '기억한다']) {
      expect(body).toContain(duty)
    }
    expect(body, '역할 경계 — 플레이어 주권').toContain('대신 정하지 않는다')
    expect(body, '기억 회로 명시 — flags·대화 이력').toContain('flags')
  })

  it('안정 구간 맨 앞에 선다 — 우산이 규약보다 먼저', () => {
    const sections = d20StableSections(
      rulesetWith({ maxSentences: 4, maxSentencesEvent: 4, maxLines: 4, maxLineChars: 30 }),
    )
    expect(sections[0].id).toBe('gm-identity')
  })
})

// 기억 독트린 — 회로(aux.flags·aux.dialogue)는 배선돼 있었지만 쓰라는 지침이 없었다.
// 판정은 과거를 읽고(2단계) 흔적을 남긴다(3단계) — "판정이 흔적을 남기지 않는 GM은
// GM이 아니다" (GM 역할 분석 인수, khai 2026-08-06)
describe('기억 독트린 — 판정 절차·flags 지침', () => {
  it('판정 절차가 dialogue·flags 읽기를 지시한다', () => {
    const body = adjudicationProcedureSection().body
    expect(body).toContain('dialogue')
    expect(body).toContain('flags')
    expect(body, '누적 반영 — 백지 재시작 금지').toContain('백지에서 시작하지 마라')
  })

  it('판정 절차가 갈래 effects에 흔적 기록을 지시한다', () => {
    expect(adjudicationProcedureSection().body).toContain('flags로 새겨라')
  })

  // 행동 대행 금지가 대사·선택에만 걸리고 **물건의 처분**에는 안 걸렸다 (실플레이 2026-08-07)
  it('행동 대행 금지에 물건의 처분이 포함된다', () => {
    expect(adjudicationProcedureSection().body).toContain('물건을 어떻게 했는지도 그 행동에 든다')
  })

  // 정산 공백 (decisions/0021) — 굴림 결과 통보 턴이 없으므로 갈래에 비워 둔 정산은
  // 영영 일어나지 않는다. 실플레이: 골드 거래가 승인됐는데 양 갈래 모두 effects 없음
  it('판정 절차가 갈래 정산을 서술과 함께 확정하라고 지시한다', () => {
    const body = adjudicationProcedureSection().body
    expect(body, '굴림 뒤 정정 기회 없음').toContain('이 자리에서 비워 둔 것은 영영 일어나지 않는다')
    expect(body, '판정에는 걸린 것이 있다').toContain('성공 갈래가 서술만 있고 세계는 그대로라면')
    expect(body, '대가는 양 갈래 모두 행방 확정').toContain('그 대가의 행방을 확정한다')
    expect(body, '무엇을 정할지는 재량, 정하는 것은 의무').toContain('아무것도 정하지 않는 것은 재량이 아니다')
  })

  // 실플레이 관찰(khai 2026-08-06): 같은 자유행동 3연속에 세 번 다 DC 10 승인.
  // 누적 반영 지시가 전부 대인 문법이라 사물·장소 반복에는 참조할 문장이 없었다
  it('누적 반영의 대상이 상대가 아니라 대상 일반이다 — 사물·장소 포함', () => {
    const body = adjudicationProcedureSection().body
    expect(body, '대인 한정 문법 잔존 금지').toContain('상대든 사물이든 장소든 같다')
    expect(body, '반복은 조건을 이어받는다').toContain('같은 대상에 같은 시도를 되풀이하면')
    expect(body, '완화 근거는 횟수가 아니라 달라진 조건').toContain('달라진 조건')
  })

  // 되풀이의 기본값은 거절이 아니라 상향이다 (khai 2026-08-06 실측 후 정정 —
  // GM이 2번째부터 곧장 거절했다. "여지 없음"의 잣대가 없어 첫 실패로 점프한 것)
  it('여지를 없애는 것은 되풀이가 아니라 대상의 실제 변화라고 못박는다', () => {
    const body = adjudicationProcedureSection().body
    expect(body, '되풀이의 기본 처리는 상향').toContain('난이도를 올려 받는다')
    expect(body, '여지의 잣대 — 사실이 아니라 변화').toContain(
      '여지를 없애는 것은 되풀이했다는 사실이 아니라 대상이 **실제로 변한 것**이다',
    )
    expect(body, '변화의 예 — 부서짐·닫힘·수단 파손·서술로 못박음').toContain('쓰던 수단이 망가졌거나')
    expect(body, '그 전까지는 막히지 않는다').toContain('어려워질 뿐 막히지 않는다')
  })

  it('흔적 기록 예시에 환경 사실이 포함된다 — flags가 대인 채널로 굳지 않게', () => {
    expect(adjudicationProcedureSection().body).toContain('손댄 것이 부서졌다')
    expect(
      effectsChannelSection(rulesetWith({ maxSentences: 4, maxSentencesEvent: 4, maxLines: 4, maxLineChars: 30 }))
        .body,
      'flags 대상은 사람만이 아니다',
    ).toContain('손댄 사물, 뒤진 자리')
  })

  it('flags 지침에 키 규약과 기억 회로가 실린다', () => {
    const body = effectsChannelSection(
      rulesetWith({ maxSentences: 4, maxSentencesEvent: 4, maxLines: 4, maxLineChars: 30 }),
    ).body
    expect(body, '키 규약 — 다음 턴 GM이 읽을 수 있는 형태').toContain('"대상-사실" 형태')
    expect(body, '생략 문구가 사회적 흔적 기록을 막지 않는다').toContain('관계·상황이 변했다면 flags는 남긴다')
  })
})

// 거절 잣대 — 물리적 불가능만으로는 개연성이 소진된 되풀이를 막지 못했다
// (khai 지침 2026-08-06: "논리적으로도 불가능하면 거절. GM이 다른 핑계를 대서
// 허락하지 않을 수도 있다"). 확대의 대가는 leverage 원칙과의 충돌이므로 경계도 함께 잰다
describe('거절 잣대 — 물리·논리·세계관 3축', () => {
  const body = adjudicationProcedureSection().body

  it('논리적 성립 불가가 독립 사유로 실린다', () => {
    expect(body).toContain('논리적으로 성립하지 않는')
    expect(body, '전제·수단·결과의 공백').toContain('전제·수단·결과 중 하나가 비어 있으면')
    // 되풀이 항목은 여지 소진 뒤로 좁혔다 — 거절 사유 "목록"은 조건 판단 없이
    // 자동 적용되기 쉬워, 첫 되풀이까지 이 항목으로 끌려 들어갔다 (실측)
    expect(body, '되풀이는 여지가 사라진 뒤에만 거절 사유').toContain('여지가 사라진 뒤에도 그대로 되풀이')
  })

  it('무모함은 여전히 거절 사유가 아니다 — leverage 원칙과의 경계', () => {
    expect(body, '희박함은 높은 DC로').toContain('승인하고 높은 난이도를 준다')
    expect(body, '가르는 선은 엉뚱함이 아니라 인과').toContain('세계 안에서 인과가 이어지면 억지스러워도 승인')
  })

  it('거절은 규칙 선언이 아니라 세계 안의 이유로 전달된다', () => {
    expect(body).toContain('세계의 사정')
    expect(body, '이유를 대는 재량').toContain('그 이유를 대는 것은 네 재량이다')
  })
})

// 세계 운용 — 권한을 적재적소에 쓰는 잣대 (khai 지침 2026-08-06, decisions/0019).
// 예시 앵커링 회피: 특정 세계 고유명사가 안정 구간에 박히면 커스텀 시나리오의
// 오염원이 된다 — 잣대는 자기 검문 질문과 동적 목록(props·forbidden) 앵커링으로만
describe('worldOperationSection — 권한 운용 잣대', () => {
  const body = worldOperationSection().body

  it('대가 — 소지 확인과 소모 정산, 조달 인정', () => {
    expect(body).toContain('소지(inventory)부터 확인')
    expect(body).toContain('소모(remove)')
    expect(body).toContain('주워 쓴 것으로 인정')
  })

  // 실플레이 2026-08-07: 소지품을 놓고 온 행동이 승인됐는데 소모 정산이 없었다.
  // 판단 축을 한 문장으로 못박는다 — 플레이어 입력은 대조할 수 없으므로(같은 물건을
  // "경고팻말"·"아까 그 팻말"로 부른다) 검증기가 아니라 프롬프트가 유일한 수단이다
  it('소모 판단 — 손을 떠났는가 하나로 가른다', () => {
    expect(body).toContain('손을 떠났는가')
    expect(body, '떠난 물건은 서술과 정산 둘 다').toContain('remove로 정산한다')
    // 남은 물건을 갈래에서 다시 꺼내면 stakesSettled가 정산을 요구해 오탐이 된다
    expect(body, '남은 물건은 갈래에서 다루지 않는다').toContain('다시 꺼내지 않는다')
    expect(body, 'type은 소모의 기준이 아니다').toContain('usable이냐 normal이냐는 이 판단과 무관')
  })

  // 2차 실플레이 2026-08-07: 플레이어가 "벽에 붙이며"라고 선언했는데 GM 서술이 "내밀며"로
  // 바뀌었다. 자기 서술 안에서는 규칙을 지킨 셈이라 소모가 안 나온다 — **행동을 축소해
  // 규칙을 빠져나간 것**. 판정 절차의 "행동을 대신 정하지 않는다"가 물건 처분에는 안 걸렸다
  it('처분은 플레이어가 정한다 — 서술로 축소해 소모를 피하지 못한다', () => {
    expect(body).toContain('처분은 플레이어가 정한다')
    expect(body, '플레이어가 쓴 동사를 그대로').toContain('쓴 동사를 그대로 받아라')
    expect(body, '축소는 정산 회피가 된다').toContain('정산을 피하는 길이 된다')
    expect(body, '거절·역제안은 열려 있다 — 막는 것은 조용한 축소뿐').toContain('조용히 축소하는 것만은 안 된다')
  })

  it('정합성 — 세계관 밖은 물건·존재·개념·사건 전부 거절 (인어족 케이스)', () => {
    expect(body).toContain('물건이든 존재든 개념이든 사건이든')
    expect(body, '조력자 선언도 거절 사유').toContain('없던 조력자')
    expect(body, '자기 검문 질문 형태').toContain('있을 법한가')
  })

  it('탐험 응답 — 암시는 가중치일 뿐 트리거 조건이 아니다', () => {
    expect(body, '맨바닥 삽질도 유효').toContain('아무 암시 없는 맨바닥이라도 시도는 유효하다')
    expect(body, '무응답도 판정').toContain('그 역시 판정이다')
  })

  // 실플레이 2026-08-09 ①: "나갈래" 승인의 성공 갈래가 퇴장을 서술하고 ending을 싣지
  // 않았다 — flags만 남고 상태는 시작 노드 그대로. 이후 모든 턴이 "포기한 플레이어"와
  // 모순 속에서 진행된다. 일반 원칙("서술에 쓴 변화는 effects로도")은 상주 중이었고
  // 종결→ending 매핑이 비어 있었다. 이탈 자체를 거절시키는 안은 기각 — 걸어 나가는 것은
  // 거절 잣대 3축(물리·논리·세계관) 어디에도 안 걸린다
  it('퇴장·종결 — 떠남은 승인 대상이고, 종결 서술은 ending 정산이 필수다', () => {
    expect(body).toContain('퇴장·종결')
    expect(body, '이탈은 거절 사유가 아니다').toContain('던전을 떠나겠다는 시도도 유효한 행동이다')
    expect(body, '종결 서술 → ending 매핑').toContain('ending이 그 정산이다')
    expect(body, '서술만으로 끝내기 금지').toContain('정산 누락')
  })

  // 실플레이 2026-08-09 ②: 잠든 소품 몬스터(서술로만 존재)의 주머니 뒤지기 실패가
  // 서술로만 끝났다 — 위험 실체화(spawn)도 흔적(flags)도 없었다. 당부("실패 갈래일수록
  // 빠뜨리기 쉽다")는 생성 중 소비되므로 갈래 완성 후 검문 질문을 점검 지점으로 둔다.
  // "표현 못 하면 예외" 조항은 도피로가 되어 기각 — 최후 그릇은 flags다
  it('정산 검문 — 갈래 완성 후 자기 검문, 위협 실체화는 spawn, 최후 그릇은 flags', () => {
    expect(body).toContain('정산 검문')
    expect(body, '검문 질문 형태').toContain('effects에 없는 것이 있는가')
    expect(body, '위협 실체화 → spawn 매핑').toContain('spawn-encounter가 그 정산이다')
    expect(body, '예외 조항 대신 flags가 최후 그릇').toContain('flags로라도 새겨라')
  })

  it('역제안 — reject가 아니라 조건을 다시 매긴 approve (khai 정정)', () => {
    expect(body).toContain('조건을 다시 매겨 **승인**하라')
    expect(body, '파기 선택은 플레이어 몫').toContain('굴리지 않으면 거래는 없던 일이다')
    expect(body, '대가 팔레트는 사례 둘이 아니라 권한 전체').toContain('effects 목록 전부')
  })

  it('세계 고유명사 예시가 없다 — 커스텀 시나리오 오염 방지 (effects 규약·스킬 포함)', () => {
    // 셀프리뷰 확장: 원칙(K1)보다 먼저 쓴 기억 독트린(I2·I3)의 예시 키가 '깽'을
    // 쓰고 있었다 — 잣대는 상주 텍스트 전체(안정 구간 + 스킬 본문)에 적용된다
    const surfaces: [string, string][] = [
      ['worldOperationSection', body],
      [
        'effectsChannelSection',
        effectsChannelSection(rulesetWith({ maxSentences: 4, maxSentencesEvent: 4, maxLines: 4, maxLineChars: 30 }))
          .body,
      ],
      ...d20Skills(rulesetWith({ maxSentences: 4, maxSentencesEvent: 4, maxLines: 4, maxLineChars: 30 })).map(
        (s): [string, string] => [`skill:${s.id}`, s.body],
      ),
    ]
    for (const [where, text] of surfaces) {
      for (const noun of ['곡괭이', '광산', '광차', '소금', '계산기', '인어', '깽']) {
        expect(text, `${where}에 "${noun}" 고정 예시 금지`).not.toContain(noun)
      }
    }
  })

  it('안정 구간에서 effects 규약 바로 뒤에 선다 — "effects 목록"을 참조하므로', () => {
    const ids = d20StableSections(
      rulesetWith({ maxSentences: 4, maxSentencesEvent: 4, maxLines: 4, maxLineChars: 30 }),
    ).map((s) => s.id)
    expect(ids.indexOf('world-operation')).toBe(ids.indexOf('effects-channel') + 1)
  })

  it('판정 절차가 세계관 밖 거절·역제안과 연결된다', () => {
    const procedure = adjudicationProcedureSection().body
    expect(procedure).toContain('능력·물건·존재·사건')
    expect(procedure).toContain('역제안')
  })
})

describe('narrationSection — 줄 규정 (LORE 7절)', () => {
  it('한 줄 한 문장·줄 수·줄 길이 규정이 실린다', () => {
    const body = narrationSection(
      rulesetWith({ maxSentences: 4, maxSentencesEvent: 4, maxLines: 4, maxLineChars: 30 }),
    ).body
    expect(body).toContain('한 줄에 한 문장')
    expect(body).toContain('최대 4줄')
    expect(body).toContain('30자 이내')
  })

  it('사건 상한이 평시와 같으면 별도 수치 없이 "예외가 아니다"로 쓴다', () => {
    const body = narrationSection(
      rulesetWith({ maxSentences: 4, maxSentencesEvent: 4, maxLines: 4, maxLineChars: 30 }),
    ).body
    expect(body).toContain('예외가 아니다')
    expect(body).not.toContain('문장이 상한이다')
  })

  it('사건 상한이 다르면 그 수치를 명시한다', () => {
    const body = narrationSection(
      rulesetWith({ maxSentences: 3, maxSentencesEvent: 5, maxLines: 5, maxLineChars: 30 }),
    ).body
    expect(body).toContain('5문장이 상한이다')
  })
})
