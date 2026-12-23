import { DouDizhuCombo, DouDizhuComboType, SgsCard } from './types';
import { getCardRankOrder } from './junzhengDeck';

function countByRank(cards: SgsCard[]): Map<number, SgsCard[]> {
  const map = new Map<number, SgsCard[]>();
  for (const c of cards) {
    const r = getCardRankOrder(c);
    if (!map.has(r)) map.set(r, []);
    map.get(r)!.push(c);
  }
  return map;
}

function isConsecutive(ranks: number[]): boolean {
  if (ranks.length < 2) return true;
  for (let i = 1; i < ranks.length; i++) {
    if (ranks[i] !== ranks[i - 1] + 1) return false;
  }
  return true;
}

function rankNameFromOrder(order: number): string {
  if (order === 14) return 'A';
  if (order === 15) return '2';
  if (order === 16) return '小王';
  if (order === 17) return '大王';
  if (order === 11) return 'J';
  if (order === 12) return 'Q';
  if (order === 13) return 'K';
  return String(order);
}

export function analyzeCombo(cards: SgsCard[]): DouDizhuCombo | null {
  if (!cards || cards.length === 0) return null;
  // Exclude UNO action cards (rank === 0)
  if (cards.some((c) => c.rank <= 0)) return null;

  const n = cards.length;
  const ids = cards.map((c) => c.id);
  const byRank = countByRank(cards);
  const ranks = Array.from(byRank.keys()).sort((a, b) => a - b);
  const freqEntries = ranks.map((r) => ({ rank: r, count: byRank.get(r)!.length }));

  const make = (type: DouDizhuComboType, mainRank: number, length: number, label: string): DouDizhuCombo => ({
    type,
    mainRank,
    length,
    cardIds: ids,
    cards: [...cards],
    label,
  });

  // Rocket: 2, 3, or 4 jokers (4-player Dou Dizhu!)
  const allJokers = cards.every((c) => c.category === 'joker');
  if (allJokers && n >= 2) {
    const label = n === 4 ? '天王炸(4王)' : n === 3 ? '三王炸' : '王炸';
    return make('rocket', 17, n, label);
  }

  // Single
  if (n === 1) {
    const r = ranks[0];
    return make('single', r, 1, `单张 ${rankNameFromOrder(r)}`);
  }

  // Same rank: Pair / Triple / Bomb (4..8)
  if (ranks.length === 1) {
    const r = ranks[0];
    if (n === 2) return make('pair', r, 2, `对${rankNameFromOrder(r)}`);
    if (n === 3) return make('triple', r, 3, `三张${rankNameFromOrder(r)}`);
    if (n >= 4) return make('bomb', r, n, `${n}炸(${rankNameFromOrder(r)})`);
  }

  // Triple + 1 (4 cards)
  if (n === 4) {
    const t = freqEntries.find((e) => e.count === 3);
    if (t) return make('triple_one', t.rank, 1, `三带一(${rankNameFromOrder(t.rank)})`);
  }

  // Triple + pair (5 cards)
  if (n === 5) {
    const t = freqEntries.find((e) => e.count === 3);
    const p = freqEntries.find((e) => e.count === 2);
    if (t && p) return make('triple_pair', t.rank, 1, `三带二(${rankNameFromOrder(t.rank)})`);
  }

  // Straight (>= 5 consecutive singles, max A=14)
  if (n >= 5 && freqEntries.every((e) => e.count === 1) && ranks[ranks.length - 1] <= 14 && isConsecutive(ranks)) {
    return make(
      'straight',
      ranks[0],
      n,
      `顺子 ${rankNameFromOrder(ranks[0])}-${rankNameFromOrder(ranks[ranks.length - 1])}`
    );
  }

  // Pair Straight (>= 3 consecutive pairs, max A=14)
  if (n >= 6 && n % 2 === 0 && freqEntries.every((e) => e.count === 2) && ranks[ranks.length - 1] <= 14 && isConsecutive(ranks)) {
    return make(
      'pair_straight',
      ranks[0],
      ranks.length,
      `连对 ${rankNameFromOrder(ranks[0])}-${rankNameFromOrder(ranks[ranks.length - 1])}`
    );
  }

  // Airplane (pure / with singles / with pairs)
  const triples = freqEntries.filter((e) => e.count === 3 && e.rank <= 14).map((e) => e.rank).sort((a, b) => a - b);
  if (triples.length >= 2) {
    // Find longest consecutive run of triples
    const checkRun = (run: number[]): DouDizhuCombo | null => {
      const k = run.length;
      if (k < 2) return null;
      const runSet = new Set(run);
      const wingCards = cards.filter((c) => !runSet.has(getCardRankOrder(c)));
      const wingLen = wingCards.length;
      const rangeStr = `${rankNameFromOrder(run[0])}-${rankNameFromOrder(run[k - 1])}`;

      if (wingLen === 0) {
        return make('airplane', run[0], k, `✈️飞机(${rangeStr})`);
      }
      if (wingLen === k) {
        return make('airplane_single', run[0], k, `✈️飞机带单(${rangeStr})`);
      }
      if (wingLen === k * 2) {
        const wMap = countByRank(wingCards);
        if (Array.from(wMap.values()).every((arr) => arr.length === 2 || arr.length === 4)) {
          return make('airplane_pair', run[0], k, `✈️飞机带对(${rangeStr})`);
        }
      }
      return null;
    };

    // Pure airplane first
    if (triples.length === ranks.length && isConsecutive(triples)) {
      const res = checkRun(triples);
      if (res) return res;
    }

    // Sub-runs of triples (handles wings that accidentally formed a triple in huge decks)
    const allTripleCandidates = freqEntries
      .filter((e) => e.count >= 3 && e.rank <= 14)
      .map((e) => e.rank)
      .sort((a, b) => a - b);

    for (let len = allTripleCandidates.length; len >= 2; len--) {
      for (let start = 0; start + len <= allTripleCandidates.length; start++) {
        const sub = allTripleCandidates.slice(start, start + len);
        if (!isConsecutive(sub)) continue;
        // Exact match if total cards match k*3, k*4, or k*5
        if (n === len * 3 && freqEntries.every((e) => e.count === 3)) {
          return make('airplane', sub[0], len, `✈️飞机(${rankNameFromOrder(sub[0])}-${rankNameFromOrder(sub[len - 1])})`);
        }
        if (n === len * 4) {
          return make('airplane_single', sub[0], len, `✈️飞机带单(${rankNameFromOrder(sub[0])}-${rankNameFromOrder(sub[len - 1])})`);
        }
        if (n === len * 5) {
          // Verify remaining counts after pulling 3 of each run rank are all even
          const remOk = freqEntries.every((e) => {
            const rem = sub.includes(e.rank) ? e.count - 3 : e.count;
            return rem >= 0 && rem % 2 === 0;
          });
          if (remOk) {
            return make('airplane_pair', sub[0], len, `✈️飞机带对(${rankNameFromOrder(sub[0])}-${rankNameFromOrder(sub[len - 1])})`);
          }
        }
      }
    }
  }

  return null;
}

