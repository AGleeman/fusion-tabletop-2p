import React, { useMemo } from 'react';
import { GameState, PIECE_META, SEAT_SHORT, Seat, isEnemy } from '../engine/types';
import {
  TOPOLOGY,
  getLegalMoves,
  getMissileEligibleTargets,
  getTrickEligibleTargets,
} from '../engine/boardTopology';
import {
  canAttackWithChess,
  canBonusAttackWithChess,
  getRemainingChessMoves,
} from '../engine/gameEngine';
import { BattleEffectOverlay } from './BattleEffectOverlay';

interface Props {
  state: GameState;
  selectedPieceNodeId: string | null;
  godView: boolean;
  officeMode: boolean;
  targetHighlightIds?: Set<string>;
  targetSourceNodeId?: string | null;
  onNodeClick: (nodeId: string) => void;
}

const CELL_X = 68;
const CELL_Y = 44;
const PAD_X = 48;
const PAD_Y = 34;
const GAP_Y = 26;
const VIEW_W = PAD_X * 2 + 4 * CELL_X;
const VIEW_H = PAD_Y * 2 + 11 * CELL_Y + GAP_Y;

const coordX = (c: number) => PAD_X + c * CELL_X;
const coordY = (r: number) => PAD_Y + r * CELL_Y + (r >= 6 ? GAP_Y : 0);

const GUOFENG_SEAT_COLORS: Record<Seat, string> = {
  0: '#a83228', // 南军 朱砂红
  1: '#264d73', // 北军 靛青蓝
};

const OFFICE_SEAT_COLORS: Record<Seat, string> = {
  0: '#475569',
  1: '#64748b',
};

const SEAT_ANCHOR: Record<Seat, [number, number]> = {
  0: [coordX(2), coordY(11)],
  1: [coordX(2), coordY(0)],
};

