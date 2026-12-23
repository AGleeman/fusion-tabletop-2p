import { describe, expect, it } from 'vitest';
import {
  TOPOLOGY,
  campLocalToGlobal,
  generatePresetFormation,
  getLegalMoves,
  getSeatPieceCount,
  getTrickEligibleTargets,
  nodeId,
  resolvePieceCombat,
  validateCampFormation,
} from '../boardTopology';
import { createMainDeck } from '../junzhengDeck';
import { analyzeCombo } from '../doudizhu';
import { canPlayAsUno, isUnoPlayableCard } from '../uno';
import { createMahjongWall } from '../mahjong';
import {
  createInitialState,
  dispatchAction,
  getRemainingChessMoves,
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
  it('ships exact 376 main cards and 108 mahjong tiles, UNO 2-9 only as poker', () => {
    const deck = createMainDeck();
    expect(deck.length).toBe(376);
    expect(createMahjongWall().length).toBe(108);
    const topRed5 = deck.find((c) => c.unoNumber === 5 && c.unoColor === 'red')!;
    expect(isUnoPlayableCard(makeCard('bad_j', '杀', 'heart', 11))).toBe(false);
    expect(canPlayAsUno(makeCard('ok_7', '火杀', 'heart', 7), topRed5, 'red')).toBe(true);
    const u7 = deck.find((c) => c.unoNumber === 7)!;
    const pk7 = makeCard('pk7', '扑克', 'spade', 7, { category: 'poker' });
    expect(analyzeCombo([u7, pk7])?.type).toBe('pair');
  });

  it('requires manual DISCARD_HAND selection, supports UNO stack, REVIVE_PIECE_PICK & FLAG_DYING_RESCUE', () => {
    let s = createInitialState({
      enableGenerals: true,
      playerGeneral: 'zhangfei',
      southFormation: generatePresetFormation(0, 'balanced', 801),
      southDingque: 'wan',
      firstSeat: 0,
      seed: 801,
    });
    s.unoActiveColor = 'green';
    s.players[0].isBot = false;
    s.players[1].isBot = false;

    // 1. 张飞 with 2 杀 gets 2 moves
    const s1 = makeCard('s1', '杀', 'heart', 7);
    const s2 = makeCard('s2', '杀', 'diamond', 8);
    const k1 = makeCard('k1', '桃', 'heart', 4);
    const k2 = makeCard('k2', '闪', 'diamond', 2);
    const d1 = makeCard('d1', '扑克', 'club', 3, { category: 'poker' });
    const d2 = makeCard('d2', '扑克', 'club', 4, { category: 'poker' });
    s.players[0].mainHand = [s1, s2, k1, k2, d1, d2];
    expect(getRemainingChessMoves(s, 0)).toBe(2);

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
    expect(getSeatPieceCount(s.board, 0)).toBe(before + 1);
    expect(s.players[0].fallenPieces).toEqual(['commander']);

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
