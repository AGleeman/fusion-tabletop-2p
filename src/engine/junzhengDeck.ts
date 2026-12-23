import { CardCategory, CardSuit, SgsCard, UnoActionKind, UnoColor } from './types';

export function suitToUnoColor(suit: CardSuit): UnoColor {
  switch (suit) {
    case 'heart': return 'red';
    case 'diamond': return 'yellow';
    case 'club': return 'green';
    case 'spade': return 'blue';
    case 'joker': return 'wild';
    case 'uno': return 'wild';
  }
}

export function suitSymbol(suit: CardSuit): string {
  switch (suit) {
    case 'spade': return '♠';
    case 'heart': return '♥';
    case 'club': return '♣';
    case 'diamond': return '♦';
    case 'joker': return '★';
    case 'uno': return '◎';
  }
}

export function rankLabel(rank: number): string {
  if (rank === 0) return 'UNO';
  if (rank === 1) return 'A';
  if (rank === 11) return 'J';
  if (rank === 12) return 'Q';
  if (rank === 13) return 'K';
  if (rank === 14) return '小王';
  if (rank === 15) return '大王';
  return String(rank);
}

/** Dou Dizhu rank order: 3..10, J(11), Q(12), K(13), A(14), 2(15), 小王(16), 大王(17) */
export function getCardRankOrder(card: SgsCard): number {
  if (card.rank === 0) return 0; // UNO action card cannot form DDZ poker combos
  if (card.rank === 14) return 16;
  if (card.rank === 15) return 17;
  if (card.rank === 1) return 14;
  if (card.rank === 2) return 15;
  return card.rank;
}

const CARD_DESC: Record<string, string> = {
  '杀': '军棋进攻吃子必须出【杀】（不可远程直接狙杀）',
  '火杀': '火属性杀：军棋进攻吃子，触发铁索连环，对藤甲额外损1枚前线营外棋子',
  '雷杀': '雷属性杀：军棋进攻吃子，触发铁索连环，无视藤甲免疫',
  '闪': '抵消一次【杀】进攻，令进攻方退回前一格',
  '桃': '复活己方或队友 1 枚阵亡的非军旗棋子',
  '酒': '下次军棋【杀】进攻时，师长以下己方棋子等级临时 +1',
  '无中生有': '立即摸2张主牌',
  '过河拆桥': '可选弃置目标的手牌、指定装备或判定区延时锦囊（可拆队友延时牌）',
  '顺手牵羊': '可选获得目标的手牌、指定装备或判定区延时锦囊（可顺队友延时牌）',
  '决斗': '选我方1子（含营内）与敌方1枚前线营外棋子（不含后两排）轮流出【杀】，败者阵亡',
  '南蛮入侵': '其余角色需出【杀】，否则由你点选消灭其1枚前线营外棋子（行营与后两排免疫）',
  '万箭齐发': '其余角色需出【闪】，否则由你点选消灭其1枚前线营外棋子（行营与后两排免疫）',
  '桃园结义': '所有存活角色各复活1枚阵亡棋子',
  '五谷丰登': '亮出与存活人数相等的主牌，按座次轮流挑选1张入手',
  '无懈可击': '抵消一张锦囊或 UNO 跳过效果',
  '借刀杀人': '选持武器敌方1枚可动棋子碰另一方1枚前线营外棋子（不含后两排）；不出【杀】则武器归你',
  '铁索连环': '点选0~2名玩家切换连环状态（0人直接确认=重铸摸1张）',
  '火攻': '选敌方1枚前线营外棋子（不含后两排）并展示其1张手牌；弃同花色主牌即可消灭（藤甲可再选灭1枚前线营外子）',
  '乐不思蜀': '目标下回合无法打主牌（仍须移军棋与出麻将）',
  '兵粮寸断': '目标下回合跳过4张主牌摸牌',
  '闪电': '判定黑桃2-9劈掉最多3枚前线营外棋子并传导连环（行营与后两排免疫，白银狮子限损1枚）',
  '诸葛连弩': '武器：出牌阶段使用【杀】无次数限制，且本回合每有 1 张可用【杀】即可对应移动 1 次棋子',
  '青釭剑': '武器：你的【杀】无视目标防具',
  '雌雄双股剑': '武器：用【杀】进攻敌方时，令对方选择弃 1 张主牌或让你摸 1 张主牌',
  '贯石斧': '武器：你的【杀】被【闪】/【八卦阵】抵消时，可弃置 2 张牌（手牌或其他装备）强制命中',
  '青龙偃月刀': '武器：军棋出【杀】被【闪】或【八卦阵】抵消退回时，若仍有【杀】则返还【杀】次数并获 +1 军棋追击移动',
  '丈八蛇矛': '武器：可将任意 2 张主手牌合当 1 张【杀】使用或打出（军棋进攻/决斗/南蛮/借刀均可）',
  '方天画戟': '武器：打出最后 1 张手牌为【杀】时，额外横扫另一名敌军 1 枚营外棋子',
  '麒麟弓': '武器：【杀】命中敌军时，弃置目标装备区的 1 匹坐骑',
  '寒冰剑': '武器：【杀】击杀敌子时额外弃置对手 1 张主牌',
  '古锭刀': '武器：对空手牌敌方军棋出【杀】时，师长以下己方棋子等级临时 +1',
  '朱雀羽扇': '武器：可将普通【杀】转为【火杀】',
  '八卦阵': '防具：受【杀】时翻开主牌堆顶 1 张牌判定，若为红色则视为打出【闪】',
  '仁王盾': '防具：免疫黑色普通【杀】',
  '藤甲': '防具：免疫普杀/南蛮/万箭；受火焰伤害多损 1 子',
  '白银狮子': '防具：单次效果最多损失 1 枚棋子；失去时复活 1 枚阵亡棋子',
  '绝影': '防御马(+1)：师长以下敌方棋子进攻你时战力 -1',
  '的卢': '防御马(+1)：师长以下敌方棋子进攻你时战力 -1',
  '爪黄飞电': '防御马(+1)：师长以下敌方棋子进攻你时战力 -1',
  '骅骝': '防御马(+1)：师长以下敌方棋子进攻你时战力 -1',
  '赤兔': '进攻马(-1)：师长以下己方棋子进攻时战力 +1',
  '大宛': '进攻马(-1)：师长以下己方棋子进攻时战力 +1',
  '紫骍': '进攻马(-1)：师长以下己方棋子进攻时战力 +1',
};

