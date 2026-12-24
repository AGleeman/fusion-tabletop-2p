import { describe, expect, it } from 'vitest';
import {
  TOPOLOGY,
  campLocalToGlobal,
  generatePresetFormation,
  getLegalMoves,
  getReviveEligibleNodeIds,
  getSeatPieceCount,
  getTrickEligibleTargets,
  nodeId,
  resolvePieceCombat,
  validateCampFormation,
} from '../boardTopology';
import { createMainDeck } from '../junzhengDeck';
import { analyzeCombo } from '../doudizhu';
import { canPlayAsUno, isUnoPlayableCard } from '../uno';
import { checkHu, createMahjongWall } from '../mahjong';
import {
  createInitialState,
  dispatchAction,
  getEffectiveHandLimit,
  getRemainingChessMoves,
  getRevivablePieceKinds,
} from '../gameEngine';
import { computeBotAction } from '../../ai/botController';
import { BoardState, MahjongTile, SgsCard } from '../types';

const makeCard = (
  id: string,
  name: string,
  suit: SgsCard['suit'],
  rank: number,
  overrides: Partial<SgsCard> = {}
): SgsCard => ({
  id,
  name,
  suit,
  rank,
  category: suit === 'uno' ? 'uno' : suit === 'joker' ? 'joker' : 'basic',
  unoColor:
    suit === 'heart'
      ? 'red'
      : suit === 'diamond'
        ? 'yellow'
        : suit === 'club'
          ? 'green'
          : suit === 'spade'
            ? 'blue'
            : 'wild',
  description: name,
  ...overrides,
});

const makeTile = (id: string, suit: MahjongTile['suit'], value: MahjongTile['value']): MahjongTile => ({
  id,
  suit,
  value,
});

describe('2P Luzhanqi 12×5 Board Topology', () => {
  it('has exactly 60 nodes, 3 frontline crossings open, and 2 山界 gaps blocked', () => {
    expect(TOPOLOGY.nodeList.length).toBe(60);
    // Frontline open crossings: cols 0, 2, 4
    for (const c of [0, 2, 4]) {
      expect(TOPOLOGY.railAdj[nodeId(5, c)]).toContain(nodeId(6, c));
      expect(TOPOLOGY.roadAdj[nodeId(5, c)]).toContain(nodeId(6, c));
    }
    // 山界 blocked: cols 1, 3
    for (const c of [1, 3]) {
      expect(TOPOLOGY.railAdj[nodeId(5, c)]).not.toContain(nodeId(6, c));
      expect(TOPOLOGY.roadAdj[nodeId(5, c)]).not.toContain(nodeId(6, c));
    }
  });

  it('validates all preset formations and frontline rail traversal', () => {
    for (const style of ['balanced', 'aggressive', 'defensive', 'random'] as const) {
      expect(validateCampFormation(0, generatePresetFormation(0, style, 999)).valid).toBe(true);
      expect(validateCampFormation(1, generatePresetFormation(1, style, 999)).valid).toBe(true);
    }
    const board: BoardState = {};
    for (const n of TOPOLOGY.nodeList) board[n.id] = null;
    board[nodeId(6, 0)] = { id: 's_eng', owner: 0, kind: 'engineer', revealed: true };
    board[nodeId(5, 0)] = null;
    board[nodeId(1, 0)] = { id: 'n_mine', owner: 1, kind: 'mine', revealed: true };
    expect(getLegalMoves(board, nodeId(6, 0), 0, false)).toContain(nodeId(1, 0));
    expect(resolvePieceCombat(board[nodeId(6, 0)]!, board[nodeId(1, 0)]!, false).result).toBe('attacker_wins');

    // Camp local-to-global sanity
    expect(campLocalToGlobal(0, 0, 0)).toEqual([6, 0]);
    expect(campLocalToGlobal(1, 0, 0)).toEqual([5, 4]);
  });
});

