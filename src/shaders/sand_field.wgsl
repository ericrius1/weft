// The sand's windows round the eye (loom/sand: ../sand/field.ts; after Earth's web/src/sand/field.wgsl): each a square of
// texels that wraps round as it moves — a texel's slot is its world index modulo the size, so moving one only clears
// the strip that comes into it — holding, packed as two halves, the sand's height above or below the dune (m) and
// when it was last turned (the sand clock's hours; 0 never: turned sand is a shade darker and dries over minutes).
//
// Marks (../sand/store.ts) press in: a mark is a capsule with a profile by its kind — a sole, a rake's tines, a groove,
// a ring, a board — that says how low the sand may be there (a cut: "go no higher than this", so a foot pressed again
// adds nothing), how high its rim is pushed beside it (the sand the cut moved, heaped at its edge: a footprint's rim, a
// groove's two banks), whether it's turned, and how much it's smoothed (a board, a breath). Each 16x16 block of texels
// gathers the marks that reach it into workgroup memory first.
//
// `sim` (the near window, ping-ponged): the marks pressed, then the sand settles — a step steeper than sand holds
// (about 34 degrees) slumps, and the wind softens everything (fast when the sand's blowing: footprints fill in), height
// moved between neighbours so none is made or lost. `stamp` (the coarser window, in place): the marks pressed.

struct SandU {
  win: vec4f,     // xy the window's first texel now (a world texel index), zw the same last step (far off: all new)
  grid: vec4f,    // x texels across, y metres a texel, z marks this step, w -
  sim: vec4f,     // x seconds since the last step, y how much the wind softens this step (0..0.2), z the clock (h), w -
  look: vec4f,    // x the steepest step sand holds between texels (m)
}
// a, b the capsule's ends (m); w across (m), depth (m), kind (store.ts MARK), made (h); n a rake's tines, a ring's band (m)
struct Mark { a: vec2f, b: vec2f, w: f32, depth: f32, kind: f32, t: f32, n: f32, p0: f32, p1: f32, p2: f32 }

@group(1) @binding(0) var<uniform> S: SandU;
@group(1) @binding(1) var<storage, read> marks: array<Mark>;
@group(1) @binding(2) var sandIn: texture_2d<u32>;
@group(1) @binding(3) var sandOut: texture_storage_2d<r32uint, write>;
@group(1) @binding(4) var sandRw: texture_storage_2d<r32uint, read_write>;

const MAXNEAR: u32 = 256u;
var<workgroup> near: array<u32, 256>;
var<workgroup> nNear: atomic<u32>;

fn slotOf(c: vec2i, n: i32) -> vec2i { return ((c % vec2i(n)) + vec2i(n)) % vec2i(n); }
fn inWin(c: vec2i, o: vec2f, n: i32) -> bool { let d = c - vec2i(o); return all(d >= vec2i(0)) && all(d < vec2i(n)); }

// how far a mark reaches past its capsule (its rim)
fn markReach(m: Mark) -> f32 {
  let k = u32(m.kind);
  if (k == 6u) { return m.w * 0.5 + m.n + 0.3; }
  return m.w * 0.5 + max(m.w * 0.6, 0.06);
}

