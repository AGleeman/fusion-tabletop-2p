export type Seat = 0 | 1; // 0=南(我方), 1=北(AI敌方)
export type Team = 0 | 1;

export const SEAT_NAMES: Record<Seat, string> = {
  0: '南军 (我方)',
  1: '北军 (AI)',
};

export const SEAT_SHORT: Record<Seat, string> = {
  0: '南',
  1: '北',
};

export const getTeam = (seat: Seat): Team => seat;
export const getTeammate = (seat: Seat): Seat => seat;
export const isEnemy = (a: Seat, b: Seat): boolean => a !== b;

export function nextSeat(seat: Seat, _dir: 1 | -1 = 1): Seat {
  return seat === 0 ? 1 : 0;
}

// ===== Luzhanqi (经典双人军棋 12×5) =====
export type PieceKind =
  | 'commander' // 司令 9
  | 'corps'     // 军长 8
  | 'division'  // 师长 7
  | 'brigade'   // 旅长 6
  | 'regiment'  // 团长 5
  | 'battalion' // 营长 4
  | 'company'   // 连长 3
  | 'platoon'   // 排长 2
  | 'engineer'  // 工兵 1
  | 'bomb'      // 炸弹
  | 'mine'      // 地雷
  | 'flag';     // 军旗

export const PIECE_META: Record<PieceKind, { label: string; short: string; rank: number; count: number; mobile: boolean; infantry: boolean }> = {
  commander: { label: '司令', short: '司', rank: 9, count: 1, mobile: true, infantry: true },
  corps:     { label: '军长', short: '军', rank: 8, count: 1, mobile: true, infantry: true },
  division:  { label: '师长', short: '师', rank: 7, count: 2, mobile: true, infantry: true },
  brigade:   { label: '旅长', short: '旅', rank: 6, count: 2, mobile: true, infantry: true },
  regiment:  { label: '团长', short: '团', rank: 5, count: 2, mobile: true, infantry: true },
  battalion: { label: '营长', short: '营', rank: 4, count: 2, mobile: true, infantry: true },
  company:   { label: '连长', short: '连', rank: 3, count: 3, mobile: true, infantry: true },
  platoon:   { label: '排长', short: '排', rank: 2, count: 3, mobile: true, infantry: true },
  engineer:  { label: '工兵', short: '工', rank: 1, count: 3, mobile: true, infantry: true },
  bomb:      { label: '炸弹', short: '炸', rank: 0, count: 2, mobile: true, infantry: false },
  mine:      { label: '地雷', short: '雷', rank: 0, count: 3, mobile: false, infantry: false },
  flag:      { label: '军旗', short: '旗', rank: 0, count: 1, mobile: false, infantry: false },
};

export const FULL_PIECE_LIST: PieceKind[] = (Object.keys(PIECE_META) as PieceKind[]).flatMap((k) =>
  Array.from({ length: PIECE_META[k].count }, () => k)
);

export type NodeKind = 'normal' | 'camp' | 'hq' | 'center';

export interface BoardNode {
  id: string; // `${r},${c}`
  r: number;  // 0..11
  c: number;  // 0..4
  kind: NodeKind;
  ownerSeat: Seat | null;
  lr?: number; // local row 0..5 (0=front, 5=back)
  lc?: number; // local col 0..4
  isRail: boolean;
}

export interface BoardPiece {
  id: string;
  owner: Seat;
  kind: PieceKind;
  revealed: boolean;
}

export type BoardState = Record<string, BoardPiece | null>;

export type FormationStyle = 'balanced' | 'aggressive' | 'defensive' | 'random';

// ===== Unified Main Deck (三国杀军争 160 + 扑克 108 + UNO 108 = 376) =====
export type CardSuit = 'spade' | 'heart' | 'club' | 'diamond' | 'joker' | 'uno';
export type CardCategory =
  | 'basic'
  | 'trick'
  | 'delay'
  | 'weapon'
  | 'armor'
  | 'horse_plus'
  | 'horse_minus'
  | 'poker'
  | 'joker'
  | 'uno';