describe('2P Fusion Engine Core Mechanics', () => {
  it('ships exact 376 main cards and 72 fast mahjong tiles (wan+tiao only), UNO 2-9 only as poker', () => {
    const deck = createMainDeck();
    expect(deck.length).toBe(376);
    const wall = createMahjongWall();
    expect(wall.length).toBe(72);
    expect(wall.some((t) => t.suit === 'tong')).toBe(false);
    const topRed5 = deck.find((c) => c.unoNumber === 5 && c.unoColor === 'red')!;
    expect(isUnoPlayableCard(makeCard('bad_j', '杀', 'heart', 11))).toBe(false);
    expect(canPlayAsUno(makeCard('ok_7', '火杀', 'heart', 7), topRed5, 'red')).toBe(true);
    const u7 = deck.find((c) => c.unoNumber === 7)!;
    const pk7 = makeCard('pk7', '扑克', 'spade', 7, { category: 'poker' });
    expect(analyzeCombo([u7, pk7])?.type).toBe('pair');
  });

  it('deals 10 Mahjong tiles with no dingque and allows fast 11-tile Hu (3 melds + 1 pair)', () => {
    const s = createInitialState({
      enableGenerals: false,
      playerGeneral: 'none',
      southFormation: generatePresetFormation(0, 'balanced', 777),
      firstSeat: 0,
      deferFirstTurn: true,
      seed: 777,
    });
    expect(s.players[0].mahjongHand.length).toBe(10);
    expect(s.players[1].mahjongHand.length).toBe(10);
    expect(s.players[0].dingque).toBeNull();
    expect(s.players[1].dingque).toBeNull();

    // 11-tile mixed wan+tiao hand (no dingque!) wins cleanly!
    const fastHuHand: MahjongTile[] = [
      makeTile('w1', 'wan', 1), makeTile('w2', 'wan', 2), makeTile('w3', 'wan', 3),
      makeTile('w4', 'wan', 5), makeTile('w5', 'wan', 5), makeTile('w6', 'wan', 5),
      makeTile('t1', 'tiao', 2), makeTile('t2', 'tiao', 3), makeTile('t3', 'tiao', 4),
      makeTile('t4', 'tiao', 8), makeTile('t5', 'tiao', 8),
    ];
    expect(checkHu(fastHuHand, [], null).canHu).toBe(true);
  });

  it('requires manual DISCARD_HAND selection, supports UNO stack, REVIVE_PIECE_PICK & FLAG_DYING_RESCUE', () => {
    let s = createInitialState({
      enableGenerals: true,
      playerGeneral: 'zhangfei',
      southFormation: generatePresetFormation(0, 'balanced', 801),
      firstSeat: 0,
      seed: 801,
    });
    s.unoActiveColor = 'green';
    s.players[0].isBot = false;
    s.players[1].isBot = false;

    // 1. 张飞 base move budget is strictly 1 (never inflated by 【杀】 count!)
    const s1 = makeCard('s1', '杀', 'heart', 7);
    const s2 = makeCard('s2', '杀', 'diamond', 8);
    const k1 = makeCard('k1', '桃', 'heart', 4);
    const k2 = makeCard('k2', '闪', 'diamond', 2);
    const d1 = makeCard('d1', '扑克', 'club', 3, { category: 'poker' });
    const d2 = makeCard('d2', '扑克', 'club', 4, { category: 'poker' });
    s.players[0].mainHand = [s1, s2, k1, k2, d1, d2];
    expect(getRemainingChessMoves(s, 0)).toBe(1);

    // 2. Manual DISCARD_HAND
    s.turnFlags.movedPiece = true;
    s = dispatchAction(s, { type: 'END_TURN', seat: 0 });
    expect(s.pendingPrompt?.kind).toBe('DISCARD_HAND');
    expect(dispatchAction(s, { type: 'DISCARD_MAIN_CARDS', seat: 0, cardIds: [d1.id] })).toBe(s);
    s = dispatchAction(s, { type: 'DISCARD_MAIN_CARDS', seat: 0, cardIds: [d1.id, d2.id] });
    expect(s.players[0].mainHand.map((c) => c.id)).toEqual([s1.id, s2.id, k1.id, k2.id]);
    expect(s.turnPhase).toBe('end_mahjong');

    // 3. UNO stack + REVIVE_PIECE_PICK
    s.turnPhase = 'action';
    s.players[0].mainHand = [makeCard('u_one', '闪', 'club', 2)];
    s = dispatchAction(s, { type: 'CALL_UNO', seat: 0 });
    expect(s.players[0].unoStack).toBe(1);
    const dropped = Object.entries(s.board)
      .filter(([, p]) => p && p.owner === 0 && p.kind !== 'flag' && p.kind !== 'mine')
      .slice(0, 2)
      .map(([id]) => id);
    s.board[dropped[0]] = null;
    s.board[dropped[1]] = null;
    s.players[0].fallenPieces = ['commander', 'bomb'];
    const before = getSeatPieceCount(s.board, 0);
    s = dispatchAction(s, { type: 'USE_UNO_STACK', seat: 0, effect: 'peach' });
    expect(s.pendingPrompt?.kind).toBe('REVIVE_PIECE_PICK');
    s = dispatchAction(s, { type: 'PICK_REVIVE_PIECE', seat: 0, pieceKind: 'bomb' });
    expect(s.pendingPrompt?.kind).toBe('REVIVE_NODE_PICK');
    const campSlot = TOPOLOGY.campNodesBySeat[0].find((n) => n.kind === 'camp' && !s.board[n.id])!.id;
    // Out-of-territory enemy node MUST be rejected
    expect(dispatchAction(s, { type: 'PLACE_REVIVE_PIECE', seat: 0, targetNodeId: nodeId(2, 2) })).toBe(s);
    // Reviving into own empty 行营 camp IS allowed!
    s = dispatchAction(s, { type: 'PLACE_REVIVE_PIECE', seat: 0, targetNodeId: campSlot });
    expect(s.board[campSlot]?.kind).toBe('bomb');
    expect(getSeatPieceCount(s.board, 0)).toBe(before + 1);
    expect(s.players[0].fallenPieces).toEqual(['commander']);

    // Verify full own-territory blocks revival completely
    const savedBoard = { ...s.board };
    for (const n of TOPOLOGY.campNodesBySeat[0]) {
      if (!s.board[n.id]) s.board[n.id] = { id: `fill2_${n.id}`, owner: 0, kind: 'engineer', revealed: true };
    }
    expect(getReviveEligibleNodeIds(s.board, 0)).toEqual([]);
    expect(getRevivablePieceKinds(s, 0)).toEqual([]);
    s.board = savedBoard;

    // 4. 2P UNO Reverse skips opponent
    const rev = makeCard('u_rev', 'UNO反转', 'uno', 0, { unoColor: 'green', unoAction: 'reverse' });
    s.players[0].mainHand = [rev, makeCard('u_keep', '闪', 'club', 9)];
    s.players[1].mainHand = [];
    s = dispatchAction(s, { type: 'PLAY_UNO_CARD', seat: 0, cardId: rev.id });
    expect(s.skipSeats).toContain(1);

    // 5. 军旗濒死自救 with 酒 destroys flag-capturing piece!
    const flagId = nodeId(11, 1);
    const atkId = nodeId(10, 1);
    s.board[flagId] = { id: 'my_flag', owner: 0, kind: 'flag', revealed: false };
    s.board[atkId] = { id: 'n_cmd', owner: 1, kind: 'commander', revealed: true };
    const nSha = makeCard('n_sha', '杀', 'heart', 5);
    s.players[1].mainHand = [nSha, makeCard('n_keep', '闪', 'club', 2)];
    s.players[0].mainHand = [makeCard('s_wine', '酒', 'spade', 3), makeCard('s_keep', '闪', 'diamond', 5)];
    s.currentSeat = 1;
    s.turnPhase = 'action';
    s.turnFlags.movedPiece = false;
    s.turnFlags.baseMovesUsed = 0;
    s.turnFlags.playedShaCount = 0;
    s = dispatchAction(s, { type: 'MOVE_PIECE', seat: 1, fromId: atkId, toId: flagId, shaCardId: nSha.id });
    s = dispatchAction(s, { type: 'RESPOND_SGS', seat: 0, accept: true });
    expect(s.pendingPrompt?.kind).toBe('FLAG_DYING_RESCUE');
    s = dispatchAction(s, { type: 'RESPOND_FLAG_DYING', seat: 0, save: true, cardId: 's_wine' });
    expect(s.board[flagId]?.id).toBe('my_flag');
    expect(s.board[atkId]).toBeNull();

    // 6. 明杠 draws replacement tile & supports 杠上开花
    s.currentSeat = 0;
    s.turnPhase = 'end_mahjong';
    s.turnFlags.discardedMahjong = false;
    s.players[0].dingque = 'wan';
    s.players[1].dingque = 'wan';
    s.players[0].mahjongHand = [makeTile('g_d1', 'tong', 5), makeTile('g_k1', 'tiao', 9)];
    s.players[1].mahjongHand = [
      makeTile('mg1', 'tong', 5), makeTile('mg2', 'tong', 5), makeTile('mg3', 'tong', 5),
      makeTile('mg4', 'tiao', 1), makeTile('mg5', 'tiao', 1), makeTile('mg6', 'tiao', 1),
      makeTile('mg7', 'tiao', 2), makeTile('mg8', 'tiao', 2), makeTile('mg9', 'tiao', 2),
      makeTile('mg10', 'tiao', 3), makeTile('mg11', 'tiao', 3), makeTile('mg12', 'tiao', 3),
      makeTile('mg13', 'tiao', 4),
    ];
    s.mahjongWall.push(makeTile('gk_draw', 'tiao', 4));
    s = dispatchAction(s, { type: 'DISCARD_MAHJONG', seat: 0, tileId: 'g_d1' });
    expect(s.pendingPrompt?.kind).toBe('MAHJONG_CLAIM');
    s = dispatchAction(s, { type: 'CLAIM_MAHJONG', seat: 1, decision: 'gang' });
    expect(s.pendingPrompt?.kind).toBe('MAHJONG_GANG_DISCARD');
    s = dispatchAction(s, { type: 'SELF_MAHJONG_ACTION', seat: 1, action: 'zimo_hu' });
    expect(s.players[1].huCount).toBe(1);
    expect(s.logs.some((l) => l.text.includes('杠上开花'))).toBe(true);

    // 7. 方天画戟 in 1v1 sweeps opponent's outside-camp piece
    expect(getTrickEligibleTargets(s.board, 1).length).toBeGreaterThan(0);

    // 8. Emptying hand triggers UNO burst WITHOUT auto-drawing 4 cards
    s.currentSeat = 0;
    s.turnPhase = 'action';
    s.pendingPrompt = null;
    s.unoActiveColor = 'red';
    const lastUno = makeCard('u_last_0', 'UNO数字5', 'uno', 5, { unoColor: 'red', unoNumber: 5 });
    s.players[0].mainHand = [lastUno];
    s = dispatchAction(s, { type: 'PLAY_UNO_CARD', seat: 0, cardId: lastUno.id });
    expect(s.players[0].mainHand.length).toBe(0);
    expect(s.players[0].unoCalled).toBe(false);
  });
});

