import { GameAction, GameState, MahjongTile, PIECE_META, Seat, SgsCard, isEnemy } from '../engine/types';
import {
  findReviveNodeId,
  getLegalMoves,
  getMissileEligibleTargets,
  getMobileNonFlagNodes,
  getNonFlagNodes,
  getTrickEligibleTargets,
  TOPOLOGY,
} from '../engine/boardTopology';
import {
  canAttackWithChess,
  canBonusAttackWithChess,
  getFlagRescueOptions,
  getRemainingChessMoves,
  getRevivablePieceKinds,
  hasAnyEmptyLegalMove,
  hasZhangbaSha,
  isCardUsableAsSha,
  isGuicaiCard,
} from '../engine/gameEngine';
import { findBeatingCombos, findBestProactiveCombo } from '../engine/doudizhu';
import { canPlayAsUno, chooseBestUnoColor } from '../engine/uno';
import { getSelfActions, getTingTiles } from '../engine/mahjong';

function pickWorstMahjongTile(state: GameState, seat: Seat): MahjongTile | null {
  const p = state.players[seat];
  if (p.mahjongHand.length === 0) return null;

  if (p.dingque) {
    const dqTiles = p.mahjongHand.filter((t) => t.suit === p.dingque);
    if (dqTiles.length > 0) return dqTiles[0];
  }

  if (p.hasHu) return p.mahjongHand[p.mahjongHand.length - 1];

  let worst = p.mahjongHand[0];
  let worstScore = Infinity;
  for (const t of p.mahjongHand) {
    let score = 0;
    for (const o of p.mahjongHand) {
      if (o.id === t.id || o.suit !== t.suit) continue;
      const diff = Math.abs(o.value - t.value);
      if (diff === 0) score += 3;
      else if (diff === 1) score += 2;
      else if (diff === 2) score += 1;
    }
    if (score < worstScore) {
      worstScore = score;
      worst = t;
    }
  }
  return worst;
}

function pickBestMissileTarget(state: GameState, seat: Seat): string | null {
  const targets = getMissileEligibleTargets(state.board, seat);
  if (targets.length === 0) return null;

  let bestId = targets[0];
  let bestScore = -1;
  for (const id of targets) {
    const piece = state.board[id]!;
    let score = 10;
    if (piece.kind === 'flag') score = 1000;
    else if (piece.revealed) {
      score = 20 + PIECE_META[piece.kind].rank * 10;
      if (piece.kind === 'mine') score = 65;
      if (piece.kind === 'bomb') score = 55;
    } else {
      const node = TOPOLOGY.nodes[id];
      score = 15 + (node.lr ?? 0) * 3;
    }
    if (score > bestScore) {
      bestScore = score;
      bestId = id;
    }
  }
  return bestId;
}

function pickBestChessMove(state: GameState, seat: Seat): { fromId: string; toId: string } | null {
  const p = state.players[seat];
  const buff = p.engineerBuffRounds > 0;
  const allowAttack = canAttackWithChess(state, seat);
  const mustFallbackRetreat = !allowAttack && !hasAnyEmptyLegalMove(state, seat);
  let best: { fromId: string; toId: string; score: number } | null = null;

  for (const [fromId, piece] of Object.entries(state.board)) {
    if (!piece || piece.owner !== seat) continue;
    const moves = getLegalMoves(state.board, fromId, seat, buff);
    if (moves.length === 0) continue;

    for (const toId of moves) {
      const target = state.board[toId];
      if (target && !allowAttack && !mustFallbackRetreat) continue;

      const toNode = TOPOLOGY.nodes[toId];
      let score = 1;

      if (target && isEnemy(seat, target.owner)) {
        if (target.kind === 'flag') {
          score = 10000;
        } else if (target.revealed) {
          if (target.kind === 'mine') {
            score = piece.kind === 'engineer' || buff ? 200 : -500;
          } else if (target.kind === 'bomb') {
            score = PIECE_META[piece.kind].rank <= 3 ? 120 : -80;
          } else if (piece.kind === 'bomb') {
            score = PIECE_META[target.kind].rank >= 7 ? 180 : -20;
          } else {
            const defPl = state.players[target.owner];
            let bonus = 0;
            if (PIECE_META[piece.kind].infantry && PIECE_META[piece.kind].rank < 7) {
              if (p.wineActive) bonus += 1;
              if (p.equipment.horseMinus) bonus += 1;
              if (defPl.equipment.horsePlus) bonus -= 1;
              if (p.equipment.weapon?.name === '古锭刀' && defPl.mainHand.length === 0) bonus += 1;
            }
            const diff = PIECE_META[piece.kind].rank + bonus - PIECE_META[target.kind].rank;
            score = diff > 0 ? 150 + PIECE_META[target.kind].rank * 8 : diff === 0 ? 40 : -200;
          }
        } else {
          score = piece.kind === 'commander' ? -10 : 35 + (6 - PIECE_META[piece.kind].rank) * 3;
        }
      } else {
        if (toNode.kind === 'camp') score += 25;
        if (toNode.kind === 'center') score += 18;
        if (toNode.isRail) score += 8;
        const distFrom = Math.abs(TOPOLOGY.nodes[fromId].r - 8) + Math.abs(TOPOLOGY.nodes[fromId].c - 8);
        const distTo = Math.abs(toNode.r - 8) + Math.abs(toNode.c - 8);
        score += (distFrom - distTo) * 2;
      }

      if (!best || score > best.score) {
        best = { fromId, toId, score };
      }
    }
  }
  return best ? { fromId: best.fromId, toId: best.toId } : null;
}

