(function (global) {
  'use strict';

  const Kishitan = (global.Kishitan = global.Kishitan || {});

  const PLAYER_COLORS = [
    { id: 'red',    label: '赤', hex: '#e04848', glow: 'rgba(224, 72, 72, 0.35)',  soft: 'rgba(224, 72, 72, 0.14)',  text: '#ff9b9b' },
    { id: 'blue',   label: '青', hex: '#3b82f6', glow: 'rgba(59, 130, 246, 0.35)', soft: 'rgba(59, 130, 246, 0.14)', text: '#93c5fd' },
    { id: 'white',  label: '白', hex: '#e2e8f0', glow: 'rgba(226, 232, 240, 0.3)', soft: 'rgba(226, 232, 240, 0.12)', text: '#f8fafc' },
    { id: 'orange', label: '黄', hex: '#f59e0b', glow: 'rgba(245, 158, 11, 0.35)', soft: 'rgba(245, 158, 11, 0.14)', text: '#fcd34d' },
    { id: 'green',  label: '緑', hex: '#22c55e', glow: 'rgba(34, 197, 94, 0.35)',  soft: 'rgba(34, 197, 94, 0.14)',  text: '#86efac' },
    { id: 'brown',  label: '茶', hex: '#b87333', glow: 'rgba(184, 115, 51, 0.35)', soft: 'rgba(184, 115, 51, 0.16)', text: '#e5b27f' }
  ];

  const DEFAULT_PLAYERS = [
    { name: '赤', colorId: 'red' },
    { name: '青', colorId: 'blue' },
    { name: '白', colorId: 'white' },
    { name: '黄', colorId: 'orange' },
    { name: '緑', colorId: 'green' },
    { name: '茶', colorId: 'brown' }
  ];

  const DEV_TRACKS = [
    {
      key: 'trade',
      name: '商業',
      english: 'Trade',
      commodity: '織物 (羊)',
      color: '#eab308',
      soft: 'rgba(234, 179, 8, 0.16)',
      icon: '⚖️',
      levels: [
        '未開発',
        'Lv.1 市場',
        'Lv.2 交易場',
        'Lv.3 ギルド（交易品2:1交換）',
        'Lv.4 銀行（メトロポリス圏）',
        'Lv.5 商業中心地'
      ]
    },
    {
      key: 'politics',
      name: '政治',
      english: 'Politics',
      commodity: '貨幣 (鉄)',
      color: '#38bdf8',
      soft: 'rgba(56, 189, 248, 0.16)',
      icon: '🏛️',
      levels: [
        '未開発',
        'Lv.1 市庁舎',
        'Lv.2 教会',
        'Lv.3 砦（Lv.3最強騎士 解禁）',
        'Lv.4 大聖堂（メトロポリス圏）',
        'Lv.5 議会'
      ]
    },
    {
      key: 'science',
      name: '科学',
      english: 'Science',
      commodity: '紙 (木)',
      color: '#34d399',
      soft: 'rgba(52, 211, 153, 0.16)',
      icon: '📜',
      levels: [
        '未開発',
        'Lv.1 修道院',
        'Lv.2 図書館',
        'Lv.3 水道橋（無収穫時に資源+1）',
        'Lv.4 劇場（メトロポリス圏）',
        'Lv.5 大学'
      ]
    }
  ];

  const EVENT_DIE_FACES = [
    { id: 'barbarian', label: '蛮族船', short: '蛮族', icon: '⛵', color: '#ef4444', weight: 3 },
    { id: 'trade',     label: '商業（黄）', short: '商業', icon: '⚖️', color: '#eab308', weight: 1 },
    { id: 'politics',  label: '政治（青）', short: '政治', icon: '🏛️', color: '#38bdf8', weight: 1 },
    { id: 'science',   label: '科学（緑）', short: '科学', icon: '📜', color: '#34d399', weight: 1 }
  ];

  const RULES = {
    DEFAULT_TARGET_VP: 13,
    MIN_TARGET_VP: 8,
    MAX_TARGET_VP: 20,
    MAX_SETTLEMENTS: 5,
    MAX_CITIES: 4,
    MAX_WALLS: 3,
    MAX_KNIGHTS_PER_LEVEL: 2,
    MAX_TOTAL_KNIGHTS: 6,
    BARBARIAN_RAID_STEP: 7,
    MAX_DEV_LEVEL: 5,
    METROPOLIS_UNLOCK_LEVEL: 4
  };

  // Theoretical probability of sum of 2d6 (out of 36)
  const DICE_THEORETICAL_PROB = {
    2: 1 / 36,
    3: 2 / 36,
    4: 3 / 36,
    5: 4 / 36,
    6: 5 / 36,
    7: 6 / 36,
    8: 5 / 36,
    9: 4 / 36,
    10: 3 / 36,
    11: 2 / 36,
    12: 1 / 36
  };

  const REFERENCE_DATA = {
    costs: [
      { name: '街道', cost: '木1・レンガ1', note: '最長交易路（5本以上で+2点）の条件' },
      { name: '開拓地', cost: '木1・レンガ1・羊1・麦1', note: '勝利点 +1（上限5個）' },
      { name: '都市化', cost: '麦2・鉄3', note: '開拓地を置換 / 勝利点 +2（上限4個）' },
      { name: '城壁', cost: 'レンガ2', note: '都市に設置（上限3） / 7バースト上限 +2枚' },
      { name: '騎士を雇用 (Lv.1)', cost: '羊1・鉄1', note: '非活性状態で配置（各Lv上限2体）' },
      { name: '騎士を活性化', cost: '麦1', note: '配置ターンは即移動不可だが防衛戦力には参入' },
      { name: '騎士を昇格', cost: '羊1・鉄1', note: 'Lv.1→2（Lv.2→3は政治Lv.3「砦」が必要）' },
      { name: '都市開発 (Lv.N)', cost: '対応交易品 × N枚', note: 'Lv.1は1枚、Lv.5は5枚。都市が1つ以上必要' }
    ],
    commodities: [
      { resource: '🌲 木材', hex: '森林', commodity: '📜 紙', track: '科学（緑）' },
      { resource: '🐑 羊毛', hex: '牧草地', commodity: '🧵 織物', track: '商業（黄）' },
      { resource: '⛰️ 鉱石', hex: '山地', commodity: '🪙 貨幣', track: '政治（青）' }
    ],
    progressCondition: [
      { level: 'Lv.1', red: '1 ～ 2', prob: '2/6 (33%)' },
      { level: 'Lv.2', red: '1 ～ 3', prob: '3/6 (50%)' },
      { level: 'Lv.3', red: '1 ～ 4', prob: '4/6 (67%)' },
      { level: 'Lv.4', red: '1 ～ 5', prob: '5/6 (83%)' },
      { level: 'Lv.5', red: '1 ～ 6 (全て)', prob: '6/6 (100%)' }
    ],
    vpTable: [
      { item: '開拓地', vp: '1点 / 個', rule: '初期1個（上限5個）' },
      { item: '都市', vp: '2点 / 個', rule: '初期1個（上限4個）' },
      { item: 'メトロポリス（商・政・科）', vp: '+2点 / 種', rule: '都市の上に設置。Lv.4一番乗りで獲得、Lv.5で奪取可能。蛮族に破壊されない' },
      { item: '最長交易路', vp: '+2点', rule: '5本以上。他者より長くなると移動' },
      { item: '商人', vp: '+1点', rule: '場全体で1人。配置した地形の資源を2:1交換可能' },
      { item: 'カタンの守護者（英雄）', vp: '+1点 / 枚', rule: '蛮族防衛成功時、活性戦力単独トップが獲得' },
      { item: '勝利点進歩カード', vp: '+1点 / 枚', rule: '印刷機（科学）・憲法（政治）。引いた瞬間に公開して加算' }
    ],
    faq: [
      '初回蛮族襲撃が終わるまで「7」が出ても盗賊は動かせない（手札バースト判定は発生する）。',
      '蛮族防衛成功時に活性騎士戦力が同率トップの場合、英雄(+1点)は誰も得られず、同率トップ全員が好きな進歩カードを1枚引く。',
      '蛮族防衛失敗時、メトロポリスが乗っている都市は破壊されない（メトロポリス都市しか持たないプレイヤーは被害対象外）。',
      '蛮族襲撃の処理後は、勝敗に関わらず盤上の全プレイヤーの活性騎士がすべて「非活性」に戻る。',
      '進歩カードの手札上限は4枚（印刷機・憲法などの勝利点カードは即公開なのでカウントしない）。'
    ]
  };

  function getColorById(colorId) {
    return PLAYER_COLORS.find((c) => c.id === colorId) || PLAYER_COLORS[0];
  }

  Kishitan.Constants = {
    PLAYER_COLORS,
    DEFAULT_PLAYERS,
    DEV_TRACKS,
    EVENT_DIE_FACES,
    RULES,
    DICE_THEORETICAL_PROB,
    REFERENCE_DATA,
    getColorById
  };
})(typeof window !== 'undefined' ? window : globalThis);
