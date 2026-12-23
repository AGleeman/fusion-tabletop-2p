import { SgsCard, UnoActiveColor, UnoColor } from './types';

export const UNO_COLOR_LABEL: Record<UnoColor, string> = {
  red: '红(♥)',
  yellow: '黄(♦)',
  green: '绿(♣)',
  blue: '蓝(♠)',
  wild: '万能',
};

export const UNO_COLOR_HEX: Record<UnoColor, string> = {
  red: '#e5534b',
  yellow: '#e3b341',
  green: '#3fb950',
  blue: '#58a6ff',
  wild: '#c084fc',
};

/**
 * Strictly enforce: only UNO cards (0-9 & action cards) and single-digit number cards 2..9
 * can be played as UNO cards. Reject A(1), 10, J(11), Q(12), K(13), and Jokers!
 */
export function isUnoPlayableCard(card: SgsCard): boolean {
  if (card.category === 'uno') return true;
  if (card.category === 'joker') return false;
  return card.rank >= 2 && card.rank <= 9;
}

export function canPlayAsUno(
  card: SgsCard,
  unoTopCard: SgsCard | null,
  unoActiveColor: UnoActiveColor
): boolean {
  if (!isUnoPlayableCard(card)) return false;

  // Wild cards (UNO wild, wild4) always playable
  if (card.unoColor === 'wild') return true;

  // If no top card yet, any UNO-eligible card is valid
  if (!unoTopCard) return true;

  // Same active color matches!
  if (card.unoColor === unoActiveColor) return true;

  // Same UNO action symbol matches!
  if (
    card.category === 'uno' &&
    unoTopCard.category === 'uno' &&
    card.unoAction &&
    card.unoAction === unoTopCard.unoAction
  ) {
    return true;
  }

  // Same UNO number (handles 0 and 1 across colors, plus 2..9)
  if (
    card.unoNumber !== undefined &&
    unoTopCard.unoNumber !== undefined &&
    card.unoNumber === unoTopCard.unoNumber
  ) {
    return true;
  }

  // Normal single-digit number cards (2..9) match by same rank
  if (card.rank >= 2 && card.rank <= 9 && unoTopCard.rank >= 2 && unoTopCard.rank <= 9 && card.rank === unoTopCard.rank) {
    return true;
  }

  return false;
}

export function chooseBestUnoColor(hand: SgsCard[]): UnoActiveColor {
  const counts: Record<UnoActiveColor, number> = {
    red: 0,
    yellow: 0,
    green: 0,
    blue: 0,
  };
  for (const c of hand) {
    if (c.unoColor !== 'wild') {
      counts[c.unoColor]++;
    }
  }
  let best: UnoActiveColor = 'red';
  let max = -1;
  for (const color of ['red', 'yellow', 'green', 'blue'] as UnoActiveColor[]) {
    if (counts[color] > max) {
      max = counts[color];
      best = color;
    }
  }
  return best;
}

// ===== UNO Reverse vs Single-Target Tricks (Never against AOE group tricks!) =====
export const GROUP_TRICK_NAMES = new Set<string>([
  '南蛮入侵',
  '万箭齐发',
  '桃园结义',
  '五谷丰登',
]);

export const SINGLE_TARGET_REVERSIBLE_TRICKS = new Set<string>([
  '决斗',
  '火攻',
  '顺手牵羊',
  '过河拆桥',
  '借刀杀人',
  '乐不思蜀',
  '兵粮寸断',
]);

export function isReversibleSingleTargetTrick(name: string): boolean {
  if (GROUP_TRICK_NAMES.has(name)) return false;
  return SINGLE_TARGET_REVERSIBLE_TRICKS.has(name);
}

export function getReversedTrickHint(name: string): string {
  switch (name) {
    case '决斗':
      return '出杀顺序反转：改为施放者先出【杀】！';
    case '火攻':
      return '反弹火攻：改为施放者受 1 点火焰伤害并暴露 1 枚暗棋！';
    case '顺手牵羊':
      return '反客为主：改为你从施放者处顺走 1 张牌/装备！';
    case '过河拆桥':
      return '以彼之道：改为你拆掉施放者 1 张牌/装备！';
    case '借刀杀人':
      return '反夺武器：改为你夺取施放者的武器（或弃其 1 牌）！';
    case '乐不思蜀':
      return '反弹延时：改为挂到施放者自己的判定区！';
    case '兵粮寸断':
      return '反弹断粮：改为挂到施放者自己的判定区！';
    default:
      return '单体锦囊效果反转！';
  }
}