function scoreCardForPick(card: SgsCard): number {
  if (card.name === '无懈可击') return 95;
  if (card.name === '火杀' || card.name === '雷杀') return 88;
  if (card.name === '杀') return 82;
  if (card.name === '闪') return 78;
  if (card.name === '桃') return 76;
  if (card.name === '无中生有') return 90;
  if (card.category === 'uno') return 70;
  if (card.category === 'armor' || card.category === 'weapon') return 66;
  if (card.category === 'trick') return 62;
  return 40;
}

function pickBestOutsideTarget(
  state: GameState,
  pickerSeat: Seat,
  targetSeat: Seat | 'any_enemy'
): string | null {
  const targets =
    targetSeat === 'any_enemy'
      ? state.players
          .filter((p) => !p.eliminated && isEnemy(pickerSeat, p.seat))
          .flatMap((p) => getTrickEligibleTargets(state.board, p.seat))
      : getTrickEligibleTargets(state.board, targetSeat);
  if (targets.length === 0) return null;
  let bestId = targets[0];
  let bestScore = -1;
  for (const id of targets) {
    const piece = state.board[id]!;
    let score = 15 + (TOPOLOGY.nodes[id].lr ?? 0) * 2;
    if (piece.revealed) {
      score = 30 + PIECE_META[piece.kind].rank * 10;
      if (piece.kind === 'mine') score = 70;
      if (piece.kind === 'bomb') score = 60;
    }
    if (score > bestScore) {
      bestScore = score;
      bestId = id;
    }
  }
  return bestId;
}

