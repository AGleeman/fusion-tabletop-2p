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

/**
 * Rich Chinese-style (国风) illustrated combat VFX overlay for 2P 12x5 board:
 * 杀 / 火杀 / 雷杀 / 闪 / 决斗 / 锦囊 / 桃 / 酒 / 反转
 */
export const BattleEffectOverlay: React.FC<Props> = ({ effect, officeMode }) => {
  const [active, setActive] = useState<CombatEffectEvent | null>(null);

  useEffect(() => {
    if (!effect || officeMode) {
      setActive(null);
      return;
    }
    setActive(effect);
    const t = window.setTimeout(() => setActive(null), 1350);
    return () => window.clearTimeout(t);
  }, [effect?.id, officeMode]);

  if (!active || officeMode) return null;

  const effectiveKind =
    active.kind === 'trick' && active.label.includes('决斗') ? 'duel' : active.kind;

  const fromNode = active.fromNodeId ? TOPOLOGY.nodes[active.fromNodeId] : null;
  const toNode = active.toNodeId ? TOPOLOGY.nodes[active.toNodeId] : null;
  const [x1, y1] = fromNode ? [cx(fromNode.c), cy(fromNode.r)] : SEAT_ANCHOR[active.fromSeat];
  const [x2, y2] = toNode ? [cx(toNode.c), cy(toNode.r)] : SEAT_ANCHOR[active.toSeat];
  const mx = (x1 + x2) / 2;
  const my = (y1 + y2) / 2;

  const colorMap: Record<CombatEffectEvent['kind'], string> = {
    sha: '#c82820',
    fire_sha: '#ea580c',
    thunder_sha: '#0ea5e9',
    duel: '#d97706',
    shan: '#059669',
    peach: '#e11d48',
    wine: '#d97706',
    trick: '#b45309',
    uno_reverse: '#7c3aed',
  };
  const col = colorMap[effectiveKind];

  const buildBolt = (sx: number, sy: number, ex: number, ey: number, amp = 18, seed = 1) => {
    const dx = ex - sx;
    const dy = ey - sy;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    const segs = 7;
    const pts: string[] = [`${sx},${sy}`];
    for (let i = 1; i < segs; i++) {
      const t = i / segs;
      const sign = (i + seed) % 2 === 0 ? 1 : -1;
      const mag = amp * (0.55 + ((i * 37 + seed * 13) % 10) / 15);
      pts.push(`${sx + dx * t + nx * sign * mag},${sy + dy * t + ny * sign * mag}`);
    }
    pts.push(`${ex},${ey}`);
    return pts.join(' ');
  };

  const isSelf = active.fromSeat === active.toSeat && !fromNode && !toNode;
  const slashAngle = Math.atan2(y2 - y1, x2 - x1) * (180 / Math.PI);
  const label = active.label;
  const isWanjian = effectiveKind === 'trick' && label.includes('万箭');
  const isNanman = effectiveKind === 'trick' && label.includes('南蛮');
  const isHuogong = effectiveKind === 'trick' && label.includes('火攻');
  const isJiedao = effectiveKind === 'trick' && label.includes('借刀');
  const isShandian = effectiveKind === 'trick' && label.includes('闪电');

  return (
    <svg key={active.id} viewBox={`0 0 ${VIEW_W} ${VIEW_H}`} className="vfx-overlay" pointerEvents="none">
      <defs>
        <marker id={`arrow_${active.id}`} markerWidth="10" markerHeight="10" refX="7" refY="3.5" orient="auto">
          <polygon points="0 0, 10 3.5, 0 7" fill={col} />
        </marker>
        <radialGradient id={`ink_${active.id}`} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor={col} stopOpacity="0.45" />
          <stop offset="55%" stopColor="#1c120d" stopOpacity="0.28" />
          <stop offset="100%" stopColor="#1c120d" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={`fireCore_${active.id}`} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#fef9c3" stopOpacity="1" />
          <stop offset="45%" stopColor="#fb923c" stopOpacity="0.92" />
          <stop offset="80%" stopColor="#dc2626" stopOpacity="0.55" />
          <stop offset="100%" stopColor="#7f1d1d" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={`jadeGlow_${active.id}`} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#ecfdf5" stopOpacity="0.9" />
          <stop offset="50%" stopColor="#10b981" stopOpacity="0.45" />
          <stop offset="100%" stopColor="#065f46" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`goldBlade_${active.id}`} x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="#fde68a" />
          <stop offset="45%" stopColor="#ffffff" />
          <stop offset="100%" stopColor="#94a3b8" />
        </linearGradient>
        <linearGradient id={`sealGrad_${active.id}`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#fef3c7" />
          <stop offset="50%" stopColor="#f59e0b" />
          <stop offset="100%" stopColor="#b45309" />
        </linearGradient>
      </defs>

      {!isSelf && effectiveKind !== 'thunder_sha' && effectiveKind !== 'duel' && (
        <g>
          <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={col} strokeWidth={7} strokeOpacity={0.32} strokeLinecap="round" className="vfx-beam" />
          <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={effectiveKind === 'shan' ? '#a7f3d0' : '#fef08a'} strokeWidth={2.2} strokeLinecap="round" strokeDasharray="14 8" markerEnd={`url(#arrow_${active.id})`} className="vfx-beam" />
        </g>
      )}

      {effectiveKind === 'sha' && (
        <g transform={`translate(${x2}, ${y2})`}>
          <circle r={54} fill={`url(#ink_${active.id})`} className="vfx-burst" />
          <g transform={`rotate(${isSelf ? -28 : slashAngle - 18})`} className="vfx-slash-sweep">
            <path d="M-60 22 Q0 -28 64 -14 Q12 -4 -52 34 Z" fill="#7f1d1d" opacity={0.78} />
            <path d="M-64 20 Q0 -34 68 -16 Q10 -12 -56 28 Z" fill={`url(#goldBlade_${active.id})`} />
            <path d="M-54 15 Q2 -26 58 -15" fill="none" stroke="#ef4444" strokeWidth={2.5} strokeLinecap="round" />
          </g>
          <g className="vfx-spark-burst">
            {[0, 48, 102, 165, 224, 290, 332].map((deg) => (
              <line key={deg} x1={Math.cos((deg * Math.PI) / 180) * 14} y1={Math.sin((deg * Math.PI) / 180) * 14} x2={Math.cos((deg * Math.PI) / 180) * 46} y2={Math.sin((deg * Math.PI) / 180) * 46} stroke={deg % 2 === 0 ? '#fde047' : '#ef4444'} strokeWidth={2.2} strokeLinecap="round" />
            ))}
          </g>
          <g className="vfx-slam-in">
            <rect x={-26} y={-26} width={52} height={52} rx={9} fill="rgba(127,29,29,0.92)" stroke="#fde047" strokeWidth={2.6} transform="rotate(-8)" />
            <text y={12} textAnchor="middle" fontSize="34" fontWeight="900" fill="#fef3c7" stroke="#450a0a" strokeWidth={1.2} fontFamily="KaiTi, STKaiti, serif">殺</text>
          </g>
        </g>
      )}

      {effectiveKind === 'fire_sha' && (
        <g transform={`translate(${x2}, ${y2})`}>
          <circle r={62} fill={`url(#fireCore_${active.id})`} className="vfx-burst" />
          <g className="vfx-fire">
            <path d="M0 -52 C20 -24, 36 -4, 24 22 C12 40, -12 40, -24 22 C-36 -4, -20 -24, 0 -52 Z" fill="#dc2626" opacity="0.88" />
            <path d="M0 -28 C10 -12, 14 2, 8 14 C4 22, -4 22, -8 14 C-14 2, -10 -12, 0 -28 Z" fill="#fef08a" opacity="0.95" />
          </g>
          <g className="vfx-slam-in">
            <circle r={28} fill="rgba(124,45,18,0.88)" stroke="#fde047" strokeWidth={2.6} />
            <text y={9} textAnchor="middle" fontSize="22" fontWeight="900" fill="#fef9c3" fontFamily="KaiTi, STKaiti, serif">火殺</text>
          </g>
        </g>
      )}

      {effectiveKind === 'thunder_sha' && (
        <g className="vfx-thunder">
          <polyline points={buildBolt(x1, y1, x2, y2, 18, 1)} fill="none" stroke="#bae6fd" strokeWidth={10} opacity={0.42} strokeLinecap="round" strokeLinejoin="round" />
          <polyline points={buildBolt(x1, y1, x2, y2, 18, 1)} fill="none" stroke="#0ea5e9" strokeWidth={5} strokeLinecap="round" strokeLinejoin="round" />
          <polyline points={buildBolt(x1, y1, x2, y2, 18, 1)} fill="none" stroke="#ffffff" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
          <g transform={`translate(${x2}, ${y2})`}>
            <circle r={48} fill="rgba(14,165,233,0.26)" stroke="#bae6fd" strokeWidth={2.5} strokeDasharray="8 5" />
            <g className="vfx-slam-in">
              <circle r={28} fill="rgba(12,74,110,0.9)" stroke="#7dd3fc" strokeWidth={2.6} />
              <text y={9} textAnchor="middle" fontSize="22" fontWeight="900" fill="#e0f2fe" fontFamily="KaiTi, STKaiti, serif">雷殺</text>
            </g>
          </g>
        </g>
      )}

      {effectiveKind === 'shan' && (
        <g transform={`translate(${x1}, ${y1})`}>
          <circle r={54} fill={`url(#jadeGlow_${active.id})`} className="vfx-shield-ripple" />
          <path d="M-44 8 A46 46 0 0 1 38 -22" fill="none" stroke="#a7f3d0" strokeWidth={3.5} strokeLinecap="round" className="vfx-shield-ripple" />
          <g className="vfx-slam-in">
            <polygon points="0,-32 23,-23 32,0 23,23 0,32 -23,23 -32,0 -23,-23" fill="rgba(6,78,59,0.88)" stroke="#fde68a" strokeWidth={2.6} />
            <text y={12} textAnchor="middle" fontSize="32" fontWeight="900" fill="#ecfdf5" fontFamily="KaiTi, STKaiti, serif">閃</text>
          </g>
        </g>
      )}

      {effectiveKind === 'duel' && (
        <g transform={`translate(${mx}, ${my})`}>
          <circle r={72} fill="rgba(245,158,11,0.2)" className="vfx-burst" />
          <circle r={52} fill="none" stroke="#fde047" strokeWidth={3.5} strokeDasharray="12 6" className="vfx-shield-ripple" />
          <g className="vfx-duel-left">
            <g transform="rotate(38)">
              <rect x={-10} y={-64} width={8} height={66} rx={3} fill={`url(#goldBlade_${active.id})`} stroke="#7f1d1d" strokeWidth={1.3} />
              <polygon points="-6,-76 -11,-62 -1,-62" fill="#ffffff" stroke="#7f1d1d" strokeWidth={1} />
              <rect x={-18} y={2} width={24} height={6} rx={2} fill="#d97706" />
              <rect x={-9} y={8} width={6} height={18} rx={2} fill="#7f1d1d" />
            </g>
          </g>
          <g className="vfx-duel-right">
            <g transform="rotate(-38)">
              <rect x={2} y={-64} width={8} height={66} rx={3} fill={`url(#goldBlade_${active.id})`} stroke="#1e3a8a" strokeWidth={1.3} />
              <polygon points="6,-76 1,-62 11,-62" fill="#ffffff" stroke="#1e3a8a" strokeWidth={1} />
              <rect x={-6} y={2} width={24} height={6} rx={2} fill="#d97706" />
              <rect x={3} y={8} width={6} height={18} rx={2} fill="#1e3a8a" />
            </g>
          </g>
          <g className="vfx-spark-burst">
            <polygon points="0,-24 5,-7 22,-5 8,6 13,22 0,12 -13,22 -8,6 -22,-5 -5,-7" fill="#fef08a" stroke="#ea580c" strokeWidth={1.5} />
          </g>
          <g className="vfx-slam-in">
            <rect x={-46} y={-22} width={92} height={44} rx={8} fill="rgba(42,20,10,0.92)" stroke={`url(#sealGrad_${active.id})`} strokeWidth={3} />
            <text y={11} textAnchor="middle" fontSize="30" fontWeight="900" fill="#fef3c7" fontFamily="KaiTi, STKaiti, serif">決鬥</text>
          </g>
        </g>
      )}

      {effectiveKind === 'trick' && (
        <g transform={`translate(${mx}, ${my})`}>
          <circle r={54} fill={`url(#ink_${active.id})`} className="vfx-burst" />
          {isWanjian && (
            <g className="vfx-slash-sweep">
              {[-24, 0, 24].map((dy, idx) => (
                <g key={idx} transform={`translate(0, ${dy}) rotate(-22)`}>
                  <line x1={-46} y1={0} x2={38} y2={0} stroke="#fde68a" strokeWidth={3} />
                  <polygon points="44,0 34,-5 34,5" fill="#fef08a" />
                </g>
              ))}
            </g>
          )}
          {isHuogong && <circle r={34} fill={`url(#fireCore_${active.id})`} className="vfx-fire" />}
          {isShandian && <polyline points={buildBolt(-38, -54, 18, 36, 14, 3)} fill="none" stroke="#38bdf8" strokeWidth={4} />}
          {(isNanman || isJiedao) && <circle r={42} fill="none" stroke="#fde047" strokeWidth={3} strokeDasharray="8 5" className="vfx-shield-ripple" />}
          <g className="vfx-slam-in">
            <rect x={-48} y={-20} width={96} height={40} rx={7} fill="rgba(60,34,16,0.92)" stroke="#eab308" strokeWidth={2.5} />
            <text y={8} textAnchor="middle" fontSize="22" fontWeight="900" fill="#fef3c7" fontFamily="KaiTi, STKaiti, serif">
              {isWanjian ? '萬箭齊發' : isNanman ? '南蠻入侵' : isHuogong ? '火攻' : isJiedao ? '借刀殺人' : isShandian ? '閃電' : '錦囊'}
            </text>
          </g>
        </g>
      )}

      {effectiveKind === 'peach' && (
        <g transform={`translate(${x2}, ${y2})`}>
          <circle r={42} fill="rgba(244,63,94,0.22)" stroke="#fda4af" strokeWidth={2.2} className="vfx-shield-ripple" />
          <g className="vfx-slam-in">
            <circle r={25} fill="rgba(136,19,55,0.88)" stroke="#fbcfe8" strokeWidth={2.2} />
            <text y={9} textAnchor="middle" fontSize="26" fontWeight="900" fill="#ffe4e6" fontFamily="KaiTi, STKaiti, serif">桃</text>
          </g>
        </g>
      )}

      {effectiveKind === 'wine' && (
        <g transform={`translate(${x1}, ${y1})`}>
          <circle r={42} fill="rgba(245,158,11,0.24)" stroke="#fde047" strokeWidth={2.5} strokeDasharray="6 4" className="vfx-burst" />
          <g className="vfx-slam-in">
            <circle r={25} fill="rgba(120,53,15,0.9)" stroke="#fde047" strokeWidth={2.2} />
            <text y={9} textAnchor="middle" fontSize="26" fontWeight="900" fill="#fef08a" fontFamily="KaiTi, STKaiti, serif">酒</text>
          </g>
        </g>
      )}

      {effectiveKind === 'uno_reverse' && (
        <g transform={`translate(${mx}, ${my})`}>
          <circle r={40} fill="rgba(124,58,237,0.26)" stroke="#ddd6fe" strokeWidth={2.5} className="vfx-shield-ripple" />
          <g className="vfx-slam-in">
            <circle r={26} fill="rgba(76,29,149,0.92)" stroke="#c4b5fd" strokeWidth={2.5} />
            <text y={8} textAnchor="middle" fontSize="20" fontWeight="900" fill="#f5f3ff" fontFamily="KaiTi, STKaiti, serif">反轉</text>
          </g>
        </g>
      )}

      <g transform={`translate(${VIEW_W / 2}, 26)`}>
        <rect x={-130} y={-14} width={260} height={28} rx={14} fill="rgba(18,12,10,0.9)" stroke={col} strokeWidth={1.8} />
        <text y={5} textAnchor="middle" fontSize="12" fontWeight={700} fill="#fef3c7" fontFamily="KaiTi, STKaiti, serif">
          {active.label}
        </text>
      </g>
    </svg>
  );
};