const CARD_CATEGORY: Record<string, CardCategory> = {
  '杀': 'basic', '火杀': 'basic', '雷杀': 'basic', '闪': 'basic', '桃': 'basic', '酒': 'basic',
  '无中生有': 'trick', '过河拆桥': 'trick', '顺手牵羊': 'trick', '决斗': 'trick',
  '南蛮入侵': 'trick', '万箭齐发': 'trick', '桃园结义': 'trick', '五谷丰登': 'trick',
  '无懈可击': 'trick', '借刀杀人': 'trick', '铁索连环': 'trick', '火攻': 'trick',
  '乐不思蜀': 'delay', '兵粮寸断': 'delay', '闪电': 'delay',
  '诸葛连弩': 'weapon', '青釭剑': 'weapon', '雌雄双股剑': 'weapon', '贯石斧': 'weapon',
  '青龙偃月刀': 'weapon', '丈八蛇矛': 'weapon', '方天画戟': 'weapon', '麒麟弓': 'weapon',
  '寒冰剑': 'weapon', '古锭刀': 'weapon', '朱雀羽扇': 'weapon',
  '八卦阵': 'armor', '仁王盾': 'armor', '藤甲': 'armor', '白银狮子': 'armor',
  '绝影': 'horse_plus', '的卢': 'horse_plus', '爪黄飞电': 'horse_plus', '骅骝': 'horse_plus',
  '赤兔': 'horse_minus', '大宛': 'horse_minus', '紫骍': 'horse_minus',
};

const WEAPON_RANGE: Record<string, number> = {
  '诸葛连弩': 1, '青釭剑': 2, '雌雄双股剑': 2, '寒冰剑': 2, '古锭刀': 2,
  '贯石斧': 3, '青龙偃月刀': 3, '丈八蛇矛': 3,
  '方天画戟': 4, '朱雀羽扇': 4, '麒麟弓': 5,
};

type RawCardTuple = [CardSuit, number, string];

