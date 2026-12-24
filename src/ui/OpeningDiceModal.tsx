import React, { useCallback, useEffect, useRef, useState } from 'react';
import { OpeningDiceInfo, SEAT_NAMES, SEAT_SHORT, Seat } from '../engine/types';
import { sfx } from './sound';

interface Props {
  officeMode: boolean;
  onComplete: (result: OpeningDiceInfo) => void;
}

interface DieBody {
  x: number;
  y: number;
  vx: number;
  vy: number;
  z: number;
  vz: number;
  angle: number;
  omega: number;
  face: number;
  rollAccum: number;
}

interface ImpactRing {
  x: number;
  y: number;
  r: number;
  alpha: number;
}

const W = 480;
const H = 264;
const PAD = 20;
const DIE_R = 22;

const PIP_LAYOUTS: Record<number, Array<[number, number]>> = {
  1: [[0, 0]],
  2: [[-0.5, -0.5], [0.5, 0.5]],
  3: [[-0.52, -0.52], [0, 0], [0.52, 0.52]],
  4: [[-0.48, -0.48], [0.48, -0.48], [-0.48, 0.48], [0.48, 0.48]],
  5: [[-0.5, -0.5], [0.5, -0.5], [0, 0], [-0.5, 0.5], [0.5, 0.5]],
  6: [[-0.5, -0.55], [0.5, -0.55], [-0.5, 0], [0.5, 0], [-0.5, 0.55], [0.5, 0.55]],
};

function makeInitialDice(): [DieBody, DieBody] {
  return [
    { x: W * 0.38, y: H * 0.52, vx: 0, vy: 0, z: 0, vz: 0, angle: -0.18, omega: 0, face: 6, rollAccum: 0 },
    { x: W * 0.62, y: H * 0.48, vx: 0, vy: 0, z: 0, vz: 0, angle: 0.22, omega: 0, face: 5, rollAccum: 0 },
  ];
}

function randomFace(): number {
  return 1 + Math.floor(Math.random() * 6);
}