export type UnoColor = 'red' | 'yellow' | 'green' | 'blue' | 'wild';
export type UnoActiveColor = Exclude<UnoColor, 'wild'>;
export type UnoActionKind = 'skip' | 'reverse' | 'draw2' | 'wild' | 'wild4';

export interface SgsCard {
  id: string;
  name: string;
  suit: CardSuit;
  rank: number;
  category: CardCategory;
  element?: 'fire' | 'thunder';
  unoColor: UnoColor;
  unoAction?: UnoActionKind;
  unoNumber?: number;
  range?: number;
  description: string;
}

// ===== Dou Dizhu =====
export type DouDizhuComboType =
  | 'single'
  | 'pair'
  | 'triple'
  | 'triple_one'
  | 'triple_pair'
  | 'straight'
  | 'pair_straight'
  | 'airplane'
  | 'airplane_single'
  | 'airplane_pair'
  | 'bomb'
  | 'rocket';

export interface DouDizhuCombo {
  type: DouDizhuComboType;
  mainRank: number;
  length: number;
  cardIds: string[];
  cards: SgsCard[];
  label: string;
}

// ===== Sichuan 血流 Mahjong =====
export type MahjongSuit = 'wan' | 'tiao' | 'tong';

export interface MahjongTile {
  id: string;
  suit: MahjongSuit;
  value: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;
}

export interface MahjongMeld {
  type: 'peng' | 'ming_gang' | 'an_gang' | 'bu_gang';
  tiles: MahjongTile[];
  fromSeat?: Seat;
}

export interface HuResult {
  canHu: boolean;
  fan: number;
  patterns: string[];
}

export interface MahjongClaimOption {
  seat: Seat;
  canHu: boolean;
  huResult?: HuResult;
  canGang: boolean;
  canPeng: boolean;
}

// ===== Generals (三国杀标准包) =====
export type GeneralId =
  | 'none'
  | 'caocao'
  | 'simayi'
  | 'guojia'
  | 'zhangliao'
  | 'liubei'
  | 'guanyu'
  | 'zhangfei'
  | 'zhugeliang'
  | 'zhaoyun'
  | 'lumeng'
  | 'huangyueying'
  | 'sunquan';

export interface GeneralDef {
  id: GeneralId;
  name: string;
  kingdom: '魏' | '蜀' | '吴' | '群';
  handLimit: number;
  skillNames: string[];
  summary: string;
}

// ===== Player State =====
export interface PlayerEquipment {
  weapon: SgsCard | null;
  armor: SgsCard | null;
  horsePlus: SgsCard | null;
  horseMinus: SgsCard | null;
}

export interface PlayerState {
  seat: Seat;
  team: Team;
  name: string;
  isBot: boolean;
  eliminated: boolean;
  flagRevealed: boolean;
  generalId: GeneralId;
  handLimit: number;
  fallenPieces: PieceKind[];
  chained: boolean;
  wineActive: boolean;
  engineerBuffRounds: number;
  equipment: PlayerEquipment;
  delayTricks: SgsCard[];
  mainHand: SgsCard[];
  unoCalled: boolean;
  unoStack: number;
  mahjongHand: MahjongTile[];
  mahjongMelds: MahjongMeld[];
  mahjongRiver: MahjongTile[];
  lastDrawnMahjongTileId?: string | null;
  dingque: MahjongSuit | null;
  hasHu: boolean;
  huCount: number;
  totalFan: number;
  usedSkillThisTurn: boolean;
  usedKillThisTurn: boolean;
  extraBasicBonus: number;
  extraChessBonus: number;
  leBuSiShuActive: boolean;
  bingLiangActive: boolean;
  missileHits: number;
}

// ===== Pending Prompts =====
export interface OutsidePickItem {
  pickerSeat: Seat;
  targetSeat: Seat | 'any_enemy';
  count: number;
  reason: string;
  element?: 'fire' | 'thunder';
}

