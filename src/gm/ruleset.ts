// tongue-knight 룰셋 팩 — RULES.md를 프롬프트 엔진이 읽을 수 있는 형태로 옮긴 것.
//
// 이 파일은 **규칙의 출처가 아니다.** 출처는 RULES.md이고 여기는 그 사본이다.
// 값을 바꾸려면 RULES.md를 먼저 고친다. 절 번호를 주석으로 달아 대조 가능하게 둔다.

import type { D20Ruleset } from '@tongue-knight/prompt-engine/presets/d20'
import { STARTING_GOLD } from '@/core/initializeGame'
import {
  CREATED_EFFECT_MAX,
  DEFAULT_STACK_LIMIT,
  ITEM_CATALOG,
  ITEM_DESC_MAX_CHARS,
  type ItemDef,
} from '@/core/itemCatalog'
import { STAT_LABELS } from '@/core/log'

/**
 * 품목 줄에 붙일 설명 — 회복량 표기로 담기지 않는 것만 쓴다 (RULES.md 7절).
 *
 * 능력치 영구 상승 품목에는 **지급 기준까지 적는다** (khai 2026-08-07). GM이 줄 수 있는
 * 물건이지만 판을 통째로 기울이는 값이라, 목록에 이름만 있으면 흔한 보상으로 쓰인다 —
 * 획득 난이도가 이 품목의 밸런스 장치다
 */
function catalogNote(def: ItemDef): string | undefined {
  if (def.useKind !== 'stat' || !def.useStat) return undefined
  return `쓰면 ${STAT_LABELS[def.useStat]}이 영구히 ${def.effect} 오른다. 판을 기울이는 물건이라 흔하게 주지 않는다 — 값비싼 대가를 치렀거나 어려운 성취를 이뤘을 때만`
}

