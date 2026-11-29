// Sand in the air, blown by the wind (loom/sand: ../sand/blown.ts drives it): a pool of grains and dust stepped on the
// GPU once a frame and drawn as soft billboards. Three kinds, by their place in the pool:
//   - saltation (the first share): grains hopping along the surface within ~40 m of the eye, a few cm up, streaked by
//     their speed: where the gusts pass the saltation threshold the ground seems to stream;
//   - plumes (the next): sand torn off the brinks within ~220 m, lifted over the slip face and carried downwind;
//   - veils (the rest): broad sheets off far brinks out to ~900 m, the crests smoking against the sky.
// Each is born only where the wind at its place lifts sand, so a gust can be seen sweeping across the land.
//
// The host's shader defines, before #include "loom/sand_blown" (and binds its own resources for them):
//   fn blownWind(p: vec2f) -> vec3f                       the wind at p: its velocity (x, z, m/s) and the sand it lifts
//                                                         (saltation 0..1.5: loom/sand_aeolian sandSaltation)
//   fn blownSource(p: vec2f, far: bool) -> vec3f          the ground there: its height, how near a brink (0..1), how
//                                                         much of it is loose sand (0 on rock or crust)
//   fn blownGround(p: vec2f, far: bool) -> f32            the ground's height (what the grains land on)
//   fn blownLight(p: vec3f, toEye: vec3f, kind: u32) -> vec3f   the light on sand in the air there
//   fn blownAir(c: vec3f, p: vec3f) -> vec3f              the air between it and the eye (haze)
// and the module's entries are `blownStep` (compute) and `vsBlown` / `fsBlown` (a premultiplied, depth-tested,
// non-writing draw of 4-vertex strips, one instance a grain).
#include "weft/frame"
#include "./sand_noise"

struct BlownGrain { pos: vec3f, life: f32, vel: vec3f, size: f32 }
struct BlownU {
  counts: vec4u,   // x the pool, y the end of the saltation grains, z the end of the plumes, w the frame
  step: vec4f,     // x dt, y the share of the dead born a frame, z the eddies' clock (s), w -
  eye: vec4f,      // xyz the eye (what they're born round), w -
  look: vec4f,     // how thick each kind is drawn (x grains, y plumes, z veils: 1 as designed), w the grains' size (1)
}
@group(3) @binding(0) var<uniform> BU: BlownU;
@group(3) @binding(1) var<storage, read_write> blownGrains: array<BlownGrain>;
@group(3) @binding(2) var<storage, read> blownGrainsR: array<BlownGrain>;

fn blownRnd(i: u32, k: u32) -> f32 { return f32(sandPcg(i * 1664525u + k * 1013904223u + BU.counts.w * 69069u) & 0xffffu) / 65535.0; }
fn blownKind(i: u32) -> u32 { return select(select(2u, 1u, i < BU.counts.z), 0u, i < BU.counts.y); }

// the eddies the wind tumbles the dust in
fn blownEddy(p: vec3f, t: f32) -> vec3f {
  let q = p * 0.35 + vec3f(0.0, 0.0, t * 0.7);
  return vec3f(sandGnoise(q.xy + vec2f(q.z, 3.1)), sandGnoise(q.yz + vec2f(7.3, q.x)) * 0.6, sandGnoise(q.zx + vec2f(1.7, q.y)));
}