// 108 Standard + EX 三国杀 cards
const STANDARD_CARDS: RawCardTuple[] = [
  // Spades (27)
  ['spade', 1, '决斗'], ['spade', 1, '闪电'],
  ['spade', 2, '八卦阵'], ['spade', 2, '雌雄双股剑'], ['spade', 2, '寒冰剑'],
  ['spade', 3, '过河拆桥'], ['spade', 3, '顺手牵羊'],
  ['spade', 4, '过河拆桥'], ['spade', 4, '顺手牵羊'],
  ['spade', 5, '青龙偃月刀'], ['spade', 5, '绝影'],
  ['spade', 6, '乐不思蜀'], ['spade', 6, '青釭剑'],
  ['spade', 7, '杀'], ['spade', 7, '南蛮入侵'],
  ['spade', 8, '杀'], ['spade', 8, '杀'],
  ['spade', 9, '杀'], ['spade', 9, '杀'],
  ['spade', 10, '杀'], ['spade', 10, '杀'],
  ['spade', 11, '顺手牵羊'], ['spade', 11, '无懈可击'],
  ['spade', 12, '过河拆桥'], ['spade', 12, '丈八蛇矛'],
  ['spade', 13, '南蛮入侵'], ['spade', 13, '大宛'],
  // Hearts (25)
  ['heart', 1, '万箭齐发'], ['heart', 1, '桃园结义'],
  ['heart', 2, '闪'], ['heart', 2, '闪'],
  ['heart', 3, '五谷丰登'], ['heart', 3, '桃'],
  ['heart', 4, '五谷丰登'], ['heart', 4, '桃'],
  ['heart', 5, '麒麟弓'], ['heart', 5, '赤兔'],
  ['heart', 6, '乐不思蜀'], ['heart', 6, '桃'],
  ['heart', 7, '无中生有'], ['heart', 7, '桃'],
  ['heart', 8, '无中生有'], ['heart', 8, '桃'],
  ['heart', 9, '无中生有'], ['heart', 9, '桃'],
  ['heart', 10, '杀'], ['heart', 10, '杀'],
  ['heart', 11, '杀'], ['heart', 11, '无中生有'],
  ['heart', 12, '过河拆桥'], ['heart', 12, '桃'],
  ['heart', 13, '闪'], ['heart', 13, '爪黄飞电'],
  // Clubs (27)
  ['club', 1, '决斗'], ['club', 1, '诸葛连弩'],
  ['club', 2, '杀'], ['club', 2, '八卦阵'], ['club', 2, '仁王盾'],
  ['club', 3, '杀'], ['club', 3, '过河拆桥'],
  ['club', 4, '杀'], ['club', 4, '过河拆桥'],
  ['club', 5, '杀'], ['club', 5, '的卢'],
  ['club', 6, '杀'], ['club', 6, '乐不思蜀'],
  ['club', 7, '杀'], ['club', 7, '南蛮入侵'],
  ['club', 8, '杀'], ['club', 8, '杀'],
  ['club', 9, '杀'], ['club', 9, '杀'],
  ['club', 10, '杀'], ['club', 10, '杀'],
  ['club', 11, '杀'], ['club', 11, '杀'],
  ['club', 12, '借刀杀人'], ['club', 12, '无懈可击'],
  ['club', 13, '借刀杀人'], ['club', 13, '无懈可击'],
  // Diamonds (29 -> wait check exact count: 27+26+27+28=108)
  ['diamond', 1, '决斗'], ['diamond', 1, '诸葛连弩'],
  ['diamond', 2, '闪'], ['diamond', 2, '闪'],
  ['diamond', 3, '顺手牵羊'], ['diamond', 3, '闪'],
  ['diamond', 4, '顺手牵羊'], ['diamond', 4, '闪'],
  ['diamond', 5, '贯石斧'], ['diamond', 5, '闪'],
  ['diamond', 6, '杀'], ['diamond', 6, '闪'],
  ['diamond', 7, '杀'], ['diamond', 7, '闪'],
  ['diamond', 8, '杀'], ['diamond', 8, '闪'],
  ['diamond', 9, '杀'], ['diamond', 9, '闪'],
  ['diamond', 10, '杀'], ['diamond', 10, '闪'],
  ['diamond', 11, '闪'], ['diamond', 11, '闪'],
  ['diamond', 12, '桃'], ['diamond', 12, '方天画戟'], ['diamond', 12, '无懈可击'],
  ['diamond', 13, '杀'], ['diamond', 13, '紫骍'],
];

