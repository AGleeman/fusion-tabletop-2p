import {
  BoardNode,
  BoardPiece,
  BoardState,
  FormationStyle,
  FULL_PIECE_LIST,
  NodeKind,
  PIECE_META,
  PieceKind,
  Seat,
  isEnemy,
} from './types';

export const nodeId = (r: number, c: number): string => `${r},${c}`;

/** Standard 2-player Luzhanqi 12×5 grid (60 nodes: 30 South + 30 North) */
export function campLocalToGlobal(seat: Seat, lr: number, lc: number): [number, number] {
  if (seat === 0) return [6 + lr, lc];     // South: rows 6..11, front=6, back=11
  return [5 - lr, 4 - lc];                 // North: rows 5..0, front=5, back=0
}

function isCampCell(lr: number, lc: number): boolean {
  return (
    (lr === 1 && lc === 1) ||
    (lr === 1 && lc === 3) ||
    (lr === 2 && lc === 2) ||
    (lr === 3 && lc === 1) ||
    (lr === 3 && lc === 3)
  );
}

function isHqCell(lr: number, lc: number): boolean {
  return lr === 5 && (lc === 1 || lc === 3);
}

function isLocalRail(lr: number, lc: number): boolean {
  if (lr === 5) return false;
  return lr === 0 || lr === 4 || lc === 0 || lc === 4;
}

export interface BoardTopology {
  nodes: Record<string, BoardNode>;
  nodeList: BoardNode[];
  roadAdj: Record<string, string[]>;
  railAdj: Record<string, string[]>;
  campNodesBySeat: Record<Seat, BoardNode[]>;
  frontCrossings: Array<[string, string]>;
  mountainGaps: Array<{ r: number; c: number }>;
}

function addUndirected(map: Record<string, Set<string>>, a: string, b: string) {
  if (a === b) return;
  if (!map[a]) map[a] = new Set();
  if (!map[b]) map[b] = new Set();
  map[a].add(b);
  map[b].add(a);
}

function buildTopology(): BoardTopology {
  const nodes: Record<string, BoardNode> = {};
  const roadSets: Record<string, Set<string>> = {};
  const railSets: Record<string, Set<string>> = {};
  const campNodesBySeat: Record<Seat, BoardNode[]> = { 0: [], 1: [] };

  const registerNode = (node: BoardNode) => {
    nodes[node.id] = node;
    if (!roadSets[node.id]) roadSets[node.id] = new Set();
    if (!railSets[node.id]) railSets[node.id] = new Set();
  };

  for (const seat of [0, 1] as Seat[]) {
    for (let lr = 0; lr < 6; lr++) {
      for (let lc = 0; lc < 5; lc++) {
        const [r, c] = campLocalToGlobal(seat, lr, lc);
        const kind: NodeKind = isCampCell(lr, lc) ? 'camp' : isHqCell(lr, lc) ? 'hq' : 'normal';
        const node: BoardNode = {
          id: nodeId(r, c),
          r,
          c,
          kind,
          ownerSeat: seat,
          lr,
          lc,
          isRail: isLocalRail(lr, lc),
        };
        registerNode(node);
        campNodesBySeat[seat].push(node);
      }
    }

    for (let lr = 0; lr < 6; lr++) {
      for (let lc = 0; lc < 5; lc++) {
        const idA = nodeId(...campLocalToGlobal(seat, lr, lc));
        const neighbors: Array<[number, number]> = [
          [lr + 1, lc],
          [lr, lc + 1],
        ];
        for (const [nr, nc] of neighbors) {
          if (nr < 6 && nc < 5) {
            const idB = nodeId(...campLocalToGlobal(seat, nr, nc));
            addUndirected(roadSets, idA, idB);
            const bothRail = isLocalRail(lr, lc) && isLocalRail(nr, nc);
            const sameEdge =
              (lr === nr && (lr === 0 || lr === 4)) ||
              (lc === nc && (lc === 0 || lc === 4) && lr <= 4 && nr <= 4);
            if (bothRail && sameEdge) {
              addUndirected(railSets, idA, idB);
            }
          }
        }
        // 8-way diagonals around camps
        if (isCampCell(lr, lc)) {
          for (const dr of [-1, 1]) {
            for (const dc of [-1, 1]) {
              const nr = lr + dr;
              const nc = lc + dc;
              if (nr >= 0 && nr < 6 && nc >= 0 && nc < 5) {
                const idB = nodeId(...campLocalToGlobal(seat, nr, nc));
                addUndirected(roadSets, idA, idB);
              }
            }
          }
        }
      }
    }
  }

  // Frontline crossings (cols 0, 2, 4 open as BOTH road & rail; cols 1, 3 are 山界 mountains!)
  const frontCrossings: Array<[string, string]> = [
    [nodeId(5, 0), nodeId(6, 0)],
    [nodeId(5, 2), nodeId(6, 2)],
    [nodeId(5, 4), nodeId(6, 4)],
  ];
  for (const [a, b] of frontCrossings) {
    addUndirected(roadSets, a, b);
    addUndirected(railSets, a, b);
  }

  const mountainGaps = [
    { r: 5.5, c: 1 },
    { r: 5.5, c: 3 },
  ];

  const roadAdj: Record<string, string[]> = {};
  const railAdj: Record<string, string[]> = {};
  for (const id of Object.keys(nodes)) {
    roadAdj[id] = Array.from(roadSets[id] || []);
    railAdj[id] = Array.from(railSets[id] || []);
  }

  return {
    nodes,
    nodeList: Object.values(nodes),
    roadAdj,
    railAdj,
    campNodesBySeat,
    frontCrossings,
    mountainGaps,
  };
}