@compute @workgroup_size(64)
fn blownStep(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x;
  if (i >= BU.counts.x) { return; }
  var g = blownGrains[i];
  let dt = BU.step.x;
  let kind = blownKind(i);
  let eye = BU.eye.xyz;
  let far = kind == 2u;
  if (g.life <= 0.0) {
    // ---- a dead one may be born: somewhere round the eye, if the wind lifts sand there
    if (blownRnd(i, 1u) > BU.step.y) { return; }
    let a = blownRnd(i, 2u) * 6.2831853;
    var r = 0.0;
    if (kind == 0u) { r = 1.0 + 40.0 * blownRnd(i, 3u) * blownRnd(i, 3u); }
    else if (kind == 1u) { r = 8.0 + 210.0 * sqrt(blownRnd(i, 3u)); }
    else { r = 160.0 + 740.0 * sqrt(blownRnd(i, 3u)); }
    let w0 = blownWind(eye.xz);
    // (upwind of the eye a little more: what's blown past you started there)
    let p = eye.xz + vec2f(cos(a), sin(a)) * r - normalize(w0.xy + vec2f(1e-4, 0.0)) * r * 0.15;
    let s = blownSource(p, far);
    let w = blownWind(p);
    var chance = w.z * s.z;
    if (kind > 0u) { chance *= sandStep(0.12, 0.55, s.y) * 1.5; }
    if (blownRnd(i, 4u) > chance * 1.6) { return; }
    let wv = vec3f(w.x, 0.0, w.y);
    if (kind == 0u) {
      g.pos = vec3f(p.x, s.x + 0.02, p.y);
      g.vel = wv * (0.45 + 0.35 * blownRnd(i, 5u)) + vec3f(0.0, 1.2 + 1.6 * blownRnd(i, 6u), 0.0);
      g.size = (0.012 + 0.02 * blownRnd(i, 7u)) * BU.look.w;
      g.life = 0.5 + 1.0 * blownRnd(i, 8u);
    } else if (kind == 1u) {
      g.pos = vec3f(p.x, s.x + 0.1 + 0.4 * blownRnd(i, 5u), p.y);
      g.vel = wv * (0.6 + 0.3 * blownRnd(i, 6u)) + vec3f(0.0, 0.6 + 1.4 * blownRnd(i, 7u), 0.0);
      g.size = 0.8 + 1.8 * blownRnd(i, 8u);
      g.life = 2.5 + 3.5 * blownRnd(i, 9u);
    } else {
      g.pos = vec3f(p.x, s.x + 0.5 + 2.0 * blownRnd(i, 5u), p.y);
      g.vel = wv * (0.7 + 0.3 * blownRnd(i, 6u)) + vec3f(0.0, 0.8 + 1.5 * blownRnd(i, 7u), 0.0);
      g.size = 3.5 + 6.5 * blownRnd(i, 8u);
      g.life = 5.0 + 5.0 * blownRnd(i, 9u);
    }
    blownGrains[i] = g;
    return;
  }
  // ---- carried by the wind: drag toward its speed, gravity on the grains, eddies on the dust
  g.life -= dt;
  let w = blownWind(g.pos.xz);
  let wv = vec3f(w.x, 0.0, w.y);
  if (kind == 0u) {
    // (a hopping grain: heavy, ballistic, dragged toward the wind)
    g.vel += (wv - g.vel) * min(dt * 1.6, 1.0) + vec3f(0.0, -9.8 * dt, 0.0);
  } else {
    // (dust: light, the wind's speed in a moment, settling slowly, tumbling in eddies)
    let e = blownEddy(g.pos, BU.step.z) * length(wv) * select(0.35, 0.55, far);
    g.vel += (wv + e - g.vel) * min(dt * 2.5, 1.0) + vec3f(0.0, -0.25 * dt, 0.0);
  }
  g.pos += g.vel * dt;
  let ground = blownGround(g.pos.xz, far);
  if (g.pos.y < ground) {
    if (kind == 0u) {
      // (a grain landing: it splashes up again a little lower, or it stops)
      if (w.z > 0.05 && g.vel.y < -0.5 && blownRnd(i, 11u) < 0.7) { g.pos.y = ground + 0.005; g.vel.y = abs(g.vel.y) * 0.45; }
      else { g.life = 0.0; }
    } else {
      g.pos.y = ground + 0.05;
      g.vel.y = abs(g.vel.y) * 0.2;
    }
  }
  let reach = select(select(950.0, 260.0, kind == 1u), 50.0, kind == 0u);
  if (length(g.pos.xz - eye.xz) > reach) { g.life = 0.0; }
  blownGrains[i] = g;
}

struct BlownOut {
  @builtin(position) pos: vec4f,
  @location(0) uv: vec2f,
  @location(1) col: vec4f,
}

@vertex fn vsBlown(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> BlownOut {
  var o: BlownOut;
  let g = blownGrainsR[ii];
  if (g.life <= 0.0) { o.pos = vec4f(0.0, 0.0, -1.0, 1.0); return o; }
  let kind = blownKind(ii);
  let corner = vec2f(f32(vi & 1u), f32(vi >> 1u)) * 2.0 - 1.0;
  let toCam = frame.camPos - g.pos;
  let d = length(toCam);
  let f = toCam / d;
  // (stretched along its motion as seen: a grain's streak, a plume's smear downwind)
  var along = g.vel - f * dot(g.vel, f);
  let sp = length(along);
  along = select(normalize(cross(vec3f(0.0, 1.0, 0.0), f)), along / max(sp, 1e-4), sp > 0.05);
  let across = normalize(cross(f, along));
  let pixAng = 2.0 * tan(frame.fovY * 0.5) / frame.res.y;
  let s = max(g.size, d * pixAng * 0.8);
  var stretch = 1.0;
  if (kind == 0u) { stretch = 1.0 + min(sp * 0.035, 0.25) / s; }
  // (dust is drawn out along the wind into streamers, not puffs: a plume's sand leaves the brink as a sheet)
  else { stretch = 1.0 + min(sp * select(0.3, 0.42, kind == 2u), select(3.5, 5.0, kind == 2u)); }
  let p = g.pos + along * corner.x * s * stretch + across * corner.y * s;
  o.pos = clipAt(p);
  o.uv = corner;
  var c = blownLight(g.pos, f, kind);
  // how thick: a grain is nearly opaque but tiny; dust is thin; fading in and out of its life and with distance
  let fadeLife = clamp(g.life * 2.0, 0.0, 1.0) * clamp((select(select(10.0, 6.0, kind == 1u), 1.6, kind == 0u) - g.life) * 3.0 + 0.2, 0.0, 1.0);
  var a = 0.0;
  if (kind == 0u) { a = 0.32 * pow(g.size / s, 0.7) * (1.0 - sandStep(25.0, 48.0, d)); }
  else if (kind == 1u) { a = 0.09 * (1.0 - sandStep(180.0, 250.0, d)); }
  else { a = 0.045 * (1.0 - sandStep(800.0, 940.0, d)) * sandStep(100.0, 220.0, d); }
  a *= fadeLife * select(select(BU.look.z, BU.look.y, kind == 1u), BU.look.x, kind == 0u);
  c = blownAir(c, g.pos);
  o.col = vec4f(c * a, a);
  return o;
}

@fragment fn fsBlown(i: BlownOut) -> @location(0) vec4f {
  let r2 = dot(i.uv, i.uv);
  if (r2 > 1.0) { discard; }
  // (a soft edge that reaches zero at the rim: no disc's outline)
  return i.col * exp(-r2 * 2.2) * (1.0 - r2);
}
