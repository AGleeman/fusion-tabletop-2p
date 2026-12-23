import React, { useEffect, useState } from 'react';
import { CombatEffectEvent, Seat } from '../engine/types';
import { TOPOLOGY } from '../engine/boardTopology';

const CELL_X = 68;
const CELL_Y = 44;
const PAD_X = 48;
const PAD_Y = 34;
const GAP_Y = 26;
const VIEW_W = PAD_X * 2 + 4 * CELL_X;
const VIEW_H = PAD_Y * 2 + 11 * CELL_Y + GAP_Y;

const cx = (c: number) => PAD_X + c * CELL_X;
const cy = (r: number) => PAD_Y + r * CELL_Y + (r >= 6 ? GAP_Y : 0);

const SEAT_ANCHOR: Record<Seat, [number, number]> = {
  0: [cx(2), cy(10.6)],
  1: [cx(2), cy(0.4)],
};

interface Props {
  effect: CombatEffectEvent | null;
  officeMode: boolean;
}

export const BattleEffectOverlay: React.FC<Props> = ({ effect, officeMode }) => {
  const [active, setActive] = useState<CombatEffectEvent | null>(null);

  useEffect(() => {
    if (!effect || officeMode) {
      setActive(null);
      return;
    }
    setActive(effect);
    const t = window.setTimeout(() => setActive(null), 1150);
    return () => window.clearTimeout(t);
  }, [effect?.id, officeMode]);

  if (!active || officeMode) return null;

  const fromNode = active.fromNodeId ? TOPOLOGY.nodes[active.fromNodeId] : null;
  const toNode = active.toNodeId ? TOPOLOGY.nodes[active.toNodeId] : null;
  const [x1, y1] = fromNode ? [cx(fromNode.c), cy(fromNode.r)] : SEAT_ANCHOR[active.fromSeat];
  const [x2, y2] = toNode ? [cx(toNode.c), cy(toNode.r)] : SEAT_ANCHOR[active.toSeat];
  const mx = (x1 + x2) / 2;
  const my = (y1 + y2) / 2;

  const colorMap: Record<CombatEffectEvent['kind'], string> = {
    sha: '#ef4444',
    fire_sha: '#f97316',
    thunder_sha: '#38bdf8',
    shan: '#10b981',
    peach: '#f43f5e',
    wine: '#f59e0b',
    trick: '#d8b263',
    uno_reverse: '#a855f7',
  };
  const col = colorMap[active.kind];

  const boltPoints = (() => {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    const segs = 6;
    const pts: string[] = [`${x1},${y1}`];
    for (let i = 1; i < segs; i++) {
      const t = i / segs;
      const offset = (i % 2 === 0 ? 1 : -1) * 16;
      pts.push(`${x1 + dx * t + nx * offset},${y1 + dy * t + ny * offset}`);
    }
    pts.push(`${x2},${y2}`);
    return pts.join(' ');
  })();

  const isSelf = active.fromSeat === active.toSeat && !fromNode && !toNode;

  return (
    <svg key={active.id} viewBox={`0 0 ${VIEW_W} ${VIEW_H}`} className="vfx-overlay" pointerEvents="none">
      <defs>
        <marker id={`arrow_${active.id}`} markerWidth="10" markerHeight="10" refX="7" refY="3.5" orient="auto">
          <polygon points="0 0, 10 3.5, 0 7" fill={col} />
        </marker>
      </defs>

      {!isSelf && active.kind !== 'thunder_sha' && (
        <line
          x1={x1}
          y1={y1}
          x2={x2}
          y2={y2}
          stroke={col}
          strokeWidth={active.kind === 'fire_sha' ? 6.5 : 4}
          strokeLinecap="round"
          strokeDasharray="14 7"
          markerEnd={`url(#arrow_${active.id})`}
          className="vfx-beam"
        />
      )}

      {active.kind === 'thunder_sha' && (
        <g className="vfx-thunder">
          <polyline points={boltPoints} fill="none" stroke="#fef08a" strokeWidth={9} opacity={0.45} />
          <polyline points={boltPoints} fill="none" stroke="#38bdf8" strokeWidth={4.5} />
          <polyline points={boltPoints} fill="none" stroke="#ffffff" strokeWidth={2} />
          <circle cx={x2} cy={y2} r={28} fill="rgba(56,189,248,0.28)" stroke="#fef08a" strokeWidth={2.5} />
        </g>
      )}

      {active.kind === 'fire_sha' && (
        <g className="vfx-fire" transform={`translate(${x2}, ${y2})`}>
          <circle r={34} fill="rgba(239,68,68,0.28)" />
          <circle r={22} fill="rgba(249,115,22,0.55)" stroke="#fde047" strokeWidth={2.5} />
          <circle r={9} fill="#fef08a" />
        </g>
      )}

      {active.kind === 'sha' && (
        <g className="vfx-slash" transform={`translate(${x2}, ${y2})`}>
          <path d="M-26 20 Q0 -10 28 -22" fill="none" stroke="#ffffff" strokeWidth={5.5} strokeLinecap="round" />
          <path d="M-26 20 Q0 -10 28 -22" fill="none" stroke="#ef4444" strokeWidth={2.8} strokeLinecap="round" />
          <circle r={18} fill="none" stroke="#fca5a5" strokeWidth={2} />
        </g>
      )}

      {active.kind === 'shan' && (
        <g className="vfx-shield" transform={`translate(${x1}, ${y1})`}>
          <circle r={28} fill="rgba(16,185,129,0.22)" stroke="#34d399" strokeWidth={3} />
          <path d="M0 -18 L15 -11 L12 6 C9 15 0 20 0 20 C0 20 -9 15 -12 6 L-15 -11 Z" fill="rgba(52,211,153,0.45)" stroke="#d1fae5" strokeWidth={1.8} />
        </g>
      )}

      {active.kind === 'peach' && (
        <g className="vfx-shield" transform={`translate(${x2}, ${y2})`}>
          <circle r={26} fill="rgba(244,63,94,0.22)" stroke="#fda4af" strokeWidth={2.5} />
          <text y={8} textAnchor="middle" fontSize="24">🍑</text>
        </g>
      )}

      {active.kind === 'wine' && (
        <g className="vfx-fire" transform={`translate(${x1}, ${y1})`}>
          <circle r={28} fill="rgba(245,158,11,0.24)" stroke="#fde047" strokeWidth={2.5} strokeDasharray="5 3" />
        </g>
      )}

      {active.kind === 'uno_reverse' && (
        <g className="vfx-shield" transform={`translate(${mx}, ${my})`}>
          <circle r={26} fill="rgba(168,85,247,0.25)" stroke="#e9d5ff" strokeWidth={2.5} />
          <text y={8} textAnchor="middle" fontSize="22" fill="#f3e8ff" fontWeight={800}>⇄</text>
        </g>
      )}

      <g transform={`translate(${mx}, ${Math.max(24, my - 22)})`}>
        <rect x={-96} y={-13} width={192} height={24} rx={12} fill="rgba(18,12,10,0.9)" stroke={col} strokeWidth={1.5} />
        <text y={4} textAnchor="middle" fontSize="11.5" fontWeight={700} fill="#fef3c7">
          {active.label}
        </text>
      </g>
    </svg>
  );
};