export const OpeningDiceModal: React.FC<Props> = ({ officeMode, onComplete }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const diceRef = useRef<[DieBody, DieBody]>(makeInitialDice());
  const ringsRef = useRef<ImpactRing[]>([]);
  const shakeRef = useRef(0);
  const rafRef = useRef<number | null>(null);
  const rollingRef = useRef(false);
  const chargingRef = useRef(false);
  const chargeDirRef = useRef(1);
  const powerRef = useRef(0.6);
  const dragRef = useRef<{ active: boolean; sx: number; sy: number; cx: number; cy: number }>({
    active: false,
    sx: 0,
    sy: 0,
    cx: 0,
    cy: 0,
  });

  const [contenders, setContenders] = useState<Seat[]>([0, 1]);
  const [queueIdx, setQueueIdx] = useState(0);
  const [roundNum, setRoundNum] = useState(1);
  const [dicePairs, setDicePairs] = useState<[[number, number], [number, number]]>([
    [0, 0], [0, 0],
  ]);
  const [rolls, setRolls] = useState<[number, number]>([0, 0]);
  const [winnerSeat, setWinnerSeat] = useState<Seat | null>(null);
  const [isRolling, setIsRolling] = useState(false);
  const [chargePower, setChargePower] = useState(0.6);
  const [isCharging, setIsCharging] = useState(false);
  const [tieNotice, setTieNotice] = useState<string | null>(null);

  const activeSeat: Seat | null = winnerSeat !== null ? null : (contenders[queueIdx] ?? null);

  // Refs for latest callback inside physics loop
  const finishRollRef = useRef<(d1: number, d2: number) => void>(() => {});
  finishRollRef.current = (d1: number, d2: number) => {
    if (activeSeat === null) return;
    const nextPairs = dicePairs.map((p) => [...p] as [number, number]) as [
      [number, number], [number, number]
    ];
    const nextRolls = [...rolls] as [number, number];
    nextPairs[activeSeat] = [d1, d2];
    nextRolls[activeSeat] = d1 + d2;
    setDicePairs(nextPairs);
    setRolls(nextRolls);
    setIsRolling(false);

    if (queueIdx + 1 < contenders.length) {
      setQueueIdx(queueIdx + 1);
      return;
    }

    // Round complete — check highest unique roller
    const maxRoll = Math.max(...contenders.map((s) => nextRolls[s]));
    const top = contenders.filter((s) => nextRolls[s] === maxRoll);
    if (top.length === 1) {
      setTieNotice(null);
      setWinnerSeat(top[0]);
    } else {
      setTieNotice(`最高 ${maxRoll} 点平局！${top.map((s) => `${SEAT_SHORT[s]}军`).join('、')}进入加赛重掷！`);
      setContenders(top);
      setQueueIdx(0);
      setRoundNum((r) => r + 1);
    }
  };

  const launchDice = useCallback((power01: number, dirX?: number, dirY?: number) => {
    if (rollingRef.current || activeSeat === null) return;
    const p = Math.min(1, Math.max(0.22, power01));
    const speed = 5.5 + p * 12.5;
    let ux = dirX ?? 1;
    let uy = dirY ?? (Math.random() - 0.5) * 0.65;
    const len = Math.hypot(ux, uy) || 1;
    ux /= len;
    uy /= len;

    // Slight converging angle so dice collide vigorously inside the tray!
    const perpX = -uy;
    const perpY = ux;
    const startCenterX = W * 0.5 - ux * 115;
    const startCenterY = H * 0.5 - uy * 68;
    const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

    diceRef.current = [
      {
        x: clamp(startCenterX + perpX * 26, PAD + DIE_R + 4, W - PAD - DIE_R - 4),
        y: clamp(startCenterY + perpY * 26, PAD + DIE_R + 4, H - PAD - DIE_R - 4),
        vx: ux * speed + perpX * (-0.8 - Math.random() * 1.1) * (0.6 + p * 0.7),
        vy: uy * speed + perpY * (-0.8 - Math.random() * 1.1) * (0.6 + p * 0.7),
        z: 18 + p * 34,
        vz: 3.4 + p * 5.2,
        angle: Math.random() * Math.PI * 2,
        omega: (Math.random() > 0.5 ? 1 : -1) * (0.18 + p * 0.42),
        face: randomFace(),
        rollAccum: 0,
      },
      {
        x: clamp(startCenterX - perpX * 26, PAD + DIE_R + 4, W - PAD - DIE_R - 4),
        y: clamp(startCenterY - perpY * 26, PAD + DIE_R + 4, H - PAD - DIE_R - 4),
        vx: ux * (speed * (0.94 + Math.random() * 0.14)) + perpX * (0.8 + Math.random() * 1.1) * (0.6 + p * 0.7),
        vy: uy * (speed * (0.94 + Math.random() * 0.14)) + perpY * (0.8 + Math.random() * 1.1) * (0.6 + p * 0.7),
        z: 16 + p * 30,
        vz: 3.0 + p * 4.8,
        angle: Math.random() * Math.PI * 2,
        omega: (Math.random() > 0.5 ? 1 : -1) * (0.18 + p * 0.42),
        face: randomFace(),
        rollAccum: 0,
      },
    ];
    shakeRef.current = officeMode ? 0 : 2.5 + p * 4;
    rollingRef.current = true;
    setIsRolling(true);
    sfx.diceLaunch();
  }, [activeSeat, officeMode]);

  // Auto-roll AI contenders smoothly
  useEffect(() => {
    if (winnerSeat !== null || activeSeat === null || activeSeat === 0 || isRolling) return;
    const t = window.setTimeout(() => {
      const aiPower = 0.45 + Math.random() * 0.48;
      const angle = (Math.random() - 0.5) * 1.2 + (activeSeat === 1 ? Math.PI : activeSeat === 2 ? Math.PI * 0.5 : 0);
      launchDice(aiPower, Math.cos(angle), Math.sin(angle));
    }, 360);
    return () => window.clearTimeout(t);
  }, [winnerSeat, activeSeat, isRolling, launchDice]);

  // Charging bar oscillator + keyboard Spacebar support for Seat 0
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || winnerSeat !== null || activeSeat !== 0 || rollingRef.current) return;
      e.preventDefault();
      if (!chargingRef.current) {
        chargingRef.current = true;
        setIsCharging(true);
        powerRef.current = 0.22;
        chargeDirRef.current = 1;
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || !chargingRef.current) return;
      e.preventDefault();
      chargingRef.current = false;
      setIsCharging(false);
      launchDice(powerRef.current);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [winnerSeat, activeSeat, launchDice]);

  // 60fps physics & Canvas render loop
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let lastTime = performance.now();

    const drawDie = (d: DieBody) => {
      const scale = 1 + Math.min(0.28, d.z * 0.008);
      const half = DIE_R * 0.86;

      // Ground shadow (softens & drifts as die bounces higher)
      ctx.save();
      ctx.translate(d.x + d.z * 0.24, d.y + 6 + d.z * 0.34);
      ctx.rotate(d.angle);
      ctx.fillStyle = officeMode
        ? `rgba(15,23,42,${Math.max(0.08, 0.24 - d.z * 0.003)})`
        : `rgba(12,6,2,${Math.max(0.12, 0.45 - d.z * 0.005)})`;
      ctx.beginPath();
      ctx.roundRect(-half, -half, half * 2, half * 2, 7);
      ctx.fill();
      ctx.restore();

      // Ivory die body
      ctx.save();
      ctx.translate(d.x, d.y - d.z * 0.6);
      ctx.rotate(d.angle);
      ctx.scale(scale, scale);

      const grad = ctx.createLinearGradient(-half, -half, half, half);
      if (officeMode) {
        grad.addColorStop(0, '#ffffff');
        grad.addColorStop(1, '#e2e8f0');
      } else {
        grad.addColorStop(0, '#fffdf5');
        grad.addColorStop(0.7, '#f2e6cb');
        grad.addColorStop(1, '#d9c398');
      }
      ctx.fillStyle = grad;
      ctx.strokeStyle = officeMode ? '#475569' : '#7a5a2d';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(-half, -half, half * 2, half * 2, 7);
      ctx.fill();
      ctx.stroke();

      // Subtle glossy highlight
      if (!officeMode) {
        ctx.fillStyle = 'rgba(255,255,255,0.45)';
        ctx.beginPath();
        ctx.roundRect(-half + 3, -half + 3, half * 1.4, half * 0.42, 4);
        ctx.fill();
      }

      // Pips (traditional Chinese red 1 and 4)
      const pips = PIP_LAYOUTS[d.face] || PIP_LAYOUTS[1];
      const pipR = d.face === 1 ? 5.2 : 3.2;
      ctx.fillStyle = officeMode
        ? '#1e293b'
        : d.face === 1 || d.face === 4
          ? '#b91c1c'
          : '#1f2937';
      for (const [px, py] of pips) {
        ctx.beginPath();
        ctx.arc(px * half * 1.15, py * half * 1.15, pipR, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    };

    const tick = (now: number) => {
      const dt = Math.min(2, (now - lastTime) / 16.667);
      lastTime = now;

      // Update charging meter
      if (chargingRef.current) {
        powerRef.current += chargeDirRef.current * 0.022 * dt;
        if (powerRef.current >= 1) {
          powerRef.current = 1;
          chargeDirRef.current = -1;
        } else if (powerRef.current <= 0.2) {
          powerRef.current = 0.2;
          chargeDirRef.current = 1;
        }
        setChargePower(powerRef.current);
      }

      // Step physics
      if (rollingRef.current) {
        const [a, b] = diceRef.current;
        for (const d of [a, b]) {
          d.x += d.vx * dt;
          d.y += d.vy * dt;
          d.angle += d.omega * dt;

          // Gravity & floor bounce
          d.vz -= 0.42 * dt;
          d.z += d.vz * dt;
          if (d.z <= 0) {
            d.z = 0;
            if (Math.abs(d.vz) > 1.25) {
              const impact = Math.min(1, Math.abs(d.vz) / 8);
              d.vz = -d.vz * 0.54;
              d.omega += (Math.random() - 0.5) * 0.22 * impact;
              if (impact > 0.2) d.face = randomFace();
              if (!officeMode) shakeRef.current = Math.max(shakeRef.current, impact * 3);
              sfx.diceHit(impact * 0.8);
            } else {
              d.vz = 0;
            }
          }

          // Friction (stronger when touching tray floor)
          const drag = d.z === 0 ? Math.pow(0.955, dt) : Math.pow(0.992, dt);
          d.vx *= drag;
          d.vy *= drag;
          d.omega *= d.z === 0 ? Math.pow(0.94, dt) : Math.pow(0.99, dt);

          // Flip face while spinning rapidly
          const spd = Math.hypot(d.vx, d.vy);
          d.rollAccum += (spd * 0.2 + Math.abs(d.omega) * 2.2) * dt;
          if (d.rollAccum > 5.5 && (spd > 1.4 || d.z > 2)) {
            d.face = randomFace();
            d.rollAccum = 0;
          }

          // Wall rebounds
          const minX = PAD + DIE_R;
          const maxX = W - PAD - DIE_R;
          const minY = PAD + DIE_R;
          const maxY = H - PAD - DIE_R;
          let hitWall = 0;
          if (d.x < minX) {
            d.x = minX;
            hitWall = Math.abs(d.vx);
            d.vx = Math.abs(d.vx) * 0.76;
          } else if (d.x > maxX) {
            d.x = maxX;
            hitWall = Math.abs(d.vx);
            d.vx = -Math.abs(d.vx) * 0.76;
          }
          if (d.y < minY) {
            d.y = minY;
            hitWall = Math.max(hitWall, Math.abs(d.vy));
            d.vy = Math.abs(d.vy) * 0.76;
          } else if (d.y > maxY) {
            d.y = maxY;
            hitWall = Math.max(hitWall, Math.abs(d.vy));
            d.vy = -Math.abs(d.vy) * 0.76;
          }
          if (hitWall > 0.8) {
            const intensity = Math.min(1, hitWall / 12);
            d.omega = -d.omega * 0.72 + (Math.random() - 0.5) * 0.28;
            d.face = randomFace();
            if (!officeMode) shakeRef.current = Math.max(shakeRef.current, intensity * 4.5);
            ringsRef.current.push({ x: d.x, y: d.y, r: 8, alpha: 0.45 * intensity });
            sfx.diceHit(intensity);
          }
        }

        // Die-to-die 2D elastic collision!
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dist = Math.hypot(dx, dy);
        const minDist = DIE_R * 2;
        if (dist > 0.001 && dist < minDist) {
          const nx = dx / dist;
          const ny = dy / dist;
          const overlap = (minDist - dist) * 0.5;
          a.x -= nx * overlap;
          a.y -= ny * overlap;
          b.x += nx * overlap;
          b.y += ny * overlap;

          const rvx = b.vx - a.vx;
          const rvy = b.vy - a.vy;
          const vn = rvx * nx + rvy * ny;
          if (vn < 0) {
            const e = 0.84;
            const j = (-(1 + e) * vn) / 2;
            a.vx -= j * nx;
            a.vy -= j * ny;
            b.vx += j * nx;
            b.vy += j * ny;

            // Tangential spin exchange on impact
            const tx = -ny;
            const ty = nx;
            const vt = rvx * tx + rvy * ty;
            a.omega += vt * 0.04;
            b.omega -= vt * 0.04;

            const impact = Math.min(1, Math.abs(vn) / 10);
            if (impact > 0.16) {
              a.face = randomFace();
              b.face = randomFace();
              a.vz = Math.max(a.vz, impact * 2.6);
              b.vz = Math.max(b.vz, impact * 2.6);
            }
            if (!officeMode) shakeRef.current = Math.max(shakeRef.current, impact * 5.2);
            ringsRef.current.push({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, r: 10, alpha: 0.72 });
            sfx.diceHit(Math.max(0.35, impact));
          }
        }

        // Rest check
        const stopped =
          Math.hypot(a.vx, a.vy) < 0.18 &&
          Math.hypot(b.vx, b.vy) < 0.18 &&
          a.z === 0 &&
          b.z === 0 &&
          Math.abs(a.vz) < 0.2 &&
          Math.abs(b.vz) < 0.2;
        if (stopped) {
          a.vx = 0; a.vy = 0; a.omega = 0;
          b.vx = 0; b.vy = 0; b.omega = 0;
          rollingRef.current = false;
          finishRollRef.current(a.face, b.face);
        }
      }

      // Decay tray shake & collision rings
      if (shakeRef.current > 0.05) shakeRef.current *= 0.85;
      else shakeRef.current = 0;
      ringsRef.current = ringsRef.current
        .map((r) => ({ ...r, r: r.r + 2.2 * dt, alpha: r.alpha - 0.045 * dt }))
        .filter((r) => r.alpha > 0.02);

      // Render wooden / slate dice tray
      ctx.save();
      if (shakeRef.current > 0 && !officeMode) {
        ctx.translate(
          (Math.random() - 0.5) * shakeRef.current * 1.4,
          (Math.random() - 0.5) * shakeRef.current * 1.4
        );
      }

      // Outer rim
      ctx.fillStyle = officeMode ? '#cbd5e1' : '#3d2412';
      ctx.beginPath();
      ctx.roundRect(0, 0, W, H, 16);
      ctx.fill();

      // Inner felt / board
      const innerGrad = ctx.createRadialGradient(W / 2, H / 2, 24, W / 2, H / 2, 240);
      if (officeMode) {
        innerGrad.addColorStop(0, '#f8fafc');
        innerGrad.addColorStop(1, '#e2e8f0');
      } else {
        innerGrad.addColorStop(0, '#2e593d');
        innerGrad.addColorStop(0.7, '#1d3b29');
        innerGrad.addColorStop(1, '#12261b');
      }
      ctx.fillStyle = innerGrad;
      ctx.strokeStyle = officeMode ? '#94a3b8' : '#cfa454';
      ctx.lineWidth = officeMode ? 2 : 3.5;
      ctx.beginPath();
      ctx.roundRect(PAD - 4, PAD - 4, W - (PAD - 4) * 2, H - (PAD - 4) * 2, 12);
      ctx.fill();
      ctx.stroke();

      // Subtle center medallion
      if (!officeMode) {
        ctx.strokeStyle = 'rgba(207,164,84,0.22)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(W / 2, H / 2, 56, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Impact rings
      for (const ring of ringsRef.current) {
        ctx.strokeStyle = officeMode
          ? `rgba(71,85,105,${ring.alpha})`
          : `rgba(253,224,71,${ring.alpha})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(ring.x, ring.y, ring.r, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Slingshot drag arrow
      const drag = dragRef.current;
      if (drag.active) {
        const dx = drag.sx - drag.cx;
        const dy = drag.sy - drag.cy;
        const dist = Math.min(180, Math.hypot(dx, dy));
        const pct = Math.round(Math.min(1, dist / 150) * 100);
        ctx.strokeStyle = officeMode ? '#334155' : '#fde047';
        ctx.lineWidth = 3;
        ctx.setLineDash([7, 5]);
        ctx.beginPath();
        ctx.moveTo(drag.sx, drag.sy);
        ctx.lineTo(drag.sx + dx * 0.85, drag.sy + dy * 0.85);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = officeMode ? '#0f172a' : '#fef08a';
        ctx.font = 'bold 13px sans-serif';
        ctx.fillText(`力度 ${pct}%`, drag.sx + 10, drag.sy - 10);
      }

      // Draw dice sorted by z height
      const sorted = [...diceRef.current].sort((d1, d2) => d1.z - d2.z);
      for (const d of sorted) drawDie(d);
      ctx.restore();

      rafRef.current = window.requestAnimationFrame(tick);
    };

    rafRef.current = window.requestAnimationFrame(tick);
    return () => {
      if (rafRef.current) window.cancelAnimationFrame(rafRef.current);
    };
  }, [officeMode]);

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (winnerSeat !== null || activeSeat !== 0 || isRolling) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * W;
    const y = ((e.clientY - rect.top) / rect.height) * H;
    dragRef.current = { active: true, sx: x, sy: y, cx: x, cy: y };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dragRef.current.active) return;
    const rect = e.currentTarget.getBoundingClientRect();
    dragRef.current.cx = ((e.clientX - rect.left) / rect.width) * W;
    dragRef.current.cy = ((e.clientY - rect.top) / rect.height) * H;
    const dist = Math.hypot(dragRef.current.sx - dragRef.current.cx, dragRef.current.sy - dragRef.current.cy);
    setChargePower(Math.min(1, Math.max(0.22, dist / 150)));
  };

  const handleCanvasPointerUp = () => {
    if (!dragRef.current.active) return;
    const { sx, sy, cx, cy } = dragRef.current;
    dragRef.current.active = false;
    const dx = sx - cx;
    const dy = sy - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > 14) {
      launchDice(Math.min(1, dist / 150), dx, dy);
    } else {
      launchDice(0.55 + Math.random() * 0.25);
    }
  };

  const handleChargeDown = () => {
    if (winnerSeat !== null || activeSeat !== 0 || rollingRef.current) return;
    chargingRef.current = true;
    setIsCharging(true);
    powerRef.current = 0.22;
    chargeDirRef.current = 1;
  };

  const handleChargeUp = () => {
    if (!chargingRef.current) return;
    chargingRef.current = false;
    setIsCharging(false);
    launchDice(powerRef.current);
  };

  const handleSkipAi = () => {
    if (winnerSeat !== null) return;
    rollingRef.current = false;
    setIsRolling(false);
    const nextPairs = dicePairs.map((p) => [...p] as [number, number]) as [
      [number, number], [number, number]
    ];
    const nextRolls = [...rolls] as [number, number];
    for (let i = queueIdx; i < contenders.length; i++) {
      const s = contenders[i];
      const d1 = randomFace();
      const d2 = randomFace();
      nextPairs[s] = [d1, d2];
      nextRolls[s] = d1 + d2;
    }
    setDicePairs(nextPairs);
    setRolls(nextRolls);
    const maxRoll = Math.max(...contenders.map((s) => nextRolls[s]));
    const top = contenders.filter((s) => nextRolls[s] === maxRoll);
    if (top.length === 1) {
      setTieNotice(null);
      setWinnerSeat(top[0]);
    } else {
      setTieNotice(`最高 ${maxRoll} 点平局！${top.map((s) => `${SEAT_SHORT[s]}军`).join('、')}进入加赛重掷！`);
      setContenders(top);
      setQueueIdx(0);
      setRoundNum((r) => r + 1);
    }
  };

  const powerPct = Math.round(chargePower * 100);
  const powerLabel = powerPct < 45 ? '轻抛' : powerPct < 78 ? '稳力' : '猛掷';

  return (
    <div className="modal-backdrop">
      <div className="modal-card dice-physics-modal">
        <h2>🎲 开局掷骰定先手 {roundNum > 1 ? `（加赛第 ${roundNum} 轮）` : ''}</h2>
        <p className="dice-note">
          {winnerSeat !== null
            ? `${SEAT_SHORT[winnerSeat]}军点数最大（${rolls[winnerSeat]}点），率先开始第 1 回合！`
            : activeSeat === 0
              ? '按住下方按钮（或空格键）蓄力松手掷骰，或直接在骰盘中拖拽弹射！'
              : `正在等待 ${SEAT_NAMES[activeSeat!]} 掷骰…`}
        </p>
        {tieNotice && <div className="dice-tie-banner">{tieNotice}</div>}

        <div className="dice-canvas-wrap">
          <canvas
            ref={canvasRef}
            width={W}
            height={H}
            style={{ touchAction: 'none' }}
            className={`dice-canvas ${activeSeat === 0 && !isRolling && winnerSeat === null ? 'interactive' : ''}`}
            onPointerDown={handleCanvasPointerDown}
            onPointerMove={handleCanvasPointerMove}
            onPointerUp={handleCanvasPointerUp}
            onPointerLeave={handleCanvasPointerUp}
          />
        </div>

        {/* Power Gauge & Controls */}
        {winnerSeat === null && (
          <div className="dice-control-row">
            <div className="dice-power-box">
              <div className="dice-power-meta">
                <span>蓄力强度</span>
                <strong>{powerPct}% · {powerLabel}</strong>
              </div>
              <div className="dice-power-bar">
                <div
                  className={`dice-power-fill ${powerPct >= 78 ? 'high' : powerPct >= 45 ? 'mid' : 'low'}`}
                  style={{ width: `${powerPct}%` }}
                />
              </div>
            </div>
            {activeSeat === 0 ? (
              <button
                className={`btn btn-primary btn-lg ${isCharging ? 'charging' : ''}`}
                disabled={isRolling}
                onPointerDown={handleChargeDown}
                onPointerUp={handleChargeUp}
                onPointerLeave={handleChargeUp}
              >
                {isRolling ? '骰子滚动中…' : isCharging ? '松手掷出！' : '按住蓄力掷骰'}
              </button>
            ) : (
              <button className="btn btn-sm" onClick={handleSkipAi}>
                跳过 AI 动画
              </button>
            )}
          </div>
        )}

        {/* 2-Player Roll Summary */}
        <div className="dice-grid dice-grid-2p">
          {([0, 1] as Seat[]).map((s) => {
            const [d1, d2] = dicePairs[s];
            const total = rolls[s];
            const isWin = winnerSeat === s;
            const isCur = activeSeat === s && winnerSeat === null;
            return (
              <div key={s} className={`dice-card ${isWin ? 'winner' : ''} ${isCur ? 'rolling' : ''}`}>
                <div className="dice-seat">{SEAT_NAMES[s]}</div>
                <div className="dice-faces">
                  <span className="die-box">{d1 || '–'}</span>
                  <span className="die-plus">+</span>
                  <span className="die-box">{d2 || '–'}</span>
                </div>
                <div className="dice-total">
                  {total > 0 ? <>总计 <strong>{total}</strong> 点</> : '待掷骰'}
                  {isWin && <span className="dice-crown"> · 先手！</span>}
                </div>
              </div>
            );
          })}
        </div>

        {winnerSeat !== null && (
          <button
            className="btn btn-primary btn-lg"
            onClick={() => onComplete({ dicePairs, rolls, winnerSeat })}
          >
            确认先手，进入限时选将 / 定缺
          </button>
        )}
      </div>
    </div>
  );
};
