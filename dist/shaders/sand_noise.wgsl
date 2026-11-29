// Sand's noise (loom/sand): hashing and noise that give the same numbers on the GPU as ../sand/noise.ts gives on the CPU
// (integer PCG hashing on the lattice, quintic fades), so a heightfield a host draws is the one its players stand on.
// Prefixed: loom/common has its own hash2i, vnoise, smin.

fn sandPcg(x: u32) -> u32 {
  let s = x * 747796405u + 2891336453u;
  let w = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u;
  return (w >> 22u) ^ w;
}
// a lattice point's hash (its i32 coordinates as u32)
fn sandHash(c: vec2i) -> u32 { return sandPcg(bitcast<u32>(c.x) + sandPcg(bitcast<u32>(c.y))); }
fn sandUnit(h: u32) -> f32 { return f32(h & 0xffffffu) / 16777215.0; }
// smoothstep that also runs downhill (a > b), as the CPU's does
fn sandStep(a: f32, b: f32, x: f32) -> f32 { let t = clamp((x - a) / (b - a), 0.0, 1.0); return t * t * (3.0 - 2.0 * t); }
fn sandQuint(t: vec2f) -> vec2f { return t * t * t * (t * (t * 6.0 - 15.0) + 10.0); }

// value noise, 0..1
fn sandVnoise(p: vec2f) -> f32 {
  let fi = floor(p);
  let i = vec2i(fi);
  let u = sandQuint(p - fi);
  let a = sandUnit(sandHash(i));
  let b = sandUnit(sandHash(i + vec2i(1, 0)));
  let c = sandUnit(sandHash(i + vec2i(0, 1)));
  let d = sandUnit(sandHash(i + vec2i(1, 1)));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
fn sandGrad(i: vec2i, d: vec2f) -> f32 {
  let k = sandHash(i) & 7u;
  var g = vec2f(-0.70710678, -0.70710678);
  switch k {
    case 0u: { g = vec2f(1.0, 0.0); }
    case 1u: { g = vec2f(-1.0, 0.0); }
    case 2u: { g = vec2f(0.0, 1.0); }
    case 3u: { g = vec2f(0.0, -1.0); }
    case 4u: { g = vec2f(0.70710678, 0.70710678); }
    case 5u: { g = vec2f(-0.70710678, 0.70710678); }
    case 6u: { g = vec2f(0.70710678, -0.70710678); }
    default: {}
  }
  return dot(g, d);
}
// gradient noise, about -1..1
fn sandGnoise(p: vec2f) -> f32 {
  let fi = floor(p);
  let i = vec2i(fi);
  let f = p - fi;
  let u = sandQuint(f);
  let a = sandGrad(i, f);
  let b = sandGrad(i + vec2i(1, 0), f - vec2f(1.0, 0.0));
  let c = sandGrad(i + vec2i(0, 1), f - vec2f(0.0, 1.0));
  let d = sandGrad(i + vec2i(1, 1), f - vec2f(1.0, 1.0));
  return 1.41421356 * mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
fn sandSmin(a: f32, b: f32, k: f32) -> f32 {
  let h = max(k - abs(a - b), 0.0) / k;
  return min(a, b) - h * h * k * 0.25;
}
fn sandSmax(a: f32, b: f32, k: f32) -> f32 { return -sandSmin(-a, -b, k); }