export function canBeatCombo(prev: DouDizhuCombo, next: DouDizhuCombo): boolean {
  // Rocket rules (4-player: 2-joker < 3-joker < 4-joker)
  if (next.type === 'rocket') {
    if (prev.type !== 'rocket') {
      // 4-joker rocket beats everything; 2/3-joker rocket beats bombs <= 5 or any non-rocket
      if (prev.type === 'bomb') {
        return next.length >= 4 || prev.length <= 5;
      }
      return true;
    }
    return next.length > prev.length;
  }
  if (prev.type === 'rocket') return false;

  // Bomb rules
  if (next.type === 'bomb') {
    if (prev.type !== 'bomb') return true;
    if (next.length !== prev.length) return next.length > prev.length;
    return next.mainRank > prev.mainRank;
  }
  if (prev.type === 'bomb') return false;

  // Same type & length, higher mainRank
  if (next.type !== prev.type) return false;
  if (next.length !== prev.length) return false;
  return next.mainRank > prev.mainRank;
}

export function isAirplaneCombo(combo: DouDizhuCombo): boolean {
  return (
    combo.type === 'airplane' ||
    combo.type === 'airplane_single' ||
    combo.type === 'airplane_pair'
  );
}

/** Find beating combos from a hand (used by AI and hint button) */
export function findBeatingCombos(hand: SgsCard[], prev: DouDizhuCombo): SgsCard[][] {
  const pokerCards = hand.filter((c) => c.rank > 0);
  const byRank = countByRank(pokerCards);
  const ranks = Array.from(byRank.keys()).sort((a, b) => a - b);
  const results: SgsCard[][] = [];

  if (prev.type === 'single') {
    for (const r of ranks) {
      if (r > prev.mainRank) results.push([byRank.get(r)![0]]);
    }
  } else if (prev.type === 'pair') {
    for (const r of ranks) {
      const grp = byRank.get(r)!;
      if (grp.length >= 2 && r > prev.mainRank) results.push(grp.slice(0, 2));
    }
  } else if (prev.type === 'triple') {
    for (const r of ranks) {
      const grp = byRank.get(r)!;
      if (grp.length >= 3 && r > prev.mainRank) results.push(grp.slice(0, 3));
    }
  } else if (prev.type === 'triple_one') {
    for (const r of ranks) {
      const grp = byRank.get(r)!;
      if (grp.length >= 3 && r > prev.mainRank) {
        const wing = pokerCards.find((c) => getCardRankOrder(c) !== r);
        if (wing) results.push([...grp.slice(0, 3), wing]);
      }
    }
  } else if (prev.type === 'triple_pair') {
    for (const r of ranks) {
      const grp = byRank.get(r)!;
      if (grp.length >= 3 && r > prev.mainRank) {
        const pairRank = ranks.find((pr) => pr !== r && byRank.get(pr)!.length >= 2);
        if (pairRank !== undefined) results.push([...grp.slice(0, 3), ...byRank.get(pairRank)!.slice(0, 2)]);
      }
    }
  } else if (prev.type === 'straight') {
    for (let start = prev.mainRank + 1; start + prev.length - 1 <= 14; start++) {
      const pick: SgsCard[] = [];
      let ok = true;
      for (let r = start; r < start + prev.length; r++) {
        const grp = byRank.get(r);
        if (!grp || grp.length < 1) { ok = false; break; }
        pick.push(grp[0]);
      }
      if (ok) results.push(pick);
    }
  } else if (prev.type === 'pair_straight') {
    for (let start = prev.mainRank + 1; start + prev.length - 1 <= 14; start++) {
      const pick: SgsCard[] = [];
      let ok = true;
      for (let r = start; r < start + prev.length; r++) {
        const grp = byRank.get(r);
        if (!grp || grp.length < 2) { ok = false; break; }
        pick.push(grp[0], grp[1]);
      }
      if (ok) results.push(pick);
    }
  } else if (prev.type === 'airplane') {
    for (let start = prev.mainRank + 1; start + prev.length - 1 <= 14; start++) {
      const pick: SgsCard[] = [];
      let ok = true;
      for (let r = start; r < start + prev.length; r++) {
        const grp = byRank.get(r);
        if (!grp || grp.length < 3) { ok = false; break; }
        pick.push(...grp.slice(0, 3));
      }
      if (ok) results.push(pick);
    }
  }

  // Always check bombs (4..8)
  for (const r of ranks) {
    if (r >= 16) continue;
    const grp = byRank.get(r)!;
    if (grp.length >= 4) {
      const cand = analyzeCombo(grp);
      if (cand && canBeatCombo(prev, cand)) results.push(grp);
      if (grp.length > 4) {
        const cand4 = analyzeCombo(grp.slice(0, 4));
        if (cand4 && canBeatCombo(prev, cand4)) results.push(grp.slice(0, 4));
      }
    }
  }

  // Check rocket
  const jokers = pokerCards.filter((c) => c.category === 'joker');
  if (jokers.length >= 2) {
    const rCand = analyzeCombo(jokers);
    if (rCand && canBeatCombo(prev, rCand)) results.push(jokers);
  }

  return results;
}

