// Wind over sand (loom/sand), one model a host's picture and sound both read, so a gust seen lifting the sand is the
// gust heard arriving (shaders/sand_aeolian.wgsl is the GPU's half: #include "loom/sand_aeolian").
//
//   - The wind is a function of the wall clock alone (seconds of the UTC day), so every player, and every portal's view
//     of a place, has the same weather with nothing sent: its speed breathing on a few incommensurate swells, its way
//     veering a little either side of the prevailing wind.
//   - Gusts are a field over the land carried downwind at the wind's own speed: each cell's place is the speed's
//     integral (`travel`), analytic, so a slackening wind slows them and nothing jumps.
//   - Saltation: dry sand starts to hop at about 6.2 m/s (at 2 m), and the sand carried goes as the cube of the speed
//     past it (Bagnold): how hard the sand blows, how fast footprints fill, how loud the hiss.
//
//   import { windAt, windClock, gustAt, saltation, DESERT } from '@ericrius1/loom/sand/aeolian';
//   const w = windAt(windClock(), DESERT);
//   const v = w.speed * gustAt(x, z, w, DESERT);  const blow = saltation(v);
//   // the GPU: sandGust(p, DESERT_DIR, w.travel, w.time, 190.0), sandSaltation(v)
import { vnoise } from './noise.js';

/** the speed dry sand starts to blow at (m/s, at 2 m) */
export const SALTATION_V = 6.2;
const DAY = 86400;

/** a place's winds: the prevailing way (toward), the mean, the swells and the veer ([amplitude, period s, phase]) */
export interface WindClimate {
  dir: [number, number];
  mean: number;
  swells: [number, number, number][];
  veer: [number, number, number][];
  /** the gust cells' size (m) */
  gustScale: number;
}

/** an erg's: 2-12 m/s, mean 7.2, gusting, the prevailing wind toward +z (a little +x) */
export const DESERT: WindClimate = {
  dir: (() => { const l = Math.hypot(0.34, 0.94); return [0.34 / l, 0.94 / l] as [number, number]; })(),
  mean: 7.2,
  swells: [[2.6, 83, 1.1], [1.6, 37, 0.3], [0.9, 13.1, 2.0]],
  veer: [[0.16, 151, 0], [0.07, 47, 1]],
  gustScale: 190,
};

export interface Wind {
  /** the clock (s of the day, wrapped) */
  time: number;
  /** which way it blows now (toward, unit x z) */
  dir: [number, number];
  /** its speed here before the gusts (m/s) */
  speed: number;
  /** how far the gust field has been carried downwind (m): the speed's integral */
  travel: number;
}

/** the clock the wind runs on: seconds of the UTC day */
export const windClock = (ms = Date.now()) => (ms / 1000) % DAY;

/** the wind at clock time t (s) */
export function windAt(t: number, c: WindClimate = DESERT): Wind {
  let speed = c.mean, travel = c.mean * t, veer = 0;
  for (const [a, T, ph] of c.swells) { speed += a * Math.sin(t / T + ph); travel -= a * T * Math.cos(t / T + ph); }
  for (const [a, T, ph] of c.veer) veer += a * Math.sin(t / T + ph);
  const cs = Math.cos(veer), sn = Math.sin(veer);
  return { time: t, dir: [c.dir[0] * cs - c.dir[1] * sn, c.dir[0] * sn + c.dir[1] * cs], speed: Math.max(0, speed), travel };
}

/** the gusts' factor on the wind's speed at (x, z): 0.35 .. 1.65, carried downwind (as the shader's sandGust) */
export function gustAt(x: number, z: number, w: Wind, c: WindClimate = DESERT): number {
  const qx = (x - c.dir[0] * w.travel) / c.gustScale + w.time * 0.011;
  const qz = (z - c.dir[1] * w.travel) / c.gustScale - w.time * 0.0077;
  const f = 0.55 * vnoise(qx, qz) + 0.3 * vnoise(qx * 2.03 + 5.2, qz * 2.03 + 1.3) + 0.15 * vnoise(qx * 4.1 + 9.7, qz * 4.1 + 3.1);
  return 0.35 + 1.3 * f;
}

/** how hard sand blows at wind speed v (m/s): 0 below saltation, ~0.2 at 10 m/s, ~0.8 at 14, capped at 1.5 */
export function saltation(v: number, threshold = SALTATION_V): number {
  if (v <= threshold) return 0;
  return Math.min(1.5, ((v * v - threshold * threshold) * v) / 2744);
}