export const TOPOLOGY: BoardTopology = buildTopology();

// ===== Formation Validation & Presets =====
export function validateCampFormation(
  seat: Seat,
  placement: Record<string, PieceKind>
): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  const campNodes = TOPOLOGY.campNodesBySeat[seat];
  const validNodeIds = new Set(campNodes.map((n) => n.id));
  const counts: Partial<Record<PieceKind, number>> = {};

  for (const [id, kind] of Object.entries(placement)) {
    if (!validNodeIds.has(id)) {
      errors.push(`非法格位: ${id}`);
      continue;
    }
    const n = TOPOLOGY.nodes[id];
    if (n.kind === 'camp') errors.push('行营不可布子');
    if (kind === 'flag' && n.kind !== 'hq') errors.push('军旗必须放在大本营');
    if (kind === 'mine' && (n.lr ?? 0) < 4) errors.push('地雷只能放在后两排');
    if (kind === 'bomb' && (n.lr ?? 0) === 0) errors.push('炸弹不能放在第一排');
    counts[kind] = (counts[kind] || 0) + 1;
  }

  const total = Object.values(counts).reduce((a, b) => a + (b || 0), 0);
  if (total !== 25) errors.push(`棋子总数应为 25，当前为 ${total}`);
  for (const k of Object.keys(PIECE_META) as PieceKind[]) {
    const got = counts[k] || 0;
    if (got !== PIECE_META[k].count) {
      errors.push(`${PIECE_META[k].label} 数量应为 ${PIECE_META[k].count}，当前为 ${got}`);
    }
  }
  return { valid: errors.length === 0, errors };
}

function seededRandom(seedRef: { v: number }): number {
  seedRef.v = (seedRef.v * 1664525 + 1013904223) >>> 0;
  return seedRef.v / 0x100000000;
}