/** Return all distinct proactive Dou Dizhu combos ordered by tactical value for auto-select UI */
export function findAllProactiveCombos(hand: SgsCard[]): SgsCard[][] {
  const pokerCards = hand.filter((c) => c.rank > 0);
  const byRank = countByRank(pokerCards);
  const ranks = Array.from(byRank.keys()).sort((a, b) => a - b);
  const out: SgsCard[][] = [];
  const seen = new Set<string>();

  const pushUnique = (cards: SgsCard[]) => {
    const key = cards.map((c) => c.id).sort().join('|');
    if (seen.has(key)) return;
    if (analyzeCombo(cards)) {
      seen.add(key);
      out.push(cards);
    }
  };

  // 1. Airplanes
  const tripleRanks = ranks.filter((r) => r <= 14 && byRank.get(r)!.length >= 3);
  for (let i = 0; i + 1 < tripleRanks.length; i++) {
    if (tripleRanks[i + 1] === tripleRanks[i] + 1) {
      pushUnique([
        ...byRank.get(tripleRanks[i])!.slice(0, 3),
        ...byRank.get(tripleRanks[i + 1])!.slice(0, 3),
      ]);
    }
  }

  // 2. Rocket & Bombs
  const jokers = pokerCards.filter((c) => c.category === 'joker');
  if (jokers.length >= 2) pushUnique(jokers);
  for (const r of ranks) {
    if (r <= 15 && byRank.get(r)!.length >= 4) {
      pushUnique(byRank.get(r)!);
    }
  }

  // 3. Straights (5+)
  for (let i = 0; i < ranks.length; i++) {
    if (ranks[i] > 10) break;
    const run: SgsCard[] = [byRank.get(ranks[i])![0]];
    let cur = ranks[i];
    for (let j = i + 1; j < ranks.length; j++) {
      if (ranks[j] === cur + 1 && ranks[j] <= 14) {
        cur = ranks[j];
        run.push(byRank.get(cur)![0]);
      } else {
        break;
      }
    }
    if (run.length >= 5) pushUnique(run);
  }

  // 4. Pair Straights (3+ pairs)
  const pairRanks = ranks.filter((r) => r <= 14 && byRank.get(r)!.length >= 2);
  for (let i = 0; i < pairRanks.length; i++) {
    const run: SgsCard[] = [...byRank.get(pairRanks[i])!.slice(0, 2)];
    let cur = pairRanks[i];
    let len = 1;
    for (let j = i + 1; j < pairRanks.length; j++) {
      if (pairRanks[j] === cur + 1) {
        cur = pairRanks[j];
        run.push(...byRank.get(cur)!.slice(0, 2));
        len++;
      } else {
        break;
      }
    }
    if (len >= 3) pushUnique(run);
  }

  // 5. Triple / Triple+1 / Triple+Pair
  for (const r of tripleRanks) {
    const base = byRank.get(r)!.slice(0, 3);
    const pairWing = pairRanks.find((pr) => pr !== r);
    if (pairWing !== undefined) pushUnique([...base, ...byRank.get(pairWing)!.slice(0, 2)]);
    const singleWing = pokerCards.find((c) => getCardRankOrder(c) !== r);
    if (singleWing) pushUnique([...base, singleWing]);
    pushUnique(base);
  }

  // 6. Pairs
  for (const r of pairRanks) {
    pushUnique(byRank.get(r)!.slice(0, 2));
  }

  return out;
}