export interface SgsResponsePrompt {
  kind: 'SGS_RESPONSE';
  targetSeat: Seat;
  sourceSeat: Seat;
  reason: 'shan' | 'sha' | 'wuxie' | 'huogong' | 'rescue';
  cardName: string;
  element?: 'fire' | 'thunder';
  damage: number;
  pendingChainCardId?: string;
  onResolve?: 'damage' | 'negate_trick' | 'duel_hit' | 'chess_combat' | 'jiedao_clash' | 'jiedao_clash_shan';
  combatFromId?: string;
  combatToId?: string;
  combatRetreatId?: string;
  wineBoost?: boolean;
  gudingKill?: boolean;
  gudingBoost?: boolean;
  drawOnHit?: boolean;
  shaCard?: SgsCard;
  duelTurnSeat?: Seat;
  duelOtherSeat?: Seat;
  duelSourceNodeId?: string;
  duelTargetNodeId?: string;
  duelOriginalSourceSeat?: Seat;
  jiedaoCasterSeat?: Seat;
  jiedaoAttackerNodeId?: string;
  jiedaoDefenderNodeId?: string;
  jiedaoDefenderSeat?: Seat;
  trickSummary?: string;
  remainingTargets?: Seat[];
  postPicks?: OutsidePickItem[];
}

export interface SgsTrickReversePrompt {
  kind: 'SGS_TRICK_REVERSE';
  targetSeat: Seat;
  sourceSeat: Seat;
  trickCard: SgsCard;
  canUnoReverse: boolean;
  canWuxie: boolean;
  isGroupTrick?: boolean;
  isUnoSkip?: boolean;
  originalTargetSeat?: Seat;
  sourceNodeId?: string;
  targetNodeId?: string;
  secondTargetSeat?: Seat;
}

export interface PickOutsidePiecePrompt {
  kind: 'PICK_OUTSIDE_PIECE';
  pickerSeat: Seat;
  targetSeat: Seat | 'any_enemy';
  remainingCount: number;
  reason: string;
  element?: 'fire' | 'thunder';
  allowChain?: boolean;
  nextPicks?: OutsidePickItem[];
  resumeSgsPrompt?: SgsResponsePrompt;
  afterPicksContinueTurnStart?: { seat: Seat; remainingDelays: SgsCard[] };
}

export interface HuoGongPrompt {
  kind: 'HUOGONG_DISCARD';
  casterSeat: Seat;
  targetSeat: Seat;
  targetNodeId: string;
  shownCard: SgsCard;
}

export interface WuguPickPrompt {
  kind: 'WUGU_PICK';
  cards: SgsCard[];
  queue: Seat[];
  sourceSeat: Seat;
}

export interface TrickZonePickPrompt {
  kind: 'TRICK_ZONE_PICK';
  casterSeat: Seat;
  targetSeat: Seat;
  trickName: '顺手牵羊' | '过河拆桥';
  reversed?: boolean;
}

export interface GuanshiAxePrompt {
  kind: 'GUANSHI_AXE';
  attackerSeat: Seat;
  targetSeat: Seat;
  mode: 'chess_combat' | 'remote_damage';
  combatFromId?: string;
  combatToId?: string;
  combatRetreatId?: string;
  wineBoost?: boolean;
  gudingBoost?: boolean;
  element?: 'fire' | 'thunder';
  drawOnHit?: boolean;
  damage?: number;
  cardName: string;
}

export interface CixiongChoicePrompt {
  kind: 'CIXIONG_CHOICE';
  attackerSeat: Seat;
  targetSeat: Seat;
  resumePrompt?: SgsResponsePrompt;
}

export interface QilinHorsePickPrompt {
  kind: 'QILIN_HORSE_PICK';
  attackerSeat: Seat;
  targetSeat: Seat;
}

export interface RevivePiecePickPrompt {
  kind: 'REVIVE_PIECE_PICK';
  pickerSeat: Seat;
  targetSeat: Seat;
  reason: string;
  options: PieceKind[];
}

export interface ReviveNodePickPrompt {
  kind: 'REVIVE_NODE_PICK';
  pickerSeat: Seat;
  targetSeat: Seat;
  pieceKind: PieceKind;
  reason: string;
}