export const LuzhanqiBoard: React.FC<Props> = ({
  state,
  selectedPieceNodeId,
  godView,
  officeMode,
  targetHighlightIds,
  targetSourceNodeId,
  onNodeClick,
}) => {
  const isMissileMode =
    state.pendingPrompt?.kind === 'MISSILE_TARGET' && state.pendingPrompt.queue[0] === 0;
  const isPickOutsideMode =
    state.pendingPrompt?.kind === 'PICK_OUTSIDE_PIECE' && state.pendingPrompt.pickerSeat === 0;

  const missileTargets = useMemo(() => {
    if (isMissileMode) return new Set(getMissileEligibleTargets(state.board, 0));
    if (isPickOutsideMode && state.pendingPrompt?.kind === 'PICK_OUTSIDE_PIECE') {
      const tgt = state.pendingPrompt.targetSeat;
      if (tgt === 'any_enemy') {
        return new Set(getTrickEligibleTargets(state.board, 1));
      }
      return new Set(getTrickEligibleTargets(state.board, tgt));
    }
    return new Set<string>();
  }, [isMissileMode, isPickOutsideMode, state.board, state.pendingPrompt]);

  const hasTrickHighlights = Boolean(targetHighlightIds && targetHighlightIds.size > 0);
  const allowAttack = useMemo(() => canAttackWithChess(state, 0), [state]);

  const legalMoves = useMemo(() => {
    if (!selectedPieceNodeId || state.pendingPrompt || state.currentSeat !== 0 || state.turnPhase !== 'action') {
      return new Set<string>();
    }
    const p = state.players[0];
    const hasMoveQuota = getRemainingChessMoves(state, 0) > 0;
    const canBonusAttack = canBonusAttackWithChess(state, 0);
    if (!hasMoveQuota && !canBonusAttack) return new Set<string>();
    const all = getLegalMoves(state.board, selectedPieceNodeId, 0, p.engineerBuffRounds > 0);
    return new Set(hasMoveQuota ? all : all.filter((toId) => Boolean(state.board[toId])));
  }, [selectedPieceNodeId, state]);

  const edges = useMemo(() => {
    const roadLines: Array<{ x1: number; y1: number; x2: number; y2: number; key: string }> = [];
    const railLines: Array<{ x1: number; y1: number; x2: number; y2: number; key: string }> = [];
    const seenRoad = new Set<string>();
    const seenRail = new Set<string>();

    for (const node of TOPOLOGY.nodeList) {
      for (const nb of TOPOLOGY.roadAdj[node.id] || []) {
        const key = [node.id, nb].sort().join('|');
        if (seenRoad.has(key)) continue;
        seenRoad.add(key);
        const t = TOPOLOGY.nodes[nb];
        roadLines.push({ key, x1: coordX(node.c), y1: coordY(node.r), x2: coordX(t.c), y2: coordY(t.r) });
      }
      for (const nb of TOPOLOGY.railAdj[node.id] || []) {
        const key = [node.id, nb].sort().join('|');
        if (seenRail.has(key)) continue;
        seenRail.add(key);
        const t = TOPOLOGY.nodes[nb];
        railLines.push({ key, x1: coordX(node.c), y1: coordY(node.r), x2: coordX(t.c), y2: coordY(t.r) });
      }
    }
    return { roadLines, railLines };
  }, []);

  const palette = officeMode ? OFFICE_SEAT_COLORS : GUOFENG_SEAT_COLORS;
  const engineerBuff = state.players[0].engineerBuffRounds > 0;
  const lastMissile = state.lastMissile;
  const showMissileAnim = lastMissile && !officeMode && Date.now() - lastMissile.timestamp < 1400;
  const riverY = (coordY(5) + coordY(6)) / 2;

  return (
    <div className={`board-wrap board-2p-wrap ${isMissileMode || isPickOutsideMode || hasTrickHighlights ? 'missile-cursor' : ''}`}>
      <svg viewBox={`0 0 ${VIEW_W} ${VIEW_H}`} className="lzq-svg lzq-svg-2p">
        <rect
          x={0}
          y={0}
          width={VIEW_W}
          height={VIEW_H}
          rx={12}
          fill={officeMode ? '#f8fafc' : '#e7dac0'}
          stroke={officeMode ? '#cbd5e1' : '#cfa454'}
          strokeWidth={officeMode ? 2 : 5}
        />
        {!officeMode && (
          <rect
            x={8}
            y={8}
            width={VIEW_W - 16}
            height={VIEW_H - 16}
            rx={8}
            fill="none"
            stroke="#8a6536"
            strokeWidth={1.5}
          />
        )}

        {/* Territory shading */}
        <rect
          x={coordX(0) - 30}
          y={coordY(0) - 22}
          width={4 * CELL_X + 60}
          height={5 * CELL_Y + 44}
          rx={8}
          fill={officeMode ? '#eef2f6' : 'rgba(38,77,115,0.09)'}
        />
        <rect
          x={coordX(0) - 30}
          y={coordY(6) - 22}
          width={4 * CELL_X + 60}
          height={5 * CELL_Y + 44}
          rx={8}
          fill={officeMode ? '#eef2f6' : 'rgba(168,50,40,0.09)'}
        />

        {/* Roads */}
        {edges.roadLines.map((l) => (
          <line
            key={`rd_${l.key}`}
            x1={l.x1}
            y1={l.y1}
            x2={l.x2}
            y2={l.y2}
            stroke={officeMode ? '#cbd5e1' : '#8b7355'}
            strokeWidth={1.8}
          />
        ))}

        {/* Railways */}
        {edges.railLines.map((l) => (
          <g key={`rl_${l.key}`}>
            <line
              x1={l.x1}
              y1={l.y1}
              x2={l.x2}
              y2={l.y2}
              stroke={officeMode ? '#64748b' : '#4a3b2c'}
              strokeWidth={4.6}
              strokeLinecap="round"
            />
            <line
              x1={l.x1}
              y1={l.y1}
              x2={l.x2}
              y2={l.y2}
              stroke={officeMode ? '#f8fafc' : '#efe3cb'}
              strokeWidth={2}
              strokeDasharray="6 4"
            />
          </g>
        ))}

        {/* Frontline 山界 mountain dividers */}
        {TOPOLOGY.mountainGaps.map((m, idx) => (
          <g key={idx} transform={`translate(${coordX(m.c)}, ${riverY})`}>
            <rect
              x={-24}
              y={-12}
              width={48}
              height={24}
              rx={5}
              fill={officeMode ? '#e2e8f0' : '#6c584c'}
              stroke={officeMode ? '#94a3b8' : '#3a2d24'}
              strokeWidth={1.5}
            />
            <text
              y={4}
              textAnchor="middle"
              fontSize={11}
              fontWeight={800}
              fill={officeMode ? '#334155' : '#fef3c7'}
            >
              山界
            </text>
          </g>
        ))}

        {/* Seat banners */}
        <text x={coordX(2)} y={coordY(0) - 18} textAnchor="middle" className="board-seat-tag">
          北军（AI）
        </text>
        <text x={coordX(2)} y={coordY(11) + 27} textAnchor="middle" className="board-seat-tag">
          南军（我方）
        </text>

        {/* Nodes & Pieces */}
        {TOPOLOGY.nodeList.map((node) => {
          const x = coordX(node.c);
          const y = coordY(node.r);
          const piece = state.board[node.id];
          const isSelected = selectedPieceNodeId === node.id;
          const isLegal = legalMoves.has(node.id);
          const isMissileTgt = missileTargets.has(node.id);
          const isTrickTgt = Boolean(targetHighlightIds?.has(node.id));
          const isTrickSrc = targetSourceNodeId === node.id;
          const isLastCombat = state.lastCombatNodeId === node.id;
          const isEnemyTarget = Boolean(piece && isEnemy(0, piece.owner));

          const showFace = !piece ? false : godView || piece.owner === 0 || piece.revealed;

          return (
            <g
              key={node.id}
              transform={`translate(${x}, ${y})`}
              onClick={() => onNodeClick(node.id)}
              style={{ cursor: piece || isLegal || isMissileTgt || isTrickTgt ? 'pointer' : 'default' }}
            >
              {node.kind === 'camp' && (
                <circle
                  r={17}
                  fill={officeMode ? '#e2e8f0' : '#f3e7ce'}
                  stroke={officeMode ? '#94a3b8' : '#a83228'}
                  strokeWidth={2.2}
                />
              )}
              {node.kind === 'hq' && (
                <polygon
                  points="-22,-14 22,-14 18,14 0,18 -18,14"
                  fill={officeMode ? '#e2e8f0' : '#4a2c18'}
                  stroke={officeMode ? '#64748b' : '#d8b263'}
                  strokeWidth={2.4}
                />
              )}
              {node.kind === 'normal' && (
                <rect
                  x={-22}
                  y={-13}
                  width={44}
                  height={26}
                  rx={4}
                  fill={officeMode ? '#ffffff' : '#f3e8cf'}
                  stroke={isLastCombat ? '#c2410c' : officeMode ? '#cbd5e1' : '#8b7355'}
                  strokeWidth={isLastCombat ? 2.4 : 1.2}
                />
              )}

              {isLegal && !piece && (
                <circle
                  r={10}
                  fill={engineerBuff ? 'rgba(56,189,248,0.45)' : 'rgba(52,211,153,0.45)'}
                  stroke={engineerBuff ? '#38bdf8' : '#34d399'}
                  strokeWidth={2.2}
                />
              )}

              {piece && (
                <g>
                  <rect
                    x={-24}
                    y={-14}
                    width={48}
                    height={28}
                    rx={5}
                    fill={
                      showFace
                        ? officeMode
                          ? '#f1f5f9'
                          : palette[piece.owner]
                        : officeMode
                          ? '#cbd5e1'
                          : '#2b3a40'
                    }
                    stroke={
                      isMissileTgt || isTrickTgt
                        ? '#ef4444'
                        : isTrickSrc || isSelected
                          ? '#fde047'
                          : isLegal && isEnemyTarget
                            ? allowAttack
                              ? '#fb7185'
                              : '#f59e0b'
                            : officeMode
                              ? '#475569'
                              : '#e2e8f0'
                    }
                    strokeWidth={isSelected || isMissileTgt || isTrickTgt || isTrickSrc || (isLegal && isEnemyTarget) ? 3 : 1.3}
                    strokeDasharray={isLegal && isEnemyTarget && !allowAttack ? '4 2' : undefined}
                    className={!officeMode && (isMissileTgt || isTrickTgt) ? 'pulse-target' : undefined}
                  />
                  {officeMode && (
                    <rect x={-23} y={-13} width={46} height={4} rx={1} fill={palette[piece.owner]} />
                  )}
                  <text
                    y={4}
                    textAnchor="middle"
                    fontSize={showFace ? 12.5 : 11}
                    fontWeight={700}
                    fill={officeMode ? '#1e293b' : showFace ? '#ffffff' : '#cbd5e1'}
                    style={{ userSelect: 'none', pointerEvents: 'none' }}
                  >
                    {showFace
                      ? officeMode
                        ? `${SEAT_SHORT[piece.owner]}${PIECE_META[piece.kind].short}`
                        : PIECE_META[piece.kind].label
                      : `${SEAT_SHORT[piece.owner]}暗`}
                  </text>
                  {piece.revealed && isEnemy(0, piece.owner) && !officeMode && (
                    <circle cx={19} cy={-10} r={3.2} fill="#fde047" />
                  )}
                  {isLegal && isEnemyTarget && (
                    <text x={18} y={-8} fontSize={10} fill={allowAttack ? '#fef08a' : '#fdba74'} textAnchor="middle" pointerEvents="none">
                      {allowAttack ? '⚔' : '↩'}
                    </text>
                  )}
                </g>
              )}

              {(isMissileTgt || isTrickTgt) && (
                <g pointerEvents="none">
                  <rect x={-27} y={-17} width={54} height={34} rx={6} fill="none" stroke="#ef4444" strokeWidth={1.8} strokeDasharray="4 3" />
                </g>
              )}
              {isTrickSrc && (
                <g pointerEvents="none">
                  <rect x={-27} y={-17} width={54} height={34} rx={6} fill="none" stroke="#fde047" strokeWidth={2.2} />
                </g>
              )}
            </g>
          );
        })}

        {/* Missile Flight Animation */}
        {showMissileAnim && lastMissile && TOPOLOGY.nodes[lastMissile.targetNodeId] && (() => {
          const [sx, sy] = SEAT_ANCHOR[lastMissile.fromSeat];
          const tn = TOPOLOGY.nodes[lastMissile.targetNodeId];
          const tx = coordX(tn.c);
          const ty = coordY(tn.r);
          return (
            <g pointerEvents="none" className="missile-fx">
              <line x1={sx} y1={sy} x2={tx} y2={ty} stroke="#fb923c" strokeWidth={3} strokeDasharray="8 6" />
              <circle cx={tx} cy={ty} r={24} fill="rgba(239,68,68,0.35)" stroke="#fbbf24" strokeWidth={3} />
              <text x={tx} y={ty - 24} textAnchor="middle" fill="#fef08a" fontSize={12} fontWeight={700}>
                💥 {lastMissile.destroyedLabel}
              </text>
            </g>
          );
        })()}
      </svg>

      <BattleEffectOverlay effect={state.lastEffect} officeMode={officeMode} />
    </div>
  );
};
