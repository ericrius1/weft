// Sand's noise on the CPU: the same numbers shaders/sand_noise.wgsl gives on the GPU (#include "loom/sand_noise"), so a
// heightfield a host draws is the one its players stand on. Integer PCG hashing on the lattice (an i32 coordinate
// wrapped to u32 as WGSL's bitcast does), quintic fades; values in 24 bits, exact in f32.

/** PCG's output hash on a u32 */
export function pcg(x: number): number {
  const s = (Math.imul(x >>> 0, 747796405) + 2891336453) >>> 0;
  const w = Math.imul(((s >>> ((s >>> 28) + 4)) ^ s) >>> 0, 277803737) >>> 0;
  return ((w >>> 22) ^ w) >>> 0;
}
/** a lattice point's hash (WGSL sandHash) */
export const hash2 = (ix: number, iy: number) => pcg(((ix | 0) >>> 0) + pcg((iy | 0) >>> 0));
/** a hash as 0..1 (24 bits) */
export const unit = (h: number) => (h & 0xffffff) / 16777215;
/** smoothstep that also runs downhill (a > b) */
export const smoothstep = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const quint = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const GX = [1, -1, 0, 0, 0.70710678, -0.70710678, 0.70710678, -0.70710678];
const GY = [0, 0, 1, -1, 0.70710678, 0.70710678, -0.70710678, -0.70710678];

/** value noise, 0..1 */
export function vnoise(x: number, y: number): number {
  const ix = Math.floor(x), iy = Math.floor(y);
  const ux = quint(x - ix), uy = quint(y - iy);
  const a = unit(hash2(ix, iy)), b = unit(hash2(ix + 1, iy)), c = unit(hash2(ix, iy + 1)), d = unit(hash2(ix + 1, iy + 1));
  return mix(mix(a, b, ux), mix(c, d, ux), uy);
}
/** gradient noise, about -1..1 */
export function gnoise(x: number, y: number): number {
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = x - ix, fy = y - iy;
  const ux = quint(fx), uy = quint(fy);
  const g = (cx: number, cy: number, dx: number, dy: number) => { const k = hash2(cx, cy) & 7; return GX[k] * dx + GY[k] * dy; };
  const a = g(ix, iy, fx, fy), b = g(ix + 1, iy, fx - 1, fy), c = g(ix, iy + 1, fx, fy - 1), d = g(ix + 1, iy + 1, fx - 1, fy - 1);
  return 1.41421356 * mix(mix(a, b, ux), mix(c, d, ux), uy);
}
export function smin(a: number, b: number, k: number): number {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}
export const smax = (a: number, b: number, k: number) => -smin(-a, -b, k);
