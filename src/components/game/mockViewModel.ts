// 게임 화면 개발용 정적 목업 픽스처 — core 연동 전까지 GameScreen이 소비한다.
// 상황: 1층 중반, 전투 인카운터에서 고블린 설득을 진행 중인 장면.

import type { FloorMap } from '@/core/types'
import { computeAutoMapVM } from './mapLayout'
import type { GameScreenVM } from './viewModel'

// 손으로 쓴 소형 층 맵 — 메인 경로 6칸 + 브랜치 2개 (RULES.md 8절 구조와 동일한 형태)
const MOCK_FLOOR: FloorMap = {
  floor: 1,
  startNodeId: 'n0',
  endNodeId: 'n5',
  nodes: [
    { id: 'n0', adjacent: ['n1'], content: { type: 'start' }, treasure: [] },
    { id: 'n1', adjacent: ['n0', 'n2', 'n6'], content: { type: 'none' }, treasure: [] },
    {
      id: 'n2',
      adjacent: ['n1', 'n3'],
      content: { type: 'encounter', kind: 'combat', monsterId: 'm-goblin' },
      treasure: [],
    },
    {
      id: 'n3',
      adjacent: ['n2', 'n4', 'n8'],
      content: { type: 'description', followUp: { type: 'none' } },
      treasure: [],
    },
    { id: 'n4', adjacent: ['n3', 'n5'], content: { type: 'none' }, treasure: [] },
    { id: 'n5', adjacent: ['n4'], content: { type: 'end' }, treasure: [] },
    {
      id: 'n6',
      adjacent: ['n1', 'n7'],
      content: { type: 'none' },
      treasure: [{ id: 'i-key', name: '녹슨 열쇠' }],
    },
    {
      id: 'n7',
      adjacent: ['n6'],
      content: { type: 'encounter', kind: 'trap', trapId: 't-pit' },
      treasure: [],
    },
    { id: 'n8', adjacent: ['n3'], content: { type: 'none' }, treasure: [] },
  ],
}

const DISCOVERED = ['n0', 'n1', 'n6', 'n2']

export const MOCK_GAME_SCREEN_VM: GameScreenVM = {
  map: computeAutoMapVM(MOCK_FLOOR, DISCOVERED, 'n2', '입구 갱도'),
  scene: {
    locationLabel: '1층 입구 갱도',
    description:
      '낡은 갱도가 어둠 속으로 이어진다. 무너진 광차 옆에서 고블린이 곤봉을 만지작거리며 당신을 노려본다. 왼쪽에는 낡은 문이 보인다.',
    backgroundHint: '갱도 (1층 입구 갱도 배경 640×360)',
    monster: { monsterId: 'm-goblin', name: '고블린', spriteHint: '몬스터 스프라이트 128×128' },
    hotspots: [{ id: 'h-door', label: '낡은 문' }],
    moveTargets: [
      { nodeId: 'n1', label: '왔던 길' },
      { nodeId: 'n3', label: '어두운 통로' },
    ],
  },
  log: {
    objective: '광산의 몬스터 문제를 해결하라',
    entries: [
      { id: 'l1', kind: 'narration', text: '광차 선로를 따라 걷는다. 어둠 속에서 콧노래가 들린다.' },
      { id: 'l2', kind: 'event', text: '고블린이 튀어나왔다!' },
      { id: 'l3', kind: 'check-success', text: '[판정: 말빨] 성공 (14+0 ≥ 12)' },
      { id: 'l4', kind: 'narration', text: '고블린이 멈칫하며 당신의 말을 듣는다.' },
      { id: 'l5', kind: 'check-fail', text: '[판정: 말빨] 실패 (7+0 < 12)' },
      { id: 'l6', kind: 'narration', text: '고블린이 코웃음을 친다. "그 정도 말빨로 날 구워삶겠다고?"' },
    ],
  },
  status: {
    name: '혓바닥 전사',
    hp: 21,
    maxHp: 30,
    portrait: 'flustered',
    // 설득은 선택지가 아니라 자유행동 프롬프트로만 진행한다 (RULES.md 3·6절)
    choices: [
      { id: 'c-attack', label: '공격한다' },
      { id: 'c-flee', label: '도망친다' },
    ],
    freeAction: {
      enabled: true,
      remainingUses: 2,
      remainingRetries: 1,
      placeholder: '고블린을 설득할 말을 입력하세요…',
    },
  },
  notes: [
    '부하 고블린의 불평: "두목은 자기 노래 실력 얘기만 나오면 정신을 못 차려."',
    '광차 벽의 낙서: 두목의 옛 이름이 지워져 있다.',
  ],
  inventory: [
    { id: 'i-potion', name: '회복 물약', description: '허브 냄새가 난다', heal: 8 },
    { id: 'i-key', name: '녹슨 열쇠' },
    null,
    null,
    null,
    null,
  ],
}
