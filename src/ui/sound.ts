// Zero-dependency Web Audio SFX strictly honoring office silent mode

let audioCtx: AudioContext | null = null;
let muted = false;

export function setAudioMuted(isMuted: boolean): void {
  muted = isMuted;
}

export function isAudioMuted(): boolean {
  return muted;
}

function getCtx(): AudioContext | null {
  if (muted) return null;
  if (typeof window === 'undefined') return null;
  if (!audioCtx) {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return null;
    audioCtx = new Ctx();
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function playTone(freq: number, duration: number, type: OscillatorType = 'sine', volume = 0.08): void {
  if (muted) return;
  const ctx = getCtx();
  if (!ctx) return;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.value = freq;
  gain.gain.setValueAtTime(volume, ctx.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start();
  osc.stop(ctx.currentTime + duration);
}

export const sfx = {
  click: () => playTone(520, 0.05, 'triangle', 0.05),
  move: () => playTone(260, 0.08, 'triangle', 0.08),
  combat: () => {
    playTone(180, 0.14, 'sawtooth', 0.07);
    setTimeout(() => playTone(110, 0.16, 'square', 0.06), 55);
  },
  card: () => playTone(680, 0.06, 'sine', 0.05),
  uno: () => {
    playTone(587, 0.09, 'triangle', 0.07);
    setTimeout(() => playTone(880, 0.14, 'triangle', 0.07), 85);
  },
  mahjong: () => playTone(920, 0.045, 'square', 0.04),
  hu: () => {
    playTone(523, 0.1, 'triangle', 0.08);
    setTimeout(() => playTone(659, 0.1, 'triangle', 0.08), 80);
    setTimeout(() => playTone(784, 0.18, 'triangle', 0.09), 160);
  },
  missile: () => {
    playTone(440, 0.18, 'sawtooth', 0.05);
    setTimeout(() => playTone(95, 0.28, 'sawtooth', 0.08), 160);
  },
  diceLaunch: () => {
    playTone(320, 0.07, 'triangle', 0.06);
    setTimeout(() => playTone(460, 0.06, 'triangle', 0.05), 40);
  },
  diceHit: (intensity = 0.6) => {
    const vol = Math.min(0.11, Math.max(0.015, intensity * 0.09));
    const freq = 620 + Math.random() * 260;
    playTone(freq, 0.032, 'triangle', vol);
    setTimeout(() => playTone(freq * 0.55, 0.024, 'square', vol * 0.35), 8);
  },
};
