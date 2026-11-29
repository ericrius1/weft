// Dunes (loom/sand): the pieces of an erg a host composes into its own ground, identical to ../sand/dunes.ts on the CPU.
//   duneProfile      one transverse dune across its wavelength: a long concave stoss climbing upwind to a sharp brink,
//                    then a straight slip face at the angle of repose down to the next trough
//   transverseDunes  a field of them across a wind: crests sinuous where a slow warp bends them, broken into crescents
//                    where their height fades, and the small ones running ahead downwind (a dune's speed goes as one
//                    over its height), so the broken crests' horns trail downwind as barchans' do
//   draa             mega-dunes: a ridged network the dunes ride over
// Every term fades with `lod`, the spacing the surface is sampled at (m): a coarse ring of a mesh gets each wave's mean
// where it would alias, its brinks rounded to its spacing.
#include "./sand_noise"

const SAND_TAN_REPOSE = 0.60086062; // tan(31 degrees): dry sand's angle of repose

struct DuneSet {
  dir: vec2f,      // which way the wind blows (toward, unit): the slip faces face it
  lam: f32,        // the wavelength (m)
  height: f32,     // the tallest a dune gets (m)
  ampScale: vec2f, // the height's noise: its scale along the wind and across it (m)
  ampEdge: vec2f,  // where the height's noise fades in and reaches full (0..1)
  ampSeed: vec2f,
  warp1: vec3f,    // the crests' warp: its strength (wavelengths), its scale across and along (m)
  warpSeed1: vec2f,
  warp2: vec3f,    // a finer warp, the same
  warpSeed2: vec2f,
  run: f32,        // how far the small dunes run ahead (wavelengths): the horns
}

// one dune across its wave: f its place (0 the trough, the brink at 1 - the slip face's share), H its height, lam
// its wavelength, k the brink's rounding (m of height): (height, how near the brink 0..1)
fn duneProfile(f: f32, H: f32, lam: f32, k: f32) -> vec2f {
  let l = H / (SAND_TAN_REPOSE * lam);
  let fc = 1.0 - l;
  let s = f / max(fc, 1e-4);
  let sc = clamp(s, 0.0, 1.0);
  var hs = H * mix(sc * sc * (3.0 - 2.0 * sc), sc, 0.45);
  if (s > 1.0) { hs = H * (1.0 + (s - 1.0) * 0.45); }
  let hl = H - (f - fc) * lam * SAND_TAN_REPOSE;
  let h = max(sandSmin(hs, hl, k), 0.0);
  let e = (f - fc) * lam / 5.0;
  return vec2f(h, exp(-e * e) * min(1.0, H / 4.0));
}

// a field of transverse dunes at p, their height scaled by `supply` (0..1: the sand there): (height, crest 0..1)
fn transverseDunes(p: vec2f, s: DuneSet, supply: f32, lod: f32) -> vec2f {
  let u = dot(p, s.dir);
  let v = -p.x * s.dir.y + p.y * s.dir.x;
  let A = sandStep(s.ampEdge.x, s.ampEdge.y, sandVnoise(vec2f(u / s.ampScale.x, v / s.ampScale.y) + s.ampSeed));
  let H = s.height * A * supply;
  let fade = 1.0 - sandStep(s.lam / 8.0, s.lam / 3.0, lod);
  if (fade <= 0.0 || H <= 1e-4) { return vec2f(0.5 * H, 0.0); }
  var warp = s.warp1.x * sandGnoise(vec2f(v / s.warp1.y, u / s.warp1.z) + s.warpSeed1);
  if (s.warp2.x != 0.0) { warp += s.warp2.x * sandGnoise(vec2f(v / s.warp2.y, u / s.warp2.z) + s.warpSeed2); }
  let ph = u / s.lam + warp - s.run * (1.0 - A);
  let d = duneProfile(fract(ph), H, s.lam, 0.6 + lod);
  return vec2f(mix(0.5 * H, d.x, fade), d.y * fade);
}

struct DraaSet {
  heights: vec2f,  // the broad ridges' height and the finer ridges' riding on them (m)
  scales: vec2f,   // their scales (m)
  warp: vec2f,     // the warp's strength and scale (m)
  seed: vec2f,
}

// mega-dunes at p: a ridged network (its crests where the noise crosses zero, softened), the finer ridges on the broad
fn draa(p: vec2f, s: DraaSet) -> f32 {
  let q = p + s.warp.x * vec2f(sandGnoise(p / s.warp.y + s.seed + vec2f(2.0, 9.0)), sandGnoise(p / s.warp.y + s.seed + vec2f(7.0, 1.0)));
  let n1 = sandGnoise(q / s.scales.x + s.seed);
  let r1 = 1.0 - sqrt(n1 * n1 + 0.004);
  let n2 = sandGnoise(q / s.scales.y + s.seed + vec2f(5.3, 1.1));
  let r2 = 1.0 - sqrt(n2 * n2 + 0.004);
  return s.heights.x * r1 * r1 + s.heights.y * r2 * r2 * r1;
}
