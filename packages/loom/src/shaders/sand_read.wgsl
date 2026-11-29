// Marks in the sand as a host's ground reads them (loom/sand: #include "loom/sand_read"; after Earth's
// web/src/sand/read.wgsl; the windows are ../sand/field.ts's, kept by ../sand/marks.ts SandMarks, which fills SV and
// whose `bind()` gives SV, sandL0 and sandL1 for the draw):
// the finer window that holds a point, blended into the coarser at its edges; the normal from the marks' height (a low
// sun on footprints and grooves is the whole picture), turned sand a shade darker drying over minutes, a little shade in
// the hollows. Near, on a desktop, the view ray is stepped into the height first (parallax), so a footprint has a near
// wall and a far one. Call sandMarksAt(p, v, dist, foot) from the ground's fragment and add its gradient to the ground's.

// each window: xy its first texel's corner (m), z metres a texel, w texels across (0: none); now: x the sand clock (h),
// y on, z -, w parallax (1)
struct SandView { l0: vec4f, l1: vec4f, now: vec4f }
@group(3) @binding(0) var<uniform> SV: SandView;
@group(3) @binding(1) var sandL0: texture_2d<u32>;
@group(3) @binding(2) var sandL1: texture_2d<u32>;

fn sandTexel(L: u32, c: vec2i, n: i32) -> vec2f {
  let s = ((c % vec2i(n)) + vec2i(n)) % vec2i(n);
  if (L == 0u) { return unpack2x16float(textureLoad(sandL0, s, 0).r); }
  return unpack2x16float(textureLoad(sandL1, s, 0).r);
}

fn sandWin(L: u32) -> vec4f { return select(SV.l1, SV.l0, L == 0u); }

// (height, turned) at xz from window L, bilinear
fn sandLevel(L: u32, xz: vec2f) -> vec2f {
  let W = sandWin(L);
  let n = i32(W.w);
  let q = xz / W.z - 0.5;
  let fi = floor(q);
  let i = vec2i(fi);
  let f = q - fi;
  let a = sandTexel(L, i, n);
  let b = sandTexel(L, i + vec2i(1, 0), n);
  let c = sandTexel(L, i + vec2i(0, 1), n);
  let d = sandTexel(L, i + vec2i(1, 1), n);
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

// how far inside window L xz is (1 well in, 0 at or past its edge)
fn sandInside(L: u32, xz: vec2f) -> f32 {
  let W = sandWin(L);
  if (W.w <= 0.0) { return 0.0; }
  let q = (xz - W.xy) / (W.z * W.w);
  let e = min(min(q.x, 1.0 - q.x), min(q.y, 1.0 - q.y));
  return smoothstep(0.02, 0.1, e);
}

// (height, turned, how much of either window is here)
fn sandAt(xz: vec2f) -> vec3f {
  let k0 = sandInside(0u, xz);
  let k1 = sandInside(1u, xz);
  var v = vec2f(0.0);
  var w = 0.0;
  if (k1 > 0.0) { v = sandLevel(1u, xz); w = k1; }
  if (k0 > 0.0) { v = mix(v, sandLevel(0u, xz), k0); w = max(w, k0); }
  return vec3f(v, w);
}

// the finer window's texel at xz (m)
fn sandTexelAt(xz: vec2f) -> f32 { return select(SV.l1.z, SV.l0.z, sandInside(0u, xz) > 0.5); }

// the near view's ray stepped into the height (parallax): where along it the sand's surface is met; p the ground's
// point, v toward the eye
fn sandParallax(p: vec3f, v: vec3f, dist: f32) -> vec2f {
  if (SV.now.w < 0.5 || dist > 12.0 || v.y < 0.08) { return p.xz; }
  let top = 0.03;
  let bottom = -0.06;
  let run = -v.xz / v.y;
  let reach = length(run) * (top - bottom);
  let n = clamp(ceil(reach / (SV.l0.z * 0.5)), 4.0, 20.0);
  let dy = (top - bottom) / n;
  var xz = p.xz - run * top;
  var y = top;
  var gap = sandAt(xz).x - y;
  if (gap >= 0.0) { return xz; }
  for (var i = 0; i < 20; i++) {
    if (f32(i) >= n) { break; }
    let nxz = xz + run * dy;
    let ny = y - dy;
    let ngap = sandAt(nxz).x - ny;
    if (ngap >= 0.0) {
      let f = gap / (gap - ngap);
      return mix(xz, nxz, f);
    }
    xz = nxz;
    y = ny;
    gap = ngap;
  }
  return xz;
}

// the marks at a ground point seen from `v` at `dist`: (gradient x, gradient z, how turned 0..1, hollow 0..1)
fn sandMarksAt(p: vec3f, v: vec3f, dist: f32, foot: f32) -> vec4f {
  if (SV.now.y < 0.5 || dist > 140.0) { return vec4f(0.0); }
  let xz = sandParallax(p, v, dist);
  let here = sandAt(xz);
  if (here.z <= 0.0) { return vec4f(0.0); }
  let e = sandTexelAt(xz);
  let hx = sandAt(xz + vec2f(e, 0.0)).x - sandAt(xz - vec2f(e, 0.0)).x;
  let hz = sandAt(xz + vec2f(0.0, e)).x - sandAt(xz - vec2f(0.0, e)).x;
  // (fading with distance where a texel's under a pixel and would only shimmer)
  let fine = 1.0 - smoothstep(1.5, 4.0, foot / e);
  let grad = vec2f(hx, hz) / (2.0 * e) * here.z * mix(0.35, 1.0, fine);
  let fresh = select(0.0, 1.0 - smoothstep(0.0, 0.25, SV.now.x - here.y), here.y > 0.0);
  return vec4f(grad, fresh * here.z, clamp(-here.x / 0.04, 0.0, 1.0) * here.z);
}
