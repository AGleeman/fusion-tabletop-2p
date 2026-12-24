import {
  DdzChainState,
  EffectKind,
  GameAction,
  GameConfig,
  GameState,
  GeneralId,
  LogCategory,
  MahjongClaimOption,
  MahjongTile,
  OutsidePickItem,
  PendingPrompt,
  PIECE_META,
  PieceKind,
  PlayerState,
  SEAT_NAMES,
  SEAT_SHORT,
  Seat,
  SgsCard,
  SgsResponsePrompt,
  UnoActiveColor,
  getTeam,
  getTeammate,
  isEnemy,
  nextSeat,
} from './types';
import {
  createInitialBoard,
  findFlagNodeId,
  findReviveNodeId,
  getReviveEligibleNodeIds,
  getLegalMoves,
  getMissileEligibleTargets,
  getMobileNonFlagNodes,
  getMoveRetreatNode,
  getNonFlagNodes,
  getOutsideCampNonFlagNodes,
  getTrickEligibleTargets,
  hasAnyLegalMove,
  resolvePieceCombat,
  TOPOLOGY,
} from './boardTopology';
import { createMainDeck, rankLabel, suitSymbol } from './junzhengDeck';
import {
  canPlayAsUno,
  chooseBestUnoColor,
  getReversedTrickHint,
  isReversibleSingleTargetTrick,
  isUnoPlayableCard,
  UNO_COLOR_LABEL,
} from './uno';
import { analyzeCombo, canBeatCombo, findBeatingCombos, isAirplaneCombo } from './doudizhu';
import {
  chooseBestDingque,
  createMahjongWall,
  formatTile,
  formatTileKey,
  getDiscardClaims,
  getSelfActions,
  sortMahjongHand,
  SUIT_LABEL,
  tileKey,
} from './mahjong';
import { GENERALS, PLAYABLE_GENERAL_IDS } from './generals';

// ===== Pure Deterministic RNG & Clone =====
function randNext(state: GameState): number {
  state.rngState = (state.rngState * 1664525 + 1013904223) >>> 0;
  return state.rngState / 0x100000000;
}