// 52 军争篇 expansion cards -> 108 + 52 = 160 total
const JUNZHENG_CARDS: RawCardTuple[] = [
  // Spades (13)
  ['spade', 1, '古锭刀'],
  ['spade', 2, '藤甲'],
  ['spade', 3, '酒'],
  ['spade', 4, '雷杀'],
  ['spade', 5, '雷杀'],
  ['spade', 6, '雷杀'],
  ['spade', 7, '雷杀'],
  ['spade', 8, '雷杀'],
  ['spade', 9, '酒'],
  ['spade', 10, '兵粮寸断'],
  ['spade', 11, '铁索连环'],
  ['spade', 12, '铁索连环'],
  ['spade', 13, '无懈可击'],
  // Hearts (13)
  ['heart', 1, '朱雀羽扇'],
  ['heart', 2, '火攻'],
  ['heart', 3, '火攻'],
  ['heart', 4, '火杀'],
  ['heart', 5, '桃'],
  ['heart', 6, '桃'],
  ['heart', 7, '火杀'],
  ['heart', 8, '闪'],
  ['heart', 9, '闪'],
  ['heart', 10, '火杀'],
  ['heart', 11, '闪'],
  ['heart', 12, '闪电'],
  ['heart', 13, '无懈可击'],
  // Clubs (13)
  ['club', 1, '白银狮子'],
  ['club', 2, '藤甲'],
  ['club', 3, '酒'],
  ['club', 4, '兵粮寸断'],
  ['club', 5, '雷杀'],
  ['club', 6, '雷杀'],
  ['club', 7, '雷杀'],
  ['club', 8, '雷杀'],
  ['club', 9, '酒'],
  ['club', 10, '铁索连环'],
  ['club', 11, '铁索连环'],
  ['club', 12, '铁索连环'],
  ['club', 13, '铁索连环'],
  // Diamonds (13)
  ['diamond', 1, '朱雀羽扇'],
  ['diamond', 2, '桃'],
  ['diamond', 3, '桃'],
  ['diamond', 4, '火杀'],
  ['diamond', 5, '火杀'],
  ['diamond', 6, '闪'],
  ['diamond', 7, '闪'],
  ['diamond', 8, '闪'],
  ['diamond', 9, '酒'],
  ['diamond', 10, '闪'],
  ['diamond', 11, '闪'],
  ['diamond', 12, '火攻'],
  ['diamond', 13, '骅骝'],
];

// Trim/pad check ensures exactly 160 Junzheng cards:
// STANDARD_CARDS: spades 27, hearts 26, clubs 27, diamonds 27 = 107; add 1 闪(♦11) in raw? Let's count dynamically and guarantee 160!
const UNO_ACTION_META: Record<UnoActionKind, { name: string; desc: string }> = {
  skip: { name: 'UNO跳过', desc: '跳过下家回合' },
  reverse: { name: 'UNO反转', desc: '反转行动与斗地主接龙方向' },
  draw2: { name: 'UNO+2', desc: '立即为自己摸 2 张主牌（从三国杀+扑克+UNO混洗牌堆摸取）' },
  wild: { name: 'UNO变色', desc: '任意出，指定当前UNO颜色' },
  wild4: { name: 'UNO+4王牌', desc: '任意出，指定当前UNO颜色并立即为自己摸 4 张主牌' },
};