export interface FlagDyingRescuePrompt {
  kind: 'FLAG_DYING_RESCUE';
  dyingSeat: Seat;
  killerSeat: Seat;
  flagNodeId: string;
  sourceType: 'chess_attack' | 'missile';
  attackerNodeId?: string;
  queue: Seat[];
  resumeMissileQueue?: Seat[];
  resumeMissileReason?: string;
  resumeChain?: DdzChainState;
}

export interface DdzChainState {
  ownerSeat: Seat;
  activeCombo: DouDizhuCombo;
  lastPlayerSeat: Seat;
  passedSeats: Seat[];
  pendingSeat: Seat;
}

export interface DdzChainPrompt {
  kind: 'DDZ_CHAIN';
  chain: DdzChainState;
}

export interface MahjongPengDiscardPrompt {
  kind: 'MAHJONG_PENG_DISCARD';
  seat: Seat;
  resumeChain?: DdzChainState;
}

export interface MahjongGangDiscardPrompt {
  kind: 'MAHJONG_GANG_DISCARD';
  seat: Seat;
  drawnTileId: string;
  resumeChain?: DdzChainState;
}

export interface MahjongMoqieDiscardPrompt {
  kind: 'MAHJONG_MOQIE_DISCARD';
  seat: Seat;
  drawnTileId: string;
}

export interface DiscardHandPrompt {
  kind: 'DISCARD_HAND';
  seat: Seat;
  requiredCount: number;
}

export interface MahjongClaimPrompt {
  kind: 'MAHJONG_CLAIM';
  tile: MahjongTile;
  fromSeat: Seat;
  options: MahjongClaimOption[];
  decidedSeats: Seat[];
  decisions: Record<number, 'hu' | 'gang' | 'peng' | 'pass'>;
  resumeChain?: DdzChainState;
}

export interface MissileTargetPrompt {
  kind: 'MISSILE_TARGET';
  queue: Seat[];
  sourceReason: string;
  afterClaimSwitchToSeat?: Seat;
  resumeChain?: DdzChainState;
  remainingShots?: number;
}

export interface SimayiGuicaiPrompt {
  kind: 'SIMAYI_GUICAI';
  simayiSeat: Seat;
  judgeTargetSeat: Seat;
  trickName: '闪电' | '乐不思蜀' | '兵粮寸断' | '八卦阵';
  judgeCard: SgsCard;
  delayCard?: SgsCard;
  remainingDelays?: SgsCard[];
  baguaContext?: {
    mode: 'chess_combat' | 'jiedao_clash';
    attackerSeat: Seat;
    fromId?: string;
    toId?: string;
    retreatId?: string;
    wineBoost?: boolean;
    gudingKill?: boolean;
    element?: 'fire' | 'thunder';
    drawOnHit?: boolean;
    shaCard?: SgsCard;
    triggerFangtian?: boolean;
    deferCixiongToHuman?: boolean;
    jiedaoCasterSeat?: Seat;
    jiedaoAttackerNodeId?: string;
    jiedaoDefenderNodeId?: string;
  };
}

export interface TuxiChoicePrompt {
  kind: 'TUXI_CHOICE';
  seat: Seat;
  eligibleTargets: Seat[];
  maxTargets: number;
}

export type PendingPrompt =
  | SgsResponsePrompt
  | SgsTrickReversePrompt
  | PickOutsidePiecePrompt
  | HuoGongPrompt
  | WuguPickPrompt
  | TrickZonePickPrompt
  | GuanshiAxePrompt
  | CixiongChoicePrompt
  | QilinHorsePickPrompt
  | RevivePiecePickPrompt
  | ReviveNodePickPrompt
  | FlagDyingRescuePrompt
  | SimayiGuicaiPrompt
  | TuxiChoicePrompt
  | DdzChainPrompt
  | MahjongMoqieDiscardPrompt
  | MahjongGangDiscardPrompt
  | DiscardHandPrompt
  | MahjongPengDiscardPrompt
  | MahjongClaimPrompt
  | MissileTargetPrompt;

