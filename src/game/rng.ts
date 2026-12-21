// ─── مولد اعداد تصادفی قطعی (ARC-005: deterministic RNG & seed strategy) ──
// mulberry32 با حالت درون GameState → بازی از یک seed دقیقاً تکرارپذیر است (TIM-005)
import type { GameState } from "./types";

export function mulberryStep(state: number): { next: number; value: number } {
  const next = (state + 0x6D2B79F5) | 0;
  let t = next;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return { next, value: ((t ^ (t >>> 14)) >>> 0) / 4294967296 };
}

export function nextRand(s: GameState): number {
  const r = mulberryStep(s.rngState);
  s.rngState = r.next;
  return r.value;
}

// کارخانهٔ محلی برای newGame (پیش از وجود GameState)
export function localRng(seed: number): { rng: () => number; state: () => number } {
  let st = seed | 0;
  return {
    rng: () => { const r = mulberryStep(st); st = r.next; return r.value; },
    state: () => st,
  };
}
