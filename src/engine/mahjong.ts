import { HuResult, MahjongMeld, MahjongSuit, MahjongTile, PlayerState } from './types';

// 2P Fast Mahjong: only 万 (wan) + 条 (tiao) = 72 tiles total, NO 定缺!
export const MAHJONG_SUITS: MahjongSuit[] = ['wan', 'tiao'];

export const SUIT_LABEL: Record<MahjongSuit, string> = {
  wan: '万',
  tiao: '条',
  tong: '筒',
};

export const tileKey = (suit: MahjongSuit, value: number): string => `${suit}_${value}`;

export function formatTile(tile: MahjongTile): string {
  return `${tile.value}${SUIT_LABEL[tile.suit]}`;
}

export function formatTileKey(key: string): string {
  const [suit, val] = key.split('_');
  return `${val}${SUIT_LABEL[suit as MahjongSuit] || suit}`;
}

/** 72 tiles: 2 suits (wan, tiao) × 9 ranks × 4 copies */
export function createMahjongWall(): MahjongTile[] {
  const wall: MahjongTile[] = [];
  let seq = 1;
  for (const suit of MAHJONG_SUITS) {
    for (let value = 1; value <= 9; value++) {
      for (let copy = 0; copy < 4; copy++) {
        wall.push({
          id: `mj_${suit}_${value}_${seq++}`,
          suit,
          value: value as MahjongTile['value'],
        });
      }
    }
  }
  return wall;
}

export function sortMahjongHand(hand: MahjongTile[], dingque?: MahjongSuit | null): MahjongTile[] {
  const suitOrder: Record<MahjongSuit, number> = { wan: 0, tiao: 1, tong: 2 };
  return [...hand].sort((a, b) => {
    if (dingque) {
      const ad = a.suit === dingque ? 1 : 0;
      const bd = b.suit === dingque ? 1 : 0;
      if (ad !== bd) return ad - bd;
    }
    if (suitOrder[a.suit] !== suitOrder[b.suit]) {
      return suitOrder[a.suit] - suitOrder[b.suit];
    }
    return a.value - b.value;
  });
}

export function chooseBestDingque(hand: MahjongTile[]): MahjongSuit {
  const counts: Record<MahjongSuit, number> = { wan: 0, tiao: 0, tong: 0 };
  for (const t of hand) counts[t.suit]++;
  let best: MahjongSuit = 'wan';
  let min = Infinity;
  for (const s of MAHJONG_SUITS) {
    if (counts[s] < min) {
      min = counts[s];
      best = s;
    }
  }
  return best;
}

function toCountsMap(tiles: MahjongTile[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const t of tiles) {
    const k = tileKey(t.suit, t.value);
    counts[k] = (counts[k] || 0) + 1;
  }
  return counts;
}

function canFormAllMelds(counts: number[], allowSequence: boolean): boolean {
  let first = -1;
  for (let i = 0; i < 27; i++) {
    if (counts[i] > 0) {
      first = i;
      break;
    }
  }
  if (first === -1) return true;

  if (counts[first] >= 3) {
    counts[first] -= 3;
    if (canFormAllMelds(counts, allowSequence)) {
      counts[first] += 3;
      return true;
    }
    counts[first] += 3;
  }

  if (allowSequence) {
    const pos = first % 9;
    if (pos <= 6 && counts[first + 1] > 0 && counts[first + 2] > 0) {
      counts[first]--;
      counts[first + 1]--;
      counts[first + 2]--;
      if (canFormAllMelds(counts, allowSequence)) {
        counts[first]++;
        counts[first + 1]++;
        counts[first + 2]++;
        return true;
      }
      counts[first]++;
      counts[first + 1]++;
      counts[first + 2]++;
    }
  }
  return false;
}

function toFlatCounts(tiles: MahjongTile[]): number[] {
  const arr = new Array<number>(27).fill(0);
  for (const t of tiles) {
    const offset = t.suit === 'wan' ? 0 : t.suit === 'tiao' ? 9 : 18;
    arr[offset + (t.value - 1)]++;
  }
  return arr;
}

export interface HuContext {
  isSelfDraw?: boolean;
  isGangKai?: boolean;
  isQiangGang?: boolean;
}