export function computeBotAction(state: GameState): GameAction | null {
  if (state.phase === 'ended' || state.turn === 0) return null;

  const prompt = state.pendingPrompt;
  if (prompt) {
    if (prompt.kind === 'MISSILE_TARGET') {
      const shooter = prompt.queue[0];
      const targetNodeId = pickBestMissileTarget(state, shooter);
      if (targetNodeId) return { type: 'LAUNCH_MISSILE', seat: shooter, targetNodeId };
      return null;
    }

    if (prompt.kind === 'PICK_OUTSIDE_PIECE') {
      const targetNodeId = pickBestOutsideTarget(state, prompt.pickerSeat, prompt.targetSeat);
      if (targetNodeId) return { type: 'PICK_OUTSIDE_PIECE', seat: prompt.pickerSeat, targetNodeId };
      return null;
    }

    if (prompt.kind === 'HUOGONG_DISCARD') {
      const caster = state.players[prompt.casterSeat];
      const match = caster.mainHand.find((c) =>
        prompt.shownCard.suit === 'uno'
          ? c.unoColor === prompt.shownCard.unoColor && prompt.shownCard.unoColor !== 'wild'
          : c.suit === prompt.shownCard.suit
      );
      return { type: 'RESPOND_HUOGONG', seat: prompt.casterSeat, discardCardId: match?.id };
    }

    if (prompt.kind === 'WUGU_PICK') {
      const seat = prompt.queue[0];
      if (prompt.cards.length === 0) return null;
      let best = prompt.cards[0];
      for (const c of prompt.cards) {
        if (scoreCardForPick(c) > scoreCardForPick(best)) best = c;
      }
      return { type: 'PICK_WUGU_CARD', seat, cardId: best.id };
    }

    if (prompt.kind === 'TRICK_ZONE_PICK') {
      const target = state.players[prompt.targetSeat];
      if (!isEnemy(prompt.casterSeat, prompt.targetSeat) && target.delayTricks.length > 0) {
        return { type: 'PICK_TRICK_ZONE', seat: prompt.casterSeat, zone: 'delay', delayCardId: target.delayTricks[0].id };
      }
      if (target.equipment.armor) return { type: 'PICK_TRICK_ZONE', seat: prompt.casterSeat, zone: 'armor' };
      if (target.equipment.weapon) return { type: 'PICK_TRICK_ZONE', seat: prompt.casterSeat, zone: 'weapon' };
      if (target.mainHand.length > 0) return { type: 'PICK_TRICK_ZONE', seat: prompt.casterSeat, zone: 'hand' };
      if (target.equipment.horsePlus) return { type: 'PICK_TRICK_ZONE', seat: prompt.casterSeat, zone: 'horsePlus' };
      if (target.equipment.horseMinus) return { type: 'PICK_TRICK_ZONE', seat: prompt.casterSeat, zone: 'horseMinus' };
      if (target.delayTricks.length > 0) {
        return { type: 'PICK_TRICK_ZONE', seat: prompt.casterSeat, zone: 'delay', delayCardId: target.delayTricks[0].id };
      }
      return null;
    }

    if (prompt.kind === 'MAHJONG_CLAIM') {
      const pendingOpt = prompt.options.find((o) => !prompt.decidedSeats.includes(o.seat));
      if (!pendingOpt) return null;
      if (pendingOpt.canHu) return { type: 'CLAIM_MAHJONG', seat: pendingOpt.seat, decision: 'hu' };
      if (pendingOpt.canGang) return { type: 'CLAIM_MAHJONG', seat: pendingOpt.seat, decision: 'gang' };
      if (pendingOpt.canPeng) return { type: 'CLAIM_MAHJONG', seat: pendingOpt.seat, decision: 'peng' };
      return { type: 'CLAIM_MAHJONG', seat: pendingOpt.seat, decision: 'pass' };
    }

    if (prompt.kind === 'MAHJONG_MOQIE_DISCARD') {
      const seat = prompt.seat;
      const p = state.players[seat];
      if (getSelfActions(p).canZimoHu) {
        return { type: 'SELF_MAHJONG_ACTION', seat, action: 'zimo_hu' };
      }
      const tile = pickWorstMahjongTile(state, seat);
      if (!tile) return null;
      return { type: 'DISCARD_MAHJONG', seat, tileId: tile.id };
    }

    if (prompt.kind === 'MAHJONG_GANG_DISCARD') {
      const seat = prompt.seat;
      const p = state.players[seat];
      if (getSelfActions(p, true).canZimoHu) {
        return { type: 'SELF_MAHJONG_ACTION', seat, action: 'zimo_hu' };
      }
      const tile = pickWorstMahjongTile(state, seat);
      if (!tile) return null;
      return { type: 'DISCARD_MAHJONG', seat, tileId: tile.id };
    }

    if (prompt.kind === 'FLAG_DYING_RESCUE') {
      const seat = prompt.queue[0];
      const opts = getFlagRescueOptions(state, seat, prompt.dyingSeat);
      if (opts.wineCards.length > 0) {
        return { type: 'RESPOND_FLAG_DYING', seat, save: true, cardId: opts.wineCards[0].id };
      }
      if (opts.peachCards.length > 0) {
        return { type: 'RESPOND_FLAG_DYING', seat, save: true, cardId: opts.peachCards[0].id };
      }
      if (opts.canUnoStack) {
        return { type: 'RESPOND_FLAG_DYING', seat, save: true, useUnoStack: true };
      }
      if (opts.canDdzStack) {
        return { type: 'RESPOND_FLAG_DYING', seat, save: true, useDdzStack: true };
      }
      return { type: 'RESPOND_FLAG_DYING', seat, save: false };
    }

    if (prompt.kind === 'MAHJONG_PENG_DISCARD') {
      const tile = pickWorstMahjongTile(state, prompt.seat);
      if (!tile) return null;
      return { type: 'DISCARD_MAHJONG', seat: prompt.seat, tileId: tile.id };
    }

    if (prompt.kind === 'DISCARD_HAND') {
      const p = state.players[prompt.seat];
      const sorted = [...p.mainHand].sort((a, b) => scoreCardForPick(a) - scoreCardForPick(b));
      return {
        type: 'DISCARD_MAIN_CARDS',
        seat: prompt.seat,
        cardIds: sorted.slice(0, prompt.requiredCount).map((c) => c.id),
      };
    }

    if (prompt.kind === 'DDZ_CHAIN') {
      const seat = prompt.chain.pendingSeat;
      const combos = findBeatingCombos(state.players[seat].mainHand, prompt.chain.activeCombo);
      if (combos.length > 0 && isEnemy(seat, prompt.chain.lastPlayerSeat)) {
        return { type: 'PLAY_DDZ_COMBO', seat, cardIds: combos[0].map((c) => c.id) };
      }
      return { type: 'PASS_DDZ', seat };
    }

    if (prompt.kind === 'SGS_TRICK_REVERSE') {
      const seat = prompt.targetSeat;
      if (isEnemy(seat, prompt.sourceSeat) || prompt.isUnoSkip) {
        if (prompt.canUnoReverse) {
          const rev = state.players[seat].mainHand.find(
            (c) => c.category === 'uno' && c.unoAction === 'reverse'
          );
          if (rev) {
            return { type: 'RESPOND_TRICK_REVERSE', seat, reverseCardId: rev.id };
          }
        }
        if (prompt.canWuxie) {
          const wx = state.players[seat].mainHand.find((c) => c.name === '无懈可击');
          if (wx) {
            return { type: 'RESPOND_TRICK_REVERSE', seat, wuxieCardId: wx.id };
          }
        }
      }
      return { type: 'RESPOND_TRICK_REVERSE', seat };
    }

    if (prompt.kind === 'GUANSHI_AXE') {
      const atk = state.players[prompt.attackerSeat];
      if (atk.mainHand.length >= 2) {
        const sorted = [...atk.mainHand].sort((a, b) => scoreCardForPick(a) - scoreCardForPick(b));
        return { type: 'RESPOND_GUANSHI', seat: prompt.attackerSeat, cardIds: [sorted[0].id, sorted[1].id] };
      }
      return { type: 'RESPOND_GUANSHI', seat: prompt.attackerSeat };
    }

    if (prompt.kind === 'CIXIONG_CHOICE') {
      const tgt = state.players[prompt.targetSeat];
      if (tgt.mainHand.length >= 2) {
        const worst = [...tgt.mainHand].sort((a, b) => scoreCardForPick(a) - scoreCardForPick(b))[0];
        return { type: 'RESPOND_CIXIONG', seat: prompt.targetSeat, choice: 'discard', cardId: worst.id };
      }
      return { type: 'RESPOND_CIXIONG', seat: prompt.targetSeat, choice: 'draw' };
    }

    if (prompt.kind === 'QILIN_HORSE_PICK') {
      const def = state.players[prompt.targetSeat];
      return {
        type: 'PICK_QILIN_HORSE',
        seat: prompt.attackerSeat,
        slot: def.equipment.horsePlus ? 'horsePlus' : 'horseMinus',
      };
    }

    if (prompt.kind === 'SIMAYI_GUICAI') {
      const sm = state.players[prompt.simayiSeat];
      const candidates = sm.mainHand.filter(isGuicaiCard);
      const isFriendly = !isEnemy(prompt.simayiSeat, prompt.judgeTargetSeat);
      const isRed = (c: SgsCard) =>
        c.suit === 'heart' || c.suit === 'diamond' || (c.suit === 'uno' && (c.unoColor === 'red' || c.unoColor === 'yellow'));
      let pick: SgsCard | undefined;
      if (prompt.trickName === '八卦阵') {
        const curHit = isRed(prompt.judgeCard);
        if (isFriendly && !curHit) pick = candidates.find(isRed);
        else if (!isFriendly && curHit) pick = candidates.find((c) => !isRed(c));
      } else if (prompt.trickName === '乐不思蜀') {
        const bad = prompt.judgeCard.suit !== 'heart';
        if (isFriendly && bad) pick = candidates.find((c) => c.suit === 'heart');
        else if (!isFriendly && !bad) pick = candidates.find((c) => c.suit !== 'heart');
      } else if (prompt.trickName === '兵粮寸断') {
        const bad = prompt.judgeCard.suit !== 'club';
        if (isFriendly && bad) pick = candidates.find((c) => c.suit === 'club');
        else if (!isFriendly && !bad) pick = candidates.find((c) => c.suit !== 'club');
      } else if (prompt.trickName === '闪电') {
        const isHit = prompt.judgeCard.suit === 'spade' && prompt.judgeCard.rank >= 2 && prompt.judgeCard.rank <= 9;
        if (isFriendly && isHit) pick = candidates.find((c) => !(c.suit === 'spade' && c.rank >= 2 && c.rank <= 9));
        else if (!isFriendly && !isHit) pick = candidates.find((c) => c.suit === 'spade' && c.rank >= 2 && c.rank <= 9);
      }
      return { type: 'RESPOND_GUICAI', seat: prompt.simayiSeat, cardId: pick?.id };
    }

    if (prompt.kind === 'TUXI_CHOICE') {
      return {
        type: 'RESPOND_TUXI',
        seat: prompt.seat,
        targetSeats: prompt.eligibleTargets.slice(0, prompt.maxTargets),
      };
    }

    if (prompt.kind === 'REVIVE_PIECE_PICK') {
      return {
        type: 'PICK_REVIVE_PIECE',
        seat: prompt.pickerSeat,
        pieceKind: prompt.options[0],
      };
    }

    if (prompt.kind === 'REVIVE_NODE_PICK') {
      const targetNodeId = findReviveNodeId(state.board, prompt.targetSeat, prompt.pieceKind);
      if (targetNodeId) {
        return {
          type: 'PLACE_REVIVE_PIECE',
          seat: prompt.pickerSeat,
          targetNodeId,
        };
      }
      return null;
    }

    if (prompt.kind === 'SGS_RESPONSE') {
      const seat = prompt.targetSeat;
      const p = state.players[seat];
      const isZhaoyun = state.enableGenerals && p.generalId === 'zhaoyun';
      const match = p.mainHand.find((c) => {
        if (prompt.reason === 'shan') {
          return c.name === '闪' || (isZhaoyun && (c.name === '杀' || c.name === '火杀' || c.name === '雷杀'));
        }
        if (prompt.reason === 'sha') {
          return isCardUsableAsSha(state, seat, c) || (isZhaoyun && c.name === '闪');
        }
        return false;
      });
      if (match) {
        return { type: 'RESPOND_SGS', seat, cardId: match.id, accept: false };
      }
      // 丈八蛇矛 fallback response for 【杀】 prompts
      if (prompt.reason === 'sha' && hasZhangbaSha(state, seat)) {
        const sorted = [...p.mainHand].sort((a, b) => scoreCardForPick(a) - scoreCardForPick(b));
        return { type: 'RESPOND_SGS', seat, cardId: sorted[0].id, extraCardId: sorted[1].id, accept: false };
      }
      // 斗地主叠层 fallback response for 【杀】/【闪】 prompts!
      if ((prompt.reason === 'sha' || prompt.reason === 'shan') && p.extraBasicBonus >= 1) {
        return { type: 'RESPOND_SGS', seat, useDdzStack: true, accept: false };
      }
      return { type: 'RESPOND_SGS', seat, accept: true };
    }

    return null;
  }

  const seat = state.currentSeat;
  const p = state.players[seat];

  // End-phase mandatory Mahjong discard (any skill cannot skip!)
  if (state.turnPhase === 'end_mahjong') {
    const tile = pickWorstMahjongTile(state, seat);
    if (tile) return { type: 'DISCARD_MAHJONG', seat, tileId: tile.id };
    return null;
  }

  if (p.mainHand.length === 1 && !p.unoCalled && state.rngState % 100 < 85) {
    return { type: 'CALL_UNO', seat };
  }

  // Self-draw Mahjong Hu / An-Gang
  const selfMj = getSelfActions(p, state.turnFlags.gangKaiPending);
  if (selfMj.canZimoHu) {
    return { type: 'SELF_MAHJONG_ACTION', seat, action: 'zimo_hu' };
  }
  if (selfMj.anGangKeys.length > 0) {
    return { type: 'SELF_MAHJONG_ACTION', seat, action: 'an_gang', tileKey: selfMj.anGangKeys[0] };
  }

  // Mandatory军棋 move or attack-only bonus move (张飞/连弩)
  if (getRemainingChessMoves(state, seat) > 0) {
    const move = pickBestChessMove(state, seat);
    if (move) {
      if (
        !p.leBuSiShuActive &&
        !p.wineActive &&
        !state.turnFlags.usedWineThisTurn &&
        state.board[move.toId] &&
        canAttackWithChess(state, seat)
      ) {
        const wine = p.mainHand.find((c) => c.name === '酒');
        if (wine) return { type: 'PLAY_SGS_CARD', seat, cardId: wine.id };
        const atkPiece = state.board[move.fromId];
        if (p.unoStack > 0 && atkPiece && PIECE_META[atkPiece.kind].infantry && PIECE_META[atkPiece.kind].rank < 7) {
          return { type: 'USE_UNO_STACK', seat, effect: 'wine' };
        }
      }
      return { type: 'MOVE_PIECE', seat, fromId: move.fromId, toId: move.toId };
    }
  } else if (canBonusAttackWithChess(state, seat)) {
    const atkMove = pickBestChessMove(state, seat);
    if (atkMove && state.board[atkMove.toId]) {
      return { type: 'MOVE_PIECE', seat, fromId: atkMove.fromId, toId: atkMove.toId };
    }
  }

  // Play helpful cards (capped for brisk pace; 杀 is strictly executed via MOVE_PIECE!)
  if (!p.leBuSiShuActive && state.turnFlags.playedCardsCount < 6) {

    const combo = findBestProactiveCombo(p.mainHand);
    if (combo) {
      return { type: 'PLAY_DDZ_COMBO', seat, cardIds: combo.map((c) => c.id) };
    }

    const unoAction = p.mainHand.find(
      (c) => c.category === 'uno' && canPlayAsUno(c, state.unoTopCard, state.unoActiveColor)
    );
    if (unoAction) {
      return {
        type: 'PLAY_UNO_CARD',
        seat,
        cardId: unoAction.id,
        chosenColor: chooseBestUnoColor(p.mainHand),
      };
    }

    const drawCard = p.mainHand.find((c) => c.name === '无中生有' || c.name === '五谷丰登');
    if (drawCard) return { type: 'PLAY_SGS_CARD', seat, cardId: drawCard.id };

    const ally = state.players.find((x) => !x.eliminated && !isEnemy(seat, x.seat) && x.seat !== seat);
    if (p.fallenPieces.length > 0 || (ally && ally.fallenPieces.length > 0)) {
      const peach = p.mainHand.find((c) => c.name === '桃');
      if (peach) return { type: 'PLAY_SGS_CARD', seat, cardId: peach.id };
    }

    const equip = p.mainHand.find((c) =>
      (c.category === 'weapon' && !p.equipment.weapon) ||
      (c.category === 'armor' && !p.equipment.armor) ||
      (c.category === 'horse_plus' && !p.equipment.horsePlus) ||
      (c.category === 'horse_minus' && !p.equipment.horseMinus)
    );
    if (equip) return { type: 'PLAY_SGS_CARD', seat, cardId: equip.id };

    const enemy = state.players.find((x) => !x.eliminated && isEnemy(seat, x.seat));
    // Smart spending of UNO stacks (桃复活)
    if (p.unoStack > 0) {
      const allyBot = state.players.find((x) => !x.eliminated && !isEnemy(seat, x.seat) && x.seat !== seat);
      if (getRevivablePieceKinds(state, seat).length > 0 || (allyBot && getRevivablePieceKinds(state, allyBot.seat).length > 0)) {
        return { type: 'USE_UNO_STACK', seat, effect: 'peach' };
      }
    }
    // Smart spending of flexible Dou Dizhu stacks (桃复活; extra move is already default on DDZ win!)
    if (p.extraBasicBonus > 0) {
      const allyBot = state.players.find((x) => !x.eliminated && !isEnemy(seat, x.seat) && x.seat !== seat);
      if (getRevivablePieceKinds(state, seat).length > 0 || (allyBot && getRevivablePieceKinds(state, allyBot.seat).length > 0)) {
        return { type: 'USE_DDZ_STACK', seat, effect: 'peach' };
      }
    }
    if (enemy) {
      // 借刀杀人: enemy with weapon & mobile piece -> another player's front-line outside-camp piece
      const jiedao = p.mainHand.find((c) => c.name === '借刀杀人');
      if (jiedao) {
        const armed = state.players.find(
          (x) => !x.eliminated && isEnemy(seat, x.seat) && x.equipment.weapon && getMobileNonFlagNodes(state.board, x.seat).length > 0
        );
        if (armed) {
          const victimSeat = state.players.find(
            (y) => !y.eliminated && y.seat !== armed.seat && getTrickEligibleTargets(state.board, y.seat).length > 0
          )?.seat;
          if (victimSeat !== undefined) {
            const srcNode = getMobileNonFlagNodes(state.board, armed.seat)[0];
            const dstNode = pickBestOutsideTarget(state, seat, victimSeat);
            if (srcNode && dstNode) {
              return { type: 'PLAY_SGS_CARD', seat, cardId: jiedao.id, targetSeat: armed.seat, sourceNodeId: srcNode, targetNodeId: dstNode };
            }
          }
        }
      }

      // 决斗: bot has >=1 杀, own non-flag piece, and enemy is not empty-handed 诸葛亮 with front-line outside-camp non-flag piece
      const duel = p.mainHand.find((c) => c.name === '决斗');
      const hasSha = p.mainHand.some((c) => isCardUsableAsSha(state, seat, c)) || hasZhangbaSha(state, seat);
      const duelEnemy = state.players.find(
        (x) =>
          !x.eliminated &&
          isEnemy(seat, x.seat) &&
          !(state.enableGenerals && x.generalId === 'zhugeliang' && x.mainHand.length === 0) &&
          getTrickEligibleTargets(state.board, x.seat).length > 0
      );
      if (duel && hasSha && duelEnemy) {
        const myPool = getNonFlagNodes(state.board, seat);
        const enOut = pickBestOutsideTarget(state, seat, duelEnemy.seat);
        if (myPool.length > 0 && enOut) {
          return { type: 'PLAY_SGS_CARD', seat, cardId: duel.id, targetSeat: duelEnemy.seat, sourceNodeId: myPool[0], targetNodeId: enOut };
        }
      }

      // 火攻: enemy must have hand cards AND outside-camp piece
      const huogong = p.mainHand.find((c) => c.name === '火攻');
      if (huogong && enemy.mainHand.length > 0) {
        const enOut = pickBestOutsideTarget(state, seat, enemy.seat);
        if (enOut) {
          return { type: 'PLAY_SGS_CARD', seat, cardId: huogong.id, targetSeat: enemy.seat, targetNodeId: enOut };
        }
      }

      const tiesuo = p.mainHand.find((c) => c.name === '铁索连环');
      if (tiesuo) {
        const unchainedEnemies = state.players.filter(
          (x) => !x.eliminated && isEnemy(seat, x.seat) && !x.chained
        );
        if (unchainedEnemies.length > 0) {
          return {
            type: 'PLAY_SGS_CARD',
            seat,
            cardId: tiesuo.id,
            targetSeat: unchainedEnemies[0].seat,
            secondTargetSeat: unchainedEnemies[1]?.seat,
          };
        }
        return { type: 'PLAY_SGS_CARD', seat, cardId: tiesuo.id, recast: true };
      }

      const hasZoneItem = (x: typeof state.players[number]) =>
        x.mainHand.length > 0 || x.delayTricks.length > 0 || Object.values(x.equipment).some(Boolean);
      const chaiShunTarget = state.players.find(
        (x) => !x.eliminated && x.seat !== seat && hasZoneItem(x) && (isEnemy(seat, x.seat) || x.delayTricks.length > 0)
      );
      const chaiShun = p.mainHand.find((c) => c.name === '过河拆桥' || c.name === '顺手牵羊');
      if (chaiShun && chaiShunTarget) {
        return { type: 'PLAY_SGS_CARD', seat, cardId: chaiShun.id, targetSeat: chaiShunTarget.seat };
      }

      const trick = p.mainHand.find((c) =>
        c.name === '南蛮入侵' ||
        c.name === '万箭齐发'
      );
      if (trick) return { type: 'PLAY_SGS_CARD', seat, cardId: trick.id, targetSeat: enemy.seat };
    }
  }

  return { type: 'END_TURN', seat };
}