export const TONGUE_KNIGHT_RULESET: D20Ruleset = {
  id: 'tongue-knight',

  // RULES.md 1절 — 스탯 5종. 살펴보기 공개 범위(3절)에서 말빨·운은 비공개다.
  abilities: [
    { key: 'vitality', label: '생명력 — 최대 HP' },
    { key: 'attack', label: '공격력 — 공격 굴림 수정치' },
    { key: 'defense', label: '방어력 — 피해에서 원값 그대로 감산' },
    { key: 'tongue', label: '말빨 — 교섭·설득·함정 해제', hidden: true },
    { key: 'luck', label: '운 — 함정 회피', hidden: true },
  ],

  // RULES.md 2절 — 판정별 지정 스탯. 지각 판정은 없다 (5절 — 함정은 진입 즉시 발견).
  checks: [
    { id: 'negotiation', ability: 'tongue', label: '교섭·설득' },
    { id: 'trapDisarm', ability: 'tongue', label: '함정 해제' },
    { id: 'trapEvade', ability: 'luck', label: '함정 회피' },
  ],

  // RULES.md 2절 — ⌊(stat − 10) / 2⌋, 음수 가능
  modifier: { base: 10, divisor: 2 },

  // RULES.md 2절 — DC 1~30. 밴드는 RULES에 없어 SRD 난이도 표를 캘리브레이션 기준으로 쓴다
  // (docs/GM-ENGINE.md 7절 화이트리스트 — 밴드만 참조, 원문 규칙은 주입하지 않는다).
  dc: {
    min: 1,
    max: 30,
    bands: [
      { dc: 5, label: '아주 쉬움 — 웬만하면 된다' },
      { dc: 10, label: '쉬움 — 조금만 신경 쓰면 된다' },
      { dc: 15, label: '보통 — 실력이 필요하다' },
      { dc: 20, label: '어려움 — 잘하는 사람도 자주 실패한다' },
      { dc: 25, label: '매우 어려움 — 운이 따라야 한다' },
      { dc: 30, label: '거의 불가능 — 기적에 가깝다' },
    ],
  },

  // RULES.md 10절 — 스탯(HP 포함) 변화 클램프 ±5
  stateChange: {
    clamp: 5,
    numericKeys: ['hp', 'vitality', 'attack', 'defense', 'tongue', 'luck'],
    objectKeys: ['items', 'flags'],
  },

  // RULES.md 7절 — 인벤토리 6칸
  inventory: { slots: 6 },

  // RULES.md 7절 재화 — 골드는 items 채널을 타는 스택 아이템 (khai 결정 2026-08-05, 기획: ali)
  currency: {
    name: '골드',
    startingAmount: STARTING_GOLD,
    guidance: [
      '골드는 교섭 재료다 — 뇌물·거래·통행료 등으로 소비를 유도하라. 소액(1~5골드)이 기본 단위다.',
      '골드를 받으면 반드시 effects items remove로 회수를 적는다. 서술로만 받으면 소지금은 줄지 않는다.',
      '골드 대가로 판정 없이 통과·양보를 내줄 수 있다 — 값을 치른 해결은 정당한 해결이다.',
    ],
  },

  // RULES.md 7절 — 사전 정의 카탈로그 (출처: src/core/items.json — 여기서 파생, 복사 아님)
  itemCatalog: ITEM_CATALOG.map((def) => ({
    name: def.name,
    type: def.type,
    effect: def.effect,
    maxCount: def.maxCount,
    note: catalogNote(def),
  })),

  // RULES.md 7절 — 창작 아이템의 정의는 GM이 쓴다 (khai 결정 2026-08-07, decisions/0025).
  // 한계값은 전부 core에서 가져온다 — 클램프하는 쪽과 요구하는 쪽이 같은 값을 봐야 한다
  itemCreation: {
    descMaxChars: ITEM_DESC_MAX_CHARS,
    effectMax: CREATED_EFFECT_MAX,
    stackLimit: DEFAULT_STACK_LIMIT,
  },

  // LORE.md 7절 — 상한 4문장(사건 포함 통일), 한 문장=한 줄, 줄당 30자·최대 4줄.
  // 줄 규정은 나레이션 패널 실측(최소 폭 텍스트 컬럼 ~36자·최소 높이 4줄)에서 왔다 —
  // 30자를 넘기면 소프트랩으로 5줄이 되어 줄 상한이 무의미해진다
  narration: { maxSentences: 4, maxSentencesEvent: 4, maxLines: 4, maxLineChars: 30 },

  // RULES.md 3절 — 자유행동 3회, 각 사용마다 재시도 2회
  freeAction: { uses: 3, retriesPerUse: 2 },

  // RULES.md 2·4절 — 크리티컬 없음. 나머지도 이 게임에 존재하지 않는다.
  features: { advantage: false, criticals: false, proficiency: false, conditions: false },

  // RULES.md 2·4·5절
  resolution: [
    '판정: d20 + ⌊(지정 스탯 − 10) / 2⌋ 가 DC 이상이면 성공. 성공/실패 2단계뿐이고 크리티컬은 없다.',
    '공격: 명중 판정 없이 한 번만 굴린다. 공격치 A = d20 + ⌊(공격력 − 10) / 2⌋, 피해 B = A − 피격자 방어력.',
    'B가 0 이하면 회피(피해 없음), 0보다 크면 그만큼 피해. 방어력은 수정치 공식을 타지 않고 원값 그대로 뺀다.',
    '주도권: 전투 시작 시 양쪽이 동시에 굴려 큰 쪽이 주도권을 잡는다. 동점이면 차이가 날 때까지 다시 굴린다.',
    '함정: 진입하면 판정 없이 발견한다. 해제 시도(실패 시 회피 없이 즉시 피해) 또는 조심히 통과(회피 판정)를 선택한다.',
    '교섭: 승인하더라도 주사위에 성공해야 최종 성공이다. 말빨이 수정치로 붙는다.',
  ],

  // 이 룰셋에 없는 개념 — SRD 참조 자료 쪽 규칙이 새어 들어오는 것을 막는다.
  // 판정 맥락 어구로 좁혀 일반 서술("민첩하게 피했다")의 오탐을 피한다.
  forbiddenConcepts: [
    '어드밴티지',
    '디스어드밴티지',
    '크리티컬',
    '치명타',
    '숙련 보너스',
    '내성 굴림',
    '힘 판정',
    '민첩 판정',
    '건강 판정',
    '지능 판정',
    '지혜 판정',
    '매력 판정',
  ],

  // LORE.md 7절 — 분위기를 깨는 메타 발언 금지
  metaTerms: ['DC', 'd20', '주사위', '플레이어', '스탯', '판정 굴림', 'JSON', 'AI', '프롬프트'],
}
