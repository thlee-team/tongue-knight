// 생성 파일 — scripts/capture-mock-fixtures.test.ts가 실호출 캡처를 증류해 덮어쓴다.
// 손으로 고치지 말 것. 원본 페어는 src/gm/fixtures/live-capture.json.
// 캡처: claude-sonnet-5 · 2026-08-07T09:58:43.492Z · 시드 2026

import type { MockContentPack } from '../fixtureContent'

export const MOCK_CONTENT: MockContentPack | null = {
  "meta": {
    "model": "claude-sonnet-5",
    "capturedAt": "2026-08-07T09:58:43.492Z",
    "scenario": "버려진 수정 광산. 반년 전부터 몬스터들이 자리를 잡고 나름의 질서로 광산을 \"운영\"한다.\n근무표도 있고 휴식 시간도 있지만 하는 짓은 대체로 엉성하다.\n이들을 이끄는 건 자칭 '광산장'이다. 부하들에게 일자리를 줬다고 진심으로 믿는다.\n주인공은 말로 먹고사는 떠돌이다. 검술은 형편없지만 혀는 잘 돌아간다. 마법은 이 세계에 없다."
  },
  "personas": [
    {
      "name": "곰팡탈",
      "role": "곡괭이 창고지기",
      "personality": "게으르고 투덜대지만 정 많음",
      "want": "오늘 근무를 대충 때우고 낮잠 자기",
      "weakness": "광산장에게 잘 보이고 싶어 안달임",
      "habit": "말끝마다 '아 귀찮아'를 붙인다",
      "flaw": "뭐든 3분 이상 집중을 못 한다",
      "traits": {
        "aggression": 2,
        "caution": 4,
        "whimsy": 7
      }
    },
    {
      "name": "뚜벅이 곤조",
      "role": "수레 운반꾼",
      "personality": "느긋하고 투덜대기 좋아하는 곱등이형 몬스터. 일은 하지만 최선을 다하진 않는다.",
      "want": "오늘 할당된 수레 두 대를 끌고 얼른 낮잠을 자러 가고 싶다",
      "weakness": "수레 바퀴가 헛돌면 당황해서 아무 말이나 믿어버린다",
      "habit": "말할 때마다 더듬이를 좌우로 흔들며 '어허참'을 붙인다",
      "flaw": "규칙과 근무표를 신줏단지처럼 여겨서, 그럴듯한 서류나 직급 언급에 쉽게 넘어간다",
      "traits": {
        "aggression": 2,
        "caution": 6,
        "whimsy": 4
      }
    },
    {
      "name": "뭉치",
      "role": "수정 운반 담당 골렘",
      "personality": "느긋하고 성실하지만 계산이 굼뜨다",
      "want": "오늘 할당량 수레를 다 채우고 일찍 쉬고 싶다",
      "weakness": "숫자를 세다 자주 틀려서 정정당해지면 몹시 당황한다",
      "habit": "수레를 밀 때마다 혼자 숫자를 세며 흥얼거린다",
      "flaw": "누가 할당량을 대신 세줬다고 말하면 진위를 확인하지 않고 믿어버린다",
      "traits": {
        "aggression": 2,
        "caution": 6,
        "whimsy": 3
      }
    }
  ],
  "bossPersona": {
    "name": "검버섯 그레몰트",
    "role": "광산장 겸 자칭 소장",
    "personality": "근엄한 척하지만 속으론 인정받고 싶어 안달난 허세꾼",
    "want": "부하들과 떠돌이 모두에게 자신이 유능한 관리자임을 인정받는 것",
    "weakness": "사실 반년 전 이 광산에서 길을 잃고 눌러앉았을 뿐, 광산 운영 지식이 전혀 없다는 걸 들키는 걸 두려워한다",
    "habit": "보고서랍시고 낙서투성이 석판을 늘 옆구리에 끼고 다닌다",
    "flaw": "근무표를 실제로 지키는 부하가 하나도 없다는 걸 스스로도 알면서 모르는 척한다",
    "traits": {
      "aggression": 4,
      "caution": 6,
      "whimsy": 5
    }
  },
  "encounterIntros": {
    "combat": [
      "좁은 갱도에 곡괭이 소리가 울린다.\n경비 몬스터가 근무표를 흔들며 막아선다.\n\"허가증 없인 못 지나가!\" 라고 외친다.",
      "좁은 갱도에 곡괭이 소리 울린다.\n경비 몬스터가 근무표를 확인한다.\n낯선 발소리에 고개를 홱 돌린다.\n녹슨 곡괭이를 당장 치켜든다.",
      "갱도 교차로에 잡일꾼 하나가 졸고있다.\n근무표 옆 종이 흔들거린다.\n인기척에 놈이 곡괭이를 치켜든다.\n눈빛엔 귀찮음과 경계가 섞여있다.",
      "갱도 교차로에 경비 종이 울린다.\n곡괭이 든 몬스터가 앞을 막아선다.\n녀석은 근무표를 흔들며 으르렁댄다.\n\"무단출입은 규정 위반이다!",
      "수정 원맥 벽이 차갑게 빛난다.\n곡괭이를 든 채굴 몬스터가 돌아선다.\n근무표를 흔들며 으르렁댄다.\n뒤로는 좁은 통로뿐이다."
    ],
    "trap": [
      "바닥에 낡은 근무표가 떨어져 있다.\n밟는 순간 발밑이 살짝 꺼진다.\n수정 파편 더미 아래 줄이 숨겨져 있다.\n건드리면 무언가 걸릴 듯한 낌새다.",
      "수정 원맥 통로 바닥이 반짝인다.\n가느다란 밧줄이 발목 높이에 걸려있다.\n건드리면 위쪽 그물이 쏟아질 태세다.\n근처엔 녹슨 곡괭이 하나가 박혀있다.",
      "수정 원맥 앞바닥이 이상하게 반짝인다.\n밟으면 꺼질 듯한 얇은 판이 깔렸다.\n근처엔 끊어진 도르래 밧줄이 널려있다.\n한 발짝만 잘못 디뎌도 아래로 떨어질 것 같다."
    ]
  },
  "encounterFallbacks": {
    "combat": [
      {
        "verdict": "approve",
        "narration": "경비가 곡괭이를 고쳐 잡는다.\n말이 안 통하면 힘으로 밀어붙일 수밖에 없다.",
        "diceRoll": {
          "required": true,
          "stat": "attack",
          "dc": 13
        },
        "outcomes": {
          "success": {
            "narration": "일격이 정확히 들어가 경비가 휘청인다.\n그 틈에 광차 옆으로 길이 열린다."
          },
          "failure": {
            "narration": "공격이 곡괭이 자루에 막혀 튕긴다.\n경비가 화를 내며 반격 자세를 취한다."
          }
        }
      },
      {
        "verdict": "approve",
        "narration": "경비가 으르렁대며 거리를 좁혀온다.\n둘 중 하나는 먼저 움직여야 한다.",
        "diceRoll": {
          "required": true,
          "stat": "attack",
          "dc": 13
        },
        "outcomes": {
          "success": {
            "narration": "허점을 찔러 확실히 맞힌다.\n경비가 휘청이며 물러선다."
          },
          "failure": {
            "narration": "휘두른 일격이 허공을 가른다.\n경비가 그 틈에 반격 자세를 잡는다."
          }
        }
      },
      {
        "verdict": "approve",
        "narration": "곡괭이 든 잡일꾼이 으르렁댄다.\n선불리 다가서면 휘두를 기세다.",
        "diceRoll": {
          "required": true,
          "stat": "attack",
          "dc": 12
        },
        "outcomes": {
          "success": {
            "narration": "곡괭이를 쳐내며 급소를 찌른다.\n잡일꾼이 신음하며 물러선다."
          },
          "failure": {
            "narration": "곡괭이가 어깨를 스치고 지나간다.\n둔탁한 통증이 퍼진다."
          }
        }
      },
      {
        "verdict": "approve",
        "narration": "경비는 곡괭이를 고쳐 쥔다.\n대화보다 주먹이 빠른 눈치다.",
        "diceRoll": {
          "required": true,
          "stat": "attack",
          "dc": 13
        },
        "outcomes": {
          "success": {
            "narration": "곡괭이를 쳐내고 급소를 찌른다.\n경비가 비틀대며 물러선다."
          },
          "failure": {
            "narration": "곡괭이 자루에 옆구리를 맞는다.\n숨이 턱 막히며 균형이 흔들린다."
          }
        }
      },
      {
        "verdict": "approve",
        "narration": "몬스터가 곡괭이를 치켜든다.\n피할 틈이 아슬아슬하게 보인다.",
        "diceRoll": {
          "required": true,
          "stat": "defense",
          "dc": 13
        },
        "outcomes": {
          "success": {
            "narration": "곡괭이가 벽을 스친다.\n수정 파편만 흩날린다."
          },
          "failure": {
            "narration": "곡괭이 자루에 어깨를 맞는다.\n둔중한 통증이 퍼진다."
          }
        }
      }
    ],
    "trap": [
      {
        "verdict": "approve",
        "narration": "당긴 줄이 팽팽히 당겨진다.\n위쪽에서 돌가루가 흩날리기 시작한다.",
        "diceRoll": {
          "required": true,
          "stat": "luck",
          "dc": 13
        },
        "outcomes": {
          "success": {
            "narration": "몸을 낮춰 함정을 피해낸다.\n돌무더기가 옆으로 비껴 떨어진다."
          },
          "failure": {
            "narration": "미처 피하지 못해 돌더미를 맞는다.\n어깨에 둔탁한 통증이 퍼진다."
          }
        }
      },
      {
        "verdict": "approve",
        "narration": "밧줄을 조심스레 살핀다.\n그물은 팽팽하게 당겨져 있다.",
        "diceRoll": {
          "required": true,
          "stat": "luck",
          "dc": 13
        },
        "outcomes": {
          "success": {
            "narration": "발끝으로 밧줄을 피해 지난다.\n그물은 미동도 없이 그대로다."
          },
          "failure": {
            "narration": "발이 밧줄을 스치고 만다.\n그물이 쏟아지며 어깨를 짓누른다."
          }
        }
      },
      {
        "verdict": "approve",
        "narration": "바닥 판이 삐걱이며 무게를 잰다.\n서두르면 그대로 꺼질 것 같다.",
        "diceRoll": {
          "required": true,
          "stat": "luck",
          "dc": 15
        },
        "outcomes": {
          "success": {
            "narration": "발끝으로 판을 피해 사뿐히 건넌다.\n반대편 단단한 바닥에 안전히 선다."
          },
          "failure": {
            "narration": "판이 푹 꺼지며 몸이 기운다.\n떨어지며 날카로운 수정에 긁힌다."
          }
        }
      }
    ]
  },
  "bossIntro": "채굴 사무소 안, 수정 촛대가 빛난다.\n곤조가 근무표 앞에 앉아 있다.\n\"어서와, 신입 면접인가?\"\n부하 몬스터들이 뒤에서 눈치를 살핀다.",
  "bossFallback": {
    "verdict": "approve",
    "narration": "곤조가 팔짱을 끼고 웃는다.\n\"말은 잘 들어주지, 해봐.\"",
    "diceRoll": {
      "required": true,
      "stat": "tongue",
      "dc": 18
    },
    "outcomes": {
      "success": {
        "narration": "곤조의 표정이 흔들린다.\n\"그, 그건... 생각해볼 문제군.\""
      },
      "failure": {
        "narration": "곤조가 코웃음 친다.\n\"헛소리 말고 곡괭이나 들어.\""
      }
    }
  },
  "descriptionChains": [
    [
      "갱도 입구에 널판 표지가 섰다.\n삐뚤빼뚤 \"출근부 작성 필수\"라 적혔다.\n곰팡내와 함께 수정 가루가 반짝인다.\n안쪽에서 코 고는 소리가 들린다."
    ],
    [
      "갱도 벽에 근무표가 붙어있다.\n삐뚤빼뚤한 글씨체다.\n'고블린 3호, 점심 후 순찰'.\n누군가 성실히 적어둔 흔적이다."
    ],
    [
      "수정 가루가 바닥에 뽀얗다.\n낡은 곡괭이 하나 박혀있다.\n손잡이에 이름표가 매달렸다.\n'3번 광부' 라 적혀있다.",
      "벽에 근무표가 붙어있다.\n글씨가 삐뚤빼뚤 서툴다.\n식사 시간이 세번 표시됐다.\n낙서로 별점도 매겨졌다.",
      "한켠에 물통이 놓여있다.\n안엔 푸른 수정물이 고였다.\n마셔도 될지 알 수 없다.\n표면이 희미하게 빛난다."
    ],
    [
      "갱도 벽에 근무표가 붙어있다.\n삐뚤빼뚤한 글씨로 적혔다.\n\"고블린 조 - 오전 순찰\"이라 쓰였다.\n누군가 여백에 낙서를 더했다."
    ],
    [
      "갱도 벽에 낡은 근무표가 붙어있다.\n삐뚤빼뚤한 글씨로 이름이 적혔다.\n한켠엔 \"땡땡이 금지\"라고 밑줄 쳐졌다.\n수정 부스러기가 발밑에 반짝인다."
    ],
    [
      "갱도 벽에 낡은 근무표가 붙어있다.\n삐뚤빼뚤한 글씨로 이름들이 적혔다.\n누군가 휴식 시간에 낙서를 더했다.\n수정 조각 하나가 발밑에 반짝인다."
    ],
    [
      "갱도 벽에 낡은 근무표가 붙어있다.\n삐뚤빼뚤한 글씨로 이름이 적혔다.\n누군가 옆에 별표를 그려놨다.\n수정 가루가 표 위로 반짝인다."
    ]
  ],
  "clueTexts": [
    "근무표 구석에 낙서가 있다: '이번 달도 수정 한 톨 못 받음.'",
    "녹슨 명찰 뒷면에 긁힌 글씨: '해고 통보서, 트루벨 앞.'",
    "경비 초소 벽에 누군가 새긴 말: '이놈의 일자리 지긋지긋하다.'"
  ],
  "prologues": [
    {
      "title": "광산장의 근무표",
      "paragraphs": [
        "버려진 수정 광산에 발을 들이면 곰팡내 대신 낯선 규칙이 코를 찌른다.",
        "벽마다 삐뚤빼뚤한 근무표가 붙어 있고, 몬스터들은 저마다 완장을 차고 순찰을 돈다.",
        "반년 전 이곳을 접수한 자칭 '광산장'은 부하들에게 정당한 일자리를 줬다고 굳게 믿는다.",
        "검은 형편없이 서툴지만, 혀만큼은 누구에게도 지지 않는 떠돌이가 이 우스꽝스러운 위계 속으로 걸어 들어간다.",
        "깊은 곳에 잠든 수정을 얻으려면, 칼이 아니라 말로 이 엉성한 질서를 무너뜨려야 한다."
      ],
      "objective": "혀 하나로 광산을 헤쳐나가 수정을 손에 넣어라"
    }
  ],
  "judgeTurns": [
    {
      "turnType": "free-action",
      "solo": true,
      "verdict": "approve",
      "narration": "근무표엔 빼곡한 글씨가 적혀있다.\n너는 손가락으로 짚으며 우긴다.\n\"이 시간, 분명 휴식 아니오?\"\n주변 그림자가 슬쩍 움직인다.",
      "dc": 10,
      "userInput": "근무표를 가리키며 지금은 휴식 시간 아니냐고 따진다"
    },
    {
      "turnType": "free-action",
      "solo": true,
      "verdict": "approve",
      "narration": "근처 수정 파편을 슬쩍 걷어찬다.\n쨍그랑 소리가 갱도에 울린다.\n경비가 고개를 홱 돌리는 틈,\n너는 슬며시 말을 붙인다.",
      "dc": 15,
      "userInput": "수정 원석을 굴려 시선을 돌리고 그 틈에 말을 붙인다"
    },
    {
      "turnType": "free-action",
      "solo": true,
      "verdict": "approve",
      "narration": "너는 손을 슬쩍 들어 인사한다.\n\"안녕.\"\n경비가 어색하게 눈을 마주친다.\n딱히 적대감은 없어 보인다.",
      "dc": 3,
      "userInput": "안녕"
    },
    {
      "turnType": "free-action",
      "solo": true,
      "verdict": "approve",
      "narration": "너는 근엄한 표정을 짓는다.\n\"광산장님께 급보가 있소.\"\n경비가 눈을 가늘게 뜬다.\n네 말을 재는 눈치다.",
      "dc": 15,
      "userInput": "광산장에게 보고할 게 있다며 통행을 요구한다"
    },
    {
      "turnType": "free-action",
      "solo": true,
      "verdict": "approve",
      "narration": "랜턴을 들어 얼굴을 비춘다.\n\"어이, 오랜만이오!\"\n경비가 미간을 좁히며 살핀다.\n낯이 익은 듯 아리송해한다.",
      "dc": 18,
      "userInput": "기름등을 들어 얼굴을 비추며 아는 사이인 척한다"
    },
    {
      "turnType": "free-action",
      "solo": true,
      "verdict": "approve",
      "narration": "너는 잠시 말없이 서 있는다.\n경비도 딱히 반응하지 않는다.\n어색한 침묵이 흐른다.\n다음 수를 궁리할 시간이다.",
      "dc": 3,
      "userInput": "음"
    }
  ],
  "epilogues": [
    {
      "endingType": "clear",
      "cause": "boss-persuaded",
      "epilogue": "곤조는 근무표를 내려놓고 한숨을 쉬었다.\n\"급여 얘긴... 그래, 언젠간 하려 했지.\"\n혀 하나로 광산장의 고집을 녹인 순간이었다.\n수정 한 조각이 손에 쥐어졌다, 정당한 몫으로."
    },
    {
      "endingType": "gameover",
      "cause": "player-death",
      "epilogue": "수정 원석을 굴린 수는 통했지만, 혀는 곡괭이보다 느렸다.\n코볼트의 일격이 먼저였다.\n근무표 게시판 아래, 떠돌이의 모험은 1층에서 끝났다.\n그래도 꽤 재치 있는 최후였다는 소문은 갱도에 오래 남았다."
    }
  ]
}