// ===== Turn Checklist & Logs =====
export interface TurnFlags {
  movedPiece: boolean;
  baseMovesUsed: number;
  extraMovesRemaining: number;
  discardedMahjong: boolean;
  playedShaCount: number;
  usedWineThisTurn: boolean;
  playedCardsCount: number;
  usedZhangFeiUnblock: boolean;
  gangKaiPending: boolean;
}

export type LogCategory = 'system' | 'chess' | 'sgs' | 'ddz' | 'uno' | 'mahjong' | 'missile' | 'general';

export interface LogEntry {
  id: number;
  turn: number;
  category: LogCategory;
  text: string;
}

export type EffectKind =
  | 'sha'
  | 'fire_sha'
  | 'thunder_sha'
  | 'duel'
  | 'shan'
  | 'peach'
  | 'wine'
  | 'trick'
  | 'uno_reverse';

export interface CombatEffectEvent {
  id: number;
  kind: EffectKind;
  fromSeat: Seat;
  toSeat: Seat;
  label: string;
  fromNodeId?: string;
  toNodeId?: string;
  timestamp: number;
}

export interface JudgeAnimationEvent {
  id: number;
  targetSeat: Seat;
  trickName: '闪电' | '乐不思蜀' | '兵粮寸断' | '八卦阵';
  judgeCard: SgsCard;
  replacedBySeat?: Seat;
  replacedCard?: SgsCard;
  hit: boolean;
  resultText: string;
  timestamp: number;
}

export interface MissileAnimation {
  id: number;
  fromSeat: Seat;
  targetNodeId: string;
  destroyedLabel: string;
  timestamp: number;
}

export interface OpeningDiceInfo {
  dicePairs: [[number, number], [number, number]];
  rolls: [number, number];
  winnerSeat: Seat;
}

export interface GameConfig {
  enableGenerals: boolean;
  playerGeneral: GeneralId;
  southFormation: Record<string, PieceKind>;
  southDingque?: MahjongSuit | null;
  firstSeat?: Seat;
  deferFirstTurn?: boolean;
  seed?: number;
  seatBots?: [boolean, boolean];
  seatNames?: [string, string];
  seatGenerals?: Partial<Record<Seat, GeneralId>>;
  seatFormations?: Partial<Record<Seat, Record<string, PieceKind>>>;
}

export interface GameState {
  phase: 'playing' | 'ended';
  winnerTeam: Team | null;
  winReason: string | null;
  turn: number;
  currentSeat: Seat;
  turnPhase: 'action' | 'end_mahjong';
  turnDirection: 1 | -1;
  skipSeats: Seat[];
  multiplier: number;
  enableGenerals: boolean;
  board: BoardState;
  players: [PlayerState, PlayerState];
  mainDeck: SgsCard[];
  mainDiscard: SgsCard[];
  unoTopCard: SgsCard | null;
  unoActiveColor: UnoActiveColor;
  unoLastPlayedBy: Seat | null;
  openingDice: OpeningDiceInfo;
  mahjongWall: MahjongTile[];
  mahjongDiscardCount: number;
  turnFlags: TurnFlags;
  pendingPrompt: PendingPrompt | null;
  lastPlayedInfo: string;
  logs: LogEntry[];
  nextLogId: number;
  lastMissile: MissileAnimation | null;
  lastEffect: CombatEffectEvent | null;
  lastJudge: JudgeAnimationEvent | null;
  lastCombatNodeId: string | null;
  rngState: number;
}

