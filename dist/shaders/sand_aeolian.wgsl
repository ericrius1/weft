// Wind over sand on the GPU (loom/sand: ../sand/aeolian.ts is the CPU's half, and says what the model is). The wind
// itself (its way, speed, the gusts' travel, the clock) comes from the host's uniforms, read off sand/aeolian windAt.
#include "./sand_noise"

// the gusts' factor on the wind's speed at p (0.35 .. 1.65): `dir` the prevailing way (toward), `travel` how far the
// field's been carried (m), `t` the wind's clock (s), `scale` the gust cells' size (m)
fn sandGust(p: vec2f, dir: vec2f, travel: f32, t: f32, scale: f32) -> f32 {
  let q = (p - dir * travel) / scale + vec2f(t * 0.011, -t * 0.0077);
  let f = 0.55 * sandVnoise(q) + 0.3 * sandVnoise(q * 2.03 + vec2f(5.2, 1.3)) + 0.15 * sandVnoise(q * 4.1 + vec2f(9.7, 3.1));
  return 0.35 + 1.3 * f;
}

const SAND_SALTATION_V = 6.2;
// how hard sand blows at wind speed v (m/s): 0 below saltation, as the cube past it (Bagnold), capped at 1.5
fn sandSaltation(v: f32) -> f32 {
  if (v <= SAND_SALTATION_V) { return 0.0; }
  return min(1.5, (v * v - SAND_SALTATION_V * SAND_SALTATION_V) * v / 2744.0);
}