/** Find a proactive airplane / straight / bomb / pair combo in AI hand */
export function findBestProactiveCombo(hand: SgsCard[]): SgsCard[] | null {
  const pokerCards = hand.filter((c) => c.rank > 0);
  const byRank = countByRank(pokerCards);
  const ranks = Array.from(byRank.keys()).sort((a, b) => a - b);

  // 1. Prioritize Airplane (✈️ buffs ALL infantry with 工兵!)
  const tripleRanks = ranks.filter((r) => r <= 14 && byRank.get(r)!.length >= 3);
  for (let i = 0; i + 1 < tripleRanks.length; i++) {
    if (tripleRanks[i + 1] === tripleRanks[i] + 1) {
      return [
        ...byRank.get(tripleRanks[i])!.slice(0, 3),
        ...byRank.get(tripleRanks[i + 1])!.slice(0, 3),
      ];
    }
  }

  // 2. Bomb (destroys enemy piece!)
  const bombRank = ranks.find((r) => r <= 15 && byRank.get(r)!.length >= 4);
  if (bombRank !== undefined) return byRank.get(bombRank)!;

  // 3. Rocket
  const jokers = pokerCards.filter((c) => c.category === 'joker');
  if (jokers.length >= 2) return jokers;

  // 4. Straight (5+) -> grants extra chess move!
  for (let i = 0; i < ranks.length; i++) {
    if (ranks[i] > 10) break;
    const run: SgsCard[] = [byRank.get(ranks[i])![0]];
    let cur = ranks[i];
    for (let j = i + 1; j < ranks.length; j++) {
      if (ranks[j] === cur + 1 && ranks[j] <= 14) {
        cur = ranks[j];
        run.push(byRank.get(cur)![0]);
      } else {
        break;
      }
    }
    if (run.length >= 5) return run;
  }

  return null;
}