function shuffleInPlace<T>(arr: T[], state: GameState): void {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(randNext(state) * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
}

function cloneState(state: GameState): GameState {
  return JSON.parse(JSON.stringify(state)) as GameState;
}

function addLog(state: GameState, category: LogCategory, text: string): void {
  state.logs.unshift({
    id: state.nextLogId++,
    turn: state.turn,
    category,
    text,
  });
  if (state.logs.length > 150) {
    state.logs.length = 150;
  }
}

function emitEffect(
  state: GameState,
  kind: EffectKind,
  fromSeat: Seat,
  toSeat: Seat,
  label: string,
  fromNodeId?: string,
  toNodeId?: string
): void {
  state.lastEffect = {
    id: state.nextLogId++,
    kind,
    fromSeat,
    toSeat,
    label,
    fromNodeId,
    toNodeId,
    timestamp: Date.now(),
  };
}

function formatCardShort(card: SgsCard): string {
  if (card.category === 'uno') {
    const col = card.unoColor === 'wild' ? '万能' : UNO_COLOR_LABEL[card.unoColor].slice(0, 1);
    return `[${col}·${card.name}]`;
  }
  if (card.category === 'joker') return `[${card.name}]`;
  if (card.category === 'poker') return `[${suitSymbol(card.suit)}${rankLabel(card.rank)}扑克]`;
  return `[${suitSymbol(card.suit)}${rankLabel(card.rank)}·${card.name}]`;
}

// ===== SGS Base Rule Helpers (Exported for UI & AI) =====
export function isCardUsableAsSha(state: GameState, seat: Seat, card: SgsCard): boolean {
  if (card.category === 'uno' || card.category === 'joker' || card.category === 'poker') {
    // 关羽【武圣】对红心/方块扑克也生效（标准“红色牌”规则）
    if (
      state.enableGenerals &&
      state.players[seat].generalId === 'guanyu' &&
      (card.suit === 'heart' || card.suit === 'diamond')
    ) {
      return true;
    }
    return false;
  }
  if (card.name === '杀' || card.name === '火杀' || card.name === '雷杀') return true;
  if (!state.enableGenerals) return false;
  const g = state.players[seat].generalId;
  if (g === 'guanyu' && (card.suit === 'heart' || card.suit === 'diamond')) return true;
  if (g === 'zhaoyun' && card.name === '闪') return true;
  return false;
}

export function hasZhangbaSha(state: GameState, seat: Seat): boolean {
  const p = state.players[seat];
  return p.equipment.weapon?.name === '丈八蛇矛' && p.mainHand.length >= 2;
}

function isRedCard(card: SgsCard): boolean {
  if (card.suit === 'heart' || card.suit === 'diamond') return true;
  if (card.suit === 'uno') return card.unoColor === 'red' || card.unoColor === 'yellow';
  return false;
}

function isBlackCard(card: SgsCard): boolean {
  if (card.suit === 'spade' || card.suit === 'club') return true;
  if (card.suit === 'uno') return card.unoColor === 'blue' || card.unoColor === 'green';
  return false;
}

function makeZhangbaVirtualSha(c1: SgsCard, c2: SgsCard): SgsCard {
  const bothRed = isRedCard(c1) && isRedCard(c2);
  const bothBlack = isBlackCard(c1) && isBlackCard(c2);
  return {
    id: `zb_${c1.id}_${c2.id}`,
    name: '杀',
    suit: bothRed ? 'heart' : bothBlack ? 'spade' : 'joker',
    rank: 0,
    category: 'basic',
    unoColor: bothRed ? 'red' : bothBlack ? 'blue' : 'wild',
    description: '丈八蛇矛两牌合杀',
  };
}

export function isGuicaiCard(card: SgsCard): boolean {
  return card.suit !== 'uno' && card.suit !== 'joker';
}

export function getEffectiveHandLimit(p: PlayerState): number {
  return p.handLimit + p.unoStack;
}

function findGuicaiSimayi(state: GameState): Seat | null {
  if (!state.enableGenerals) return null;
  const sm = state.players.find(
    (pl) => !pl.eliminated && pl.generalId === 'simayi' && pl.mainHand.some(isGuicaiCard)
  );
  return sm ? sm.seat : null;
}

function drawTopJudgeCard(state: GameState): SgsCard | null {
  if (state.mainDeck.length === 0 && state.mainDiscard.length > 0) {
    state.mainDeck = [...state.mainDiscard];
    state.mainDiscard = [];
    shuffleInPlace(state.mainDeck, state);
    addLog(state, 'system', '主牌堆已耗尽，弃牌堆洗牌重组！');
  }
  if (state.mainDeck.length === 0) return null;
  const judge = state.mainDeck.pop()!;
  state.mainDiscard.push(judge);
  return judge;
}

function emitJudgeEvent(
  state: GameState,
  targetSeat: Seat,
  trickName: '闪电' | '乐不思蜀' | '兵粮寸断' | '八卦阵',
  judgeCard: SgsCard,
  hit: boolean,
  resultText: string,
  replacedBySeat?: Seat,
  replacedCard?: SgsCard
): void {
  state.lastJudge = {
    id: state.nextLogId++,
    targetSeat,
    trickName,
    judgeCard,
    replacedBySeat,
    replacedCard,
    hit,
    resultText,
    timestamp: Date.now(),
  };
}

function judgeBaguaArray(state: GameState, seat: Seat): { hit: boolean; judgeCard: SgsCard | null } {
  const judge = drawTopJudgeCard(state);
  if (!judge) return { hit: false, judgeCard: null };
  return { hit: isRedCard(judge), judgeCard: judge };
}

function countGuanshiDiscardable(p: PlayerState): number {
  let count = p.mainHand.length;
  if (p.equipment.armor) count += 1;
  if (p.equipment.horsePlus) count += 1;
  if (p.equipment.horseMinus) count += 1;
  return count;
}

function triggerQilinBow(state: GameState, attackerSeat: Seat, defenderSeat: Seat): void {
  const atk = state.players[attackerSeat];
  const def = state.players[defenderSeat];
  if (state.phase === 'ended' || def.eliminated) return;
  if (atk.equipment.weapon?.name !== '麒麟弓') return;
  const hasPlus = Boolean(def.equipment.horsePlus);
  const hasMinus = Boolean(def.equipment.horseMinus);
  if (!hasPlus && !hasMinus) return;

  if (hasPlus && hasMinus && !atk.isBot && !state.pendingPrompt) {
    state.pendingPrompt = {
      kind: 'QILIN_HORSE_PICK',
      attackerSeat,
      targetSeat: defenderSeat,
    };
    addLog(state, 'sgs', `🏹 ${SEAT_SHORT[attackerSeat]}军【麒麟弓】触发，请选择射落 ${SEAT_SHORT[defenderSeat]}军哪一匹坐骑！`);
    return;
  }

  const slot = hasPlus ? 'horsePlus' : 'horseMinus';
  const h = def.equipment[slot]!;
  def.equipment[slot] = null;
  state.mainDiscard.push(h);
  addLog(state, 'sgs', `🏹 ${SEAT_SHORT[attackerSeat]}军【麒麟弓】射落 ${SEAT_SHORT[defenderSeat]}军坐骑【${h.name}】！`);
}

function getPickEligibleNodes(
  state: GameState,
  pickerSeat: Seat,
  targetSeat: Seat | 'any_enemy'
): string[] {
  if (targetSeat === 'any_enemy') {
    const out: string[] = [];
    for (const pl of state.players) {
      if (!pl.eliminated && isEnemy(pickerSeat, pl.seat)) {
        out.push(...getTrickEligibleTargets(state.board, pl.seat));
      }
    }
    return out;
  }
  if (state.players[targetSeat].eliminated) return [];
  return getTrickEligibleTargets(state.board, targetSeat);
}

function startOrQueueOutsidePicks(
  state: GameState,
  picks: OutsidePickItem[],
  resumeSgsPrompt?: SgsResponsePrompt,
  afterPicksContinueTurnStart?: { seat: Seat; remainingDelays: SgsCard[] }
): boolean {
  if (state.phase === 'ended') return false;
  const runnable = picks.filter(
    (item) => item.count > 0 && getPickEligibleNodes(state, item.pickerSeat, item.targetSeat).length > 0
  );
  if (runnable.length === 0) {
    if (resumeSgsPrompt) {
      if (!state.players[resumeSgsPrompt.targetSeat].eliminated) {
        state.pendingPrompt = resumeSgsPrompt;
      } else {
        const aliveRest = (resumeSgsPrompt.remainingTargets ?? []).filter((s) => !state.players[s].eliminated);
        state.pendingPrompt = aliveRest.length > 0
          ? { ...resumeSgsPrompt, targetSeat: aliveRest[0], remainingTargets: aliveRest.slice(1) }
          : null;
      }
    } else if (afterPicksContinueTurnStart) {
      state.pendingPrompt = null;
      processDelayTricksQueue(state, afterPicksContinueTurnStart.seat, afterPicksContinueTurnStart.remainingDelays);
    } else {
      state.pendingPrompt = null;
    }
    return false;
  }
  const [first, ...rest] = runnable;
  state.pendingPrompt = {
    kind: 'PICK_OUTSIDE_PIECE',
    pickerSeat: first.pickerSeat,
    targetSeat: first.targetSeat,
    remainingCount: first.count,
    reason: first.reason,
    element: first.element,
    allowChain: false,
    nextPicks: rest.length > 0 ? rest : undefined,
    resumeSgsPrompt,
    afterPicksContinueTurnStart,
  };
  return true;
}

function collectChainPicks(
  state: GameState,
  triggeredOwner: Seat,
  pickerSeat: Seat,
  element: 'fire' | 'thunder',
  reason: string
): OutsidePickItem[] {
  const target = state.players[triggeredOwner];
  if (!target.chained) return [];
  target.chained = false;
  addLog(state, 'sgs', `⛓ ${SEAT_SHORT[triggeredOwner]}军铁索连环触发属性传导！`);
  const picks: OutsidePickItem[] = [];
  const others = state.players.filter(
    (p) => p.seat !== triggeredOwner && !p.eliminated && p.chained
  );
  for (const other of others) {
    other.chained = false;
    const rawCount = other.equipment.armor?.name === '藤甲' && element === 'fire' ? 2 : 1;
    const count = other.equipment.armor?.name === '白银狮子' && rawCount > 1 ? 1 : rawCount;
    if (getTrickEligibleTargets(state.board, other.seat).length > 0) {
      picks.push({
        pickerSeat,
        targetSeat: other.seat,
        count,
        reason,
        element,
      });
    } else {
      addLog(state, 'chess', `🏰 ${SEAT_SHORT[other.seat]}军前线营外无目标（行营与后两排受保护），免疫本次【${reason}】！`);
    }
  }
  return picks;
}

function triggerFangtianSweep(
  state: GameState,
  attackerSeat: Seat,
  primaryTargetSeat: Seat,
  element?: 'fire' | 'thunder'
): void {
  if (state.phase === 'ended' || state.pendingPrompt?.kind === 'FLAG_DYING_RESCUE') return;
  const other = state.players[primaryTargetSeat];
  if (!other || other.eliminated) return;
  if (state.enableGenerals && other.generalId === 'zhugeliang' && other.mainHand.length === 0) return;
  if (other.equipment.armor?.name === '藤甲' && !element) {
    addLog(state, 'sgs', `🛡 ${SEAT_SHORT[other.seat]}军【藤甲】格挡【方天画戟】横扫！`);
    return;
  }
  emitEffect(
    state,
    element === 'fire' ? 'fire_sha' : element === 'thunder' ? 'thunder_sha' : 'sha',
    attackerSeat,
    other.seat,
    `🔱 方天画戟横扫 ➔ ${SEAT_SHORT[other.seat]}军`
  );
  addLog(state, 'sgs', `🔱 ${SEAT_SHORT[attackerSeat]}军【方天画戟】最后一张手牌出【杀】，额外横扫 ${SEAT_SHORT[other.seat]}军！`);
  const sweepCount =
    other.equipment.armor?.name === '藤甲' && element === 'fire' ? 2 : 1;
  const item: OutsidePickItem = {
    pickerSeat: attackerSeat,
    targetSeat: other.seat,
    count: other.equipment.armor?.name === '白银狮子' && sweepCount > 1 ? 1 : sweepCount,
    reason: '方天画戟横扫',
    element,
  };
  if (getPickEligibleNodes(state, attackerSeat, other.seat).length === 0) {
    addLog(state, 'chess', `🏰 ${SEAT_SHORT[other.seat]}军前线营外无目标（行营与后两排受保护），免疫本次【方天画戟横扫】！`);
    return;
  }
  if (!state.pendingPrompt) {
    startOrQueueOutsidePicks(state, [item]);
  } else if (state.pendingPrompt.kind === 'PICK_OUTSIDE_PIECE') {
    state.pendingPrompt.nextPicks = [...(state.pendingPrompt.nextPicks ?? []), item];
  } else if (state.pendingPrompt.kind === 'SGS_RESPONSE') {
    state.pendingPrompt.postPicks = [...(state.pendingPrompt.postPicks ?? []), item];
  } else if (state.pendingPrompt.kind === 'CIXIONG_CHOICE' && state.pendingPrompt.resumePrompt) {
    state.pendingPrompt.resumePrompt.postPicks = [
      ...(state.pendingPrompt.resumePrompt.postPicks ?? []),
      item,
    ];
  } else {
    inflictPieceLoss(state, other.seat, attackerSeat, item.count, element, true, '方天画戟横扫', true);
  }
}

function applyCixiongImmediateForBot(state: GameState, attackerSeat: Seat, targetSeat: Seat): void {
  const atk = state.players[attackerSeat];
  const tgt = state.players[targetSeat];
  if (tgt.mainHand.length === 0) {
    drawMainCards(state, attackerSeat, 1);
    addLog(state, 'sgs', `⚔ ${SEAT_SHORT[attackerSeat]}军【雌雄双股剑】触发：${SEAT_SHORT[targetSeat]}军空手牌，${SEAT_SHORT[attackerSeat]}军摸 1 张！`);
  } else if (tgt.mainHand.length >= 2) {
    const drop = tgt.mainHand.splice(Math.floor(randNext(state) * tgt.mainHand.length), 1)[0];
    state.mainDiscard.push(drop);
    addLog(state, 'sgs', `⚔ 【雌雄双股剑】：${SEAT_SHORT[targetSeat]}军弃置 1 张主牌`);
  } else {
    drawMainCards(state, attackerSeat, 1);
    addLog(state, 'sgs', `⚔ 【雌雄双股剑】：${SEAT_SHORT[targetSeat]}军选择让 ${SEAT_SHORT[attackerSeat]}军摸 1 张主牌`);
  }
  void atk;
}

export function getShaCardsInHand(state: GameState, seat: Seat): SgsCard[] {
  return state.players[seat].mainHand.filter((c) => isCardUsableAsSha(state, seat, c));
}

export function hasUnlimitedSha(state: GameState, seat: Seat): boolean {
  const p = state.players[seat];
  return p.equipment.weapon?.name === '诸葛连弩' || (state.enableGenerals && p.generalId === 'zhangfei');
}

export function getAvailableShaCount(state: GameState, seat: Seat): number {
  const p = state.players[seat];
  if (seat === state.currentSeat && p.leBuSiShuActive) return 0;
  const direct = getShaCardsInHand(state, seat).length;
  if (p.equipment.weapon?.name === '丈八蛇矛') {
    return direct + Math.floor(Math.max(0, p.mainHand.length - direct) / 2);
  }
  return direct;
}

export function getTurnBaseMoveBudget(_state: GameState, _seat: Seat): number {
  return 1;
}

export function getRemainingChessMoves(state: GameState, seat: Seat): number {
  return Math.max(0, getTurnBaseMoveBudget(state, seat) - state.turnFlags.baseMovesUsed) + state.turnFlags.extraMovesRemaining;
}

function consumeChessMoveQuota(state: GameState, seat: Seat): void {
  const budget = getTurnBaseMoveBudget(state, seat);
  if (state.turnFlags.baseMovesUsed < budget) {
    state.turnFlags.baseMovesUsed += 1;
    state.turnFlags.movedPiece = true;
  } else if (state.turnFlags.extraMovesRemaining > 0) {
    state.turnFlags.extraMovesRemaining -= 1;
    state.turnFlags.movedPiece = true;
  } else {
    state.turnFlags.movedPiece = true;
  }
}

function triggerQinglongChase(state: GameState, attackerSeat: Seat): void {
  const atk = state.players[attackerSeat];
  if (attackerSeat !== state.currentSeat || atk.leBuSiShuActive) return;
  if (atk.equipment.weapon?.name !== '青龙偃月刀') return;
  if (getShaCardsInHand(state, attackerSeat).length === 0) return;
  state.turnFlags.playedShaCount = Math.max(0, state.turnFlags.playedShaCount - 1);
  state.turnFlags.extraMovesRemaining += 1;
  addLog(state, 'sgs', `🐉 青龙偃月刀触发追击！${SEAT_SHORT[attackerSeat]}军返还【杀】次数并获得 +1 军棋追击移动！`);
}

export function canUseShaThisTurn(state: GameState, seat: Seat): boolean {
  const p = state.players[seat];
  if (seat === state.currentSeat && p.leBuSiShuActive) return false;
  if (state.turnFlags.playedShaCount < 1 || p.extraBasicBonus >= 1) return true;
  if (hasUnlimitedSha(state, seat)) return true;
  return false;
}

export function hasAnyEmptyLegalMove(state: GameState, seat: Seat): boolean {
  const buff = state.players[seat].engineerBuffRounds > 0;
  for (const [id, piece] of Object.entries(state.board)) {
    if (!piece || piece.owner !== seat) continue;
    const moves = getLegalMoves(state.board, id, seat, buff);
    if (moves.some((toId) => !state.board[toId])) return true;
  }
  return false;
}

/** True when seat can attack with chess: 1 free 【杀】/turn, 1+ Dou Dizhu stack, or real 【杀】 card / 丈八蛇矛! */
export function canAttackWithChess(state: GameState, seat: Seat): boolean {
  const p = state.players[seat];
  if (seat === state.currentSeat && p.leBuSiShuActive) return false;
  if (state.turnFlags.playedShaCount === 0 && getRemainingChessMoves(state, seat) > 0) return true;
  if (p.extraBasicBonus >= 1) return true;
  return canUseShaThisTurn(state, seat) && (getShaCardsInHand(state, seat).length > 0 || hasZhangbaSha(state, seat));
}

/** Attack-only bonus moves ONLY granted to 张飞【咆哮】/【诸葛连弩】 when holding playable 【杀】 cards! */
export function canBonusAttackWithChess(state: GameState, seat: Seat): boolean {
  const p = state.players[seat];
  if (seat === state.currentSeat && p.leBuSiShuActive) return false;
  if (!canAttackWithChess(state, seat)) return false;
  return p.extraBasicBonus > 0 || (hasUnlimitedSha(state, seat) && getAvailableShaCount(state, seat) > 0);
}

function retreatAttacker(state: GameState, fromId: string, retreatId: string): void {
  if (retreatId !== fromId && !state.board[retreatId] && state.board[fromId]) {
    const piece = state.board[fromId]!;
    state.board[fromId] = null;
    state.board[retreatId] = piece;
    state.lastCombatNodeId = retreatId;
  } else {
    state.lastCombatNodeId = fromId;
  }
}

// ===== Deck Drawing Helpers =====
function drawMainCards(state: GameState, seat: Seat, count: number): SgsCard[] {
  const player = state.players[seat];
  const drawn: SgsCard[] = [];
  for (let i = 0; i < count; i++) {
    if (state.mainDeck.length === 0) {
      if (state.mainDiscard.length === 0) break;
      state.mainDeck = [...state.mainDiscard];
      state.mainDiscard = [];
      shuffleInPlace(state.mainDeck, state);
      addLog(state, 'system', '主牌堆已耗尽，弃牌堆洗牌重组！');
    }
    const card = state.mainDeck.pop()!;
    player.mainHand.push(card);
    drawn.push(card);
  }
  if (player.mainHand.length > 1) {
    player.unoCalled = false;
  }
  return drawn;
}

function drawMahjongTile(state: GameState, seat: Seat): MahjongTile | null {
  if (state.mahjongWall.length === 0) {
    const pool: MahjongTile[] = [];
    for (const p of state.players) {
      pool.push(...p.mahjongRiver);
      p.mahjongRiver = [];
    }
    if (pool.length === 0) return null;
    shuffleInPlace(pool, state);
    state.mahjongWall = pool;
    addLog(state, 'mahjong', '麻将牌墙摸空，已回收河牌重新洗牌！');
  }
  const tile = state.mahjongWall.pop()!;
  const p = state.players[seat];
  p.mahjongHand.push(tile);
  p.lastDrawnMahjongTileId = tile.id;
  p.mahjongHand = sortMahjongHand(p.mahjongHand, p.dingque);
  return tile;
}

function removeCardFromHand(player: PlayerState, cardId: string): SgsCard | null {
  const idx = player.mainHand.findIndex((c) => c.id === cardId);
  if (idx === -1) return null;
  return player.mainHand.splice(idx, 1)[0];
}

function removeTileFromHand(player: PlayerState, tileId: string): MahjongTile | null {
  const idx = player.mahjongHand.findIndex((t) => t.id === tileId);
  if (idx === -1) return null;
  return player.mahjongHand.splice(idx, 1)[0];
}

// ===== Victory, Piece Loss & Revival (NO HP!) =====
function checkVictory(state: GameState): void {
  if (state.phase === 'ended') return;
  const southAlive = !state.players[0].eliminated;
  const northAlive = !state.players[1].eliminated;
  if (!northAlive) {
    state.phase = 'ended';
    state.winnerTeam = 0;
    state.winReason = '敌方北军军旗已失守，我方南军大获全胜！';
    state.pendingPrompt = null;
    addLog(state, 'system', `🏆 ${state.winReason}`);
  } else if (!southAlive) {
    state.phase = 'ended';
    state.winnerTeam = 1;
    state.winReason = '我方南军军旗已失守，北军 AI 获胜！';
    state.pendingPrompt = null;
    addLog(state, 'system', `🏁 ${state.winReason}`);
  }
}

function handlePieceKilled(state: GameState, owner: Seat, kind: PieceKind, killerSeat?: Seat): void {
  const p = state.players[owner];
  if (kind !== 'flag') {
    p.fallenPieces.push(kind);

    // Optional general death skills (NO HP!)
    if (state.enableGenerals && !p.eliminated) {
      if (p.generalId === 'caocao') {
        drawMainCards(state, owner, 1);
        addLog(state, 'general', `👑 ${SEAT_SHORT[owner]}军·曹操【奸雄】阵亡棋子摸 1 张主牌`);
      } else if (p.generalId === 'guojia') {
        drawMainCards(state, owner, 2);
        addLog(state, 'general', `👑 ${SEAT_SHORT[owner]}军·郭嘉【遗计】阵亡棋子摸 2 张主牌！`);
      } else if (p.generalId === 'simayi' && killerSeat !== undefined && killerSeat !== owner) {
        const src = state.players[killerSeat];
        if (src.mainHand.length > 0) {
          const stolen = src.mainHand.splice(Math.floor(randNext(state) * src.mainHand.length), 1)[0];
          p.mainHand.push(stolen);
          addLog(state, 'general', `👑 ${SEAT_SHORT[owner]}军·司马懿【反馈】夺得 ${SEAT_SHORT[killerSeat]}军 1 张牌`);
        }
      }
    }
  }

  if (kind === 'commander' && !p.flagRevealed) {
    p.flagRevealed = true;
    const flagId = findFlagNodeId(state.board, owner);
    if (flagId && state.board[flagId]) {
      state.board[flagId]!.revealed = true;
    }
    addLog(state, 'chess', `⚠ ${SEAT_SHORT[owner]}军司令阵亡！军旗已强制明示！`);
  }
  if (kind === 'flag' && !p.eliminated) {
    p.eliminated = true;
    for (const id of Object.keys(state.board)) {
      if (state.board[id]?.owner === owner) {
        state.board[id] = null;
      }
    }
    addLog(state, 'chess', `🚩 ${SEAT_SHORT[owner]}军军旗被毁，退出棋局！`);
    checkVictory(state);
  }
}

function syncUnoCalledFlag(player: PlayerState): void {
  if (player.mainHand.length > 1) {
    player.unoCalled = false;
  }
}

function revivePriority(kind: PieceKind): number {
  const rank = PIECE_META[kind].rank;
  if (rank > 0) return rank * 10;
  if (kind === 'bomb') return 5;
  if (kind === 'mine') return 2;
  return 0;
}

export function getRevivablePieceKinds(state: GameState, seat: Seat): PieceKind[] {
  const p = state.players[seat];
  if (p.eliminated || p.fallenPieces.length === 0) return [];
  if (getReviveEligibleNodeIds(state.board, seat).length === 0) return [];
  const unique = Array.from(new Set(p.fallenPieces));
  return unique
    .filter((kind) => getReviveEligibleNodeIds(state.board, seat, kind).length > 0)
    .sort((a, b) => revivePriority(b) - revivePriority(a));
}

function reviveFallenPiece(
  state: GameState,
  seat: Seat,
  chosenKind?: PieceKind,
  chosenNodeId?: string
): boolean {
  const p = state.players[seat];
  if (p.eliminated || p.fallenPieces.length === 0) return false;
  let kind: PieceKind | undefined = chosenKind;
  if (!kind) {
    const revivable = getRevivablePieceKinds(state, seat);
    if (revivable.length === 0) return false;
    kind = revivable[0];
  }
  const idx = p.fallenPieces.indexOf(kind);
  if (idx === -1) return false;
  const eligibleNodes = getReviveEligibleNodeIds(state.board, seat, kind);
  const nodeId = chosenNodeId
    ? (eligibleNodes.includes(chosenNodeId) ? chosenNodeId : null)
    : findReviveNodeId(state.board, seat, kind);
  if (!nodeId) return false;

  p.fallenPieces.splice(idx, 1);
  state.board[nodeId] = {
    id: `rev_${seat}_${state.nextLogId++}`,
    owner: seat,
    kind,
    revealed: true,
  };
  const isCamp = TOPOLOGY.nodes[nodeId]?.kind === 'camp';
  addLog(state, 'chess', `✨ ${SEAT_SHORT[seat]}军复活阵亡棋子【${PIECE_META[kind].label}】至${isCamp ? '行营' : '本方阵地'}！`);
  return true;
}

function requestOrReviveFallenPiece(
  state: GameState,
  pickerSeat: Seat,
  targetSeat: Seat,
  reason: string
): boolean {
  const options = getRevivablePieceKinds(state, targetSeat);
  if (options.length === 0) {
    if (getReviveEligibleNodeIds(state.board, targetSeat).length === 0) {
      addLog(state, 'chess', `⚠ ${SEAT_SHORT[targetSeat]}军本方棋盘位置已全部占满，无法复活棋子！`);
    }
    return false;
  }
  const picker = state.players[pickerSeat];
  if (!picker.isBot && !state.pendingPrompt) {
    if (options.length > 1) {
      state.pendingPrompt = {
        kind: 'REVIVE_PIECE_PICK',
        pickerSeat,
        targetSeat,
        reason,
        options,
      };
      addLog(
        state,
        'chess',
        `✨ ${SEAT_SHORT[pickerSeat]}军【${reason}】：请选择要复活 ${SEAT_SHORT[targetSeat]}军的哪一枚阵亡棋子！`
      );
      return true;
    }
    state.pendingPrompt = {
      kind: 'REVIVE_NODE_PICK',
      pickerSeat,
      targetSeat,
      pieceKind: options[0],
      reason,
    };
    addLog(
      state,
      'chess',
      `✨ ${SEAT_SHORT[pickerSeat]}军【${reason}】：请在 ${SEAT_SHORT[targetSeat]}军本方棋盘（含行营）点击一个空位复活【${PIECE_META[options[0]].label}】！`
    );
    return true;
  }
  return reviveFallenPiece(state, targetSeat, options[0]);
}

export function getFlagRescueOptions(
  state: GameState,
  responderSeat: Seat,
  dyingSeat: Seat
): {
  peachCards: SgsCard[];
  wineCards: SgsCard[];
  canDdzStack: boolean;
  canUnoStack: boolean;
  hasAny: boolean;
} {
  const p = state.players[responderSeat];
  if (p.eliminated) {
    return { peachCards: [], wineCards: [], canDdzStack: false, canUnoStack: false, hasAny: false };
  }
  const peachCards = p.mainHand.filter((c) => c.name === '桃');
  const wineCards = responderSeat === dyingSeat ? p.mainHand.filter((c) => c.name === '酒') : [];
  const canDdzStack = p.extraBasicBonus >= 1;
  const canUnoStack = p.unoStack >= 1;
  return {
    peachCards,
    wineCards,
    canDdzStack,
    canUnoStack,
    hasAny: peachCards.length > 0 || wineCards.length > 0 || canDdzStack || canUnoStack,
  };
}

function startFlagDyingRescue(
  state: GameState,
  opts: {
    dyingSeat: Seat;
    killerSeat: Seat;
    flagNodeId: string;
    sourceType: 'chess_attack' | 'missile';
    attackerNodeId?: string;
    resumeMissileQueue?: Seat[];
    resumeMissileReason?: string;
    resumeChain?: DdzChainState;
  }
): boolean {
  const flagPiece = state.board[opts.flagNodeId];
  if (!flagPiece || flagPiece.kind !== 'flag') return false;
  flagPiece.revealed = true;
  state.players[opts.dyingSeat].flagRevealed = true;

  const candidates: Seat[] = [opts.dyingSeat];
  const queue = candidates.filter(
    (s) => !state.players[s].eliminated && getFlagRescueOptions(state, s, opts.dyingSeat).hasAny
  );
  if (queue.length === 0) return false;

  state.pendingPrompt = {
    kind: 'FLAG_DYING_RESCUE',
    dyingSeat: opts.dyingSeat,
    killerSeat: opts.killerSeat,
    flagNodeId: opts.flagNodeId,
    sourceType: opts.sourceType,
    attackerNodeId: opts.attackerNodeId,
    queue,
    resumeMissileQueue: opts.resumeMissileQueue,
    resumeMissileReason: opts.resumeMissileReason,
    resumeChain: opts.resumeChain,
  };
  addLog(
    state,
    'sgs',
    `🆘 ${SEAT_SHORT[opts.dyingSeat]}军军旗濒死求桃！（${opts.sourceType === 'chess_attack' ? '敌方扛旗进攻' : '导弹来袭'}）等待 ${queue.map((s) => `${SEAT_SHORT[s]}军`).join(' / ')} 救援…`
  );
  return true;
}

function resumeAfterFlagPrompt(
  state: GameState,
  prompt: Extract<PendingPrompt, { kind: 'FLAG_DYING_RESCUE' }>
): void {
  if (state.phase === 'ended') return;
  if (prompt.resumeMissileQueue) {
    const rest = prompt.resumeMissileQueue.filter((s) => getMissileEligibleTargets(state.board, s).length > 0);
    if (rest.length > 0) {
      state.pendingPrompt = {
        kind: 'MISSILE_TARGET',
        queue: rest,
        sourceReason: prompt.resumeMissileReason ?? '导弹打击',
        resumeChain: prompt.resumeChain,
      };
      return;
    }
  }
  if (prompt.resumeChain) {
    advanceDdzChain(state, prompt.resumeChain);
    return;
  }
  maybeCompleteEndMahjongPhase(state);
}

function inflictPieceLoss(
  state: GameState,
  targetSeat: Seat,
  sourceSeat: Seat,
  rawCount: number,
  element?: 'fire' | 'thunder',
  allowChain = true,
  reason = '锦囊打击',
  campProtected = true
): void {
  const target = state.players[targetSeat];
  if (target.eliminated || rawCount <= 0) return;

  let count = rawCount;
  if (target.equipment.armor?.name === '藤甲' && element === 'fire') {
    count += 1;
    addLog(state, 'sgs', `🔥 ${SEAT_SHORT[targetSeat]}军【藤甲】引燃，额外多损失 1 枚棋子！`);
  }
  if (target.equipment.armor?.name === '白银狮子' && count > 1) {
    count = 1;
    addLog(state, 'sgs', `🛡 ${SEAT_SHORT[targetSeat]}军【白银狮子】减伤：最多损失 1 枚棋子！`);
  }

  for (let k = 0; k < count; k++) {
    if (target.eliminated) break;
    const allNonFlag = Object.entries(state.board).filter(
      ([, p]) => p && p.owner === targetSeat && p.kind !== 'flag'
    );
    // Strict Camp + Back-2-Rows Protection: outside-camp AND not in own last 2 rows (lr >= 4) when campProtected is true!
    const outsideCamps = allNonFlag.filter(([id]) => {
      const n = TOPOLOGY.nodes[id];
      return n.kind !== 'camp' && !(n.ownerSeat === targetSeat && (n.lr ?? -1) >= 4);
    });
    if (campProtected && outsideCamps.length === 0 && allNonFlag.length > 0) {
      addLog(state, 'chess', `🏰 ${SEAT_SHORT[targetSeat]}军前线营外无目标（行营与后两排受保护），免疫本次【${reason}】！`);
      break;
    }
    const candidates = outsideCamps.length > 0 ? outsideCamps : allNonFlag;
    if (candidates.length === 0) {
      const flagId = findFlagNodeId(state.board, targetSeat);
      if (flagId && state.board[flagId]) {
        if (state.board[flagId]!.revealed) {
          state.board[flagId] = null;
          handlePieceKilled(state, targetSeat, 'flag', sourceSeat);
        } else {
          state.board[flagId]!.revealed = true;
          target.flagRevealed = true;
          addLog(state, 'chess', `🚩 ${SEAT_SHORT[targetSeat]}军已无守军，军旗被迫明示！`);
        }
      }
      break;
    }
    const pickIdx = Math.floor(randNext(state) * candidates.length);
    const [nid, piece] = candidates[pickIdx];
    state.board[nid] = null;
    state.lastMissile = {
      id: state.nextLogId,
      fromSeat: sourceSeat,
      targetNodeId: nid,
      destroyedLabel: `${SEAT_SHORT[targetSeat]}${PIECE_META[piece!.kind].label}`,
      timestamp: Date.now(),
    };
    addLog(
      state,
      'sgs',
      `💥 ${reason}：${SEAT_SHORT[targetSeat]}军损失【${PIECE_META[piece!.kind].label}】`
    );
    handlePieceKilled(state, targetSeat, piece!.kind, sourceSeat);
  }

  // 铁索连环传导属性伤害（行营免疫）
  if (allowChain && element && target.chained) {
    target.chained = false;
    addLog(state, 'sgs', `⛓ ${SEAT_SHORT[targetSeat]}军铁索连环触发属性传导！`);
    const others = state.players.filter(
      (p) => p.seat !== targetSeat && !p.eliminated && p.chained
    );
    for (const other of others) {
      other.chained = false;
      inflictPieceLoss(state, other.seat, sourceSeat, 1, element, false, '铁索连环传导', true);
    }
  }
}

function destroySpecificPiece(
  state: GameState,
  nodeId: string,
  sourceSeat: Seat,
  reason: string,
  element?: 'fire' | 'thunder',
  allowChain = true,
  skipAutoTengjia = false
): boolean {
  const piece = state.board[nodeId];
  if (!piece || piece.kind === 'flag') return false;
  const owner = piece.owner;
  const kind = piece.kind;
  const target = state.players[owner];
  state.board[nodeId] = null;
  state.lastCombatNodeId = nodeId;
  state.lastMissile = {
    id: state.nextLogId,
    fromSeat: sourceSeat,
    targetNodeId: nodeId,
    destroyedLabel: `${SEAT_SHORT[owner]}${PIECE_META[kind].label}`,
    timestamp: Date.now(),
  };
  addLog(state, 'sgs', `💥 ${reason}：${SEAT_SHORT[owner]}军损失【${PIECE_META[kind].label}】`);
  handlePieceKilled(state, owner, kind, sourceSeat);

  if (!skipAutoTengjia && element === 'fire' && !target.eliminated && target.equipment.armor?.name === '藤甲') {
    inflictPieceLoss(state, owner, sourceSeat, 1, 'fire', false, `${reason}引燃藤甲`, true);
  }
  if (allowChain && element && !target.eliminated && target.chained) {
    target.chained = false;
    addLog(state, 'sgs', `⛓ ${SEAT_SHORT[owner]}军铁索连环触发属性传导！`);
    const others = state.players.filter((p) => p.seat !== owner && !p.eliminated && p.chained);
    for (const other of others) {
      other.chained = false;
      inflictPieceLoss(state, other.seat, sourceSeat, 1, element, false, '铁索连环传导', true);
    }
  }
  return true;
}

function executeInPlaceChessClash(
  state: GameState,
  atkNodeId: string,
  defNodeId: string,
  atkSeat: Seat
): void {
  const attacker = state.board[atkNodeId];
  const defender = state.board[defNodeId];
  if (!attacker || !defender) return;

  const p = state.players[atkSeat];
  const defPlayer = state.players[defender.owner];
  attacker.revealed = true;
  defender.revealed = true;
  state.lastCombatNodeId = defNodeId;

  let horseBonus = 0;
  const atkMeta = PIECE_META[attacker.kind];
  let rankBonus = 0;
  if (atkMeta.infantry && atkMeta.rank < 7 && defender.kind !== 'mine' && defender.kind !== 'bomb' && defender.kind !== 'flag') {
    if (p.equipment.horseMinus) rankBonus += 1;
    if (defPlayer.equipment.horsePlus) rankBonus -= 1;
    if (p.equipment.weapon?.name === '古锭刀' && defPlayer.mainHand.length === 0) rankBonus += 1;
  }
  const outcome = resolvePieceCombat(attacker, defender, p.engineerBuffRounds > 0, rankBonus, false);
  emitEffect(
    state,
    'sha',
    atkSeat,
    defender.owner,
    `🗡 借刀对碰：${SEAT_SHORT[atkSeat]}${PIECE_META[attacker.kind].label} ⚔ ${SEAT_SHORT[defender.owner]}${PIECE_META[defender.kind].label}`,
    atkNodeId,
    defNodeId
  );
  addLog(state, 'chess', `🗡 【借刀杀人】原地对碰：${SEAT_SHORT[atkSeat]}军 vs ${SEAT_SHORT[defender.owner]}军 — ${outcome.summary}`);

  if (outcome.result === 'attacker_wins' || outcome.result === 'flag_captured') {
    state.board[defNodeId] = null;
    handlePieceKilled(state, defender.owner, defender.kind, atkSeat);
    if (defender.kind === 'mine' && state.phase !== 'ended') {
      drawMainCards(state, atkSeat, 2);
      addLog(state, 'chess', `🎁 排雷缴获物资！${SEAT_SHORT[atkSeat]}军摸 2 张主牌！`);
    }
    if ((defender.kind === 'commander' || defender.kind === 'corps') && state.phase !== 'ended') {
      p.extraBasicBonus += 1;
      addLog(state, 'chess', `🏅 斩杀敌方${PIECE_META[defender.kind].label}！获得 +1 额外基本牌！`);
    }
    if (p.equipment.weapon?.name === '寒冰剑' && defPlayer.mainHand.length > 0 && state.phase !== 'ended') {
      const drop = defPlayer.mainHand.splice(Math.floor(randNext(state) * defPlayer.mainHand.length), 1)[0];
      state.mainDiscard.push(drop);
      addLog(state, 'sgs', `❄ 寒冰剑缴获：弃置 ${SEAT_SHORT[defender.owner]}军 1 张主牌！`);
    }
    triggerQilinBow(state, atkSeat, defender.owner);
  } else if (outcome.result === 'defender_wins') {
    state.board[atkNodeId] = null;
    handlePieceKilled(state, atkSeat, attacker.kind, defender.owner);
  } else {
    state.board[atkNodeId] = null;
    state.board[defNodeId] = null;
    handlePieceKilled(state, atkSeat, attacker.kind, defender.owner);
    handlePieceKilled(state, defender.owner, defender.kind, atkSeat);
  }
}

function revealRandomEnemyPiece(state: GameState, seat: Seat, targetSeat?: Seat): boolean {
  const candidates: string[] = [];
  for (const [id, piece] of Object.entries(state.board)) {
    if (!piece || piece.revealed) continue;
    if (targetSeat !== undefined) {
      if (piece.owner === targetSeat && piece.kind !== 'flag') candidates.push(id);
    } else if (isEnemy(seat, piece.owner) && piece.kind !== 'flag') {
      candidates.push(id);
    }
  }
  if (candidates.length === 0) return false;
  const pickId = candidates[Math.floor(randNext(state) * candidates.length)];
  const piece = state.board[pickId]!;
  piece.revealed = true;
  addLog(state, 'ddz', `🔍 侦察成功！揭示 ${SEAT_SHORT[piece.owner]}军暗棋【${PIECE_META[piece.kind].label}】`);
  return true;
}

function checkZeroCardUnoBurst(state: GameState, seat: Seat): void {
  const player = state.players[seat];
  if (player.eliminated || player.mainHand.length > 0) return;

  addLog(state, 'uno', `🎉 ${SEAT_SHORT[seat]}军打空主手牌！触发【UNO 清手大爆发】！`);
  for (const p of state.players) {
    if (!p.eliminated && isEnemy(seat, p.seat)) {
      inflictPieceLoss(state, p.seat, seat, 1, undefined, false, 'UNO 清手爆破');
    }
  }
  player.unoCalled = false;
}

// ===== Turn Start & Advance =====
function startTurnDrawPhase(state: GameState, cur: Seat): void {
  if (state.phase === 'ended') return;
  const p = state.players[cur];
  if (!p.bingLiangActive) {
    // 张辽【突袭】: draw-phase prompt (in 2P max 1 enemy!)
    if (state.enableGenerals && p.generalId === 'zhangliao') {
      const eligible = state.players
        .filter((x) => !x.eliminated && isEnemy(cur, x.seat) && x.mainHand.length > 0)
        .map((x) => x.seat);
      if (eligible.length > 0) {
        state.pendingPrompt = {
          kind: 'TUXI_CHOICE',
          seat: cur,
          eligibleTargets: eligible,
          maxTargets: Math.min(1, eligible.length),
        };
        addLog(state, 'general', `👑 ${SEAT_SHORT[cur]}军·张辽进入摸牌阶段：可发动【突袭】少摸 1 张牌并从对手抽取 1 张！`);
        return;
      }
    }
    const extra = state.enableGenerals && p.generalId === 'zhugeliang' ? 1 : 0;
    drawMainCards(state, cur, 4 + extra);
    if (extra > 0) {
      addLog(state, 'general', `👑 诸葛亮【观星】额外多摸 1 张（共摸 ${4 + extra} 张主牌）`);
    }
  }
  drawMahjongTile(state, cur);
  if (!hasAnyLegalMove(state.board, cur, p.engineerBuffRounds > 0)) {
    state.turnFlags.movedPiece = true;
  }
}

function resolveDelayTrickJudge(
  state: GameState,
  cur: Seat,
  dt: SgsCard,
  effectiveCard: SgsCard,
  origJudgeCard: SgsCard,
  remainingDelays: SgsCard[],
  replacedBySeat?: Seat,
  replacedCard?: SgsCard
): void {
  const p = state.players[cur];
  const jSuit = effectiveCard.suit;
  const jRank = effectiveCard.rank;

  if (dt.name === '闪电') {
    const hit = jSuit === 'spade' && jRank >= 2 && jRank <= 9;
    emitJudgeEvent(
      state,
      cur,
      '闪电',
      origJudgeCard,
      hit,
      hit ? '黑桃2-9！闪电劈中！' : '未命中，闪电传给下家',
      replacedBySeat,
      replacedCard
    );
    if (hit) {
      addLog(state, 'sgs', `⚡ ${SEAT_SHORT[cur]}军【闪电】判定 ${formatCardShort(effectiveCard)} 命中！劈掉最多 3 枚营外棋子并触发连环！`);
      emitEffect(state, 'thunder_sha', cur, cur, `⚡ 闪电劈中 ${SEAT_SHORT[cur]}军`);
      state.mainDiscard.push(dt);
      const hitCount = p.equipment.armor?.name === '白银狮子' ? 1 : 3;
      if (p.equipment.armor?.name === '白银狮子') {
        addLog(state, 'sgs', `🛡 ${SEAT_SHORT[cur]}军【白银狮子】减伤：【闪电】最多损失 1 枚棋子！`);
      }
      const pickerSeat: Seat =
        !state.players[0].eliminated && isEnemy(0, cur)
          ? 0
          : (state.players.find((x) => !x.eliminated && isEnemy(x.seat, cur))?.seat ?? cur);
      const lightningPicks: OutsidePickItem[] = [];
      if (getTrickEligibleTargets(state.board, cur).length > 0) {
        lightningPicks.push({ pickerSeat, targetSeat: cur, count: hitCount, reason: '闪电劈中', element: 'thunder' });
      } else {
        addLog(state, 'chess', `🏰 ${SEAT_SHORT[cur]}军前线营外无目标（行营与后两排受保护），免疫本次【闪电劈中】！`);
      }
      lightningPicks.push(...collectChainPicks(state, cur, pickerSeat, 'thunder', '铁索连环传导'));
      const opened = startOrQueueOutsidePicks(state, lightningPicks, undefined, { seat: cur, remainingDelays });
      if (opened) return;
    } else {
      const nextS = nextSeat(cur, state.turnDirection);
      state.players[nextS].delayTricks.push(dt);
      addLog(state, 'sgs', `⚡ ${SEAT_SHORT[cur]}军【闪电】判定 ${formatCardShort(effectiveCard)} 未命中，移交给 ${SEAT_SHORT[nextS]}军`);
    }
  } else if (dt.name === '乐不思蜀') {
    const hit = jSuit !== 'heart';
    emitJudgeEvent(
      state,
      cur,
      '乐不思蜀',
      origJudgeCard,
      hit,
      hit ? '非红桃！乐不思蜀生效，无法主动出主牌' : '红桃！乐不思蜀判定失效',
      replacedBySeat,
      replacedCard
    );
    if (hit) {
      p.leBuSiShuActive = true;
      addLog(state, 'sgs', `🎭 ${SEAT_SHORT[cur]}军【乐不思蜀】判定 ${formatCardShort(effectiveCard)} 生效！无法主动出主牌（仍须移军棋与出麻将！）`);
    } else {
      addLog(state, 'sgs', `🎭 ${SEAT_SHORT[cur]}军【乐不思蜀】判定 ${formatCardShort(effectiveCard)} 失效`);
    }
    state.mainDiscard.push(dt);
  } else if (dt.name === '兵粮寸断') {
    const hit = jSuit !== 'club';
    emitJudgeEvent(
      state,
      cur,
      '兵粮寸断',
      origJudgeCard,
      hit,
      hit ? '非梅花！兵粮寸断生效，跳过 4 张主牌摸牌' : '梅花！兵粮寸断判定失效',
      replacedBySeat,
      replacedCard
    );
    if (hit) {
      p.bingLiangActive = true;
      addLog(state, 'sgs', `🌾 ${SEAT_SHORT[cur]}军【兵粮寸断】判定 ${formatCardShort(effectiveCard)} 生效！跳过本回合 4 张主牌摸牌！`);
    } else {
      addLog(state, 'sgs', `🌾 ${SEAT_SHORT[cur]}军【兵粮寸断】判定 ${formatCardShort(effectiveCard)} 失效`);
    }
    state.mainDiscard.push(dt);
  }

  processDelayTricksQueue(state, cur, remainingDelays);
}

function processDelayTricksQueue(state: GameState, cur: Seat, remainingDelays: SgsCard[]): void {
  if (state.phase === 'ended') return;
  if (remainingDelays.length === 0) {
    startTurnDrawPhase(state, cur);
    return;
  }
  const [dt, ...rest] = remainingDelays;
  const judge = drawTopJudgeCard(state);
  if (!judge) {
    if (dt.name === '闪电') {
      const nextS = nextSeat(cur, state.turnDirection);
      state.players[nextS].delayTricks.push(dt);
    } else {
      state.mainDiscard.push(dt);
    }
    processDelayTricksQueue(state, cur, rest);
    return;
  }

  const simayiSeat = findGuicaiSimayi(state);
  if (simayiSeat !== null && (dt.name === '闪电' || dt.name === '乐不思蜀' || dt.name === '兵粮寸断')) {
    emitJudgeEvent(state, cur, dt.name, judge, false, `等待 ${SEAT_SHORT[simayiSeat]}军·司马懿【鬼才】改判…`);
    state.pendingPrompt = {
      kind: 'SIMAYI_GUICAI',
      simayiSeat,
      judgeTargetSeat: cur,
      trickName: dt.name,
      judgeCard: judge,
      delayCard: dt,
      remainingDelays: rest,
    };
    addLog(state, 'general', `👑 ${SEAT_SHORT[cur]}军【${dt.name}】翻出 ${formatCardShort(judge)}，等待 ${SEAT_SHORT[simayiSeat]}军·司马懿【鬼才】决定是否改判！`);
    return;
  }

  resolveDelayTrickJudge(state, cur, dt, judge, judge, rest);
}

function advanceToSeat(state: GameState, targetSeat: Seat): void {
  if (state.phase === 'ended') return;

  let cur = targetSeat;
  let guard = 0;
  while (guard++ < 8) {
    const p = state.players[cur];
    if (p.eliminated) {
      cur = nextSeat(cur, state.turnDirection);
      continue;
    }
    const skipIdx = state.skipSeats.indexOf(cur);
    if (skipIdx !== -1) {
      state.skipSeats.splice(skipIdx, 1);
      addLog(state, 'uno', `⊘ ${SEAT_SHORT[cur]}军被【UNO 跳过】剥夺本回合！`);
      cur = nextSeat(cur, state.turnDirection);
      continue;
    }
    break;
  }

  state.currentSeat = cur;
  state.turnPhase = 'action';
  state.turn += 1;
  const p = state.players[cur];
  state.turnFlags = {
    movedPiece: false,
    baseMovesUsed: 0,
    extraMovesRemaining: p.extraChessBonus,
    discardedMahjong: false,
    playedShaCount: 0,
    usedWineThisTurn: false,
    playedCardsCount: 0,
    usedZhangFeiUnblock: false,
    gangKaiPending: false,
  };
  p.extraChessBonus = 0;
  p.usedSkillThisTurn = false;
  p.usedKillThisTurn = false;
  p.wineActive = false;
  p.leBuSiShuActive = false;
  p.bingLiangActive = false;
  if (p.engineerBuffRounds > 0) {
    p.engineerBuffRounds -= 1;
    if (p.engineerBuffRounds === 0) {
      addLog(state, 'ddz', `${SEAT_SHORT[cur]}军的【✈️ 空降工兵】BUFF 已结束`);
    }
  }

  addLog(state, 'system', `—— 第 ${state.turn} 回合：${SEAT_NAMES[cur]} 行动（${state.turnDirection === 1 ? '↻顺时针' : '↺逆时针'}）——`);

  const delays = [...p.delayTricks];
  p.delayTricks = [];
  processDelayTricksQueue(state, cur, delays);
}

function finishCurrentTurn(state: GameState): void {
  if (state.phase === 'ended') return;
  const curP = state.players[state.currentSeat];
  // 斗地主无人能接奖励跨回合保留并可叠加（满2层可无杀出杀！）
  if (state.turnFlags.extraMovesRemaining > 0) {
    curP.extraChessBonus += state.turnFlags.extraMovesRemaining;
  }
  // Strictly follow seat direction (only UNO 反转 / 跳过 modify turn order!)
  advanceToSeat(state, nextSeat(state.currentSeat, state.turnDirection));
}

function maybeCompleteEndMahjongPhase(state: GameState): void {
  if (
    state.phase === 'playing' &&
    state.turnPhase === 'end_mahjong' &&
    state.turnFlags.discardedMahjong &&
    !state.pendingPrompt
  ) {
    finishCurrentTurn(state);
  }
}

// ===== Create Initial State =====
export function createInitialState(config: GameConfig): GameState {
  const seed = config.seed ?? Math.floor(Math.random() * 1_000_000);
  const state: GameState = {
    phase: 'playing',
    winnerTeam: null,
    winReason: null,
    turn: 0,
    currentSeat: 0,
    turnPhase: 'action',
    turnDirection: 1,
    skipSeats: [],
    multiplier: 1,
    enableGenerals: config.enableGenerals,
    board: createInitialBoard(config.southFormation, seed),
    players: [0, 1].map((seat) => {
      const s = seat as Seat;
      return {
        seat: s,
        team: getTeam(s),
        name: config.seatNames?.[s] ?? SEAT_NAMES[s],
        isBot: config.seatBots ? config.seatBots[s] : s !== 0,
        eliminated: false,
        flagRevealed: false,
        generalId: 'none' as GeneralId,
        handLimit: 4,
        fallenPieces: [],
        chained: false,
        wineActive: false,
        engineerBuffRounds: 0,
        equipment: { weapon: null, armor: null, horsePlus: null, horseMinus: null },
        delayTricks: [],
        mainHand: [],
        unoCalled: false,
        unoStack: 0,
        mahjongHand: [],
        mahjongMelds: [],
        mahjongRiver: [],
        lastDrawnMahjongTileId: null,
        dingque: 'wan',
        hasHu: false,
        huCount: 0,
        totalFan: 0,
        usedSkillThisTurn: false,
        usedKillThisTurn: false,
        extraBasicBonus: 0,
        extraChessBonus: 0,
        leBuSiShuActive: false,
        bingLiangActive: false,
        missileHits: 0,
      };
    }) as unknown as [PlayerState, PlayerState],
    mainDeck: createMainDeck(),
    mainDiscard: [],
    unoTopCard: null,
    unoActiveColor: 'red',
    unoLastPlayedBy: null,
    openingDice: {
      dicePairs: [[1, 1], [1, 1]],
      rolls: [2, 2],
      winnerSeat: 0,
    },
    mahjongWall: createMahjongWall(),
    mahjongDiscardCount: 0,
    turnFlags: {
      movedPiece: false,
      baseMovesUsed: 0,
      extraMovesRemaining: 0,
      discardedMahjong: false,
      playedShaCount: 0,
      usedWineThisTurn: false,
      playedCardsCount: 0,
      usedZhangFeiUnblock: false,
      gangKaiPending: false,
    },
    pendingPrompt: null,
    lastPlayedInfo: '无血量纯棋局：军棋进攻需出【杀】、敌方可出【闪】躲避；每回合必移 1 军棋 + 必出 1 麻将！',
    logs: [],
    nextLogId: 1,
    lastMissile: null,
    lastEffect: null,
    lastJudge: null,
    lastCombatNodeId: null,
    rngState: seed >>> 0,
  };

  // Apply custom North formation override if supplied in multiplayer lobby
  if (config.seatFormations?.[1]) {
    let seq = 1;
    for (const [nid, piece] of Object.entries(state.board)) {
      if (piece && piece.owner === 1) state.board[nid] = null;
    }
    for (const [nid, kind] of Object.entries(config.seatFormations[1])) {
      state.board[nid] = { id: `p1_custom_${seq++}`, owner: 1, kind, revealed: false };
    }
  }

  if (config.enableGenerals) {
    const pool = [...PLAYABLE_GENERAL_IDS];
    shuffleInPlace(pool, state);
    const s0Override = config.seatGenerals?.[0];
    const s1Override = config.seatGenerals?.[1];
    const seat0Gen: GeneralId = s0Override && s0Override !== 'none'
      ? s0Override
      : config.playerGeneral === 'none' ? pool[0] : config.playerGeneral;
    state.players[0].generalId = seat0Gen;
    const rest = pool.filter((g) => g !== seat0Gen);
    state.players[1].generalId = s1Override && s1Override !== 'none' && s1Override !== seat0Gen
      ? s1Override
      : rest[0];
    for (const p of state.players) {
      p.handLimit = GENERALS[p.generalId].handLimit;
    }
  }

  shuffleInPlace(state.mainDeck, state);
  shuffleInPlace(state.mahjongWall, state);

  // 2P Fast Mahjong: 72 tiles (wan + tiao), 10-tile starting hand, NO dingque!
  for (const s of [0, 1] as Seat[]) {
    drawMainCards(state, s, 8);
    for (let i = 0; i < 10; i++) {
      drawMahjongTile(state, s);
    }
    state.players[s].dingque = config.southDingque === undefined ? null : (s === 0 ? config.southDingque : null);
    state.players[s].mahjongHand = sortMahjongHand(state.players[s].mahjongHand, state.players[s].dingque);
  }

  const topIdx = state.mainDeck.findIndex((c) => isUnoPlayableCard(c) && c.unoColor !== 'wild');
  if (topIdx !== -1) {
    const [top] = state.mainDeck.splice(topIdx, 1);
    state.unoTopCard = top;
    state.unoActiveColor = top.unoColor as UnoActiveColor;
  }

  // Opening 2d6 dice roll (re-roll ties until unique highest roller!)
  const dicePairs: [[number, number], [number, number]] = [[1, 1], [1, 1]];
  const rolls: [number, number] = [0, 0];
  let contenders: Seat[] = [0, 1];
  let winnerSeat: Seat = 0;
  let rollGuard = 0;
  while (rollGuard++ < 30) {
    for (const s of contenders) {
      const d1 = 1 + Math.floor(randNext(state) * 6);
      const d2 = 1 + Math.floor(randNext(state) * 6);
      dicePairs[s] = [d1, d2];
      rolls[s] = d1 + d2;
    }
    const maxRoll = Math.max(...contenders.map((s) => rolls[s]));
    const winners = contenders.filter((s) => rolls[s] === maxRoll);
    if (winners.length === 1) {
      winnerSeat = winners[0];
      break;
    }
    contenders = winners;
  }
  state.openingDice = { dicePairs, rolls, winnerSeat };

  addLog(state, 'system', '五合一终极牌桌（双人对战 AI 版）开局！军争(160)+斗地主扑克(108)+标准UNO(108)=376张混洗主牌（初始8张、每回合摸4张），无血量纯棋战！');
  if (!config.deferFirstTurn) {
    addLog(
      state,
      'system',
      `🎲 开局投骰子决定先手：南(${rolls[0]})、北(${rolls[1]}) → ${SEAT_SHORT[winnerSeat]}军点数最大，率先行动！`
    );
    advanceToSeat(state, config.firstSeat ?? winnerSeat);
  }
  return state;
}

type TrickZoneKind = 'hand' | 'weapon' | 'armor' | 'horsePlus' | 'horseMinus' | 'delay';

function getTargetZoneItemCount(target: PlayerState): number {
  let n = 0;
  if (target.mainHand.length > 0) n += 1;
  if (target.equipment.weapon) n += 1;
  if (target.equipment.armor) n += 1;
  if (target.equipment.horsePlus) n += 1;
  if (target.equipment.horseMinus) n += 1;
  n += target.delayTricks.length;
  return n;
}

function applyTrickZonePick(
  state: GameState,
  casterSeat: Seat,
  targetSeat: Seat,
  trickName: '过河拆桥' | '顺手牵羊',
  zone: TrickZoneKind,
  delayCardId?: string,
  reversed = false
): void {
  const caster = state.players[casterSeat];
  const victim = state.players[targetSeat];
  const revTag = reversed ? '（UNO反转！）' : '';

  if (zone === 'hand' && victim.mainHand.length > 0) {
    const picked = victim.mainHand.splice(Math.floor(randNext(state) * victim.mainHand.length), 1)[0];
    if (trickName === '过河拆桥') {
      state.mainDiscard.push(picked);
      addLog(state, 'sgs', `${SEAT_SHORT[casterSeat]}军【过河拆桥】弃置 ${SEAT_SHORT[targetSeat]}军 1 张手牌${revTag}`);
    } else {
      caster.mainHand.push(picked);
      syncUnoCalledFlag(caster);
      addLog(state, 'sgs', `${SEAT_SHORT[casterSeat]}军【顺手牵羊】获得 ${SEAT_SHORT[targetSeat]}军 1 张手牌${revTag}`);
    }
    return;
  }

  if (zone === 'delay' && victim.delayTricks.length > 0) {
    const idx = delayCardId
      ? Math.max(0, victim.delayTricks.findIndex((d) => d.id === delayCardId))
      : 0;
    const [dt] = victim.delayTricks.splice(idx, 1);
    if (trickName === '过河拆桥') {
      state.mainDiscard.push(dt);
      addLog(state, 'sgs', `${SEAT_SHORT[casterSeat]}军【过河拆桥】拆除 ${SEAT_SHORT[targetSeat]}军判定区【${dt.name}】${revTag}`);
    } else {
      caster.mainHand.push(dt);
      syncUnoCalledFlag(caster);
      addLog(state, 'sgs', `${SEAT_SHORT[casterSeat]}军【顺手牵羊】顺走 ${SEAT_SHORT[targetSeat]}军判定区【${dt.name}】${revTag}`);
    }
    return;
  }

  if (zone === 'weapon' || zone === 'armor' || zone === 'horsePlus' || zone === 'horseMinus') {
    const eq = victim.equipment[zone];
    if (!eq) return;
    victim.equipment[zone] = null;
    if (trickName === '过河拆桥') state.mainDiscard.push(eq);
    else {
      caster.mainHand.push(eq);
      syncUnoCalledFlag(caster);
    }
    addLog(state, 'sgs', `${SEAT_SHORT[casterSeat]}军【${trickName}】${trickName === '过河拆桥' ? '拆弃' : '夺取'} ${SEAT_SHORT[targetSeat]}军装备【${eq.name}】${revTag}`);
    if (eq.name === '白银狮子' && victim.fallenPieces.length > 0) {
      requestOrReviveFallenPiece(state, victim.seat, victim.seat, '白银狮子');
    }
  }
}

// ===== Helper: Execute Single-Target Trick (supports UNO Reverse!) =====
function executeSingleTargetTrick(
  state: GameState,
  sourceSeat: Seat,
  targetSeat: Seat,
  card: SgsCard,
  reversed: boolean,
  opts?: {
    sourceNodeId?: string;
    targetNodeId?: string;
    targetZone?: TrickZoneKind;
    delayCardId?: string;
  }
): void {
  const casterSeat: Seat = reversed ? targetSeat : sourceSeat;
  const victimSeat: Seat = reversed ? sourceSeat : targetSeat;
  const caster = state.players[casterSeat];
  const victim = state.players[victimSeat];

  if (card.name === '决斗') {
    // A: Our own piece MAY be inside a camp; enemy target MUST be front-line outside camp (not back 2 rows)!
    const origSrcPool = getNonFlagNodes(state.board, sourceSeat);
    const origTgtPool = getTrickEligibleTargets(state.board, targetSeat);
    const duelSourceNodeId =
      opts?.sourceNodeId && state.board[opts.sourceNodeId]?.owner === sourceSeat && state.board[opts.sourceNodeId]?.kind !== 'flag'
        ? opts.sourceNodeId
        : origSrcPool[0];
    const duelTargetNodeId =
      opts?.targetNodeId && origTgtPool.includes(opts.targetNodeId)
        ? opts.targetNodeId
        : origTgtPool[0];

    if (!duelSourceNodeId || !duelTargetNodeId) {
      addLog(state, 'sgs', `⚔ 【决斗】缺少合法参战棋子（敌方须有前线营外非旗棋子，后两排受保护），锦囊落空！`);
      return;
    }

    if (reversed) {
      addLog(state, 'sgs', `⇄ 决斗出杀顺序已反转！参战棋子不变，改为由 ${SEAT_SHORT[sourceSeat]}军先出【杀】！`);
    } else {
      addLog(state, 'sgs', `⚔ ${SEAT_SHORT[sourceSeat]}军选定棋子向 ${SEAT_SHORT[targetSeat]}军营外棋子发起【决斗】！`);
    }
    emitEffect(
      state,
      'duel',
      casterSeat,
      victimSeat,
      `${SEAT_SHORT[sourceSeat]}军 ⚔决斗 ➔ ${SEAT_SHORT[targetSeat]}军`,
      duelSourceNodeId,
      duelTargetNodeId
    );
    state.pendingPrompt = {
      kind: 'SGS_RESPONSE',
      targetSeat: victimSeat,
      sourceSeat: casterSeat,
      reason: 'sha',
      cardName: '决斗',
      damage: 1,
      onResolve: 'duel_hit',
      duelTurnSeat: victimSeat,
      duelOtherSeat: casterSeat,
      duelSourceNodeId,
      duelTargetNodeId,
      duelOriginalSourceSeat: sourceSeat,
    };
    return;
  }

  if (card.name === '火攻') {
    // C: Do NOT reveal hidden enemy pieces! Pick 1 front-line outside-camp piece (not back 2 rows) + reveal 1 hand card!
    const victimOutside = getTrickEligibleTargets(state.board, victimSeat);
    const victimNodeId =
      !reversed && opts?.targetNodeId && victimOutside.includes(opts.targetNodeId)
        ? opts.targetNodeId
        : victimOutside[0];
    if (!victimNodeId || victim.mainHand.length === 0) {
      addLog(state, 'sgs', `🔥 【火攻】${SEAT_SHORT[victimSeat]}军${!victimNodeId ? '无前线营外非旗棋子（后两排受保护）' : '无手牌可展示'}，锦囊落空！`);
      return;
    }
    const shownCard = victim.mainHand[Math.floor(randNext(state) * victim.mainHand.length)];
    addLog(
      state,
      'sgs',
      `🔥 ${SEAT_SHORT[casterSeat]}军选定 ${SEAT_SHORT[victimSeat]}军 1 枚营外棋子发动【火攻】${reversed ? '（UNO反转反弹！）' : ''}，对方展示手牌 ${formatCardShort(shownCard)}！`
    );
    state.pendingPrompt = {
      kind: 'HUOGONG_DISCARD',
      casterSeat,
      targetSeat: victimSeat,
      targetNodeId: victimNodeId,
      shownCard,
    };
    return;
  }

  if (card.name === '过河拆桥' || card.name === '顺手牵羊') {
    const zoneCount = getTargetZoneItemCount(victim);
    if (zoneCount === 0) {
      addLog(state, 'sgs', `${SEAT_SHORT[targetSeat]}军无可${card.name === '过河拆桥' ? '拆' : '顺'}的牌或装备`);
      return;
    }
    if (opts?.targetZone) {
      applyTrickZonePick(state, casterSeat, victimSeat, card.name, opts.targetZone, opts.delayCardId, reversed);
      return;
    }
    if (!caster.isBot && zoneCount > 1) {
      state.pendingPrompt = {
        kind: 'TRICK_ZONE_PICK',
        casterSeat,
        targetSeat: victimSeat,
        trickName: card.name,
        reversed,
      };
      return;
    }
    // Smart default (bots or single-option target)
    if (!isEnemy(casterSeat, victimSeat) && victim.delayTricks.length > 0) {
      applyTrickZonePick(state, casterSeat, victimSeat, card.name, 'delay', victim.delayTricks[0].id, reversed);
    } else if (victim.equipment.armor) {
      applyTrickZonePick(state, casterSeat, victimSeat, card.name, 'armor', undefined, reversed);
    } else if (victim.equipment.weapon) {
      applyTrickZonePick(state, casterSeat, victimSeat, card.name, 'weapon', undefined, reversed);
    } else if (victim.mainHand.length > 0) {
      applyTrickZonePick(state, casterSeat, victimSeat, card.name, 'hand', undefined, reversed);
    } else if (victim.equipment.horsePlus) {
      applyTrickZonePick(state, casterSeat, victimSeat, card.name, 'horsePlus', undefined, reversed);
    } else if (victim.equipment.horseMinus) {
      applyTrickZonePick(state, casterSeat, victimSeat, card.name, 'horseMinus', undefined, reversed);
    } else if (victim.delayTricks.length > 0) {
      applyTrickZonePick(state, casterSeat, victimSeat, card.name, 'delay', victim.delayTricks[0].id, reversed);
    }
    return;
  }

  if (card.name === '借刀杀人') {
    if (!victim.equipment.weapon) {
      addLog(state, 'sgs', `🗡 【借刀杀人】${SEAT_SHORT[victimSeat]}军未装备武器，锦囊落空！`);
      return;
    }
    const mobilePool = getMobileNonFlagNodes(state.board, victimSeat);
    const borrowNodeId =
      !reversed && opts?.sourceNodeId && mobilePool.includes(opts.sourceNodeId)
        ? opts.sourceNodeId
        : mobilePool[0];
    let clashTargetNodeId: string | undefined;
    if (!reversed && opts?.targetNodeId && state.board[opts.targetNodeId]) {
      const tp = state.board[opts.targetNodeId]!;
      if (tp.owner !== victimSeat && getTrickEligibleTargets(state.board, tp.owner).includes(opts.targetNodeId)) {
        clashTargetNodeId = opts.targetNodeId;
      }
    }
    if (!clashTargetNodeId) {
      for (const s of [0, 1] as Seat[]) {
        if (s === victimSeat || state.players[s].eliminated) continue;
        const pool = getTrickEligibleTargets(state.board, s);
        if (pool.length > 0) {
          clashTargetNodeId = pool[0];
          break;
        }
      }
    }
    const defenderSeat = clashTargetNodeId ? state.board[clashTargetNodeId]?.owner : undefined;
    addLog(
      state,
      'sgs',
      `🗡 ${SEAT_SHORT[casterSeat]}军对 ${SEAT_SHORT[victimSeat]}军发动【借刀杀人】${reversed ? '（UNO反转反弹！）' : ''}：须出【杀】对碰指定营外棋子，否则交出武器【${victim.equipment.weapon.name}】！`
    );
    state.pendingPrompt = {
      kind: 'SGS_RESPONSE',
      targetSeat: victimSeat,
      sourceSeat: casterSeat,
      reason: 'sha',
      cardName: '借刀杀人',
      damage: 1,
      onResolve: 'jiedao_clash',
      jiedaoCasterSeat: casterSeat,
      jiedaoAttackerNodeId: borrowNodeId,
      jiedaoDefenderNodeId: clashTargetNodeId,
      jiedaoDefenderSeat: defenderSeat,
    };
    return;
  }

  if (card.category === 'delay') {
    if (!victim.delayTricks.some((d) => d.name === card.name)) {
      victim.delayTricks.push(card);
      addLog(state, 'sgs', `${SEAT_SHORT[casterSeat]}军将【${card.name}】挂在 ${SEAT_SHORT[victimSeat]}军判定区${reversed ? '（UNO反转反弹！）' : '！'}`);
    } else {
      state.mainDiscard.push(card);
    }
  }
}

// ===== Helper: Complete Dou Dizhu Chain (Default: +1 额外军事行动 [杀/移动]，可转为麻将摸切!) =====
function resolveWinningDdzChain(state: GameState, chain: DdzChainState): void {
  const winner = chain.lastPlayerSeat;
  const combo = chain.activeCombo;
  state.players[winner].extraBasicBonus += 1;
  if (winner === state.currentSeat) {
    state.turnFlags.extraMovesRemaining += 1;
  } else {
    state.players[winner].extraChessBonus += 1;
  }
  addLog(
    state,
    'ddz',
    `🏆 斗地主【${combo.label}】全场无人能接！${SEAT_SHORT[winner]}军默认获得【+1 额外军棋移动】与【+1 斗地主叠层】（当前 ×${state.players[winner].extraBasicBonus}，可当 杀 / 闪 / 桃 / 酒 或麻将摸切）！`
  );

  if (combo.type === 'pair') {
    revealRandomEnemyPiece(state, winner);
  } else if (combo.type === 'pair_straight') {
    revealRandomEnemyPiece(state, winner);
    revealRandomEnemyPiece(state, winner);
    addLog(state, 'ddz', `🔭 【连对双翼侦察】${SEAT_SHORT[winner]}军连揭敌方 2 枚暗棋！`);
  } else if (combo.type === 'triple' || combo.type === 'triple_one' || combo.type === 'triple_pair') {
    if (getPickEligibleNodes(state, winner, 'any_enemy').length > 0) {
      startOrQueueOutsidePicks(state, [
        {
          pickerSeat: winner,
          targetSeat: 'any_enemy',
          count: 1,
          reason: combo.label,
        },
      ]);
      addLog(state, 'ddz', `🎯 ${SEAT_SHORT[winner]}军打出【${combo.label}】，请点选消灭任意敌方 1 枚前线营外棋子（行营与后两排受保护）！`);
      return;
    }
    addLog(state, 'chess', `🏰 敌方前线营外无目标（行营与后两排受保护），本次【${combo.label}】无额外棋损！`);
  }
  state.pendingPrompt = null;
}

// ===== Helper: Item 6 UNO Color Buffs for Matching-Suit 【杀】 =====
function getUnoColorShaModifiers(
  state: GameState,
  card: SgsCard
): { bonusElement?: 'fire' | 'thunder'; ignoreArmor: boolean; drawOnHit: boolean; tag: string } {
  const c = state.unoActiveColor;
  if (c === 'red' && card.suit === 'heart') {
    return { bonusElement: 'fire', ignoreArmor: false, drawOnHit: false, tag: '(UNO红→火杀)' };
  }
  if (c === 'blue' && card.suit === 'spade') {
    return { bonusElement: 'thunder', ignoreArmor: false, drawOnHit: false, tag: '(UNO蓝→雷杀)' };
  }
  if (c === 'yellow' && card.suit === 'diamond') {
    return { ignoreArmor: true, drawOnHit: false, tag: '(UNO黄→破防)' };
  }
  if (c === 'green' && card.suit === 'club') {
    return { ignoreArmor: false, drawOnHit: true, tag: '(UNO绿→命中摸1)' };
  }
  return { ignoreArmor: false, drawOnHit: false, tag: '' };
}

// ===== Helper: Item 11 Find 【无懈可击】 Responder =====
function findWuxieResponder(
  state: GameState,
  sourceSeat: Seat,
  preferredSeat?: Seat
): Seat | null {
  if (
    preferredSeat !== undefined &&
    preferredSeat !== sourceSeat &&
    !state.players[preferredSeat].eliminated &&
    state.players[preferredSeat].mainHand.some((c) => c.name === '无懈可击')
  ) {
    return preferredSeat;
  }
  const other = nextSeat(sourceSeat);
  if (!state.players[other].eliminated && state.players[other].mainHand.some((c) => c.name === '无懈可击')) {
    return other;
  }
  return null;
}

// ===== Helper: Execute Group / Self Trick (after 无懈 check) =====
function executeGroupOrSelfTrick(state: GameState, sourceSeat: Seat, card: SgsCard): void {
  const p = state.players[sourceSeat];
  if (card.name === '无中生有') {
    drawMainCards(state, p.seat, 2);
    addLog(state, 'sgs', `${SEAT_SHORT[p.seat]}军打出【无中生有】，摸 2 张主牌！`);
    return;
  }
  if (card.name === '桃园结义') {
    addLog(state, 'sgs', `${SEAT_SHORT[p.seat]}军打出群体锦囊【桃园结义】（不可被UNO反转）！`);
    for (const pl of state.players) {
      if (!pl.eliminated) {
        if (!pl.isBot) requestOrReviveFallenPiece(state, pl.seat, pl.seat, '桃园结义');
        else reviveFallenPiece(state, pl.seat);
      }
    }
    return;
  }
  if (card.name === '五谷丰登') {
    const queue: Seat[] = [];
    let cursor = p.seat;
    for (let i = 0; i < 2; i++) {
      if (!state.players[cursor].eliminated) queue.push(cursor);
      cursor = nextSeat(cursor, state.turnDirection);
    }
    const revealed: SgsCard[] = [];
    for (let i = 0; i < queue.length; i++) {
      if (state.mainDeck.length === 0 && state.mainDiscard.length > 0) {
        state.mainDeck = [...state.mainDiscard];
        state.mainDiscard = [];
        shuffleInPlace(state.mainDeck, state);
      }
      if (state.mainDeck.length > 0) revealed.push(state.mainDeck.pop()!);
    }
    addLog(state, 'sgs', `🌾 ${SEAT_SHORT[p.seat]}军打出群体锦囊【五谷丰登】（不可被UNO反转），亮出 ${revealed.length} 张主牌供轮流挑选！`);
    if (revealed.length > 0 && queue.length > 0) {
      state.pendingPrompt = {
        kind: 'WUGU_PICK',
        cards: revealed,
        queue,
        sourceSeat: p.seat,
      };
    }
    return;
  }
  if (card.name === '南蛮入侵' || card.name === '万箭齐发') {
    const isNanman = card.name === '南蛮入侵';
    const targets = [nextSeat(p.seat)]
      .filter((s) => !state.players[s].eliminated && state.players[s].equipment.armor?.name !== '藤甲');
    addLog(state, 'sgs', `${SEAT_SHORT[p.seat]}军打出群体锦囊【${card.name}】（不可被UNO反转）！`);
    if (targets.length > 0) {
      const [first, ...rest] = targets;
      state.pendingPrompt = {
        kind: 'SGS_RESPONSE',
        targetSeat: first,
        sourceSeat: p.seat,
        reason: isNanman ? 'sha' : 'shan',
        cardName: card.name,
        damage: 1,
        onResolve: 'damage',
        remainingTargets: rest,
      };
    }
  }
}

function advanceDdzChain(state: GameState, chain: DdzChainState): void {
  if (state.phase === 'ended') return;
  let next = nextSeat(chain.pendingSeat, state.turnDirection);
  let guard = 0;
  while (guard++ < 4) {
    if (next === chain.lastPlayerSeat) {
      resolveWinningDdzChain(state, chain);
      return;
    }
    if (!state.players[next].eliminated && !chain.passedSeats.includes(next)) {
      chain.pendingSeat = next;
      state.pendingPrompt = { kind: 'DDZ_CHAIN', chain };
      return;
    }
    next = nextSeat(next, state.turnDirection);
  }
  resolveWinningDdzChain(state, chain);
}

// ===== Helper: Mahjong Discard & Claims (Ironclad Turn Order Integrity!) =====
function handleMahjongDiscarded(
  state: GameState,
  fromSeat: Seat,
  tile: MahjongTile,
  resumeChain?: DdzChainState
): void {
  state.players[fromSeat].mahjongRiver.push(tile);
  state.mahjongDiscardCount += 1;

  const options: MahjongClaimOption[] = [];
  const other = nextSeat(fromSeat);
  if (!state.players[other].eliminated) {
    const res = getDiscardClaims(state.players[other], tile);
    if (res.canHu || res.canGang || res.canPeng) {
      options.push({
        seat: other,
        canHu: res.canHu,
        huResult: res.huResult,
        canGang: res.canGang,
        canPeng: res.canPeng,
      });
    }
  }

  if (options.length > 0) {
    state.pendingPrompt = {
      kind: 'MAHJONG_CLAIM',
      tile,
      fromSeat,
      options,
      decidedSeats: [],
      decisions: {},
      resumeChain,
    };
    return;
  }

  if (resumeChain) {
    advanceDdzChain(state, resumeChain);
  } else {
    state.pendingPrompt = null;
  }
}

function finalizeMahjongClaims(
  state: GameState,
  prompt: Extract<NonNullable<GameState['pendingPrompt']>, { kind: 'MAHJONG_CLAIM' }>
): void {
  const { tile, fromSeat, decisions, resumeChain } = prompt;

  const huSeats = prompt.options
    .filter((o) => decisions[o.seat] === 'hu')
    .map((o) => o.seat);

  if (huSeats.length > 0) {
    const river = state.players[fromSeat].mahjongRiver;
    if (river.length > 0 && river[river.length - 1].id === tile.id) river.pop();

    const missileQueue: Seat[] = [];
    for (const s of huSeats) {
      const p = state.players[s];
      const opt = prompt.options.find((o) => o.seat === s);
      const fan = opt?.huResult?.fan ?? 1;
      const patterns = opt?.huResult?.patterns.join('·') || '平胡';
      p.hasHu = true;
      p.huCount += 1;
      p.totalFan += fan;
      // Item 3: 4+ fan big Hu upgrades to DOUBLE missile!
      const missileCount = fan >= 4 ? 2 : 1;
      addLog(
        state,
        'mahjong',
        `🀄 ${SEAT_SHORT[s]}军血流【胡牌 ×${p.huCount}】（${patterns}，${fan}番）点炮：${SEAT_SHORT[fromSeat]}军 ${formatTile(tile)}！🚀 发射 ${missileCount} 枚导弹！`
      );
      if (getMissileEligibleTargets(state.board, s).length > 0) {
        for (let m = 0; m < missileCount; m++) missileQueue.push(s);
      }
    }

    if (missileQueue.length > 0) {
      state.pendingPrompt = {
        kind: 'MISSILE_TARGET',
        queue: missileQueue,
        sourceReason: '血流胡牌',
        resumeChain,
      };
    } else if (resumeChain) {
      advanceDdzChain(state, resumeChain);
    } else {
      state.pendingPrompt = null;
      maybeCompleteEndMahjongPhase(state);
    }
    return;
  }

  const claimer =
    prompt.options.find((o) => decisions[o.seat] === 'gang') ||
    prompt.options.find((o) => decisions[o.seat] === 'peng');

  if (claimer) {
    const decision = decisions[claimer.seat];
    const p = state.players[claimer.seat];
    const river = state.players[fromSeat].mahjongRiver;
    if (river.length > 0 && river[river.length - 1].id === tile.id) river.pop();

    const need = decision === 'gang' ? 3 : 2;
    const taken: MahjongTile[] = [];
    for (let i = 0; i < need; i++) {
      const idx = p.mahjongHand.findIndex((t) => t.suit === tile.suit && t.value === tile.value);
      if (idx !== -1) taken.push(p.mahjongHand.splice(idx, 1)[0]);
    }
    p.mahjongMelds.push({
      type: decision === 'gang' ? 'ming_gang' : 'peng',
      tiles: [...taken, tile],
      fromSeat,
    });
    if (decision === 'gang') {
      drawMainCards(state, claimer.seat, 2);
      const drawn = drawMahjongTile(state, claimer.seat);
      if (drawn) {
        addLog(state, 'mahjong', `🀄 ${SEAT_SHORT[claimer.seat]}军【明杠】${formatTile(tile)}：军需补给 2 张主牌 + 补摸 1 张麻将（可杠上开花或打回 1 张，不改回合顺序）！`);
        state.pendingPrompt = {
          kind: 'MAHJONG_GANG_DISCARD',
          seat: claimer.seat,
          drawnTileId: drawn.id,
          resumeChain,
        };
      } else {
        addLog(state, 'mahjong', `🀄 ${SEAT_SHORT[claimer.seat]}军【明杠】${formatTile(tile)}（军需补给：摸 2 张主牌，不改回合顺序）！`);
        state.pendingPrompt = null;
        maybeCompleteEndMahjongPhase(state);
      }
      return;
    }

    addLog(state, 'mahjong', `🀄 ${SEAT_SHORT[claimer.seat]}军【碰】${formatTile(tile)}（先打回 1 张手牌，不改变回合顺序）！`);
    if (p.mahjongHand.length > 0) {
      state.pendingPrompt = { kind: 'MAHJONG_PENG_DISCARD', seat: claimer.seat, resumeChain };
    } else {
      state.pendingPrompt = null;
      maybeCompleteEndMahjongPhase(state);
    }
    return;
  }

  if (resumeChain) {
    advanceDdzChain(state, resumeChain);
  } else {
    state.pendingPrompt = null;
    maybeCompleteEndMahjongPhase(state);
  }
}

// ===== Resolve Chess Combat Helper (Items 9 & 12: Horse rank ±1 for <师长, Mine reward, Commander kill, 寒冰剑!) =====
function executeChessCombat(
  state: GameState,
  fromId: string,
  toId: string,
  attackerSeat: Seat,
  wineBoost: boolean,
  gudingKill: boolean,
  element?: 'fire' | 'thunder',
  drawOnHit = false
): void {
  const attacker = state.board[fromId];
  const defender = state.board[toId];
  if (!attacker || !defender) return;

  const p = state.players[attackerSeat];
  const defPlayer = state.players[defender.owner];
  attacker.revealed = true;
  defender.revealed = true;
  state.lastCombatNodeId = toId;

  // Unified < 师长 (rank < 7) temporary rank modifiers: 进攻马(+1), 防御马(-1), 酒(+1), 古锭刀(+1 vs 空手牌)
  let rankBonus = 0;
  const atkMeta = PIECE_META[attacker.kind];
  if (atkMeta.infantry && atkMeta.rank < 7 && defender.kind !== 'mine' && defender.kind !== 'bomb' && defender.kind !== 'flag') {
    if (p.equipment.horseMinus) {
      rankBonus += 1;
      addLog(state, 'chess', `🐎 ${SEAT_SHORT[attackerSeat]}军进攻马【${p.equipment.horseMinus.name}】：${atkMeta.label}等级 +1！`);
    }
    if (defPlayer.equipment.horsePlus) {
      rankBonus -= 1;
      addLog(state, 'chess', `🐎 ${SEAT_SHORT[defender.owner]}军防御马【${defPlayer.equipment.horsePlus.name}】：敌方${atkMeta.label}等级 -1！`);
    }
    if (wineBoost) {
      rankBonus += 1;
      addLog(state, 'sgs', `🍶 【酒】助力：师长以下【${atkMeta.label}】等级临时 +1！`);
    }
    if (gudingKill) {
      rankBonus += 1;
      addLog(state, 'sgs', `🗡 【古锭刀】对空手牌目标：师长以下【${atkMeta.label}】等级临时 +1！`);
    }
  } else if (wineBoost || gudingKill) {
    addLog(state, 'chess', `ℹ ${atkMeta.label}为师长及以上或特殊棋子，本次不叠加【酒/古锭刀】等级加成`);
  }

  const outcome = resolvePieceCombat(
    attacker,
    defender,
    p.engineerBuffRounds > 0,
    rankBonus,
    false
  );
  addLog(state, 'chess', `⚔ ${SEAT_SHORT[attackerSeat]}军进攻 ${SEAT_SHORT[defender.owner]}军：${outcome.summary}`);

  if (outcome.result === 'flag_captured') {
    if (
      startFlagDyingRescue(state, {
        dyingSeat: defender.owner,
        killerSeat: attackerSeat,
        flagNodeId: toId,
        sourceType: 'chess_attack',
        attackerNodeId: fromId,
      })
    ) {
      return;
    }
  }

  state.board[fromId] = null;
  if (outcome.result === 'attacker_wins' || outcome.result === 'flag_captured') {
    state.board[toId] = attacker;
    const defOwner = defender.owner;
    const defKind = defender.kind;
    handlePieceKilled(state, defOwner, defKind, attackerSeat);

    // Item 6: UNO green club【杀】draw 1 on hit
    if (drawOnHit && state.phase !== 'ended') {
      drawMainCards(state, attackerSeat, 1);
      addLog(state, 'uno', `🟢 UNO 绿(♣)顺风【杀】命中！${SEAT_SHORT[attackerSeat]}军摸 1 张主牌！`);
    }
    // Item 9a: Mine defusal loot (+2 main cards)
    if (defKind === 'mine' && state.phase !== 'ended') {
      drawMainCards(state, attackerSeat, 2);
      addLog(state, 'chess', `🎁 排雷缴获物资！${SEAT_SHORT[attackerSeat]}军摸 2 张主牌！`);
    }
    // Item 9b: Slaying 司令 / 军长 grants +1 额外基本牌!
    if ((defKind === 'commander' || defKind === 'corps') && state.phase !== 'ended') {
      p.extraBasicBonus += 1;
      addLog(state, 'chess', `🏅 斩杀敌方${PIECE_META[defKind].label}！士气大振，获得 +1 额外基本牌！`);
    }
    // Item 12: 寒冰剑 discards 1 random main card from defender
    if (p.equipment.weapon?.name === '寒冰剑' && defPlayer.mainHand.length > 0 && state.phase !== 'ended') {
      const drop = defPlayer.mainHand.splice(Math.floor(randNext(state) * defPlayer.mainHand.length), 1)[0];
      state.mainDiscard.push(drop);
      addLog(state, 'sgs', `❄ 寒冰剑缴获：弃置 ${SEAT_SHORT[defOwner]}军 1 张主牌！`);
    }
    // Queue element bonus picks (藤甲引燃 / 铁索连环传导) BEFORE 麒麟弓 so Qilin auto-discards cleanly instead of overwriting pendingPrompt
    if (state.phase !== 'ended' && element && !state.players[defOwner].eliminated) {
      const elemPicks: OutsidePickItem[] = [];
      if (state.players[defOwner].equipment.armor?.name === '藤甲' && element === 'fire') {
        if (getTrickEligibleTargets(state.board, defOwner).length > 0) {
          elemPicks.push({
            pickerSeat: attackerSeat,
            targetSeat: defOwner,
            count: 1,
            reason: '火杀引燃藤甲',
            element: 'fire',
          });
        } else {
          addLog(state, 'chess', `🏰 ${SEAT_SHORT[defOwner]}军前线营外无目标（行营与后两排受保护），免疫本次【火杀引燃藤甲】！`);
        }
      }
      elemPicks.push(...collectChainPicks(state, defOwner, attackerSeat, element, '属性杀连环传导'));
      if (elemPicks.length > 0) {
        startOrQueueOutsidePicks(state, elemPicks);
      }
    }
    // 麒麟弓: discard defender's equipped horse on hit!
    triggerQilinBow(state, attackerSeat, defOwner);
  } else if (outcome.result === 'defender_wins') {
    state.board[toId] = defender;
    handlePieceKilled(state, attacker.owner, attacker.kind, defender.owner);
  } else {
    state.board[toId] = null;
    handlePieceKilled(state, attacker.owner, attacker.kind, defender.owner);
    handlePieceKilled(state, defender.owner, defender.kind, attacker.owner);
  }
}

// ===== Main Reducer: dispatchAction =====
export function dispatchAction(prevState: GameState, action: GameAction): GameState {
  if (prevState.phase === 'ended') return prevState;
  const state = cloneState(prevState);

  switch (action.type) {
    // ----- 0. Commit Physics Opening Dice Roll -----
    case 'SET_OPENING_DICE': {
      if (state.turn !== 0) return prevState;
      state.openingDice = {
        dicePairs: action.dicePairs,
        rolls: action.rolls,
        winnerSeat: action.winnerSeat,
      };
      addLog(
        state,
        'system',
        `🎲 开局投骰子决定先手：南(${action.rolls[0]})、北(${action.rolls[1]}) → ${SEAT_SHORT[action.winnerSeat]}军点数最大，率先行动！`
      );
      advanceToSeat(state, action.winnerSeat);
      return state;
    }

    // ----- 1. Luzhanqi Move (Enemy attack REQUIRES 【杀】 & enemy can 【闪】!) -----
    case 'MOVE_PIECE': {
      if (state.pendingPrompt || state.turnPhase !== 'action') return prevState;
      if (action.seat !== state.currentSeat) return prevState;
      const p = state.players[action.seat];
      if (p.eliminated) return prevState;

      const legal = getLegalMoves(state.board, action.fromId, action.seat, p.engineerBuffRounds > 0);
      if (!legal.includes(action.toId)) return prevState;

      const defender = state.board[action.toId];
      const hasMoveQuota = getRemainingChessMoves(state, action.seat) > 0;
      const canExtraBonusAttack = Boolean(defender) && canBonusAttackWithChess(state, action.seat);
      if (!hasMoveQuota && !canExtraBonusAttack) return prevState;

      // Case A: Empty square -> normal tactical move (no 杀 needed!)
      if (!defender) {
        const attacker = state.board[action.fromId]!;
        state.board[action.fromId] = null;
        state.board[action.toId] = attacker;
        state.lastCombatNodeId = action.toId;
        addLog(state, 'chess', `${SEAT_SHORT[action.seat]}军移动一枚棋子`);
        consumeChessMoveQuota(state, action.seat);
        state.lastPlayedInfo = `${SEAT_SHORT[action.seat]}军完成军棋移动`;
        return state;
      }

      // Case B: Moving onto an enemy piece -> MUST play 【杀】 to capture, otherwise retreat to previous square!
      const retreatId =
        getMoveRetreatNode(state.board, action.fromId, action.toId, action.seat, p.engineerBuffRounds > 0) ??
        action.fromId;
      const shaCards = getShaCardsInHand(state, action.seat);
      const canQuota = canUseShaThisTurn(state, action.seat);
      let chosenSha: SgsCard | null = null;
      let zhangbaUsedCards: SgsCard[] | null = null;
      let usedVirtualSha = false;
      let usedFreeSha = false;

      if (!p.leBuSiShuActive) {
        if (action.useDdzStack && p.extraBasicBonus >= 1) {
          usedVirtualSha = true;
          chosenSha = {
            id: 'virtual_ddz_sha',
            name: '杀',
            suit: 'joker',
            rank: 0,
            category: 'basic',
            unoColor: 'wild',
            description: '斗地主叠层虚拟杀',
          };
        }
        if (!chosenSha && canQuota && action.shaCardIds && action.shaCardIds.length === 2 && p.equipment.weapon?.name === '丈八蛇矛') {
          const [id1, id2] = action.shaCardIds;
          if (id1 !== id2) {
            const c1 = p.mainHand.find((c) => c.id === id1);
            const c2 = p.mainHand.find((c) => c.id === id2);
            if (c1 && c2) {
              zhangbaUsedCards = [c1, c2];
              chosenSha = makeZhangbaVirtualSha(c1, c2);
            }
          }
        }
        if (!chosenSha && canQuota && action.shaCardId) {
          chosenSha = shaCards.find((c) => c.id === action.shaCardId) ?? null;
        }
        // Strict rule: every player gets 1 FREE 【杀】 on their base move each turn!
        if (!chosenSha && state.turnFlags.playedShaCount === 0 && hasMoveQuota) {
          usedFreeSha = true;
          chosenSha = {
            id: 'free_turn_sha',
            name: '杀',
            suit: 'joker',
            rank: 0,
            category: 'basic',
            unoColor: 'wild',
            description: '每回合 1 次免费【杀】（随基础移动消耗）',
          };
        }
        if (!chosenSha && canQuota && shaCards.length > 0) {
          chosenSha = shaCards[0];
        }
        if (!chosenSha && canQuota && hasZhangbaSha(state, action.seat)) {
          const c1 = p.mainHand[0];
          const c2 = p.mainHand[1];
          zhangbaUsedCards = [c1, c2];
          chosenSha = makeZhangbaVirtualSha(c1, c2);
        }
        if (!chosenSha && p.extraBasicBonus >= 1) {
          usedVirtualSha = true;
          chosenSha = {
            id: 'virtual_ddz_sha',
            name: '杀',
            suit: 'joker',
            rank: 0,
            category: 'basic',
            unoColor: 'wild',
            description: '斗地主叠层虚拟杀',
          };
        }
      }

      if (!chosenSha) {
        // Strict rule: without 【杀】, CANNOT capture — retreat to previous square!
        retreatAttacker(state, action.fromId, retreatId);
        if (retreatId !== action.fromId) {
          consumeChessMoveQuota(state, action.seat);
          addLog(state, 'chess', `↩ ${SEAT_SHORT[action.seat]}军${p.leBuSiShuActive ? '受【乐不思蜀】限制' : '未出【杀】'}无法吃子，棋子退回敌前一格！`);
        } else {
          if (!hasAnyEmptyLegalMove(state, action.seat)) {
            consumeChessMoveQuota(state, action.seat);
          }
          addLog(state, 'chess', `↩ ${SEAT_SHORT[action.seat]}军${p.leBuSiShuActive ? '受【乐不思蜀】限制' : '未出【杀】'}无法吃子，棋子退回原格！`);
        }
        return state;
      }

      // Consume 【杀】 card (or Free 【杀】 / 2 cards via 丈八蛇矛 / 1 Dou Dizhu stack!) & mark quota
      if (usedFreeSha) {
        addLog(state, 'chess', `⚔ ${SEAT_SHORT[action.seat]}军使用本回合免费【杀】发起军棋吃子！`);
      } else if (usedVirtualSha) {
        p.extraBasicBonus -= 1;
        addLog(state, 'ddz', `✨ ${SEAT_SHORT[action.seat]}军消耗 1 层【斗地主叠层】视为出【杀】进攻（剩余叠层 ×${p.extraBasicBonus}）！`);
      } else if (zhangbaUsedCards) {
        for (const zc of zhangbaUsedCards) {
          removeCardFromHand(p, zc.id);
          state.mainDiscard.push(zc);
        }
        addLog(
          state,
          'sgs',
          `🔱 ${SEAT_SHORT[action.seat]}军【丈八蛇矛】合牌：${formatCardShort(zhangbaUsedCards[0])} + ${formatCardShort(zhangbaUsedCards[1])} 当作【杀】使用！`
        );
        const isFreeUnlimited = hasUnlimitedSha(state, action.seat);
        if ((!hasMoveQuota || state.turnFlags.playedShaCount >= 1) && !isFreeUnlimited && p.extraBasicBonus > 0) {
          p.extraBasicBonus -= 1;
        }
      } else {
        removeCardFromHand(p, chosenSha.id);
        state.mainDiscard.push(chosenSha);
        const isFreeUnlimited = hasUnlimitedSha(state, action.seat);
        if ((!hasMoveQuota || state.turnFlags.playedShaCount >= 1) && !isFreeUnlimited && p.extraBasicBonus > 0) {
          p.extraBasicBonus -= 1;
          addLog(state, 'ddz', `✨ ${SEAT_SHORT[action.seat]}军消耗【额外基本牌】额度出【杀】！`);
        }
      }
      if (!hasMoveQuota && hasUnlimitedSha(state, action.seat) && !usedVirtualSha) {
        addLog(state, 'general', `👑 ${SEAT_SHORT[action.seat]}军凭【${p.equipment.weapon?.name === '诸葛连弩' ? '诸葛连弩' : '咆哮'}】出【杀】获得 +1 进攻移动力！`);
      }
      const triggerFangtian = !usedVirtualSha && !usedFreeSha && p.equipment.weapon?.name === '方天画戟' && p.mainHand.length === 0;
      state.turnFlags.playedShaCount += 1;
      state.turnFlags.playedCardsCount += zhangbaUsedCards ? 2 : usedFreeSha ? 0 : 1;
      p.usedKillThisTurn = true;
      consumeChessMoveQuota(state, action.seat);

      const targetSeat = defender.owner;
      const target = state.players[targetSeat];

      // Check 诸葛亮【空城】 -> retreat to previous square!
      if (state.enableGenerals && target.generalId === 'zhugeliang' && target.mainHand.length === 0) {
        retreatAttacker(state, action.fromId, retreatId);
        addLog(state, 'general', `👑 诸葛亮【空城】免疫进攻，${SEAT_SHORT[action.seat]}军无法吃子并退回前一格！`);
        checkZeroCardUnoBurst(state, action.seat);
        return state;
      }

      const unoMod = getUnoColorShaModifiers(state, chosenSha);
      let element = chosenSha.element ?? unoMod.bonusElement;
      if (!element && p.equipment.weapon?.name === '朱雀羽扇') element = 'fire';

      const wineBoost = p.wineActive;
      p.wineActive = false;
      const gudingKill = p.equipment.weapon?.name === '古锭刀' && target.mainHand.length === 0;
      const ignoreArmor = p.equipment.weapon?.name === '青釭剑' || unoMod.ignoreArmor;

      if (!ignoreArmor && target.equipment.armor?.name === '藤甲' && !element) {
        retreatAttacker(state, action.fromId, retreatId);
        addLog(state, 'sgs', `🛡 ${SEAT_SHORT[targetSeat]}军【藤甲】格挡普通【杀】，进攻方退回前一格！`);
        if (triggerFangtian) triggerFangtianSweep(state, action.seat, targetSeat, element);
        checkZeroCardUnoBurst(state, action.seat);
        return state;
      }
      if (!ignoreArmor && target.equipment.armor?.name === '仁王盾' && !element && (chosenSha.suit === 'spade' || chosenSha.suit === 'club')) {
        retreatAttacker(state, action.fromId, retreatId);
        addLog(state, 'sgs', `🛡 ${SEAT_SHORT[targetSeat]}军【仁王盾】格挡黑色【杀】，进攻方退回前一格！`);
        if (triggerFangtian) triggerFangtianSweep(state, action.seat, targetSeat, element);
        checkZeroCardUnoBurst(state, action.seat);
        return state;
      }

      const shaKind: EffectKind = element === 'fire' ? 'fire_sha' : element === 'thunder' ? 'thunder_sha' : 'sha';
      const elemIcon = element === 'fire' ? '🔥' : element === 'thunder' ? '⚡' : '⚔';

      // 雌雄双股剑: force target to discard 1 or attacker draws 1
      let deferCixiongToHuman = false;
      if (p.equipment.weapon?.name === '雌雄双股剑') {
        if (target.isBot || target.mainHand.length === 0) {
          applyCixiongImmediateForBot(state, action.seat, targetSeat);
        } else {
          deferCixiongToHuman = true;
        }
      }

      // 张飞【咆哮】: first 杀 per turn unblockable!
      if (state.enableGenerals && p.generalId === 'zhangfei' && !state.turnFlags.usedZhangFeiUnblock) {
        state.turnFlags.usedZhangFeiUnblock = true;
        addLog(state, 'general', `👑 张飞【咆哮】首张【杀】不可被【闪】响应！`);
        emitEffect(state, shaKind, action.seat, targetSeat, `${SEAT_SHORT[action.seat]}军 ${elemIcon}咆哮${chosenSha.name} ➔ ${SEAT_SHORT[targetSeat]}军`, action.fromId, action.toId);
        executeChessCombat(state, action.fromId, action.toId, action.seat, wineBoost, gudingKill, element, unoMod.drawOnHit);
        if (triggerFangtian) triggerFangtianSweep(state, action.seat, targetSeat, element);
        checkZeroCardUnoBurst(state, action.seat);
        return state;
      }

      // 八卦阵 real deck-top red/black judge (with animated flip + 司马懿【鬼才】!)
      if (!ignoreArmor && target.equipment.armor?.name === '八卦阵') {
        const bgRes = judgeBaguaArray(state, targetSeat);
        if (bgRes.judgeCard) {
          const simayiSeat = findGuicaiSimayi(state);
          if (simayiSeat !== null) {
            emitJudgeEvent(state, targetSeat, '八卦阵', bgRes.judgeCard, false, `等待 ${SEAT_SHORT[simayiSeat]}军·司马懿【鬼才】改判…`);
            state.pendingPrompt = {
              kind: 'SIMAYI_GUICAI',
              simayiSeat,
              judgeTargetSeat: targetSeat,
              trickName: '八卦阵',
              judgeCard: bgRes.judgeCard,
              baguaContext: {
                mode: 'chess_combat',
                attackerSeat: action.seat,
                fromId: action.fromId,
                toId: action.toId,
                retreatId,
                wineBoost,
                gudingKill,
                element,
                drawOnHit: unoMod.drawOnHit,
                shaCard: chosenSha,
                triggerFangtian,
                deferCixiongToHuman,
              },
            };
            addLog(state, 'general', `☯ ${SEAT_SHORT[targetSeat]}军【八卦阵】翻出 ${formatCardShort(bgRes.judgeCard)}，等待 ${SEAT_SHORT[simayiSeat]}军·司马懿【鬼才】改判！`);
            return state;
          }
          emitJudgeEvent(state, targetSeat, '八卦阵', bgRes.judgeCard, bgRes.hit, bgRes.hit ? '红色！视为打出【闪】！' : '黑色，判定未生效');
          addLog(state, 'sgs', `☯ ${SEAT_SHORT[targetSeat]}军【八卦阵】翻开判定牌 ${formatCardShort(bgRes.judgeCard)} → ${bgRes.hit ? '红色！视为打出【闪】！' : '黑色，判定未生效'}`);
          if (bgRes.hit) {
            emitEffect(state, 'shan', targetSeat, action.seat, `${SEAT_SHORT[targetSeat]}军 ☯八卦闪避 ➔ ${SEAT_SHORT[action.seat]}军`, action.toId, action.fromId);
            if (p.equipment.weapon?.name === '贯石斧' && countGuanshiDiscardable(p) >= 2) {
              state.pendingPrompt = {
                kind: 'GUANSHI_AXE',
                attackerSeat: action.seat,
                targetSeat,
                mode: 'chess_combat',
                combatFromId: action.fromId,
                combatToId: action.toId,
                combatRetreatId: retreatId,
                wineBoost,
                gudingBoost: gudingKill,
                element,
                drawOnHit: unoMod.drawOnHit,
                cardName: chosenSha.name,
              };
              addLog(state, 'sgs', `🪓 ${SEAT_SHORT[action.seat]}军【贯石斧】可弃 2 张牌强行命中！`);
              if (triggerFangtian) triggerFangtianSweep(state, action.seat, targetSeat, element);
              return state;
            }
            retreatAttacker(state, action.fromId, retreatId);
            addLog(state, 'sgs', `☯ ${SEAT_SHORT[targetSeat]}军【八卦阵】判定成功，进攻方退回前一格！`);
            triggerQinglongChase(state, action.seat);
            if (triggerFangtian) triggerFangtianSweep(state, action.seat, targetSeat, element);
            checkZeroCardUnoBurst(state, action.seat);
            return state;
          }
        }
      }

      // If AI defender has no 闪, resolve immediately for snappy pace
      const isZy = state.enableGenerals && target.generalId === 'zhaoyun';
      const hasShan =
        target.extraBasicBonus >= 1 ||
        target.mainHand.some(
          (c) => c.name === '闪' || (isZy && (c.name === '杀' || c.name === '火杀' || c.name === '雷杀'))
        );
      if (!hasShan && target.isBot) {
        addLog(state, 'sgs', `⚔ ${SEAT_SHORT[action.seat]}军出 ${formatCardShort(chosenSha)}${unoMod.tag} 突袭 ${SEAT_SHORT[targetSeat]}军（无【闪】可避）！`);
        emitEffect(state, shaKind, action.seat, targetSeat, `${SEAT_SHORT[action.seat]}军 ${elemIcon}${chosenSha.name} ➔ ${SEAT_SHORT[targetSeat]}军`, action.fromId, action.toId);
        executeChessCombat(state, action.fromId, action.toId, action.seat, wineBoost, gudingKill, element, unoMod.drawOnHit);
        if (triggerFangtian) triggerFangtianSweep(state, action.seat, targetSeat, element);
        checkZeroCardUnoBurst(state, action.seat);
        return state;
      }

      addLog(state, 'sgs', `⚔ ${SEAT_SHORT[action.seat]}军出 ${formatCardShort(chosenSha)}${unoMod.tag}${wineBoost ? '(酒+1级<师长)' : ''} 进攻 ${SEAT_SHORT[targetSeat]}军军棋！`);
      emitEffect(state, shaKind, action.seat, targetSeat, `${SEAT_SHORT[action.seat]}军 ${elemIcon}${chosenSha.name} ➔ ${SEAT_SHORT[targetSeat]}军`, action.fromId, action.toId);
      const sgsResp: SgsResponsePrompt = {
        kind: 'SGS_RESPONSE',
        targetSeat,
        sourceSeat: action.seat,
        reason: 'shan',
        cardName: chosenSha.name,
        element,
        damage: 1,
        onResolve: 'chess_combat',
        combatFromId: action.fromId,
        combatToId: action.toId,
        combatRetreatId: retreatId,
        wineBoost,
        gudingKill,
        gudingBoost: gudingKill,
        drawOnHit: unoMod.drawOnHit,
        shaCard: chosenSha,
      };
      state.pendingPrompt = deferCixiongToHuman
        ? { kind: 'CIXIONG_CHOICE', attackerSeat: action.seat, targetSeat, resumePrompt: sgsResp }
        : sgsResp;
      if (triggerFangtian) triggerFangtianSweep(state, action.seat, targetSeat, element);
      checkZeroCardUnoBurst(state, action.seat);
      return state;
    }

    // ----- 2. Play Single SGS Card (Authentic Base Rules!) -----
    case 'PLAY_SGS_CARD': {
      if (state.pendingPrompt || state.turnPhase !== 'action') return prevState;
      if (action.seat !== state.currentSeat) return prevState;
      const p = state.players[action.seat];
      if (p.leBuSiShuActive) return prevState;

      const card = p.mainHand.find((c) => c.id === action.cardId);
      if (!card || card.category === 'uno' || card.category === 'joker' || card.category === 'poker') return prevState;

      // 【杀】/【火杀】/【雷杀】 strictly CANNOT be played as remote snipe — must attack via chess MOVE_PIECE!
      if (card.name === '杀' || card.name === '火杀' || card.name === '雷杀') {
        return prevState;
      }

      // 酒: strictly max 1 per turn (unless extraBasicBonus available!)
      if (card.name === '酒') {
        if (state.turnFlags.usedWineThisTurn) {
          if (p.extraBasicBonus <= 0) return prevState;
          p.extraBasicBonus -= 1;
          addLog(state, 'ddz', `✨ ${SEAT_SHORT[p.seat]}军消耗【额外基本牌】额度再喝【酒】！`);
        }
        removeCardFromHand(p, card.id);
        state.mainDiscard.push(card);
        p.wineActive = true;
        state.turnFlags.usedWineThisTurn = true;
        state.turnFlags.playedCardsCount += 1;
        addLog(state, 'sgs', `🍶 ${SEAT_SHORT[p.seat]}军喝酒！下次【杀】进攻时师长以下棋子等级临时 +1！`);
        emitEffect(state, 'wine', p.seat, p.seat, `🍶 ${SEAT_SHORT[p.seat]}军 饮酒壮胆 (师长以下+1级)`);
        checkZeroCardUnoBurst(state, p.seat);
        return state;
      }

      // 桃: revives 1 fallen chess piece (self or teammate)!
      if (card.name === '桃') {
        const ally = state.players.find((x) => !x.eliminated && !isEnemy(p.seat, x.seat) && x.seat !== p.seat);
        const tgtSeat =
          getRevivablePieceKinds(state, p.seat).length > 0
            ? p.seat
            : ally && getRevivablePieceKinds(state, ally.seat).length > 0
              ? ally.seat
              : null;
        if (tgtSeat === null) return prevState;
        removeCardFromHand(p, card.id);
        state.mainDiscard.push(card);
        state.turnFlags.playedCardsCount += 1;
        addLog(state, 'sgs', `🍑 ${SEAT_SHORT[p.seat]}军打出【桃】整军复活！`);
        emitEffect(state, 'peach', p.seat, tgtSeat, `🍑 ${SEAT_SHORT[p.seat]}军 桃·复生 ➔ ${SEAT_SHORT[tgtSeat]}军`);
        requestOrReviveFallenPiece(state, p.seat, tgtSeat, '桃·复生');
        checkZeroCardUnoBurst(state, p.seat);
        return state;
      }

      // Explicit 铁索连环 重铸 (does NOT trigger 黄月英【集智】!)
      if (card.name === '铁索连环' && action.recast) {
        removeCardFromHand(p, card.id);
        state.mainDiscard.push(card);
        state.turnFlags.playedCardsCount += 1;
        drawMainCards(state, p.seat, 1);
        addLog(state, 'sgs', `♻ ${SEAT_SHORT[p.seat]}军重铸【铁索连环】，摸 1 张主牌！`);
        checkZeroCardUnoBurst(state, p.seat);
        return state;
      }

      removeCardFromHand(p, card.id);
      state.turnFlags.playedCardsCount += 1;

      // Equipments
      if (
        card.category === 'weapon' ||
        card.category === 'armor' ||
        card.category === 'horse_plus' ||
        card.category === 'horse_minus'
      ) {
        const slot =
          card.category === 'weapon' ? 'weapon' :
          card.category === 'armor' ? 'armor' :
          card.category === 'horse_plus' ? 'horsePlus' : 'horseMinus';
        const old = p.equipment[slot];
        if (old) {
          state.mainDiscard.push(old);
          if (old.name === '白银狮子' && p.fallenPieces.length > 0) {
            requestOrReviveFallenPiece(state, p.seat, p.seat, '白银狮子');
          }
        }
        p.equipment[slot] = card;
        addLog(state, 'sgs', `${SEAT_SHORT[p.seat]}军装备 ${formatCardShort(card)}`);
        checkZeroCardUnoBurst(state, p.seat);
        return state;
      }

      if (card.category !== 'delay') {
        state.mainDiscard.push(card);
      }

      // 黄月英 集智
      if (state.enableGenerals && p.generalId === 'huangyueying' && card.category === 'trick') {
        drawMainCards(state, p.seat, 1);
        addLog(state, 'general', `👑 黄月英【集智】摸 1 张主牌`);
      }

      if (card.name === '无中生有' || card.name === '桃园结义' || card.name === '五谷丰登' || card.name === '南蛮入侵' || card.name === '万箭齐发') {
        const wuxieSeat = findWuxieResponder(state, p.seat);
        if (wuxieSeat !== null) {
          addLog(state, 'sgs', `${SEAT_SHORT[p.seat]}军打出【${card.name}】→ ${SEAT_SHORT[wuxieSeat]}军可打出【无懈可击】抵消！`);
          state.pendingPrompt = {
            kind: 'SGS_TRICK_REVERSE',
            targetSeat: wuxieSeat,
            sourceSeat: p.seat,
            trickCard: card,
            canUnoReverse: false,
            canWuxie: true,
            isGroupTrick: card.name !== '无中生有',
          };
          checkZeroCardUnoBurst(state, p.seat);
          return state;
        }
        executeGroupOrSelfTrick(state, p.seat, card);
        checkZeroCardUnoBurst(state, p.seat);
        return state;
      }

      if (card.name === '铁索连环') {
        const targets: Seat[] = [];
        if (action.targetSeat !== undefined && !state.players[action.targetSeat].eliminated) targets.push(action.targetSeat);
        if (
          action.secondTargetSeat !== undefined &&
          action.secondTargetSeat !== action.targetSeat &&
          !state.players[action.secondTargetSeat].eliminated
        ) {
          targets.push(action.secondTargetSeat);
        }
        if (targets.length === 0) {
          const enemies = state.players.filter((x) => !x.eliminated && isEnemy(p.seat, x.seat));
          const unchained = enemies.filter((e) => !e.chained);
          if (unchained.length > 0) {
            unchained.slice(0, 2).forEach((e) => targets.push(e.seat));
          } else {
            drawMainCards(state, p.seat, 1);
            addLog(state, 'sgs', `♻ ${SEAT_SHORT[p.seat]}军重铸【铁索连环】，摸 1 张主牌！`);
            checkZeroCardUnoBurst(state, p.seat);
            return state;
          }
        }
        for (const t of targets) state.players[t].chained = !state.players[t].chained;
        emitEffect(
          state,
          'trick',
          p.seat,
          targets[0],
          `⛓ ${SEAT_SHORT[p.seat]}军铁索连环 ➔ ${targets.map((s) => `${SEAT_SHORT[s]}军`).join('、')}`
        );
        addLog(state, 'sgs', `⛓ ${SEAT_SHORT[p.seat]}军【铁索连环】切换 ${targets.map((s) => `${SEAT_SHORT[s]}军`).join('、')} 的连环状态！`);
        checkZeroCardUnoBurst(state, p.seat);
        return state;
      }

      // Single-target tricks: target can counter with UNO反转 (NOT group tricks!) or 无懈可击
      if (isReversibleSingleTargetTrick(card.name)) {
        const allowAlly = card.name === '过河拆桥' || card.name === '顺手牵羊';
        const defaultEnemy = state.players.find((x) => !x.eliminated && isEnemy(p.seat, x.seat));
        const targetSeat =
          action.targetSeat !== undefined &&
          !state.players[action.targetSeat].eliminated &&
          (allowAlly || action.targetSeat !== p.seat)
            ? action.targetSeat
            : defaultEnemy?.seat;

        if (targetSeat === undefined) {
          if (card.category === 'delay') state.mainDiscard.push(card);
          checkZeroCardUnoBurst(state, p.seat);
          return state;
        }

        // Strict preconditions before consuming trick cards!
        if (card.name === '决斗') {
          if (
            state.enableGenerals &&
            state.players[targetSeat].generalId === 'zhugeliang' &&
            state.players[targetSeat].mainHand.length === 0
          ) {
            return prevState; // 诸葛亮【空城】不可被决斗指定
          }
          if (getNonFlagNodes(state.board, p.seat).length === 0 || getTrickEligibleTargets(state.board, targetSeat).length === 0) {
            return prevState;
          }
        } else if (card.name === '火攻') {
          if (state.players[targetSeat].mainHand.length === 0 || getTrickEligibleTargets(state.board, targetSeat).length === 0) {
            return prevState;
          }
        } else if (card.name === '借刀杀人') {
          if (!state.players[targetSeat].equipment.weapon) {
            return prevState;
          }
        } else if (
          (card.name === '过河拆桥' || card.name === '顺手牵羊') &&
          getTargetZoneItemCount(state.players[targetSeat]) === 0
        ) {
          return prevState;
        }

        const trickOpts = {
          sourceNodeId: action.sourceNodeId,
          targetNodeId: action.targetNodeId,
          targetZone: action.targetZone,
          delayCardId: action.delayCardId,
        };

        const targetPlayer = state.players[targetSeat];
        const targetHasReverse =
          targetSeat !== p.seat &&
          targetPlayer.mainHand.some((c) => c.category === 'uno' && c.unoAction === 'reverse');
        const targetHasWuxie =
          targetSeat !== p.seat &&
          targetPlayer.mainHand.some((c) => c.name === '无懈可击');

        if (targetHasReverse || targetHasWuxie) {
          addLog(
            state,
            'uno',
            `${SEAT_SHORT[p.seat]}军打出单体锦囊【${card.name}】→ ${SEAT_SHORT[targetSeat]}军可${targetHasReverse ? '用【UNO反转】' : ''}${targetHasReverse && targetHasWuxie ? '或' : ''}${targetHasWuxie ? '用【无懈可击】' : ''}响应！`
          );
          state.pendingPrompt = {
            kind: 'SGS_TRICK_REVERSE',
            targetSeat,
            sourceSeat: p.seat,
            trickCard: card,
            canUnoReverse: targetHasReverse,
            canWuxie: targetHasWuxie,
            originalTargetSeat: targetSeat,
            sourceNodeId: action.sourceNodeId,
            targetNodeId: action.targetNodeId,
          };
          checkZeroCardUnoBurst(state, p.seat);
          return state;
        }
        const otherWuxie = findWuxieResponder(state, p.seat, targetSeat);
        if (otherWuxie !== null) {
          addLog(state, 'sgs', `${SEAT_SHORT[p.seat]}军打出【${card.name}】→ ${SEAT_SHORT[otherWuxie]}军可打出【无懈可击】抵消！`);
          state.pendingPrompt = {
            kind: 'SGS_TRICK_REVERSE',
            targetSeat: otherWuxie,
            sourceSeat: p.seat,
            trickCard: card,
            canUnoReverse: false,
            canWuxie: true,
            originalTargetSeat: targetSeat,
            sourceNodeId: action.sourceNodeId,
            targetNodeId: action.targetNodeId,
          };
          checkZeroCardUnoBurst(state, p.seat);
          return state;
        }
        executeSingleTargetTrick(state, p.seat, targetSeat, card, false, trickOpts);
        checkZeroCardUnoBurst(state, p.seat);
        return state;
      }

      if (card.name === '闪电') {
        if (!p.delayTricks.some((d) => d.name === card.name)) {
          p.delayTricks.push(card);
          addLog(state, 'sgs', `${SEAT_SHORT[p.seat]}军将【闪电】挂在自己判定区！`);
        } else {
          state.mainDiscard.push(card);
        }
        checkZeroCardUnoBurst(state, p.seat);
        return state;
      }

      checkZeroCardUnoBurst(state, p.seat);
      return state;
    }

    // ----- 3. Respond to SGS (闪躲军棋进攻 / 决斗 / 南蛮 / 万箭) -----
    case 'RESPOND_SGS': {
      const prompt = state.pendingPrompt;
      if (!prompt || prompt.kind !== 'SGS_RESPONSE' || prompt.targetSeat !== action.seat) return prevState;
      const target = state.players[action.seat];
      const isZhaoyun = state.enableGenerals && target.generalId === 'zhaoyun';

      let countered = false;
      if (!action.accept && action.useDdzStack && target.extraBasicBonus >= 1 && (prompt.reason === 'sha' || prompt.reason === 'shan')) {
        target.extraBasicBonus -= 1;
        countered = true;
        addLog(
          state,
          'ddz',
          `✨ ${SEAT_SHORT[action.seat]}军消耗 1 层【斗地主叠层】视为打出【${prompt.reason === 'shan' ? '闪' : '杀'}】响应 ${prompt.cardName}（剩余叠层 ×${target.extraBasicBonus}）！`
        );
      } else if (!action.accept && action.cardId) {
        // 丈八蛇矛 2-card response for 【杀】 prompts (决斗 / 南蛮入侵 / 借刀杀人)
        if (
          prompt.reason === 'sha' &&
          action.extraCardId &&
          action.extraCardId !== action.cardId &&
          target.equipment.weapon?.name === '丈八蛇矛'
        ) {
          const c1 = target.mainHand.find((c) => c.id === action.cardId);
          const c2 = target.mainHand.find((c) => c.id === action.extraCardId);
          if (c1 && c2) {
            removeCardFromHand(target, c1.id);
            removeCardFromHand(target, c2.id);
            state.mainDiscard.push(c1, c2);
            countered = true;
            addLog(state, 'sgs', `🔱 ${SEAT_SHORT[action.seat]}军【丈八蛇矛】弃置 ${formatCardShort(c1)} + ${formatCardShort(c2)} 当【杀】响应 ${prompt.cardName}！`);
          }
        } else {
          const idx = target.mainHand.findIndex((c) => c.id === action.cardId);
          if (idx !== -1) {
            const c = target.mainHand[idx];
            const validShan = prompt.reason === 'shan' && (c.name === '闪' || (isZhaoyun && (c.name === '杀' || c.name === '火杀' || c.name === '雷杀')));
            const validSha = prompt.reason === 'sha' && (isCardUsableAsSha(state, action.seat, c) || (isZhaoyun && c.name === '闪'));
            if (validShan || validSha) {
              target.mainHand.splice(idx, 1);
              state.mainDiscard.push(c);
              countered = true;
              addLog(state, 'sgs', `${SEAT_SHORT[action.seat]}军打出 ${formatCardShort(c)} 响应 ${prompt.cardName}`);
            }
          }
        }
      }

      if (prompt.onResolve === 'chess_combat') {
        state.pendingPrompt = null;
        if (countered) {
          const atkPlayer = state.players[prompt.sourceSeat];
          emitEffect(state, 'shan', action.seat, prompt.sourceSeat, `${SEAT_SHORT[action.seat]}军 🛡 闪避 ➔ ${SEAT_SHORT[prompt.sourceSeat]}军`, prompt.combatToId, prompt.combatFromId);
          if (atkPlayer.equipment.weapon?.name === '贯石斧' && countGuanshiDiscardable(atkPlayer) >= 2) {
            state.pendingPrompt = {
              kind: 'GUANSHI_AXE',
              attackerSeat: prompt.sourceSeat,
              targetSeat: action.seat,
              mode: 'chess_combat',
              combatFromId: prompt.combatFromId,
              combatToId: prompt.combatToId,
              combatRetreatId: prompt.combatRetreatId,
              wineBoost: Boolean(prompt.wineBoost),
              gudingBoost: Boolean(prompt.gudingBoost ?? prompt.gudingKill),
              element: prompt.element,
              drawOnHit: Boolean(prompt.drawOnHit),
              cardName: prompt.cardName,
            };
            addLog(state, 'sgs', `🪓 ${SEAT_SHORT[prompt.sourceSeat]}军【贯石斧】触发：可弃置 2 张牌强行命中！`);
            return state;
          }
          if (prompt.combatFromId) {
            retreatAttacker(state, prompt.combatFromId, prompt.combatRetreatId ?? prompt.combatFromId);
          }
          addLog(state, 'chess', `💨 ${SEAT_SHORT[action.seat]}军出【闪】躲开此击，进攻方无法吃子，退回前一格！`);
          triggerQinglongChase(state, prompt.sourceSeat);
        } else if (prompt.combatFromId && prompt.combatToId) {
          executeChessCombat(
            state,
            prompt.combatFromId,
            prompt.combatToId,
            prompt.sourceSeat,
            Boolean(prompt.wineBoost),
            Boolean(prompt.gudingBoost ?? prompt.gudingKill),
            prompt.element,
            Boolean(prompt.drawOnHit)
          );
        }
        if (prompt.postPicks && prompt.postPicks.length > 0 && state.phase !== 'ended') {
          const curPrompt = state.pendingPrompt as PendingPrompt | null;
          if (!curPrompt) {
            startOrQueueOutsidePicks(state, prompt.postPicks);
          } else if (curPrompt.kind === 'PICK_OUTSIDE_PIECE') {
            curPrompt.nextPicks = [...(curPrompt.nextPicks ?? []), ...prompt.postPicks];
          }
        }
        return state;
      }

      if (countered && prompt.onResolve === 'duel_hit' && prompt.duelOtherSeat !== undefined) {
        state.pendingPrompt = {
          ...prompt,
          targetSeat: prompt.duelOtherSeat,
          sourceSeat: action.seat,
          duelTurnSeat: prompt.duelOtherSeat,
          duelOtherSeat: action.seat,
        };
        return state;
      }

      // 决斗败者：精确消灭其参战棋子！
      if (!countered && prompt.onResolve === 'duel_hit') {
        const loserNodeId =
          prompt.duelOriginalSourceSeat !== undefined && prompt.targetSeat === prompt.duelOriginalSourceSeat
            ? prompt.duelSourceNodeId
            : prompt.duelTargetNodeId;
        const winnerNodeId =
          loserNodeId === prompt.duelSourceNodeId ? prompt.duelTargetNodeId : prompt.duelSourceNodeId;
        emitEffect(
          state,
          'duel',
          prompt.sourceSeat,
          prompt.targetSeat,
          `⚔ 决斗胜出！${SEAT_SHORT[prompt.sourceSeat]}军斩杀 ${SEAT_SHORT[prompt.targetSeat]}军`,
          winnerNodeId,
          loserNodeId
        );
        if (loserNodeId && state.board[loserNodeId]) {
          destroySpecificPiece(state, loserNodeId, prompt.sourceSeat, '决斗斩杀');
        } else {
          inflictPieceLoss(state, prompt.targetSeat, prompt.sourceSeat, 1, undefined, false, '决斗斩杀', true);
        }
        state.pendingPrompt = null;
        return state;
      }

      // 借刀杀人：A 出杀 -> B 可闪或原地对碰；A 不出杀 -> A 交出武器给发起者！
      if (prompt.onResolve === 'jiedao_clash') {
        state.pendingPrompt = null;
        const casterSeat = prompt.jiedaoCasterSeat ?? prompt.sourceSeat;
        if (!countered) {
          const w = target.equipment.weapon;
          if (w) {
            target.equipment.weapon = null;
            state.players[casterSeat].mainHand.push(w);
            syncUnoCalledFlag(state.players[casterSeat]);
            addLog(state, 'sgs', `🗡 ${SEAT_SHORT[action.seat]}军未出【杀】，失去武器【${w.name}】（交予 ${SEAT_SHORT[casterSeat]}军）！`);
          }
          return state;
        }
        const atkNode = prompt.jiedaoAttackerNodeId;
        const defNode = prompt.jiedaoDefenderNodeId;
        const defSeat = prompt.jiedaoDefenderSeat ?? (defNode ? state.board[defNode]?.owner : undefined);
        if (!atkNode || !defNode || !state.board[atkNode] || !state.board[defNode] || defSeat === undefined) {
          addLog(state, 'sgs', `🗡 【借刀杀人】${SEAT_SHORT[action.seat]}军出【杀】，但目标棋子已离场`);
          return state;
        }
        const defPlayer = state.players[defSeat];
        const isZyDef = state.enableGenerals && defPlayer.generalId === 'zhaoyun';
        const defHasShan =
          defPlayer.extraBasicBonus >= 1 ||
          defPlayer.mainHand.some(
            (c) => c.name === '闪' || (isZyDef && (c.name === '杀' || c.name === '火杀' || c.name === '雷杀'))
          );
        emitEffect(
          state,
          'sha',
          action.seat,
          defSeat,
          `🗡 借刀出杀：${SEAT_SHORT[action.seat]}军 ➔ ${SEAT_SHORT[defSeat]}军`,
          atkNode,
          defNode
        );
        const atkIgnoreArmor = target.equipment.weapon?.name === '青釭剑';
        if (!atkIgnoreArmor && defPlayer.equipment.armor?.name === '八卦阵') {
          const bgRes = judgeBaguaArray(state, defSeat);
          if (bgRes.judgeCard) {
            const simayiSeat = findGuicaiSimayi(state);
            if (simayiSeat !== null) {
              emitJudgeEvent(state, defSeat, '八卦阵', bgRes.judgeCard, false, `等待 ${SEAT_SHORT[simayiSeat]}军·司马懿【鬼才】改判…`);
              state.pendingPrompt = {
                kind: 'SIMAYI_GUICAI',
                simayiSeat,
                judgeTargetSeat: defSeat,
                trickName: '八卦阵',
                judgeCard: bgRes.judgeCard,
                baguaContext: {
                  mode: 'jiedao_clash',
                  attackerSeat: action.seat,
                  jiedaoCasterSeat: casterSeat,
                  jiedaoAttackerNodeId: atkNode,
                  jiedaoDefenderNodeId: defNode,
                },
              };
              return state;
            }
            emitJudgeEvent(state, defSeat, '八卦阵', bgRes.judgeCard, bgRes.hit, bgRes.hit ? '红色！躲开借刀对碰！' : '黑色，判定未生效');
            addLog(state, 'sgs', `☯ ${SEAT_SHORT[defSeat]}军【八卦阵】翻开判定牌 ${formatCardShort(bgRes.judgeCard)} → ${bgRes.hit ? '红色！视为打出【闪】！' : '黑色，判定未生效'}`);
            if (bgRes.hit) {
              emitEffect(state, 'shan', defSeat, action.seat, `☯ ${SEAT_SHORT[defSeat]}军八卦闪避借刀`, defNode, atkNode);
              addLog(state, 'chess', `☯ ${SEAT_SHORT[defSeat]}军【八卦阵】判定成功，躲开【借刀杀人】对碰！`);
              return state;
            }
          }
        }
        if (!defHasShan && defPlayer.isBot) {
          executeInPlaceChessClash(state, atkNode, defNode, action.seat);
          return state;
        }
        state.pendingPrompt = {
          kind: 'SGS_RESPONSE',
          targetSeat: defSeat,
          sourceSeat: action.seat,
          reason: 'shan',
          cardName: '借刀杀人',
          damage: 1,
          onResolve: 'jiedao_clash_shan',
          jiedaoCasterSeat: casterSeat,
          jiedaoAttackerNodeId: atkNode,
          jiedaoDefenderNodeId: defNode,
          jiedaoDefenderSeat: defSeat,
        };
        return state;
      }

      if (prompt.onResolve === 'jiedao_clash_shan') {
        state.pendingPrompt = null;
        if (countered) {
          emitEffect(
            state,
            'shan',
            action.seat,
            prompt.sourceSeat,
            `💨 ${SEAT_SHORT[action.seat]}军出【闪】躲开借刀对碰`,
            prompt.jiedaoDefenderNodeId,
            prompt.jiedaoAttackerNodeId
          );
          addLog(state, 'chess', `💨 ${SEAT_SHORT[action.seat]}军出【闪】躲开【借刀杀人】对碰！`);
        } else if (prompt.jiedaoAttackerNodeId && prompt.jiedaoDefenderNodeId) {
          executeInPlaceChessClash(state, prompt.jiedaoAttackerNodeId, prompt.jiedaoDefenderNodeId, prompt.sourceSeat);
        }
        return state;
      }

      // 准备南蛮/万箭后续响应队列
      let nextResumePrompt: SgsResponsePrompt | undefined;
      if (prompt.remainingTargets && prompt.remainingTargets.length > 0 && state.phase !== 'ended') {
        const nextAlive = prompt.remainingTargets.filter((s) => !state.players[s].eliminated);
        if (nextAlive.length > 0) {
          const [nextT, ...rest] = nextAlive;
          nextResumePrompt = {
            ...prompt,
            targetSeat: nextT,
            remainingTargets: rest,
          };
        }
      }

      if (!countered) {
        // B: 南蛮入侵 / 万箭齐发 — 由发起者点选消灭对方 1 枚前线营外棋子（行营与后两排免疫）！
        if (prompt.cardName === '南蛮入侵' || prompt.cardName === '万箭齐发') {
          const outsideNodes = getTrickEligibleTargets(state.board, prompt.targetSeat);
          if (outsideNodes.length === 0) {
            addLog(state, 'chess', `🏰 ${SEAT_SHORT[prompt.targetSeat]}军前线营外无目标（行营与后两排受保护），免疫本次【${prompt.cardName}】！`);
            state.pendingPrompt = nextResumePrompt ?? null;
            return state;
          }
          addLog(state, 'sgs', `🎯 ${SEAT_SHORT[prompt.targetSeat]}军未响应【${prompt.cardName}】，由 ${SEAT_SHORT[prompt.sourceSeat]}军点选消灭其 1 枚前线营外棋子！`);
          state.pendingPrompt = {
            kind: 'PICK_OUTSIDE_PIECE',
            pickerSeat: prompt.sourceSeat,
            targetSeat: prompt.targetSeat,
            remainingCount: 1,
            reason: prompt.cardName,
            resumeSgsPrompt: nextResumePrompt,
          };
          return state;
        }

        inflictPieceLoss(state, prompt.targetSeat, prompt.sourceSeat, prompt.damage, prompt.element, true, prompt.cardName, true);
        if (prompt.cardName.startsWith('额外')) {
          triggerQilinBow(state, prompt.sourceSeat, prompt.targetSeat);
        }
        if (prompt.drawOnHit && state.phase !== 'ended') {
          drawMainCards(state, prompt.sourceSeat, 1);
          addLog(state, 'uno', `🟢 UNO 绿(♣)顺风【杀】命中！${SEAT_SHORT[prompt.sourceSeat]}军摸 1 张主牌！`);
        }
      } else if (
        prompt.onResolve === 'damage' &&
        prompt.cardName.startsWith('额外') &&
        state.players[prompt.sourceSeat].equipment.weapon?.name === '贯石斧' &&
        countGuanshiDiscardable(state.players[prompt.sourceSeat]) >= 2
      ) {
        state.pendingPrompt = {
          kind: 'GUANSHI_AXE',
          attackerSeat: prompt.sourceSeat,
          targetSeat: prompt.targetSeat,
          mode: 'remote_damage',
          element: prompt.element,
          drawOnHit: Boolean(prompt.drawOnHit),
          damage: prompt.damage,
          cardName: prompt.cardName,
        };
        addLog(state, 'sgs', `🪓 ${SEAT_SHORT[prompt.sourceSeat]}军【贯石斧】触发：可弃置 2 张牌强行命中！`);
        return state;
      }

      state.pendingPrompt = nextResumePrompt ?? null;
      return state;
    }

    // ----- 3f. 贯石斧 forced hit (discard 2 hand/non-weapon equip cards) -----
    case 'RESPOND_GUANSHI': {
      const prompt = state.pendingPrompt;
      if (!prompt || prompt.kind !== 'GUANSHI_AXE' || prompt.attackerSeat !== action.seat) return prevState;
      const atk = state.players[action.seat];
      const cardIds = Array.from(new Set(action.cardIds ?? []));
      const equipSlots = Array.from(new Set(action.equipSlots ?? []));
      const wantForce = cardIds.length + equipSlots.length === 2;
      state.pendingPrompt = null;

      if (wantForce) {
        const validCards = cardIds.every((id) => atk.mainHand.some((c) => c.id === id));
        const validEquips = equipSlots.every((sl) => Boolean(atk.equipment[sl]));
        if (validCards && validEquips) {
          for (const id of cardIds) {
            const c = removeCardFromHand(atk, id);
            if (c) state.mainDiscard.push(c);
          }
          for (const sl of equipSlots) {
            const eq = atk.equipment[sl]!;
            atk.equipment[sl] = null;
            state.mainDiscard.push(eq);
            if (eq.name === '白银狮子' && atk.fallenPieces.length > 0) {
              reviveFallenPiece(state, atk.seat);
            }
          }
          addLog(state, 'sgs', `🪓 ${SEAT_SHORT[action.seat]}军弃置 2 张牌发动【贯石斧】强制命中！`);
          if (prompt.mode === 'chess_combat' && prompt.combatFromId && prompt.combatToId) {
            executeChessCombat(
              state,
              prompt.combatFromId,
              prompt.combatToId,
              action.seat,
              Boolean(prompt.wineBoost),
              Boolean(prompt.gudingBoost),
              prompt.element,
              Boolean(prompt.drawOnHit)
            );
          } else {
            inflictPieceLoss(state, prompt.targetSeat, action.seat, prompt.damage ?? 1, prompt.element, true, `贯石斧·${prompt.cardName}`, true);
            triggerQilinBow(state, action.seat, prompt.targetSeat);
            if (prompt.drawOnHit && state.phase !== 'ended') {
              drawMainCards(state, action.seat, 1);
            }
          }
          checkZeroCardUnoBurst(state, action.seat);
          return state;
        }
      }

      // Declined forced hit -> retreat for chess combat
      if (prompt.mode === 'chess_combat' && prompt.combatFromId) {
        retreatAttacker(state, prompt.combatFromId, prompt.combatRetreatId ?? prompt.combatFromId);
        addLog(state, 'chess', `↩ ${SEAT_SHORT[action.seat]}军放弃【贯石斧】强命，棋子退回前一格`);
      } else {
        addLog(state, 'sgs', `${SEAT_SHORT[action.seat]}军放弃【贯石斧】强命`);
      }
      return state;
    }

    // ----- 3g. 雌雄双股剑 choice -----
    case 'RESPOND_CIXIONG': {
      const prompt = state.pendingPrompt;
      if (!prompt || prompt.kind !== 'CIXIONG_CHOICE' || prompt.targetSeat !== action.seat) return prevState;
      const tgt = state.players[action.seat];
      if (action.choice === 'discard' && tgt.mainHand.length > 0) {
        const picked = action.cardId
          ? removeCardFromHand(tgt, action.cardId) ?? tgt.mainHand.pop()!
          : tgt.mainHand.pop()!;
        state.mainDiscard.push(picked);
        addLog(state, 'sgs', `⚔ 【雌雄双股剑】：${SEAT_SHORT[action.seat]}军弃置 ${formatCardShort(picked)}`);
      } else {
        drawMainCards(state, prompt.attackerSeat, 1);
        addLog(state, 'sgs', `⚔ 【雌雄双股剑】：${SEAT_SHORT[action.seat]}军选择让 ${SEAT_SHORT[prompt.attackerSeat]}军摸 1 张主牌`);
      }
      state.pendingPrompt = prompt.resumePrompt ?? null;
      return state;
    }

    // ----- 3h. 麒麟弓 choose which horse to discard -----
    case 'PICK_QILIN_HORSE': {
      const prompt = state.pendingPrompt;
      if (!prompt || prompt.kind !== 'QILIN_HORSE_PICK' || prompt.attackerSeat !== action.seat) return prevState;
      const def = state.players[prompt.targetSeat];
      const h = def.equipment[action.slot];
      if (h) {
        def.equipment[action.slot] = null;
        state.mainDiscard.push(h);
        addLog(state, 'sgs', `🏹 ${SEAT_SHORT[action.seat]}军【麒麟弓】射落 ${SEAT_SHORT[prompt.targetSeat]}军坐骑【${h.name}】！`);
      }
      state.pendingPrompt = null;
      return state;
    }

    // ----- 3a. Pick Outside-Camp Piece (南蛮/万箭/火攻·藤甲引燃/铁索传导/闪电/方天画戟/斗地主三张) -----
    case 'PICK_OUTSIDE_PIECE': {
      const prompt = state.pendingPrompt;
      if (!prompt || prompt.kind !== 'PICK_OUTSIDE_PIECE' || prompt.pickerSeat !== action.seat) return prevState;
      const valid = getPickEligibleNodes(state, prompt.pickerSeat, prompt.targetSeat);
      if (!valid.includes(action.targetNodeId)) return prevState;

      const pickedPiece = state.board[action.targetNodeId];
      if (!pickedPiece) return prevState;
      const victimSeat = pickedPiece.owner;

      emitEffect(
        state,
        prompt.element === 'fire' ? 'fire_sha' : prompt.element === 'thunder' ? 'thunder_sha' : 'trick',
        action.seat,
        victimSeat,
        `${SEAT_SHORT[action.seat]}军 ${prompt.reason} ➔ ${SEAT_SHORT[victimSeat]}军`,
        undefined,
        action.targetNodeId
      );
      destroySpecificPiece(
        state,
        action.targetNodeId,
        action.seat,
        prompt.reason,
        prompt.element,
        Boolean(prompt.allowChain),
        true
      );

      const left = prompt.remainingCount - 1;
      if (left > 0 && state.phase !== 'ended' && getPickEligibleNodes(state, prompt.pickerSeat, prompt.targetSeat).length > 0) {
        state.pendingPrompt = { ...prompt, remainingCount: left };
        return state;
      }

      if (prompt.nextPicks && prompt.nextPicks.length > 0 && state.phase !== 'ended') {
        startOrQueueOutsidePicks(state, prompt.nextPicks, prompt.resumeSgsPrompt, prompt.afterPicksContinueTurnStart);
        return state;
      }

      if (prompt.resumeSgsPrompt && state.phase !== 'ended') {
        const res = prompt.resumeSgsPrompt;
        if (!state.players[res.targetSeat].eliminated) {
          state.pendingPrompt = res;
        } else {
          const aliveRest = (res.remainingTargets ?? []).filter((s) => !state.players[s].eliminated);
          state.pendingPrompt = aliveRest.length > 0
            ? { ...res, targetSeat: aliveRest[0], remainingTargets: aliveRest.slice(1) }
            : null;
        }
      } else if (prompt.afterPicksContinueTurnStart && state.phase !== 'ended') {
        state.pendingPrompt = null;
        processDelayTricksQueue(state, prompt.afterPicksContinueTurnStart.seat, prompt.afterPicksContinueTurnStart.remainingDelays);
      } else {
        state.pendingPrompt = null;
      }
      return state;
    }

    // ----- 3b. Respond to 火攻 Discard Matching Suit -----
    case 'RESPOND_HUOGONG': {
      const prompt = state.pendingPrompt;
      if (!prompt || prompt.kind !== 'HUOGONG_DISCARD' || prompt.casterSeat !== action.seat) return prevState;
      const caster = state.players[action.seat];
      const target = state.players[prompt.targetSeat];
      state.pendingPrompt = null;

      if (!action.discardCardId) {
        addLog(state, 'sgs', `🔥 ${SEAT_SHORT[action.seat]}军放弃弃置同花色牌，【火攻】未点燃`);
        return state;
      }
      const idx = caster.mainHand.findIndex((c) => c.id === action.discardCardId);
      if (idx === -1) return prevState;
      const disc = caster.mainHand[idx];
      const matches =
        prompt.shownCard.suit === 'uno'
          ? disc.unoColor === prompt.shownCard.unoColor && prompt.shownCard.unoColor !== 'wild'
          : disc.suit === prompt.shownCard.suit;
      if (!matches) return prevState;

      caster.mainHand.splice(idx, 1);
      state.mainDiscard.push(disc);
      const hadTengjia = target.equipment.armor?.name === '藤甲';
      emitEffect(
        state,
        'fire_sha',
        action.seat,
        prompt.targetSeat,
        `🔥 ${SEAT_SHORT[action.seat]}军火攻 ➔ ${SEAT_SHORT[prompt.targetSeat]}军`,
        undefined,
        prompt.targetNodeId
      );
      addLog(state, 'sgs', `🔥 ${SEAT_SHORT[action.seat]}军弃置 ${formatCardShort(disc)} 点燃【火攻】！`);
      destroySpecificPiece(state, prompt.targetNodeId, action.seat, '火攻烈焰', 'fire', false, true);

      // C: 目标穿藤甲 -> 额外点选 1 枚前线营外棋子；铁索连环 -> 逐一由进攻方点选传导目标！
      const hgPicks: OutsidePickItem[] = [];
      if (
        hadTengjia &&
        state.phase !== 'ended' &&
        !target.eliminated &&
        getTrickEligibleTargets(state.board, prompt.targetSeat).length > 0
      ) {
        addLog(state, 'sgs', `🔥 ${SEAT_SHORT[prompt.targetSeat]}军【藤甲】引燃！${SEAT_SHORT[action.seat]}军可额外点选 1 枚前线营外棋子消灭！`);
        hgPicks.push({
          pickerSeat: action.seat,
          targetSeat: prompt.targetSeat,
          count: 1,
          reason: '火攻·藤甲引燃',
          element: 'fire',
        });
      }
      hgPicks.push(...collectChainPicks(state, prompt.targetSeat, action.seat, 'fire', '铁索连环传导'));
      if (hgPicks.length > 0) {
        startOrQueueOutsidePicks(state, hgPicks);
      }
      checkZeroCardUnoBurst(state, action.seat);
      return state;
    }

    // ----- 3c. 五谷丰登 Face-Up Card Pick -----
    case 'PICK_WUGU_CARD': {
      const prompt = state.pendingPrompt;
      if (!prompt || prompt.kind !== 'WUGU_PICK' || prompt.queue[0] !== action.seat) return prevState;
      const idx = prompt.cards.findIndex((c) => c.id === action.cardId);
      if (idx === -1) return prevState;
      const [picked] = prompt.cards.splice(idx, 1);
      state.players[action.seat].mainHand.push(picked);
      syncUnoCalledFlag(state.players[action.seat]);
      addLog(state, 'sgs', `🌾 ${SEAT_SHORT[action.seat]}军从【五谷丰登】挑选了 ${formatCardShort(picked)}`);
      const nextQueue = prompt.queue.slice(1).filter((s) => !state.players[s].eliminated);
      if (nextQueue.length === 0 || prompt.cards.length === 0) {
        if (prompt.cards.length > 0) state.mainDiscard.push(...prompt.cards);
        state.pendingPrompt = null;
      } else {
        state.pendingPrompt = { ...prompt, queue: nextQueue };
      }
      return state;
    }

    // ----- 3d. 过河拆桥 / 顺手牵羊 Zone Pick -----
    case 'PICK_TRICK_ZONE': {
      const prompt = state.pendingPrompt;
      if (!prompt || prompt.kind !== 'TRICK_ZONE_PICK' || prompt.casterSeat !== action.seat) return prevState;
      state.pendingPrompt = null;
      applyTrickZonePick(
        state,
        prompt.casterSeat,
        prompt.targetSeat,
        prompt.trickName,
        action.zone,
        action.delayCardId,
        Boolean(prompt.reversed)
      );
      return state;
    }

    // ----- 3e. Respond to Trick / UNO Skip with 【无懈可击】 or 【UNO反转】 -----
    case 'RESPOND_TRICK_REVERSE': {
      const prompt = state.pendingPrompt;
      if (!prompt || prompt.kind !== 'SGS_TRICK_REVERSE' || prompt.targetSeat !== action.seat) return prevState;
      const responder = state.players[action.seat];
      const { sourceSeat, targetSeat, trickCard, canUnoReverse, canWuxie, isGroupTrick, isUnoSkip, originalTargetSeat, sourceNodeId, targetNodeId } = prompt;
      state.pendingPrompt = null;

      // Priority 1: 【无懈可击】 cancels trick or UNO Skip!
      if (action.wuxieCardId && canWuxie) {
        const idx = responder.mainHand.findIndex((c) => c.id === action.wuxieCardId && c.name === '无懈可击');
        if (idx !== -1) {
          const wx = responder.mainHand.splice(idx, 1)[0];
          state.mainDiscard.push(wx);
          if (trickCard.category === 'delay') state.mainDiscard.push(trickCard);
          addLog(state, 'sgs', `🛡 ${SEAT_SHORT[action.seat]}军打出【无懈可击】抵消了【${trickCard.name}】！`);
          checkZeroCardUnoBurst(state, action.seat);
          return state;
        }
      }

      // Priority 2: 【UNO反转】 reverses single-target tricks ONLY (never group tricks or UNO Skip!)
      if (action.reverseCardId && canUnoReverse && !isGroupTrick && !isUnoSkip) {
        const idx = responder.mainHand.findIndex(
          (c) => c.id === action.reverseCardId && c.category === 'uno' && c.unoAction === 'reverse'
        );
        if (idx !== -1) {
          const revCard = responder.mainHand.splice(idx, 1)[0];
          state.mainDiscard.push(revCard);
          state.unoTopCard = revCard;
          state.unoLastPlayedBy = action.seat;
          if (revCard.unoColor !== 'wild') state.unoActiveColor = revCard.unoColor;
          addLog(
            state,
            'uno',
            `⇄ ${SEAT_SHORT[action.seat]}军打出 ${formatCardShort(revCard)} 反制单体锦囊【${trickCard.name}】！${getReversedTrickHint(trickCard.name)}`
          );
          emitEffect(state, 'uno_reverse', action.seat, sourceSeat, `${SEAT_SHORT[action.seat]}军 ⇄反转${trickCard.name} ➔ ${SEAT_SHORT[sourceSeat]}军`);
          executeSingleTargetTrick(state, sourceSeat, originalTargetSeat ?? targetSeat, trickCard, true, { sourceNodeId, targetNodeId });
          checkZeroCardUnoBurst(state, action.seat);
          return state;
        }
      }

      // Otherwise execute original effect
      if (isUnoSkip) {
        state.skipSeats.push(targetSeat);
        addLog(state, 'uno', `⊘ 【UNO 跳过】生效：${SEAT_SHORT[targetSeat]}军下回合将被跳过！`);
      } else if (isGroupTrick || trickCard.name === '无中生有') {
        executeGroupOrSelfTrick(state, sourceSeat, trickCard);
      } else {
        executeSingleTargetTrick(state, sourceSeat, originalTargetSeat ?? targetSeat, trickCard, false, { sourceNodeId, targetNodeId });
      }
      return state;
    }

    // ----- 4. Play Dou Dizhu Combo (UNLIMITED per turn!) -----
    case 'PLAY_DDZ_COMBO': {
      const p = state.players[action.seat];
      const prompt = state.pendingPrompt;
      const isChainReply = prompt?.kind === 'DDZ_CHAIN' && prompt.chain.pendingSeat === action.seat;

      if (!isChainReply) {
        if (prompt || state.turnPhase !== 'action') return prevState;
        if (action.seat !== state.currentSeat) return prevState;
        if (p.leBuSiShuActive) return prevState;
      }

      const selected = action.cardIds
        .map((id) => p.mainHand.find((c) => c.id === id))
        .filter((c): c is SgsCard => Boolean(c));
      if (selected.length !== action.cardIds.length) return prevState;

      const combo = analyzeCombo(selected);
      if (!combo) return prevState;

      if (isChainReply && !canBeatCombo(prompt.chain.activeCombo, combo)) {
        return prevState;
      }

      for (const c of selected) {
        removeCardFromHand(p, c.id);
        state.mainDiscard.push(c);
      }
      state.turnFlags.playedCardsCount += selected.length;
      addLog(state, 'ddz', `🃏 ${SEAT_SHORT[action.seat]}军按斗地主打出【${combo.label}】！`);
      state.lastPlayedInfo = `${SEAT_SHORT[action.seat]}军打出斗地主【${combo.label}】`;

      if (isAirplaneCombo(combo)) {
        p.engineerBuffRounds = 2;
        addLog(state, 'ddz', `✈️ ${SEAT_SHORT[action.seat]}军打出飞机！全体步兵获得【空降工兵】效果 2 回合（铁路任意拐弯 + 可排雷）！`);
      }

      if (combo.type === 'bomb' || combo.type === 'rocket') {
        state.multiplier *= 2;
        const shots =
          combo.type === 'rocket'
            ? (combo.length >= 3 ? 2 : 1)
            : (combo.length >= 6 ? 2 : 1);
        // Item 2: 王炸 clears own delay tricks!
        if (combo.type === 'rocket' && p.delayTricks.length > 0) {
          state.mainDiscard.push(...p.delayTricks);
          p.delayTricks = [];
          addLog(state, 'ddz', `🚀 【王炸核威慑】清空 ${SEAT_SHORT[action.seat]}军判定区所有延时锦囊！`);
        }
        addLog(state, 'ddz', `💣 ${combo.label} 威力爆发！倍率翻倍至 ×${state.multiplier}，获得 ${shots} 发空袭！`);
        const nextChain: DdzChainState | undefined = isChainReply
          ? {
              ...prompt.chain,
              activeCombo: combo,
              lastPlayerSeat: action.seat,
              passedSeats: [],
              pendingSeat: action.seat,
            }
          : undefined;
        checkZeroCardUnoBurst(state, action.seat);
        if (getMissileEligibleTargets(state.board, action.seat).length > 0) {
          state.pendingPrompt = {
            kind: 'MISSILE_TARGET',
            queue: Array.from({ length: shots }, () => action.seat),
            sourceReason: combo.label,
            resumeChain: nextChain,
          };
          return state;
        }
      }

      const chain: DdzChainState = isChainReply
        ? {
            ...prompt.chain,
            activeCombo: combo,
            lastPlayerSeat: action.seat,
            passedSeats: [],
            pendingSeat: action.seat,
          }
        : {
            ownerSeat: action.seat,
            activeCombo: combo,
            lastPlayerSeat: action.seat,
            passedSeats: [],
            pendingSeat: action.seat,
          };

      checkZeroCardUnoBurst(state, action.seat);
      advanceDdzChain(state, chain);
      return state;
    }

    // ----- 5. Pass in DDZ_CHAIN (NO Mahjong penalty! Strict 摸一打一!) -----
    case 'PASS_DDZ': {
      const prompt = state.pendingPrompt;
      if (!prompt || prompt.kind !== 'DDZ_CHAIN' || prompt.chain.pendingSeat !== action.seat) return prevState;
      const chain = {
        ...prompt.chain,
        passedSeats: [...prompt.chain.passedSeats, action.seat],
      };

      addLog(state, 'ddz', `${SEAT_SHORT[action.seat]}军斗地主不要/过`);
      advanceDdzChain(state, chain);
      return state;
    }

    // ----- 5b. Convert 1 Dou Dizhu stack into 额外麻将摸切 (strict 摸一打一!) -----
    case 'CONVERT_BONUS_TO_MOQIE': {
      if (state.pendingPrompt || state.turnPhase !== 'action' || action.seat !== state.currentSeat) return prevState;
      const p = state.players[action.seat];
      if (p.leBuSiShuActive || p.extraBasicBonus <= 0) return prevState;
      p.extraBasicBonus -= 1;
      const drawn = drawMahjongTile(state, action.seat);
      if (drawn) {
        addLog(state, 'mahjong', `🀄 ${SEAT_SHORT[action.seat]}军消耗 1 层【斗地主叠层】转为【额外麻将摸切】：摸入 1 张新牌（摸一打一，可自摸胡发导弹！）`);
        state.pendingPrompt = {
          kind: 'MAHJONG_MOQIE_DISCARD',
          seat: action.seat,
          drawnTileId: drawn.id,
        };
      }
      return state;
    }

    // ----- 5c. Spend 1 Dou Dizhu Stack freely (杀 / 酒 / 桃 / 额外移动 / 麻将摸切) -----
    case 'USE_DDZ_STACK': {
      if (state.pendingPrompt || state.turnPhase !== 'action' || action.seat !== state.currentSeat) return prevState;
      const p = state.players[action.seat];
      if (p.leBuSiShuActive || p.extraBasicBonus <= 0) return prevState;

      if (action.effect === 'move') {
        p.extraBasicBonus -= 1;
        state.turnFlags.extraMovesRemaining += 1;
        addLog(state, 'ddz', `♟ ${SEAT_SHORT[p.seat]}军消耗 1 层【斗地主叠层】获得 +1 次军棋额外移动（剩余叠层 ×${p.extraBasicBonus}）！`);
        return state;
      }

      if (action.effect === 'wine') {
        p.extraBasicBonus -= 1;
        p.wineActive = true;
        state.turnFlags.usedWineThisTurn = true;
        addLog(state, 'ddz', `🍶 ${SEAT_SHORT[p.seat]}军消耗 1 层【斗地主叠层】视为使用【酒】（下次【杀】师长以下等级临时 +1，剩余 ×${p.extraBasicBonus}）！`);
        emitEffect(state, 'wine', p.seat, p.seat, `🍶 ${SEAT_SHORT[p.seat]}军 叠层饮酒 (师长以下+1级)`);
        return state;
      }

      if (action.effect === 'peach') {
        const ally = state.players.find((x) => !x.eliminated && !isEnemy(p.seat, x.seat) && x.seat !== p.seat);
        const tgtSeat =
          getRevivablePieceKinds(state, p.seat).length > 0
            ? p.seat
            : ally && getRevivablePieceKinds(state, ally.seat).length > 0
              ? ally.seat
              : null;
        if (tgtSeat === null) return prevState;
        p.extraBasicBonus -= 1;
        addLog(state, 'ddz', `🍑 ${SEAT_SHORT[p.seat]}军消耗 1 层【斗地主叠层】视为使用【桃】复活阵亡棋子（剩余 ×${p.extraBasicBonus}）！`);
        emitEffect(state, 'peach', p.seat, tgtSeat, `🍑 ${SEAT_SHORT[p.seat]}军 叠层桃·复生 ➔ ${SEAT_SHORT[tgtSeat]}军`);
        requestOrReviveFallenPiece(state, p.seat, tgtSeat, '斗地主叠层·桃');
        return state;
      }

      if (action.effect === 'moqie') {
        p.extraBasicBonus -= 1;
        const drawn = drawMahjongTile(state, action.seat);
        if (drawn) {
          addLog(state, 'mahjong', `🀄 ${SEAT_SHORT[action.seat]}军消耗 1 层【斗地主叠层】进行【额外麻将摸切】：摸入 1 张新牌（摸一打一，可自摸胡！）`);
          state.pendingPrompt = {
            kind: 'MAHJONG_MOQIE_DISCARD',
            seat: action.seat,
            drawnTileId: drawn.id,
          };
        }
        return state;
      }

      return prevState;
    }

    // ----- 5d. Spend 1 UNO Stack (桃 / 酒) -----
    case 'USE_UNO_STACK': {
      if (state.pendingPrompt || state.turnPhase !== 'action' || action.seat !== state.currentSeat) return prevState;
      const p = state.players[action.seat];
      if (p.leBuSiShuActive || p.unoStack <= 0) return prevState;

      if (action.effect === 'wine') {
        p.unoStack -= 1;
        p.wineActive = true;
        state.turnFlags.usedWineThisTurn = true;
        addLog(state, 'uno', `🍶 ${SEAT_SHORT[p.seat]}军消耗 1 层【UNO叠层】视为使用【酒】（下次【杀】师长以下等级临时 +1，剩余 ×${p.unoStack}）！`);
        emitEffect(state, 'wine', p.seat, p.seat, `🍶 ${SEAT_SHORT[p.seat]}军 UNO叠层饮酒 (师长以下+1级)`);
        return state;
      }

      if (action.effect === 'peach') {
        const ally = state.players.find((x) => !x.eliminated && !isEnemy(p.seat, x.seat) && x.seat !== p.seat);
        const tgtSeat =
          getRevivablePieceKinds(state, p.seat).length > 0
            ? p.seat
            : ally && getRevivablePieceKinds(state, ally.seat).length > 0
              ? ally.seat
              : null;
        if (tgtSeat === null) return prevState;
        p.unoStack -= 1;
        addLog(state, 'uno', `🍑 ${SEAT_SHORT[p.seat]}军消耗 1 层【UNO叠层】视为使用【桃】复活阵亡棋子（剩余 ×${p.unoStack}）！`);
        emitEffect(state, 'peach', p.seat, tgtSeat, `🍑 ${SEAT_SHORT[p.seat]}军 UNO叠层·桃复生 ➔ ${SEAT_SHORT[tgtSeat]}军`);
        requestOrReviveFallenPiece(state, p.seat, tgtSeat, 'UNO叠层·桃');
        return state;
      }

      return prevState;
    }

    // ----- 5e. Choose which fallen chess piece to revive -----
    case 'PICK_REVIVE_PIECE': {
      const prompt = state.pendingPrompt;
      if (!prompt || prompt.kind !== 'REVIVE_PIECE_PICK' || prompt.pickerSeat !== action.seat) return prevState;
      if (!prompt.options.includes(action.pieceKind)) return prevState;
      if (getReviveEligibleNodeIds(state.board, prompt.targetSeat, action.pieceKind).length === 0) {
        state.pendingPrompt = null;
        addLog(state, 'chess', `⚠ ${SEAT_SHORT[prompt.targetSeat]}军本方棋盘位置已全部占满，无法复活棋子！`);
        return state;
      }
      if (!state.players[prompt.pickerSeat].isBot) {
        state.pendingPrompt = {
          kind: 'REVIVE_NODE_PICK',
          pickerSeat: prompt.pickerSeat,
          targetSeat: prompt.targetSeat,
          pieceKind: action.pieceKind,
          reason: prompt.reason,
        };
        addLog(
          state,
          'chess',
          `✨ ${SEAT_SHORT[prompt.pickerSeat]}军请在 ${SEAT_SHORT[prompt.targetSeat]}军本方棋盘（含行营）点击一个空位复活【${PIECE_META[action.pieceKind].label}】！`
        );
        return state;
      }
      state.pendingPrompt = null;
      reviveFallenPiece(state, prompt.targetSeat, action.pieceKind);
      return state;
    }

    case 'PLACE_REVIVE_PIECE': {
      const prompt = state.pendingPrompt;
      if (!prompt || prompt.kind !== 'REVIVE_NODE_PICK' || prompt.pickerSeat !== action.seat) return prevState;
      const eligible = getReviveEligibleNodeIds(state.board, prompt.targetSeat, prompt.pieceKind);
      if (eligible.length === 0) {
        state.pendingPrompt = null;
        addLog(state, 'chess', `⚠ ${SEAT_SHORT[prompt.targetSeat]}军本方棋盘位置已全部占满，无法复活棋子！`);
        return state;
      }
      if (!eligible.includes(action.targetNodeId)) return prevState;
      state.pendingPrompt = null;
      reviveFallenPiece(state, prompt.targetSeat, prompt.pieceKind, action.targetNodeId);
      return state;
    }

    // ----- 6. Play UNO Card (UNLIMITED per turn; +2/+4 self-draw!) -----
    case 'PLAY_UNO_CARD': {
      if (state.pendingPrompt || state.turnPhase !== 'action') return prevState;
      if (action.seat !== state.currentSeat) return prevState;
      const p = state.players[action.seat];
      if (p.leBuSiShuActive) return prevState;

      const card = p.mainHand.find((c) => c.id === action.cardId);
      if (!card) return prevState;
      if (!canPlayAsUno(card, state.unoTopCard, state.unoActiveColor)) return prevState;

      removeCardFromHand(p, card.id);
      state.mainDiscard.push(card);
      state.unoTopCard = card;
      state.unoLastPlayedBy = action.seat;
      state.turnFlags.playedCardsCount += 1;

      const newColor: UnoActiveColor =
        card.unoColor === 'wild'
          ? (action.chosenColor ?? chooseBestUnoColor(p.mainHand))
          : card.unoColor;
      state.unoActiveColor = newColor;

      addLog(state, 'uno', `🎴 ${SEAT_SHORT[action.seat]}军按 UNO 打出 ${formatCardShort(card)}（当前色：${UNO_COLOR_LABEL[newColor]}）`);
      state.lastPlayedInfo = `UNO：${SEAT_SHORT[action.seat]}军 ${card.name} → ${UNO_COLOR_LABEL[newColor]}`;

      if (card.unoAction === 'reverse') {
        // 2-player official UNO rule: Reverse acts as Skip!
        const skipped = nextSeat(action.seat, state.turnDirection);
        if (state.players[skipped].mainHand.some((c) => c.name === '无懈可击')) {
          addLog(state, 'uno', `⇄ 【UNO 反转（双人等效跳过）】指向 ${SEAT_SHORT[skipped]}军 → 可打出【无懈可击】抵消！`);
          state.pendingPrompt = {
            kind: 'SGS_TRICK_REVERSE',
            targetSeat: skipped,
            sourceSeat: action.seat,
            trickCard: card,
            canUnoReverse: false,
            canWuxie: true,
            isUnoSkip: true,
          };
          checkZeroCardUnoBurst(state, action.seat);
          return state;
        }
        state.skipSeats.push(skipped);
        addLog(state, 'uno', `⇄ 【UNO 反转（双人等效跳过）】${SEAT_SHORT[skipped]}军下回合将被跳过！`);
      } else if (card.unoAction === 'skip') {
        const skipped = nextSeat(action.seat, state.turnDirection);
        if (state.players[skipped].mainHand.some((c) => c.name === '无懈可击')) {
          addLog(state, 'uno', `⊘ 【UNO 跳过】指向 ${SEAT_SHORT[skipped]}军 → 可打出【无懈可击】抵消！`);
          state.pendingPrompt = {
            kind: 'SGS_TRICK_REVERSE',
            targetSeat: skipped,
            sourceSeat: action.seat,
            trickCard: card,
            canUnoReverse: false,
            canWuxie: true,
            isUnoSkip: true,
          };
          checkZeroCardUnoBurst(state, action.seat);
          return state;
        }
        state.skipSeats.push(skipped);
        addLog(state, 'uno', `⊘ 【UNO 跳过】${SEAT_SHORT[skipped]}军下回合将被跳过！`);
      } else if (card.unoAction === 'draw2') {
        drawMainCards(state, action.seat, 2);
        addLog(state, 'uno', `➕ 【UNO+2】${SEAT_SHORT[action.seat]}军为自己摸 2 张主牌！`);
      } else if (card.unoAction === 'wild4') {
        drawMainCards(state, action.seat, 4);
        addLog(state, 'uno', `➕ 【UNO+4王牌】${SEAT_SHORT[action.seat]}军变色为 ${UNO_COLOR_LABEL[newColor]} 并为自己摸 4 张主牌！`);
      }

      checkZeroCardUnoBurst(state, action.seat);
      return state;
    }

    // ----- 7. Call / Catch UNO -----
    case 'CALL_UNO': {
      const p = state.players[action.seat];
      if (p.mainHand.length === 1 && !p.unoCalled) {
        p.unoCalled = true;
        p.unoStack += 1;
        addLog(
          state,
          'uno',
          `📢 ${SEAT_SHORT[action.seat]}军大喊："UNO！" 获得 +1【UNO叠层】（当前 ×${p.unoStack}，可当 🍑桃 或 🍶酒 使用）！`
        );
      }
      return state;
    }

    case 'CATCH_UNO': {
      const target = state.players[action.targetSeat];
      if (target.mainHand.length === 1 && !target.unoCalled && action.catcherSeat !== action.targetSeat) {
        drawMainCards(state, action.targetSeat, 2);
        addLog(state, 'uno', `🚨 ${SEAT_SHORT[action.catcherSeat]}军抓包 ${SEAT_SHORT[action.targetSeat]}军忘喊 UNO！罚摸 2 张主牌！`);
      }
      return state;
    }

    // ----- 8. Mahjong Discard (Strict 摸一打一 in End Phase, plus Peng balance discard) -----
    case 'DISCARD_MAHJONG': {
      const p = state.players[action.seat];
      const prompt = state.pendingPrompt;

      if (prompt?.kind === 'MAHJONG_PENG_DISCARD') {
        if (prompt.seat !== action.seat) return prevState;
        const tile = removeTileFromHand(p, action.tileId);
        if (!tile) return prevState;
        state.pendingPrompt = null;
        addLog(state, 'mahjong', `🀄 ${SEAT_SHORT[action.seat]}军碰牌后打出 ${formatTile(tile)}（保持手牌数）`);
        handleMahjongDiscarded(state, action.seat, tile, prompt.resumeChain);
        maybeCompleteEndMahjongPhase(state);
        return state;
      }

      if (prompt?.kind === 'MAHJONG_GANG_DISCARD') {
        if (prompt.seat !== action.seat) return prevState;
        const tile = removeTileFromHand(p, action.tileId);
        if (!tile) return prevState;
        state.pendingPrompt = null;
        addLog(state, 'mahjong', `🀄 ${SEAT_SHORT[action.seat]}军明杠补牌后打出 ${formatTile(tile)}（保持手牌数）`);
        handleMahjongDiscarded(state, action.seat, tile, prompt.resumeChain);
        maybeCompleteEndMahjongPhase(state);
        return state;
      }

      if (prompt?.kind === 'MAHJONG_MOQIE_DISCARD') {
        if (prompt.seat !== action.seat) return prevState;
        const tile = removeTileFromHand(p, action.tileId);
        if (!tile) return prevState;
        state.pendingPrompt = null;
        addLog(state, 'mahjong', `🀄 ${SEAT_SHORT[action.seat]}军完成额外麻将摸切，打出 ${formatTile(tile)}（摸一打一）`);
        handleMahjongDiscarded(state, action.seat, tile);
        maybeCompleteEndMahjongPhase(state);
        return state;
      }

      if (prompt) return prevState;
      if (action.seat !== state.currentSeat) return prevState;
      if (state.turnPhase !== 'end_mahjong') return prevState;
      if (state.turnFlags.discardedMahjong) return prevState;

      const tile = removeTileFromHand(p, action.tileId);
      if (!tile) return prevState;
      state.turnFlags.discardedMahjong = true;
      state.turnFlags.gangKaiPending = false;
      addLog(state, 'mahjong', `🀄 ${SEAT_SHORT[action.seat]}军于回合结束阶段打出 ${formatTile(tile)}`);
      handleMahjongDiscarded(state, action.seat, tile);
      maybeCompleteEndMahjongPhase(state);
      return state;
    }

    // ----- 9. Claim Mahjong Discard -----
    case 'CLAIM_MAHJONG': {
      const prompt = state.pendingPrompt;
      if (!prompt || prompt.kind !== 'MAHJONG_CLAIM') return prevState;
      if (!prompt.options.some((o) => o.seat === action.seat)) return prevState;
      if (prompt.decidedSeats.includes(action.seat)) return prevState;

      prompt.decidedSeats.push(action.seat);
      prompt.decisions[action.seat] = action.decision;

      if (prompt.decidedSeats.length >= prompt.options.length) {
        finalizeMahjongClaims(state, prompt);
      }
      return state;
    }

    // ----- 10. Self Mahjong Action (also supports 自摸胡 during extra moqie & 杠上开花!) -----
    case 'SELF_MAHJONG_ACTION': {
      const isMoqieHu =
        action.action === 'zimo_hu' &&
        state.pendingPrompt?.kind === 'MAHJONG_MOQIE_DISCARD' &&
        state.pendingPrompt.seat === action.seat;
      const isGangDiscardHu =
        action.action === 'zimo_hu' &&
        state.pendingPrompt?.kind === 'MAHJONG_GANG_DISCARD' &&
        state.pendingPrompt.seat === action.seat;
      if (!isMoqieHu && !isGangDiscardHu && (state.pendingPrompt || state.turnPhase !== 'action' || action.seat !== state.currentSeat)) {
        return prevState;
      }
      const p = state.players[action.seat];
      const isGangKai = isGangDiscardHu || state.turnFlags.gangKaiPending;
      const self = getSelfActions(p, isGangKai);

      if (action.action === 'zimo_hu' && self.canZimoHu) {
        const gangResumeChain =
          state.pendingPrompt?.kind === 'MAHJONG_GANG_DISCARD' ? state.pendingPrompt.resumeChain : undefined;
        p.hasHu = true;
        p.huCount += 1;
        p.totalFan += self.huResult.fan;
        const missileCount = self.huResult.fan >= 4 ? 2 : 1;
        addLog(
          state,
          'mahjong',
          `🀄 ${SEAT_SHORT[p.seat]}军【${isGangKai ? '杠上开花' : isMoqieHu ? '额外摸切自摸' : '自摸胡牌'} ×${p.huCount}】（${self.huResult.patterns.join('·')}，${self.huResult.fan}番）🚀 发射 ${missileCount} 枚导弹！`
        );
        if (p.mahjongHand.length % 3 === 2) {
          if (!isMoqieHu && !isGangDiscardHu) state.turnFlags.discardedMahjong = true;
          const drawnIdx = p.lastDrawnMahjongTileId
            ? p.mahjongHand.findIndex((t) => t.id === p.lastDrawnMahjongTileId)
            : -1;
          const [removed] =
            drawnIdx !== -1 ? p.mahjongHand.splice(drawnIdx, 1) : [p.mahjongHand.pop()!];
          p.mahjongRiver.push(removed);
          p.mahjongHand = sortMahjongHand(p.mahjongHand, p.dingque);
        }
        state.turnFlags.gangKaiPending = false;
        state.pendingPrompt = null;
        if (getMissileEligibleTargets(state.board, p.seat).length > 0) {
          state.pendingPrompt = {
            kind: 'MISSILE_TARGET',
            queue: Array.from({ length: missileCount }, () => p.seat),
            sourceReason: isGangKai ? '杠上开花' : isMoqieHu ? '摸切自摸' : '血流自摸',
            resumeChain: gangResumeChain,
          };
        } else if (gangResumeChain) {
          advanceDdzChain(state, gangResumeChain);
        } else {
          maybeCompleteEndMahjongPhase(state);
        }
        return state;
      }

      if (action.action === 'an_gang' && action.tileKey && self.anGangKeys.includes(action.tileKey)) {
        const [suit, valStr] = action.tileKey.split('_');
        const val = Number(valStr);
        const taken: MahjongTile[] = [];
        for (let i = 0; i < 4; i++) {
          const idx = p.mahjongHand.findIndex((t) => t.suit === suit && t.value === val);
          if (idx !== -1) taken.push(p.mahjongHand.splice(idx, 1)[0]);
        }
        p.mahjongMelds.push({ type: 'an_gang', tiles: taken });
        drawMahjongTile(state, p.seat);
        state.turnFlags.gangKaiPending = true;
        drawMainCards(state, p.seat, 2);
        addLog(state, 'mahjong', `🀄 ${SEAT_SHORT[p.seat]}军【暗杠】${formatTileKey(action.tileKey)}：补摸 1 张麻将（可杠上开花）+ 军需补给 2 张主牌！`);
        return state;
      }

      if (action.action === 'bu_gang' && action.tileKey && self.buGangKeys.includes(action.tileKey)) {
        const [suit, valStr] = action.tileKey.split('_');
        const val = Number(valStr);
        const idx = p.mahjongHand.findIndex((t) => t.suit === suit && t.value === val);
        const meld = p.mahjongMelds.find((m) => m.type === 'peng' && m.tiles[0].suit === suit && m.tiles[0].value === val);
        if (idx !== -1 && meld) {
          const t = p.mahjongHand.splice(idx, 1)[0];
          meld.type = 'bu_gang';
          meld.tiles.push(t);
          drawMahjongTile(state, p.seat);
          state.turnFlags.gangKaiPending = true;
          drawMainCards(state, p.seat, 2);
          addLog(state, 'mahjong', `🀄 ${SEAT_SHORT[p.seat]}军【补杠】${formatTileKey(action.tileKey)}：补摸 1 张麻将（可杠上开花）+ 军需补给 2 张主牌！`);
        }
        return state;
      }
      return prevState;
    }

    // ----- 10b. Respond to Flag Dying Rescue (己方可桃/酒/叠层；队友仅可桃/叠层) -----
    case 'RESPOND_FLAG_DYING': {
      const prompt = state.pendingPrompt;
      if (!prompt || prompt.kind !== 'FLAG_DYING_RESCUE' || prompt.queue[0] !== action.seat) return prevState;
      const responder = state.players[action.seat];
      const isSelf = action.seat === prompt.dyingSeat;

      if (action.save) {
        let usedWine = false;
        let label = '桃';
        if (action.useDdzStack && responder.extraBasicBonus >= 1) {
          responder.extraBasicBonus -= 1;
          label = '斗地主叠层·桃';
        } else if (action.useUnoStack && responder.unoStack >= 1) {
          responder.unoStack -= 1;
          label = 'UNO叠层·桃';
        } else if (action.cardId) {
          const c = responder.mainHand.find((x) => x.id === action.cardId);
          if (!c) return prevState;
          if (c.name === '桃') {
            label = '桃';
          } else if (c.name === '酒' && isSelf) {
            usedWine = true;
            label = '酒';
          } else {
            return prevState; // Teammate STRICTLY cannot use 【酒】 to rescue dying flag!
          }
          removeCardFromHand(responder, c.id);
          state.mainDiscard.push(c);
        } else {
          return prevState;
        }

        state.pendingPrompt = null;
        if (prompt.sourceType === 'chess_attack' && prompt.attackerNodeId && state.board[prompt.attackerNodeId]) {
          const atk = state.board[prompt.attackerNodeId]!;
          state.board[prompt.attackerNodeId] = null;
          addLog(
            state,
            'sgs',
            `✨ ${SEAT_SHORT[action.seat]}军打出【${label}】挽救 ${SEAT_SHORT[prompt.dyingSeat]}军军旗，并反杀扛旗敌子【${PIECE_META[atk.kind].label}】！`
          );
          emitEffect(
            state,
            usedWine ? 'wine' : 'peach',
            action.seat,
            prompt.dyingSeat,
            `✨ 【${label}】救旗反杀！`,
            prompt.flagNodeId,
            prompt.attackerNodeId
          );
          handlePieceKilled(state, atk.owner, atk.kind, prompt.dyingSeat);
        } else {
          addLog(
            state,
            'sgs',
            `✨ ${SEAT_SHORT[action.seat]}军打出【${label}】挽救 ${SEAT_SHORT[prompt.dyingSeat]}军军旗，成功拦截导弹！`
          );
          emitEffect(state, usedWine ? 'wine' : 'peach', action.seat, prompt.dyingSeat, `✨ 【${label}】拦弹救旗！`);
        }
        resumeAfterFlagPrompt(state, prompt);
        if (!state.pendingPrompt) checkZeroCardUnoBurst(state, action.seat);
        return state;
      }

      const rest = prompt.queue.slice(1);
      if (rest.length > 0) {
        addLog(state, 'sgs', `${SEAT_SHORT[action.seat]}军放弃救援，转向 ${SEAT_SHORT[rest[0]]}军求桃…`);
        state.pendingPrompt = { ...prompt, queue: rest };
        return state;
      }

      // All rescuers declined -> flag falls!
      state.pendingPrompt = null;
      if (prompt.sourceType === 'chess_attack' && prompt.attackerNodeId && state.board[prompt.attackerNodeId]) {
        const atk = state.board[prompt.attackerNodeId]!;
        state.board[prompt.attackerNodeId] = null;
        state.board[prompt.flagNodeId] = atk;
        addLog(state, 'chess', `🚩 无人救援！${SEAT_SHORT[prompt.killerSeat]}军夺取 ${SEAT_SHORT[prompt.dyingSeat]}军军旗！`);
        handlePieceKilled(state, prompt.dyingSeat, 'flag', prompt.killerSeat);
      } else {
        state.board[prompt.flagNodeId] = null;
        state.players[prompt.killerSeat].missileHits += 1;
        addLog(state, 'missile', `🚩 无人救援！${SEAT_SHORT[prompt.killerSeat]}军导弹摧毁 ${SEAT_SHORT[prompt.dyingSeat]}军军旗！`);
        handlePieceKilled(state, prompt.dyingSeat, 'flag', prompt.killerSeat);
      }
      resumeAfterFlagPrompt(state, prompt);
      return state;
    }

    // ----- 11. Launch Missile -----
    case 'LAUNCH_MISSILE': {
      const prompt = state.pendingPrompt;
      if (!prompt || prompt.kind !== 'MISSILE_TARGET') return prevState;
      const shooter = prompt.queue[0];
      if (action.seat !== shooter) return prevState;

      const eligible = getMissileEligibleTargets(state.board, shooter);
      if (!eligible.includes(action.targetNodeId)) return prevState;

      const target = state.board[action.targetNodeId]!;
      if (
        target.kind === 'flag' &&
        startFlagDyingRescue(state, {
          dyingSeat: target.owner,
          killerSeat: shooter,
          flagNodeId: action.targetNodeId,
          sourceType: 'missile',
          resumeMissileQueue: prompt.queue.slice(1),
          resumeMissileReason: prompt.sourceReason,
          resumeChain: prompt.resumeChain,
        })
      ) {
        return state;
      }
      state.board[action.targetNodeId] = null;
      state.players[shooter].missileHits += 1;
      state.lastMissile = {
        id: state.nextLogId,
        fromSeat: shooter,
        targetNodeId: action.targetNodeId,
        destroyedLabel: `${SEAT_SHORT[target.owner]}${PIECE_META[target.kind].label}`,
        timestamp: Date.now(),
      };
      addLog(
        state,
        'missile',
        `🚀 ${SEAT_SHORT[shooter]}军【${prompt.sourceReason}】导弹精准命中！摧毁 ${SEAT_SHORT[target.owner]}军【${PIECE_META[target.kind].label}】！`
      );
      handlePieceKilled(state, target.owner, target.kind, shooter);

      const restQueue = prompt.queue.slice(1).filter((s) => getMissileEligibleTargets(state.board, s).length > 0);
      if (state.phase === 'ended') return state;

      if (restQueue.length > 0) {
        state.pendingPrompt = { ...prompt, queue: restQueue };
      } else if (prompt.resumeChain) {
        advanceDdzChain(state, prompt.resumeChain);
      } else {
        state.pendingPrompt = null;
        maybeCompleteEndMahjongPhase(state);
      }
      return state;
    }

    // ----- 12. Active General Skills (仁德复活棋子 / 制衡 / 突袭) -----
    case 'USE_GENERAL_SKILL': {
      if (state.pendingPrompt || !state.enableGenerals || state.turnPhase !== 'action') return prevState;
      if (action.seat !== state.currentSeat) return prevState;
      const p = state.players[action.seat];
      if (p.leBuSiShuActive || p.usedSkillThisTurn) return prevState;

      if (action.skill === 'zhiheng' && p.generalId === 'sunquan' && action.cardIds && action.cardIds.length > 0) {
        let count = 0;
        for (const id of action.cardIds) {
          const c = removeCardFromHand(p, id);
          if (c) {
            state.mainDiscard.push(c);
            count++;
          }
        }
        if (count > 0) {
          p.usedSkillThisTurn = true;
          drawMainCards(state, p.seat, count);
          addLog(state, 'general', `👑 孙权【制衡】弃 ${count} 张摸 ${count} 张主牌`);
        }
        return state;
      }

      if (action.skill === 'rende' && p.generalId === 'liubei' && action.cardIds && action.cardIds.length > 0) {
        const pick = action.cardIds.slice(0, 2);
        let given = 0;
        for (const id of pick) {
          const c = removeCardFromHand(p, id);
          if (c) {
            state.mainDiscard.push(c);
            given++;
          }
        }
        if (given > 0) {
          p.usedSkillThisTurn = true;
          if (given >= 2) {
            drawMainCards(state, p.seat, 1);
            if (getRevivablePieceKinds(state, p.seat).length > 0) {
              requestOrReviveFallenPiece(state, p.seat, p.seat, '刘备·仁德');
              addLog(state, 'general', `👑 刘备【仁德】（1v1适配）弃置 ${given} 张牌，摸 1 张并触发复活！`);
            } else {
              addLog(state, 'general', `👑 刘备【仁德】（1v1适配）弃置 ${given} 张牌，摸 1 张主牌！`);
            }
          } else {
            addLog(state, 'general', `👑 刘备【仁德】（1v1适配）弃置 ${given} 张牌`);
          }
        }
        return state;
      }

      return prevState;
    }

    // ----- 12a. Post-dice timed general selection -----
    case 'SET_GENERAL': {
      if (!state.enableGenerals) return prevState;
      const p = state.players[action.seat];
      const def = GENERALS[action.generalId];
      if (!p || !def) return prevState;
      const prevId = p.generalId;
      // Avoid duplicate general across seats by swapping to an unused one (or prevId)
      const dup = state.players.find((x) => x.seat !== action.seat && x.generalId === action.generalId);
      if (dup) {
        const used = new Set(state.players.map((x) => x.generalId));
        const spare = PLAYABLE_GENERAL_IDS.find((id) => id !== action.generalId && !used.has(id)) ?? prevId;
        dup.generalId = spare;
        dup.handLimit = GENERALS[spare].handLimit;
      }
      p.generalId = action.generalId;
      p.handLimit = def.handLimit;
      addLog(state, 'general', `👑 ${SEAT_SHORT[action.seat]}军选定主将：【${def.name}】（手牌上限 ${def.handLimit}）！`);
      return state;
    }

    // ----- 12b. Post-deal Mahjong 定缺 selection -----
    case 'SET_DINGQUE': {
      const p = state.players[action.seat];
      if (!p) return prevState;
      p.dingque = action.suit;
      p.mahjongHand = sortMahjongHand(p.mahjongHand, action.suit);
      addLog(state, 'mahjong', `🀄 ${SEAT_SHORT[action.seat]}军选定缺门：缺【${SUIT_LABEL[action.suit]}】！`);
      return state;
    }

    // ----- 13. End Action Phase -> Discard Phase (handLimit = 武将原版体力上限) -> End-Phase Mandatory Mahjong! -----
    case 'END_TURN': {
      if (state.pendingPrompt || state.turnPhase !== 'action') return prevState;
      if (action.seat !== state.currentSeat) return prevState;
      const p = state.players[action.seat];

      if (!state.turnFlags.movedPiece && hasAnyLegalMove(state.board, action.seat, p.engineerBuffRounds > 0)) {
        return prevState;
      }

      // Discard phase according to effective hand limit (general max-HP + UNO stacks!)
      const isLumengKeji = state.enableGenerals && p.generalId === 'lumeng' && !p.usedKillThisTurn;
      const handLimit = getEffectiveHandLimit(p);
      if (isLumengKeji) {
        addLog(state, 'general', `👑 吕蒙【克己】跳过弃牌阶段（仍须进入回合结束阶段打 1 张麻将！）`);
      } else if (p.mainHand.length > handLimit) {
        const excess = p.mainHand.length - handLimit;
        if (!p.isBot) {
          state.pendingPrompt = {
            kind: 'DISCARD_HAND',
            seat: action.seat,
            requiredCount: excess,
          };
          addLog(state, 'system', `🃏 ${SEAT_SHORT[p.seat]}军进入弃牌阶段：请从手牌中选择弃置 ${excess} 张多余主牌（手牌上限 ${handLimit}）！`);
          return state;
        }
        for (let i = 0; i < excess; i++) {
          const disc = p.mainHand.pop()!;
          state.mainDiscard.push(disc);
        }
        addLog(state, 'system', `${SEAT_SHORT[p.seat]}军弃牌阶段：按武将手牌上限(${handLimit})弃置 ${excess} 张多余主牌`);
      }

      // Enter mandatory End-Phase Mahjong discard (no skill can skip!)
      if (!state.turnFlags.discardedMahjong && p.mahjongHand.length > 0) {
        state.turnPhase = 'end_mahjong';
        addLog(state, 'mahjong', `🀄 进入回合结束阶段：${SEAT_SHORT[p.seat]}军必须打出 1 张麻将牌（任何技能不可跳过）！`);
        return state;
      }

      finishCurrentTurn(state);
      return state;
    }

    // ----- 13b. Player-Chosen Discard Phase -----
    case 'DISCARD_MAIN_CARDS': {
      const prompt = state.pendingPrompt;
      if (!prompt || prompt.kind !== 'DISCARD_HAND' || prompt.seat !== action.seat) return prevState;
      const p = state.players[action.seat];
      const uniqueIds = Array.from(new Set(action.cardIds));
      if (uniqueIds.length !== prompt.requiredCount) return prevState;
      if (!uniqueIds.every((id) => p.mainHand.some((c) => c.id === id))) return prevState;

      const droppedLabels: string[] = [];
      for (const id of uniqueIds) {
        const c = removeCardFromHand(p, id);
        if (c) {
          state.mainDiscard.push(c);
          droppedLabels.push(formatCardShort(c));
        }
      }
      state.pendingPrompt = null;
      addLog(
        state,
        'system',
        `🃏 ${SEAT_SHORT[p.seat]}军自选弃置 ${droppedLabels.length} 张主牌：${droppedLabels.join('、')}`
      );

      // Enter mandatory End-Phase Mahjong discard (no skill can skip!)
      if (!state.turnFlags.discardedMahjong && p.mahjongHand.length > 0) {
        state.turnPhase = 'end_mahjong';
        addLog(state, 'mahjong', `🀄 进入回合结束阶段：${SEAT_SHORT[p.seat]}军必须打出 1 张麻将牌（任何技能不可跳过）！`);
        return state;
      }

      finishCurrentTurn(state);
      return state;
    }

    // ----- 13c. 司马懿【鬼才】Replace Judge Card (三国杀或扑克牌) -----
    case 'RESPOND_GUICAI': {
      const prompt = state.pendingPrompt;
      if (!prompt || prompt.kind !== 'SIMAYI_GUICAI' || prompt.simayiSeat !== action.seat) return prevState;
      const sm = state.players[action.seat];
      let replacedCard: SgsCard | undefined;
      let replacedBySeat: Seat | undefined;

      if (action.cardId) {
        const card = sm.mainHand.find((c) => c.id === action.cardId);
        if (!card || !isGuicaiCard(card)) return prevState;
        removeCardFromHand(sm, card.id);
        state.mainDiscard.push(card);
        replacedCard = card;
        replacedBySeat = action.seat;
        addLog(state, 'general', `👑 ${SEAT_SHORT[action.seat]}军·司马懿发动【鬼才】，以 ${formatCardShort(card)} 改判【${prompt.trickName}】！`);
      }

      state.pendingPrompt = null;
      const effective = replacedCard ?? prompt.judgeCard;

      if (prompt.trickName === '八卦阵' && prompt.baguaContext) {
        const bc = prompt.baguaContext;
        const hit = isRedCard(effective);
        emitJudgeEvent(state, prompt.judgeTargetSeat, '八卦阵', prompt.judgeCard, hit, hit ? '红色！视为打出【闪】！' : '黑色，判定未生效', replacedBySeat, replacedCard);
        addLog(state, 'sgs', `☯ ${SEAT_SHORT[prompt.judgeTargetSeat]}军【八卦阵】最终判定 ${formatCardShort(effective)} → ${hit ? '红色！视为打出【闪】！' : '黑色，判定未生效'}`);
        const atkSeat = bc.attackerSeat;
        const atkPlayer = state.players[atkSeat];
        const defSeat = prompt.judgeTargetSeat;
        const defPlayer = state.players[defSeat];

        if (bc.mode === 'jiedao_clash' && bc.jiedaoAttackerNodeId && bc.jiedaoDefenderNodeId) {
          if (hit) {
            emitEffect(state, 'shan', defSeat, atkSeat, `☯ ${SEAT_SHORT[defSeat]}军八卦闪避借刀`, bc.jiedaoDefenderNodeId, bc.jiedaoAttackerNodeId);
            return state;
          }
          const isZyDef = state.enableGenerals && defPlayer.generalId === 'zhaoyun';
          const defHasShan =
            defPlayer.extraBasicBonus >= 1 ||
            defPlayer.mainHand.some((c) => c.name === '闪' || (isZyDef && (c.name === '杀' || c.name === '火杀' || c.name === '雷杀')));
          if (!defHasShan && defPlayer.isBot) {
            executeInPlaceChessClash(state, bc.jiedaoAttackerNodeId, bc.jiedaoDefenderNodeId, atkSeat);
            return state;
          }
          state.pendingPrompt = {
            kind: 'SGS_RESPONSE',
            targetSeat: defSeat,
            sourceSeat: atkSeat,
            reason: 'shan',
            cardName: '借刀杀人',
            damage: 1,
            onResolve: 'jiedao_clash_shan',
            jiedaoCasterSeat: bc.jiedaoCasterSeat,
            jiedaoAttackerNodeId: bc.jiedaoAttackerNodeId,
            jiedaoDefenderNodeId: bc.jiedaoDefenderNodeId,
            jiedaoDefenderSeat: defSeat,
          };
          return state;
        }

        const fromId = bc.fromId!;
        const toId = bc.toId!;
        const retreatId = bc.retreatId ?? fromId;
        if (hit) {
          emitEffect(state, 'shan', defSeat, atkSeat, `${SEAT_SHORT[defSeat]}军 ☯八卦闪避 ➔ ${SEAT_SHORT[atkSeat]}军`, toId, fromId);
          if (atkPlayer.equipment.weapon?.name === '贯石斧' && countGuanshiDiscardable(atkPlayer) >= 2) {
            state.pendingPrompt = {
              kind: 'GUANSHI_AXE',
              attackerSeat: atkSeat,
              targetSeat: defSeat,
              mode: 'chess_combat',
              combatFromId: fromId,
              combatToId: toId,
              combatRetreatId: retreatId,
              wineBoost: bc.wineBoost,
              gudingBoost: bc.gudingKill,
              element: bc.element,
              drawOnHit: bc.drawOnHit,
              cardName: bc.shaCard?.name ?? '杀',
            };
            if (bc.triggerFangtian) triggerFangtianSweep(state, atkSeat, defSeat, bc.element);
            return state;
          }
          retreatAttacker(state, fromId, retreatId);
          triggerQinglongChase(state, atkSeat);
          if (bc.triggerFangtian) triggerFangtianSweep(state, atkSeat, defSeat, bc.element);
          checkZeroCardUnoBurst(state, atkSeat);
          return state;
        }

        const isZy = state.enableGenerals && defPlayer.generalId === 'zhaoyun';
        const hasShan =
          defPlayer.extraBasicBonus >= 1 ||
          defPlayer.mainHand.some((c) => c.name === '闪' || (isZy && (c.name === '杀' || c.name === '火杀' || c.name === '雷杀')));
        if (!hasShan && defPlayer.isBot) {
          executeChessCombat(state, fromId, toId, atkSeat, Boolean(bc.wineBoost), Boolean(bc.gudingKill), bc.element, bc.drawOnHit);
          if (bc.triggerFangtian) triggerFangtianSweep(state, atkSeat, defSeat, bc.element);
          checkZeroCardUnoBurst(state, atkSeat);
          return state;
        }
        const sgsResp: SgsResponsePrompt = {
          kind: 'SGS_RESPONSE',
          targetSeat: defSeat,
          sourceSeat: atkSeat,
          reason: 'shan',
          cardName: bc.shaCard?.name ?? '杀',
          damage: 1,
          element: bc.element,
          onResolve: 'chess_combat',
          combatFromId: fromId,
          combatToId: toId,
          combatRetreatId: retreatId,
          wineBoost: bc.wineBoost,
          gudingBoost: bc.gudingKill,
          drawOnHit: bc.drawOnHit,
          shaCard: bc.shaCard,
        };
        if (bc.deferCixiongToHuman) {
          state.pendingPrompt = { kind: 'CIXIONG_CHOICE', attackerSeat: atkSeat, targetSeat: defSeat, resumePrompt: sgsResp };
        } else {
          state.pendingPrompt = sgsResp;
        }
        return state;
      }

      if (prompt.delayCard) {
        resolveDelayTrickJudge(state, prompt.judgeTargetSeat, prompt.delayCard, effective, prompt.judgeCard, prompt.remainingDelays ?? [], replacedBySeat, replacedCard);
      }
      return state;
    }

    // ----- 13d. 张辽【突袭】 Draw-Phase Response (2P: 0 or 1 enemy) -----
    case 'RESPOND_TUXI': {
      const prompt = state.pendingPrompt;
      if (!prompt || prompt.kind !== 'TUXI_CHOICE' || prompt.seat !== action.seat) return prevState;
      const p = state.players[action.seat];
      const targets = Array.from(new Set(action.targetSeats))
        .filter((s) => prompt.eligibleTargets.includes(s) && state.players[s].mainHand.length > 0)
        .slice(0, prompt.maxTargets);

      state.pendingPrompt = null;
      let stolenCount = 0;
      for (const ts of targets) {
        const ep = state.players[ts];
        const stolen = ep.mainHand.splice(Math.floor(randNext(state) * ep.mainHand.length), 1)[0];
        p.mainHand.push(stolen);
        syncUnoCalledFlag(ep);
        stolenCount += 1;
      }
      syncUnoCalledFlag(p);

      const drawCount = Math.max(0, 4 - stolenCount);
      if (drawCount > 0) drawMainCards(state, action.seat, drawCount);
      if (stolenCount > 0) {
        addLog(state, 'general', `👑 ${SEAT_SHORT[action.seat]}军·张辽【突袭】抽取 ${stolenCount} 张主牌，并摸 ${drawCount} 张主牌！`);
      } else {
        addLog(state, 'general', `👑 ${SEAT_SHORT[action.seat]}军·张辽放弃【突袭】，正常摸 ${drawCount} 张主牌`);
      }

      drawMahjongTile(state, action.seat);
      if (!hasAnyLegalMove(state.board, action.seat, p.engineerBuffRounds > 0)) {
        state.turnFlags.movedPiece = true;
      }
      return state;
    }

    // ----- 13e. Multiplayer Disconnect AI Takeover -----
    case 'TOGGLE_SEAT_BOT': {
      const target = state.players[action.seat];
      if (!target) return prevState;
      target.isBot = action.isBot;
      addLog(state, 'system', `${action.isBot ? '🤖 AI 已接管' : '👤 玩家已恢复控制'} ${SEAT_SHORT[action.seat]}军`);
      return state;
    }

    default:
      return prevState;
  }
}

export function getValidEndTurnStatus(state: GameState, seat: Seat): {
  canEnd: boolean;
  missingChess: boolean;
  missingMahjong: boolean;
  inEndMahjong: boolean;
} {
  const p = state.players[seat];
  const missingChess =
    !state.turnFlags.movedPiece && hasAnyLegalMove(state.board, seat, p.engineerBuffRounds > 0);
  const missingMahjong = !state.turnFlags.discardedMahjong && p.mahjongHand.length > 0;
  const inEndMahjong = seat === state.currentSeat && state.turnPhase === 'end_mahjong';
  return {
    canEnd: !state.pendingPrompt && seat === state.currentSeat && state.turnPhase === 'action' && !missingChess,
    missingChess,
    missingMahjong,
    inEndMahjong,
  };
}

export function getBeatingCombosForPrompt(state: GameState, seat: Seat): SgsCard[][] {
  if (state.pendingPrompt?.kind !== 'DDZ_CHAIN') return [];
  if (state.pendingPrompt.chain.pendingSeat !== seat) return [];
  return findBeatingCombos(state.players[seat].mainHand, state.pendingPrompt.chain.activeCombo);
}