// ===== Actions =====
export type GameAction =
  | { type: 'MOVE_PIECE'; seat: Seat; fromId: string; toId: string; shaCardId?: string; shaCardIds?: [string, string]; useDdzStack?: boolean }
  | { type: 'SET_OPENING_DICE'; dicePairs: [[number, number], [number, number]]; rolls: [number, number]; winnerSeat: Seat }
  | { type: 'PLAY_SGS_CARD'; seat: Seat; cardId: string; targetSeat?: Seat; secondTargetSeat?: Seat; sourceNodeId?: string; targetNodeId?: string; targetZone?: 'hand' | 'weapon' | 'armor' | 'horsePlus' | 'horseMinus' | 'delay'; delayCardId?: string; recast?: boolean; asSha?: boolean; asShan?: boolean }
  | { type: 'PLAY_DDZ_COMBO'; seat: Seat; cardIds: string[]; targetSeat?: Seat; targetNodeId?: string }
  | { type: 'PASS_DDZ'; seat: Seat }
  | { type: 'CONVERT_BONUS_TO_MOQIE'; seat: Seat }
  | { type: 'USE_DDZ_STACK'; seat: Seat; effect: 'move' | 'wine' | 'peach' | 'moqie' }
  | { type: 'USE_UNO_STACK'; seat: Seat; effect: 'wine' | 'peach' }
  | { type: 'PICK_REVIVE_PIECE'; seat: Seat; pieceKind: PieceKind }
  | { type: 'PLACE_REVIVE_PIECE'; seat: Seat; targetNodeId: string }
  | { type: 'RESPOND_FLAG_DYING'; seat: Seat; save: boolean; cardId?: string; useDdzStack?: boolean; useUnoStack?: boolean }
  | { type: 'PLAY_UNO_CARD'; seat: Seat; cardId: string; chosenColor?: UnoActiveColor }
  | { type: 'CALL_UNO'; seat: Seat }
  | { type: 'CATCH_UNO'; catcherSeat: Seat; targetSeat: Seat }
  | { type: 'DISCARD_MAHJONG'; seat: Seat; tileId: string }
  | { type: 'CLAIM_MAHJONG'; seat: Seat; decision: 'hu' | 'gang' | 'peng' | 'pass' }
  | { type: 'SELF_MAHJONG_ACTION'; seat: Seat; action: 'zimo_hu' | 'an_gang' | 'bu_gang'; tileKey?: string }
  | { type: 'LAUNCH_MISSILE'; seat: Seat; targetNodeId: string }
  | { type: 'PICK_OUTSIDE_PIECE'; seat: Seat; targetNodeId: string }
  | { type: 'RESPOND_HUOGONG'; seat: Seat; discardCardId?: string }
  | { type: 'PICK_WUGU_CARD'; seat: Seat; cardId: string }
  | { type: 'PICK_TRICK_ZONE'; seat: Seat; zone: 'hand' | 'weapon' | 'armor' | 'horsePlus' | 'horseMinus' | 'delay'; delayCardId?: string }
  | { type: 'RESPOND_GUANSHI'; seat: Seat; cardIds?: string[]; equipSlots?: Array<'armor' | 'horsePlus' | 'horseMinus'> }
  | { type: 'RESPOND_CIXIONG'; seat: Seat; choice: 'discard' | 'draw'; cardId?: string }
  | { type: 'PICK_QILIN_HORSE'; seat: Seat; slot: 'horsePlus' | 'horseMinus' }
  | { type: 'RESPOND_SGS'; seat: Seat; cardId?: string; extraCardId?: string; useDdzStack?: boolean; accept: boolean }
  | { type: 'RESPOND_TRICK_REVERSE'; seat: Seat; reverseCardId?: string; wuxieCardId?: string }
  | { type: 'USE_GENERAL_SKILL'; seat: Seat; skill: 'rende' | 'zhiheng' | 'tuxi'; cardIds?: string[]; targetSeat?: Seat; secondTargetSeat?: Seat }
  | { type: 'SET_GENERAL'; seat: Seat; generalId: GeneralId }
  | { type: 'SET_DINGQUE'; seat: Seat; suit: MahjongSuit }
  | { type: 'RESPOND_GUICAI'; seat: Seat; cardId?: string }
  | { type: 'RESPOND_TUXI'; seat: Seat; targetSeats: Seat[] }
  | { type: 'TOGGLE_SEAT_BOT'; seat: Seat; isBot: boolean }
  | { type: 'END_TURN'; seat: Seat }
  | { type: 'DISCARD_MAIN_CARDS'; seat: Seat; cardIds: string[] };
