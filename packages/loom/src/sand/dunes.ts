// Dunes on the CPU (loom/sand): the pieces of an erg a host composes into its own ground, identical to
// shaders/sand_dunes.wgsl (#include "loom/sand_dunes") on the GPU, so its players stand on the sand they see. See the
// shader's header for what each piece is.
//
//   import { transverseDunes, draa, type DuneSet } from '@ericrius1/loom/sand/dunes';
//   const h = transverseDunes(x, z, MY_DUNES, supply, 0.25)[0] + draa(x, z, MY_DRAA);
//   // and in WGSL: const MY_DUNES = DuneSet(...); transverseDunes(p, MY_DUNES, supply, lod).x + draa(p, MY_DRAA)
import { gnoise, smin, smoothstep, vnoise } from './noise.js';

export const REPOSE_DEG = 31;
/** dry sand's angle of repose (as the shader's SAND_TAN_REPOSE) */
export const TAN_REPOSE = Math.tan((REPOSE_DEG * Math.PI) / 180);

/** a field of transverse dunes (the shader's DuneSet, field for field) */
export interface DuneSet {
  /** which way the wind blows (toward, unit): the slip faces face it */
  dir: [number, number];
  /** the wavelength and the tallest a dune gets (m) */
  lam: number;
  height: number;
  /** the height's noise: its scale along the wind and across it (m), where it fades in and reaches full, its seed */
  ampScale: [number, number];
  ampEdge: [number, number];
  ampSeed: [number, number];
  /** the crests' warp: strength (wavelengths), scale across and along (m); a finer one (strength 0: none) */
  warp1: [number, number, number];
  warpSeed1: [number, number];
  warp2: [number, number, number];
  warpSeed2: [number, number];
  /** how far the small dunes run ahead (wavelengths): the barchans' horns */
  run: number;
}

/** mega-dunes (the shader's DraaSet) */
export interface DraaSet {
  heights: [number, number];
  scales: [number, number];
  warp: [number, number];
  seed: [number, number];
}

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const fract = (x: number) => x - Math.floor(x);

/** one dune across its wave (`f` its place, 0 the trough): [height, how near the brink 0..1] */
export function duneProfile(f: number, H: number, lam: number, k: number): [number, number] {
  const l = H / (TAN_REPOSE * lam);
  const fc = 1 - l;
  const s = f / Math.max(fc, 1e-4);
  const sc = Math.min(1, Math.max(0, s));
  const hs = s > 1 ? H * (1 + (s - 1) * 0.45) : H * mix(sc * sc * (3 - 2 * sc), sc, 0.45);
  const hl = H - (f - fc) * lam * TAN_REPOSE;
  const h = Math.max(smin(hs, hl, k), 0);
  const e = ((f - fc) * lam) / 5;
  return [h, Math.exp(-e * e) * Math.min(1, H / 4)];
}

/** a field of transverse dunes at (x, z), their height scaled by `supply` (0..1), sampled at spacing `lod` (m):
 *  [height, crest 0..1] */
export function transverseDunes(x: number, z: number, s: DuneSet, supply: number, lod: number): [number, number] {
  const [wx, wz] = s.dir;
  const u = x * wx + z * wz, v = -x * wz + z * wx;
  const A = smoothstep(s.ampEdge[0], s.ampEdge[1], vnoise(u / s.ampScale[0] + s.ampSeed[0], v / s.ampScale[1] + s.ampSeed[1]));
  const H = s.height * A * supply;
  const fade = 1 - smoothstep(s.lam / 8, s.lam / 3, lod);
  if (fade <= 0 || H <= 1e-4) return [0.5 * H, 0];
  let warp = s.warp1[0] * gnoise(v / s.warp1[1] + s.warpSeed1[0], u / s.warp1[2] + s.warpSeed1[1]);
  if (s.warp2[0] !== 0) warp += s.warp2[0] * gnoise(v / s.warp2[1] + s.warpSeed2[0], u / s.warp2[2] + s.warpSeed2[1]);
  const ph = u / s.lam + warp - s.run * (1 - A);
  const d = duneProfile(fract(ph), H, s.lam, 0.6 + lod);
  return [mix(0.5 * H, d[0], fade), d[1] * fade];
}

/** mega-dunes at (x, z) */
export function draa(x: number, z: number, s: DraaSet): number {
  const [sx, sz] = s.seed;
  const qx = x + s.warp[0] * gnoise(x / s.warp[1] + sx + 2, z / s.warp[1] + sz + 9);
  const qz = z + s.warp[0] * gnoise(x / s.warp[1] + sx + 7, z / s.warp[1] + sz + 1);
  const n1 = gnoise(qx / s.scales[0] + sx, qz / s.scales[0] + sz);
  const r1 = 1 - Math.sqrt(n1 * n1 + 0.004);
  const n2 = gnoise(qx / s.scales[1] + sx + 5.3, qz / s.scales[1] + sz + 1.1);
  const r2 = 1 - Math.sqrt(n2 * n2 + 0.004);
  return s.heights[0] * r1 * r1 + s.heights[1] * r2 * r2 * r1;
}
