/** Звук рулетки — синтез на месте, без аудиофайлов. 12 КБ вместо 300. */

import { readLocal, writeLocal } from './storage.ts';

let context: AudioContext | null = null;
let muted = readLocal('bubs:muted') === '1';
const storedVolume = Number(readLocal('bubs:volume'));
let volume = Number.isFinite(storedVolume) && storedVolume > 0 ? Math.min(1, storedVolume) : 0.8;

function audio(): AudioContext | null {
  if (muted) return null;
  if (!context) {
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    context = new Ctor();
  }
  if (context.state === 'suspended') void context.resume();
  return context;
}

export const isMuted = () => muted;
export const getVolume = () => volume;
export function setVolume(value: number) {
  volume = Math.min(1, Math.max(0, value));
  writeLocal('bubs:volume', volume.toFixed(2));
}

export function setMuted(value: boolean) {
  muted = value;
  writeLocal('bubs:muted', value ? '1' : '0');
}

export function tick(strength = 1) {
  const ctx = audio();
  if (!ctx) return;
  const time = ctx.currentTime;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'square';
  osc.frequency.setValueAtTime(1400 + Math.random() * 240, time);
  gain.gain.setValueAtTime(0.022 * strength * volume, time);
  gain.gain.exponentialRampToValueAtTime(0.0005, time + 0.045);
  osc.connect(gain).connect(ctx.destination);
  osc.start(time);
  osc.stop(time + 0.05);
}

export function loseSound() {
  const ctx = audio();
  if (!ctx) return;
  [392, 311.13, 233.08].forEach((freq, index) => {
    const time = ctx.currentTime + index * 0.1;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.exponentialRampToValueAtTime(0.045 * volume, time + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.36);
    osc.connect(gain).connect(ctx.destination);
    osc.start(time);
    osc.stop(time + 0.38);
  });
}

export function winSound(rarity: string) {
  const ctx = audio();
  if (!ctx) return;
  const rare = rarity === 'Extraordinary' || rarity === 'Covert' || rarity === 'Contraband';
  const notes = rare ? [523.25, 659.25, 783.99, 1046.5] : [523.25, 659.25];
  notes.forEach((freq, index) => {
    const time = ctx.currentTime + index * 0.085;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.exponentialRampToValueAtTime(0.06 * volume, time + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.32);
    osc.connect(gain).connect(ctx.destination);
    osc.start(time);
    osc.stop(time + 0.34);
  });
}