// (cut, rim, turned, smoothed) of mark m at p: cut the lowest the sand may be (1e3: none), rim the least it's raised
// to (-1e3: none), turned 0/1, smoothed 0..1
fn markAt(p: vec2f, m: Mark) -> vec4f {
  let k = u32(m.kind);
  let ab = m.b - m.a;
  let L = length(ab);
  let along = select(vec2f(1.0, 0.0), ab / max(L, 1e-5), L > 1e-5);
  let d = p - m.a;
  let u = dot(d, along);
  let v = dot(d, vec2f(-along.y, along.x));
  let hw = m.w * 0.5;
  var r = vec4f(1e3, -1e3, 0.0, 0.0);
  if (k <= 2u || k == 8u) {
    // a sole (bare, shod), a paw, a dimple: the outline's half-width along it (heel, waist, ball, toe for a foot)
    let s = clamp(u / max(L, 1e-4), 0.0, 1.0);
    var half = hw;
    if (k == 0u) { half = hw * mix(mix(0.72, 0.55, smoothstep(0.15, 0.45, s)), 1.0, smoothstep(0.45, 0.72, s)); }
    else if (k == 1u) { half = hw * mix(0.85, 1.0, smoothstep(0.3, 0.7, s)); }
    let cu = clamp(u, 0.0, L);
    let dd = length(vec2f(u - cu, v)) - half;
    let edge = max(m.w * 0.12, 0.012);
    let toe = select(1.0, 0.85 + 0.25 * smoothstep(0.55, 0.85, s), k == 0u);
    let inside = 1.0 - smoothstep(-edge, 0.0, dd);
    if (inside > 0.0) { r.x = -m.depth * toe * mix(0.35, 1.0, inside); }
    let rimW = max(m.w * 0.45, 0.04);
    if (dd > -edge && dd < rimW) { r.y = m.depth * 0.42 * (1.0 - smoothstep(0.0, rimW, dd)) * smoothstep(-edge, 0.0, dd); }
    r.z = select(0.0, 1.0, dd < rimW * 0.7 && k != 8u);
    return r;
  }
  let cu = clamp(u, 0.0, L);
  let off = abs(v);
  let endD = abs(u - cu);
  if (k == 3u) {
    // a rake: n tines across its width, each a groove with a small bank either side, the whole band turned
    if (off > hw + 0.04 || endD > 0.05) { return r; }
    let n = max(m.n, 1.0);
    let q = (v + hw) / (2.0 * hw) * n;
    let f = abs(fract(q) - 0.5) * 2.0;
    let tineW = 0.45;
    if (off < hw) {
      r.x = -m.depth * (1.0 - smoothstep(0.0, tineW, f)) + m.depth * 0.25 * smoothstep(tineW, 1.0, f);
      r.y = m.depth * 0.25 * smoothstep(tineW, 1.0, f) * (1.0 - smoothstep(0.0, 0.03, endD));
      r.z = 1.0;
      r.w = 1.0 - smoothstep(hw * 0.9, hw, off);
    }
    return r;
  }
  if (k == 4u || k == 10u) {
    // a board dragged (4: flat and clean) or a soft breath (10: part way there each touch)
    let dd = length(vec2f(endD, max(off - hw, 0.0)));
    let soft = select(0.02, hw * 0.6, k == 10u);
    r.w = (1.0 - smoothstep(0.0, soft, dd)) * select(1.0, m.depth, k == 10u);
    return r;
  }
  if (k == 6u) {
    // a ring blown out round a point: a shallow trough round the radius, the sand heaped outside it
    let rr = length(d) - hw;
    let band = max(m.n, 0.1);
    r.x = -m.depth * (1.0 - smoothstep(band * 0.5, band, abs(rr)));
    if (r.x > -1e-4) { r.x = 1e3; }
    if (rr > 0.0 && rr < band * 2.0) { r.y = m.depth * 0.5 * smoothstep(band * 0.5, band, rr) * (1.0 - smoothstep(band, band * 2.0, rr)); }
    r.z = select(0.0, 1.0, abs(rr) < band);
    return r;
  }
  // a groove (5, V-shaped), a tyre's band (7), a scuff (9: long and shallow)
  let dd = length(vec2f(endD, off));
  if (dd < hw) {
    let x = dd / hw;
    var depth = m.depth * (1.0 - x * x);
    if (k == 7u) { depth = m.depth * (0.8 + 0.2 * step(0.5, fract(u * 6.0))) * (1.0 - smoothstep(0.8, 1.0, x)); }
    r.x = -depth;
    r.z = 1.0;
  }
  let rimW = max(hw * 0.7, 0.03);
  if (dd > hw * 0.8 && dd < hw + rimW) { r.y = m.depth * 0.35 * smoothstep(hw * 0.8, hw, dd) * (1.0 - smoothstep(hw, hw + rimW, dd)); }
  return r;
}