export function checkHu(
  hand: MahjongTile[],
  melds: MahjongMeld[],
  dingque: MahjongSuit | null | undefined,
  ctx: HuContext = {}
): HuResult {
  // Only enforce dingque when explicitly set (2P fast mode uses null = no dingque)
  if (dingque) {
    if (hand.some((t) => t.suit === dingque)) {
      return { canHu: false, fan: 0, patterns: [] };
    }
    if (melds.some((m) => m.tiles.some((t) => t.suit === dingque))) {
      return { canHu: false, fan: 0, patterns: [] };
    }
  }

  // Must be 3*k + 2 (e.g. 11 tiles = 3 melds + 1 pair in 2P fast mode, or 14 in classic)
  if (hand.length % 3 !== 2) {
    return { canHu: false, fan: 0, patterns: [] };
  }

  const allTiles = [...hand, ...melds.flatMap((m) => m.tiles)];
  const suitsPresent = new Set(allTiles.map((t) => t.suit));
  const isQingYiSe = suitsPresent.size === 1;

  const flat = toFlatCounts(hand);
  const patterns: string[] = [];
  let fan = 1;
  let valid = false;
  let isDuiDuiHu = false;

  // Classic 7-pair check when hand has 14 tiles and no melds
  if (melds.length === 0 && hand.length === 14) {
    let pairs = 0;
    let quads = 0;
    for (let i = 0; i < 27; i++) {
      if (flat[i] === 2) pairs++;
      else if (flat[i] === 4) { pairs += 2; quads++; }
      else if (flat[i] !== 0) { pairs = -1; break; }
    }
    if (pairs === 7) {
      valid = true;
      if (quads > 0) {
        patterns.push('龙七对');
        fan = Math.max(fan, 4 * Math.pow(2, quads - 1));
      } else {
        patterns.push('七对');
        fan = Math.max(fan, 2);
      }
    }
  }

  // Standard melds + pair (works cleanly for 11 tiles = 3 melds + 1 pair!)
  if (!valid) {
    for (let i = 0; i < 27; i++) {
      if (flat[i] >= 2) {
        flat[i] -= 2;
        const okDui = canFormAllMelds(flat, false);
        flat[i] += 2;
        if (okDui) {
          valid = true;
          isDuiDuiHu = true;
          break;
        }
      }
    }
    if (!valid) {
      for (let i = 0; i < 27; i++) {
        if (flat[i] >= 2) {
          flat[i] -= 2;
          const okStd = canFormAllMelds(flat, true);
          flat[i] += 2;
          if (okStd) {
            valid = true;
            break;
          }
        }
      }
    }
    if (valid) {
      if (isDuiDuiHu) {
        patterns.push('对对胡');
        fan *= 2;
      } else {
        patterns.push('平胡');
      }
    }
  }

  if (!valid) return { canHu: false, fan: 0, patterns: [] };

  const fullCounts = toCountsMap(allTiles);
  let genCount = 0;
  for (const c of Object.values(fullCounts)) {
    if (c >= 4) genCount++;
  }
  if (genCount > 0 && !patterns.includes('龙七对')) {
    patterns.push(`带根×${genCount}`);
    fan *= Math.pow(2, genCount);
  }

  if (isQingYiSe) {
    patterns.push('清一色');
    fan *= 4;
  }
  if (ctx.isSelfDraw) {
    patterns.push('自摸');
    fan *= 2;
  }
  if (ctx.isGangKai) {
    patterns.push('杠上开花');
    fan *= 2;
  }
  if (ctx.isQiangGang) {
    patterns.push('抢杠胡');
    fan *= 2;
  }

  return { canHu: true, fan, patterns };
}

export function getTingTiles(
  hand: MahjongTile[],
  melds: MahjongMeld[],
  dingque: MahjongSuit | null | undefined
): string[] {
  if (hand.length % 3 !== 1) return [];
  if (dingque && hand.some((t) => t.suit === dingque)) return [];
  const tings: string[] = [];
  for (const suit of MAHJONG_SUITS) {
    if (dingque && suit === dingque) continue;
    for (let value = 1; value <= 9; value++) {
      const dummy: MahjongTile = { id: '__test__', suit, value: value as MahjongTile['value'] };
      if (checkHu([...hand, dummy], melds, dingque).canHu) {
        tings.push(tileKey(suit, value));
      }
    }
  }
  return tings;
}

export function getDiscardClaims(
  player: PlayerState,
  discardedTile: MahjongTile
): { canHu: boolean; huResult: HuResult; canGang: boolean; canPeng: boolean } {
  const huResult = checkHu([...player.mahjongHand, discardedTile], player.mahjongMelds, player.dingque);
  if (player.hasHu) {
    return { canHu: huResult.canHu, huResult, canGang: false, canPeng: false };
  }
  if (player.dingque && discardedTile.suit === player.dingque) {
    return { canHu: false, huResult: { canHu: false, fan: 0, patterns: [] }, canGang: false, canPeng: false };
  }
  const sameCount = player.mahjongHand.filter(
    (t) => t.suit === discardedTile.suit && t.value === discardedTile.value
  ).length;
  return {
    canHu: huResult.canHu,
    huResult,
    canGang: sameCount >= 3,
    canPeng: sameCount >= 2,
  };
}

export function getSelfActions(player: PlayerState, isGangKai = false): {
  canZimoHu: boolean;
  huResult: HuResult;
  anGangKeys: string[];
  buGangKeys: string[];
} {
  const huResult = checkHu(player.mahjongHand, player.mahjongMelds, player.dingque, { isSelfDraw: true, isGangKai });
  const anGangKeys: string[] = [];
  const buGangKeys: string[] = [];

  if (!player.hasHu) {
    const counts = toCountsMap(player.mahjongHand);
    for (const [k, count] of Object.entries(counts)) {
      if (count >= 4 && (!player.dingque || !k.startsWith(`${player.dingque}_`))) {
        anGangKeys.push(k);
      }
    }
    for (const m of player.mahjongMelds) {
      if (m.type === 'peng' && m.tiles.length === 3) {
        const ref = m.tiles[0];
        if (
          (!player.dingque || ref.suit !== player.dingque) &&
          player.mahjongHand.some((t) => t.suit === ref.suit && t.value === ref.value)
        ) {
          buGangKeys.push(tileKey(ref.suit, ref.value));
        }
      }
    }
  }
  return {
    canZimoHu: huResult.canHu,
    huResult,
    anGangKeys,
    buGangKeys,
  };
}