export function generatePresetFormation(
  seat: Seat,
  style: FormationStyle,
  seed = 12345
): Record<string, PieceKind> {
  const rng = { v: (seed + seat * 9973) >>> 0 };
  const shuffle = <T,>(arr: T[]): T[] => {
    const copy = [...arr];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(seededRandom(rng) * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  };

  const backRowSlots: Array<[number, number]> = [[5, 0], [5, 2], [5, 4]];
  const hqSlots: Array<[number, number]> = [[5, 1], [5, 3]];
  const row4Slots: Array<[number, number]> = [[4, 0], [4, 1], [4, 2], [4, 3], [4, 4]];
  const row3Slots: Array<[number, number]> = [[3, 0], [3, 2], [3, 4]];
  const row2Slots: Array<[number, number]> = [[2, 0], [2, 1], [2, 3], [2, 4]];
  const row1Slots: Array<[number, number]> = [[1, 0], [1, 2], [1, 4]];
  const row0Slots: Array<[number, number]> = [[0, 0], [0, 1], [0, 2], [0, 3], [0, 4]];

  const place: Record<string, PieceKind> = {};
  const setLocal = (lr: number, lc: number, kind: PieceKind) => {
    place[nodeId(...campLocalToGlobal(seat, lr, lc))] = kind;
  };

  if (style === 'balanced') {
    setLocal(5, 1, 'flag');
    setLocal(5, 3, 'battalion');
    setLocal(4, 1, 'mine');
    setLocal(5, 0, 'mine');
    setLocal(5, 2, 'mine');
    setLocal(1, 2, 'bomb');
    setLocal(2, 1, 'bomb');
    setLocal(0, 0, 'corps');
    setLocal(0, 1, 'regiment');
    setLocal(0, 2, 'company');
    setLocal(0, 3, 'brigade');
    setLocal(0, 4, 'division');
    setLocal(1, 0, 'commander');
    setLocal(1, 4, 'engineer');
    setLocal(2, 0, 'engineer');
    setLocal(2, 3, 'division');
    setLocal(2, 4, 'brigade');
    setLocal(3, 0, 'regiment');
    setLocal(3, 2, 'company');
    setLocal(3, 4, 'battalion');
    setLocal(4, 0, 'engineer');
    setLocal(4, 2, 'company');
    setLocal(4, 3, 'platoon');
    setLocal(4, 4, 'platoon');
    setLocal(5, 4, 'platoon');
    return place;
  }

  if (style === 'aggressive') {
    setLocal(5, 3, 'flag');
    setLocal(5, 1, 'platoon');
    setLocal(4, 3, 'mine');
    setLocal(5, 2, 'mine');
    setLocal(5, 4, 'mine');
    setLocal(1, 0, 'bomb');
    setLocal(1, 4, 'bomb');
    setLocal(0, 0, 'commander');
    setLocal(0, 1, 'division');
    setLocal(0, 2, 'brigade');
    setLocal(0, 3, 'division');
    setLocal(0, 4, 'corps');
    setLocal(1, 2, 'brigade');
    setLocal(2, 0, 'regiment');
    setLocal(2, 1, 'engineer');
    setLocal(2, 3, 'engineer');
    setLocal(2, 4, 'regiment');
    setLocal(3, 0, 'battalion');
    setLocal(3, 2, 'company');
    setLocal(3, 4, 'battalion');
    setLocal(4, 0, 'engineer');
    setLocal(4, 1, 'company');
    setLocal(4, 2, 'company');
    setLocal(4, 4, 'platoon');
    setLocal(5, 0, 'platoon');
    return place;
  }

  if (style === 'defensive') {
    setLocal(5, 1, 'flag');
    setLocal(5, 3, 'platoon');
    setLocal(4, 0, 'mine');
    setLocal(4, 1, 'mine');
    setLocal(4, 2, 'mine');
    setLocal(2, 0, 'bomb');
    setLocal(2, 4, 'bomb');
    setLocal(0, 0, 'regiment');
    setLocal(0, 1, 'company');
    setLocal(0, 2, 'engineer');
    setLocal(0, 3, 'company');
    setLocal(0, 4, 'regiment');
    setLocal(1, 0, 'division');
    setLocal(1, 2, 'brigade');
    setLocal(1, 4, 'division');
    setLocal(2, 1, 'commander');
    setLocal(2, 3, 'corps');
    setLocal(3, 0, 'brigade');
    setLocal(3, 2, 'battalion');
    setLocal(3, 4, 'battalion');
    setLocal(4, 3, 'engineer');
    setLocal(4, 4, 'engineer');
    setLocal(5, 0, 'company');
    setLocal(5, 2, 'platoon');
    setLocal(5, 4, 'platoon');
    return place;
  }

  const flagSlot = seededRandom(rng) < 0.5 ? hqSlots[0] : hqSlots[1];
  const otherHq = flagSlot === hqSlots[0] ? hqSlots[1] : hqSlots[0];
  setLocal(flagSlot[0], flagSlot[1], 'flag');

  const minePool = shuffle([...backRowSlots, ...row4Slots]);
  for (let i = 0; i < 3; i++) setLocal(minePool[i][0], minePool[i][1], 'mine');
  const usedKeys = new Set<string>([
    `${flagSlot[0]},${flagSlot[1]}`,
    `${minePool[0][0]},${minePool[0][1]}`,
    `${minePool[1][0]},${minePool[1][1]}`,
    `${minePool[2][0]},${minePool[2][1]}`,
  ]);

  const nonFrontSlots = shuffle(
    [otherHq, ...backRowSlots, ...row4Slots, ...row3Slots, ...row2Slots, ...row1Slots].filter(
      ([lr, lc]) => !usedKeys.has(`${lr},${lc}`)
    )
  );
  setLocal(nonFrontSlots[0][0], nonFrontSlots[0][1], 'bomb');
  setLocal(nonFrontSlots[1][0], nonFrontSlots[1][1], 'bomb');
  usedKeys.add(`${nonFrontSlots[0][0]},${nonFrontSlots[0][1]}`);
  usedKeys.add(`${nonFrontSlots[1][0]},${nonFrontSlots[1][1]}`);

  const remainingSlots = shuffle(
    [otherHq, ...backRowSlots, ...row4Slots, ...row3Slots, ...row2Slots, ...row1Slots, ...row0Slots].filter(
      ([lr, lc]) => !usedKeys.has(`${lr},${lc}`)
    )
  );
  const remainingPieces = shuffle(
    FULL_PIECE_LIST.filter((k) => k !== 'flag' && k !== 'mine' && k !== 'bomb')
  );
  for (let i = 0; i < remainingPieces.length; i++) {
    const [lr, lc] = remainingSlots[i];
    setLocal(lr, lc, remainingPieces[i]);
  }
  return place;
}

export function createInitialBoard(
  southFormation: Record<string, PieceKind>,
  seed = 12345
): BoardState {
  const board: BoardState = {};
  for (const n of TOPOLOGY.nodeList) board[n.id] = null;

  let pieceSeq = 1;
  const applyFormation = (seat: Seat, formation: Record<string, PieceKind>) => {
    for (const [id, kind] of Object.entries(formation)) {
      board[id] = { id: `p_${seat}_${pieceSeq++}`, owner: seat, kind, revealed: false };
    }
  };

  applyFormation(0, southFormation);
  applyFormation(1, generatePresetFormation(1, 'random', seed + 202));
  return board;
}

export function getLegalMoveMap(
  board: BoardState,
  fromId: string,
  seat: Seat,
  engineerBuffActive: boolean
): Map<string, string> {
  const fromNode = TOPOLOGY.nodes[fromId];
  const piece = board[fromId];
  const moveMap = new Map<string, string>();
  if (!fromNode || !piece || piece.owner !== seat) return moveMap;
  if (!PIECE_META[piece.kind].mobile) return moveMap;
  if (fromNode.kind === 'hq') return moveMap;

  const canEnter = (targetId: string): boolean => {
    const targetNode = TOPOLOGY.nodes[targetId];
    const occ = board[targetId];
    if (!occ) return true;
    if (!isEnemy(seat, occ.owner)) return false;
    if (targetNode.kind === 'camp') return false;
    return true;
  };

  // 1. Road step (respecting 山界 — no direct edge at cols 1 & 3 between rows 5 and 6)
  for (const nb of TOPOLOGY.roadAdj[fromId] || []) {
    if (canEnter(nb) && !moveMap.has(nb)) moveMap.set(nb, fromId);
  }

  // 2. Rail travel
  if (fromNode.isRail) {
    const actsAsEngineer =
      piece.kind === 'engineer' || (engineerBuffActive && PIECE_META[piece.kind].infantry);

    if (actsAsEngineer) {
      const visited = new Set<string>([fromId]);
      const queue: string[] = [fromId];
      while (queue.length > 0) {
        const cur = queue.shift()!;
        for (const nb of TOPOLOGY.railAdj[cur] || []) {
          if (visited.has(nb)) continue;
          visited.add(nb);
          const occ = board[nb];
          if (!occ) {
            if (!moveMap.has(nb)) moveMap.set(nb, cur);
            queue.push(nb);
          } else if (isEnemy(seat, occ.owner) && TOPOLOGY.nodes[nb].kind !== 'camp') {
            if (!moveMap.has(nb)) moveMap.set(nb, cur);
          }
        }
      }
    } else {
      // Straight lines along railAdj (can cross frontline at cols 0, 2, 4 straight across!)
      const walkRail = (prevId: string, curId: string, dirType: 'row' | 'col', step: 1 | -1) => {
        const occ = board[curId];
        if (!occ) {
          if (!moveMap.has(curId)) moveMap.set(curId, prevId);
        } else {
          if (isEnemy(seat, occ.owner) && TOPOLOGY.nodes[curId].kind !== 'camp') {
            if (!moveMap.has(curId)) moveMap.set(curId, prevId);
          }
          return;
        }
        const curNode = TOPOLOGY.nodes[curId];
        for (const nb of TOPOLOGY.railAdj[curId] || []) {
          if (nb === prevId) continue;
          const nn = TOPOLOGY.nodes[nb];
          if (dirType === 'row' && nn.r === curNode.r && Math.sign(nn.c - curNode.c) === step) {
            walkRail(curId, nb, 'row', step);
            break;
          }
          if (dirType === 'col' && nn.c === curNode.c && Math.sign(nn.r - curNode.r) === step) {
            walkRail(curId, nb, 'col', step);
            break;
          }
        }
      };

      for (const nb of TOPOLOGY.railAdj[fromId] || []) {
        const nn = TOPOLOGY.nodes[nb];
        if (nn.r === fromNode.r && nn.c !== fromNode.c) {
          walkRail(fromId, nb, 'row', (nn.c > fromNode.c ? 1 : -1) as 1 | -1);
        } else if (nn.c === fromNode.c && nn.r !== fromNode.r) {
          walkRail(fromId, nb, 'col', (nn.r > fromNode.r ? 1 : -1) as 1 | -1);
        }
      }
    }
  }

  return moveMap;
}

export function getLegalMoves(
  board: BoardState,
  fromId: string,
  seat: Seat,
  engineerBuffActive: boolean
): string[] {
  return Array.from(getLegalMoveMap(board, fromId, seat, engineerBuffActive).keys());
}

export function getMoveRetreatNode(
  board: BoardState,
  fromId: string,
  toId: string,
  seat: Seat,
  engineerBuffActive: boolean
): string | null {
  return getLegalMoveMap(board, fromId, seat, engineerBuffActive).get(toId) ?? null;
}

export function hasAnyLegalMove(board: BoardState, seat: Seat, engineerBuffActive: boolean): boolean {
  for (const id of Object.keys(board)) {
    const p = board[id];
    if (p && p.owner === seat && getLegalMoves(board, id, seat, engineerBuffActive).length > 0) {
      return true;
    }
  }
  return false;
}

export interface CombatOutcome {
  result: 'attacker_wins' | 'defender_wins' | 'both_destroyed' | 'flag_captured';
  attackerDied: boolean;
  defenderDied: boolean;
  summary: string;
}

export function resolvePieceCombat(
  attacker: BoardPiece,
  defender: BoardPiece,
  attackerHasEngineerBuff: boolean,
  rankBonus = 0,
  gudingAutoKill = false
): CombatOutcome {
  const atkLabel = PIECE_META[attacker.kind].label;
  const defLabel = PIECE_META[defender.kind].label;

  if (defender.kind === 'flag') {
    return { result: 'flag_captured', attackerDied: false, defenderDied: true, summary: `${atkLabel} 扛走军旗！` };
  }
  if (attacker.kind === 'bomb' || defender.kind === 'bomb') {
    return { result: 'both_destroyed', attackerDied: true, defenderDied: true, summary: `${atkLabel} 与 ${defLabel} 同归于尽（炸弹爆破）！` };
  }
  if (defender.kind === 'mine') {
    if (attacker.kind === 'engineer' || attackerHasEngineerBuff) {
      const tag = attacker.kind === 'engineer' ? '工兵' : `✈️空降工兵(${atkLabel})`;
      return { result: 'attacker_wins', attackerDied: false, defenderDied: true, summary: `${tag} 成功排雷！` };
    }
    return { result: 'defender_wins', attackerDied: true, defenderDied: false, summary: `${atkLabel} 撞上地雷阵亡！` };
  }

  if (gudingAutoKill && PIECE_META[attacker.kind].infantry && PIECE_META[attacker.kind].rank < 7) {
    rankBonus += 1;
  }

  const atkRank = PIECE_META[attacker.kind].rank + rankBonus;
  const defRank = PIECE_META[defender.kind].rank;
  const bonusTag = rankBonus > 0 ? `(+${rankBonus}级)` : rankBonus < 0 ? `(${rankBonus}级)` : '';
  if (atkRank > defRank) {
    return { result: 'attacker_wins', attackerDied: false, defenderDied: true, summary: `${atkLabel}${bonusTag} 击败 ${defLabel}` };
  }
  if (atkRank < defRank) {
    return { result: 'defender_wins', attackerDied: true, defenderDied: false, summary: `${atkLabel}${bonusTag} 不敌 ${defLabel} 阵亡` };
  }
  return { result: 'both_destroyed', attackerDied: true, defenderDied: true, summary: `${atkLabel}${bonusTag} 与 ${defLabel} 同归于尽` };
}

/**
 * All empty nodes strictly inside `seat`'s own 30-node territory (including 行营 camps and empty HQ).
 * Returns [] when every square in own territory is occupied (piece cannot be revived!).
 */
export function getReviveEligibleNodeIds(
  board: BoardState,
  seat: Seat,
  _kind?: PieceKind
): string[] {
  return TOPOLOGY.campNodesBySeat[seat].filter((n) => !board[n.id]).map((n) => n.id);
}

/** AI default revival picker strictly inside `seat`'s own territory (prefers 行营, then back-row normal slots). */
export function findReviveNodeId(
  board: BoardState,
  seat: Seat,
  kind: PieceKind
): string | null {
  const eligibleIds = getReviveEligibleNodeIds(board, seat, kind);
  if (eligibleIds.length === 0) return null;
  const eligibleNodes = eligibleIds.map((id) => TOPOLOGY.nodes[id]);
  const emptyCamp = eligibleNodes.find((n) => n.kind === 'camp');
  if (emptyCamp) return emptyCamp.id;
  const legalNormal = eligibleNodes.filter((n) => {
    if (n.kind === 'hq' || n.kind === 'camp') return false;
    if (kind === 'mine' && (n.lr ?? 0) < 4) return false;
    if (kind === 'bomb' && (n.lr ?? 0) === 0) return false;
    return true;
  });
  if (legalNormal.length > 0) {
    legalNormal.sort((a, b) => (b.lr ?? 0) - (a.lr ?? 0));
    return legalNormal[0].id;
  }
  return eligibleIds[0];
}

export function getSeatPieceCount(board: BoardState, seat: Seat): number {
  let count = 0;
  for (const p of Object.values(board)) {
    if (p && p.owner === seat) count++;
  }
  return count;
}

export function findFlagNodeId(board: BoardState, seat: Seat): string | null {
  for (const [id, p] of Object.entries(board)) {
    if (p && p.owner === seat && p.kind === 'flag') return id;
  }
  return null;
}

export function getMissileEligibleTargets(board: BoardState, attackerSeat: Seat): string[] {
  const targets: string[] = [];
  for (const [id, p] of Object.entries(board)) {
    if (!p || !isEnemy(attackerSeat, p.owner)) continue;
    if (p.kind !== 'flag') targets.push(id);
    else if (p.revealed || getSeatPieceCount(board, p.owner) <= 1) targets.push(id);
  }
  return targets;
}

export function getOutsideCampNonFlagNodes(board: BoardState, seat: Seat): string[] {
  const res: string[] = [];
  for (const [id, p] of Object.entries(board)) {
    if (!p || p.owner !== seat || p.kind === 'flag') continue;
    if (TOPOLOGY.nodes[id]?.kind === 'camp') continue;
    res.push(id);
  }
  return res;
}

/** Camp + back-2-rows (lr >= 4) strictly immune to ALL trick damage! */
export function getTrickEligibleTargets(board: BoardState, seat: Seat): string[] {
  const res: string[] = [];
  for (const [id, p] of Object.entries(board)) {
    if (!p || p.owner !== seat || p.kind === 'flag') continue;
    const node = TOPOLOGY.nodes[id];
    if (!node || node.kind === 'camp') continue;
    if (node.ownerSeat === seat && (node.lr ?? -1) >= 4) continue;
    res.push(id);
  }
  return res;
}

export function getMobileNonFlagNodes(board: BoardState, seat: Seat): string[] {
  const res: string[] = [];
  for (const [id, p] of Object.entries(board)) {
    if (!p || p.owner !== seat) continue;
    if (PIECE_META[p.kind].mobile) res.push(id);
  }
  return res;
}

export function getNonFlagNodes(board: BoardState, seat: Seat): string[] {
  const res: string[] = [];
  for (const [id, p] of Object.entries(board)) {
    if (!p || p.owner !== seat || p.kind === 'flag') continue;
    res.push(id);
  }
  return res;
}