describe('Headless 2-Bot Stress Simulation', () => {
  it('runs smoothly without deadlocks with generals ON and OFF', () => {
    for (const enableGenerals of [true, false]) {
      let s = createInitialState({
        enableGenerals,
        playerGeneral: 'zhangfei',
        southFormation: generatePresetFormation(0, 'balanced', 123),
        southDingque: 'wan',
        seed: enableGenerals ? 2026 : 3030,
      });
      for (const p of s.players) p.isBot = true;

      let steps = 0;
      const maxSteps = 500;
      while (s.phase === 'playing' && s.turn < 60 && steps < maxSteps) {
        const action = computeBotAction(s);
        expect(action).not.toBeNull();
        const next = dispatchAction(s, action!);
        expect(next).not.toBe(s);
        s = next;
        steps++;
      }
      expect(steps).toBeGreaterThan(40);
      expect(s.turn).toBeGreaterThan(8);
      expect(s.logs.length).toBeGreaterThan(15);
    }
  });
});

describe('2P Phase 1 Mechanics: 司马懿【鬼才】, UNO Hand Limit & Draw-Phase 【突袭】', () => {
  it('supports SIMAYI_GUICAI with Poker card and populates lastJudge', () => {
    let s = createInitialState({
      enableGenerals: true,
      playerGeneral: 'simayi',
      southFormation: generatePresetFormation(0, 'balanced', 901),
      firstSeat: 0,
      seed: 901,
    });
    s.players[0].isBot = false;
    s.players[1].isBot = false;
    s.players[1].equipment.armor = makeCard('bg_2p', '八卦阵', 'spade', 2, { category: 'armor' });
    const pkRed = makeCard('pk_r', '♥6', 'heart', 6, { category: 'poker' });
    s.players[0].mainHand = [pkRed];
    s.mainDeck.push(makeCard('blk_2p', '杀', 'spade', 8));
    const fromId = nodeId(6, 2);
    const toId = nodeId(5, 2);
    s.board[fromId] = { id: 'p0_c', owner: 0, kind: 'commander', revealed: true };
    s.board[toId] = { id: 'p1_p', owner: 1, kind: 'platoon', revealed: true };

    s = dispatchAction(s, { type: 'MOVE_PIECE', seat: 0, fromId, toId });
    expect(s.pendingPrompt?.kind).toBe('SIMAYI_GUICAI');
    s = dispatchAction(s, { type: 'RESPOND_GUICAI', seat: 0, cardId: pkRed.id });
    expect(s.lastJudge?.replacedCard?.id).toBe(pkRed.id);
    expect(s.lastJudge?.hit).toBe(true);
    expect(s.board[toId]?.id).toBe('p1_p');
  });

  it('adds +1 hand limit per UNO stack and triggers draw-phase TUXI_CHOICE (max 1 target)', () => {
    let s = createInitialState({
      enableGenerals: true,
      playerGeneral: 'zhangliao',
      southFormation: generatePresetFormation(0, 'balanced', 902),
      firstSeat: 0,
      seed: 902,
    });
    expect(s.pendingPrompt?.kind).toBe('TUXI_CHOICE');
    if (s.pendingPrompt?.kind === 'TUXI_CHOICE') {
      expect(s.pendingPrompt.maxTargets).toBe(1);
    }
    const beforeSelf = s.players[0].mainHand.length;
    const beforeOpp = s.players[1].mainHand.length;
    s = dispatchAction(s, { type: 'RESPOND_TUXI', seat: 0, targetSeats: [1] });
    expect(s.players[1].mainHand.length).toBe(beforeOpp - 1);
    expect(s.players[0].mainHand.length).toBe(beforeSelf + 4); // stole 1 + drew 3

    s.players[0].unoStack = 2;
    expect(getEffectiveHandLimit(s.players[0])).toBe(6);
  });
});