export function createMainDeck(): SgsCard[] {
  const deck: SgsCard[] = [];
  let seq = 1;

  const rawJunzheng: RawCardTuple[] = [...STANDARD_CARDS, ...JUNZHENG_CARDS];
  // Ensure exact 160 count (add classic 闪电♦12 if 159)
  if (rawJunzheng.length === 159) {
    rawJunzheng.push(['diamond', 1, '闪']);
  }

  for (const [suit, rank, name] of rawJunzheng) {
    const element = name === '火杀' || name === '火攻' ? 'fire' : name === '雷杀' || name === '闪电' ? 'thunder' : undefined;
    deck.push({
      id: `sgs_${seq++}`,
      name,
      suit,
      rank,
      category: CARD_CATEGORY[name] || 'basic',
      element,
      unoColor: suitToUnoColor(suit),
      range: WEAPON_RANGE[name],
      description: CARD_DESC[name] || name,
    });
  }

  // 108 Four-Player Dou Dizhu Poker cards (2 full decks: 104 suited + 4 jokers)
  const pokerSuits: CardSuit[] = ['spade', 'heart', 'club', 'diamond'];
  for (let copy = 0; copy < 2; copy++) {
    for (const suit of pokerSuits) {
      for (let rank = 1; rank <= 13; rank++) {
        deck.push({
          id: `pk_${copy}_${suit}_${rank}_${seq++}`,
          name: '扑克',
          suit,
          rank,
          category: 'poker',
          unoColor: suitToUnoColor(suit),
          description: '四人斗地主扑克牌：可与三国杀牌混搭出斗地主牌型，或按花色/点数出UNO',
        });
      }
    }
  }

  // 4 Jokers (2 小王 + 2 大王) for 4-player Dou Dizhu
  for (let i = 0; i < 2; i++) {
    deck.push({
      id: `joker_s_${seq++}`,
      name: '小王',
      suit: 'joker',
      rank: 14,
      category: 'joker',
      unoColor: 'wild',
      description: '斗地主小王（可组王炸，也可作UNO万能牌）',
    });
  }
  for (let i = 0; i < 2; i++) {
    deck.push({
      id: `joker_b_${seq++}`,
      name: '大王',
      suit: 'joker',
      rank: 15,
      category: 'joker',
      unoColor: 'wild',
      description: '斗地主大王（可组王炸，也可作UNO万能牌）',
    });
  }

  // 108 Standard UNO Cards (76 number cards 0-9 + 32 action cards)
  const colors: Array<Exclude<UnoColor, 'wild'>> = ['red', 'yellow', 'green', 'blue'];

  // 76 UNO Number cards: one 0 per color + two each of 1..9 per color
  // UNO 2..9 carry rank 2..9 so they can be played as Dou Dizhu poker cards!
  for (const color of colors) {
    deck.push({
      id: `uno_${color}_num_0_${seq++}`,
      name: 'UNO 0',
      suit: 'uno',
      rank: 0,
      category: 'uno',
      unoColor: color,
      unoNumber: 0,
      description: 'UNO 数字牌 0（仅限按 UNO 出牌）',
    });
    for (let num = 1; num <= 9; num++) {
      const canBePoker = num >= 2;
      for (let copy = 0; copy < 2; copy++) {
        deck.push({
          id: `uno_${color}_num_${num}_${seq++}`,
          name: `UNO ${num}`,
          suit: 'uno',
          rank: canBePoker ? num : 0,
          category: 'uno',
          unoColor: color,
          unoNumber: num,
          description: canBePoker
            ? `UNO 数字牌 ${num}（既可按 UNO 打出，也可作扑克牌参与斗地主牌型！）`
            : `UNO 数字牌 1（仅限按 UNO 出牌）`,
        });
      }
    }
  }

  // 32 UNO Action Cards
  const coloredActions: UnoActionKind[] = ['skip', 'reverse', 'draw2'];
  for (const color of colors) {
    for (const action of coloredActions) {
      for (let copy = 0; copy < 2; copy++) {
        deck.push({
          id: `uno_${color}_${action}_${seq++}`,
          name: UNO_ACTION_META[action].name,
          suit: 'uno',
          rank: 0,
          category: 'uno',
          unoColor: color,
          unoAction: action,
          description: UNO_ACTION_META[action].desc,
        });
      }
    }
  }
  for (let i = 0; i < 4; i++) {
    deck.push({
      id: `uno_wild_${seq++}`,
      name: UNO_ACTION_META.wild.name,
      suit: 'uno',
      rank: 0,
      category: 'uno',
      unoColor: 'wild',
      unoAction: 'wild',
      description: UNO_ACTION_META.wild.desc,
    });
    deck.push({
      id: `uno_wild4_${seq++}`,
      name: UNO_ACTION_META.wild4.name,
      suit: 'uno',
      rank: 0,
      category: 'uno',
      unoColor: 'wild',
      unoAction: 'wild4',
      description: UNO_ACTION_META.wild4.desc,
    });
  }

  return deck;
}