// the block's marks into workgroup memory (each thread a share of the list)
fn gather(lid: u32, wid: vec2u) {
  if (lid == 0u) { atomicStore(&nNear, 0u); }
  workgroupBarrier();
  let tex = S.grid.y;
  let t0 = (S.win.xy + vec2f(wid * 16u)) * tex;
  let t1 = t0 + 16.0 * tex;
  let n = u32(S.grid.z);
  for (var i = lid; i < n; i += 256u) {
    let m = marks[i];
    let r = markReach(m) + tex;
    let lo = min(m.a, m.b) - r;
    let hi = max(m.a, m.b) + r;
    if (any(hi < t0) || any(lo > t1)) { continue; }
    let k = atomicAdd(&nNear, 1u);
    if (k < MAXNEAR) { near[k] = i; }
  }
  workgroupBarrier();
}

// the marks at p over (h, turned)
fn press(p: vec2f, v0: vec2f) -> vec2f {
  var h = v0.x;
  var t = v0.y;
  let n = min(atomicLoad(&nNear), MAXNEAR);
  for (var k = 0u; k < n; k++) {
    let m = marks[near[k]];
    let r = markAt(p, m);
    if (r.w > 0.0) {
      h = mix(h, 0.0, r.w);
      t = select(t, 0.0, r.w > 0.5);
    }
    if (r.x < 1e2) { h = min(h, r.x); }
    if (r.y > -1e2) { h = max(h, r.y); }
    if (r.z > 0.5) { t = max(t, m.t); }
  }
  return vec2f(h, t);
}

fn loadIn(c: vec2i, n: i32) -> vec2f {
  if (!inWin(c, S.win.zw, n)) { return vec2f(0.0); }
  return unpack2x16float(textureLoad(sandIn, slotOf(c, n), 0).r);
}

@compute @workgroup_size(16, 16)
fn sim(@builtin(global_invocation_id) gid: vec3u, @builtin(local_invocation_index) lid: u32, @builtin(workgroup_id) wid: vec3u) {
  gather(lid, wid.xy);
  let n = i32(S.grid.x);
  let c = vec2i(S.win.xy) + vec2i(gid.xy);
  var v = loadIn(c, n);
  // settling: a step steeper than the sand holds slumps toward its neighbour, and the wind softens every step a
  // little; each flux the same either way between two texels, so no sand's made or lost
  let hold = S.look.x;
  // (explicit 4-neighbour diffusion is stable while slump + soft <= 0.25: kept to 0.1 + 0.08)
  let soft = clamp(S.sim.y, 0.0, 0.08);
  var flux = 0.0;
  for (var k = 0; k < 4; k++) {
    let o = select(select(vec2i(0, -1), vec2i(0, 1), k == 1), select(vec2i(-1, 0), vec2i(1, 0), k == 2), k >= 2);
    let cn = c + o;
    if (!inWin(cn, S.win.xy, n)) { continue; }
    let dh = loadIn(cn, n).x - v.x;
    flux += sign(dh) * max(abs(dh) - hold, 0.0) * 0.1 + dh * soft;
  }
  v.x += flux;
  let p = (vec2f(c) + 0.5) * S.grid.y;
  v = press(p, v);
  textureStore(sandOut, slotOf(c, n), vec4u(pack2x16float(v), 0u, 0u, 0u));
}

@compute @workgroup_size(16, 16)
fn stamp(@builtin(global_invocation_id) gid: vec3u, @builtin(local_invocation_index) lid: u32, @builtin(workgroup_id) wid: vec3u) {
  gather(lid, wid.xy);
  let n = i32(S.grid.x);
  let c = vec2i(S.win.xy) + vec2i(gid.xy);
  let s = slotOf(c, n);
  var v = vec2f(0.0);
  if (inWin(c, S.win.zw, n)) { v = unpack2x16float(textureLoad(sandRw, s).r); }
  // (the coarse window isn't simulated: the wind's wear since its last step fades it as a whole, S.sim.y the factor left)
  v.x *= clamp(S.sim.y, 0.0, 1.0);
  let p = (vec2f(c) + 0.5) * S.grid.y;
  v = press(p, v);
  textureStore(sandRw, s, vec4u(pack2x16float(v), 0u, 0u, 0u));
}
