// Motion capture, played on any of the cast's bodies. A clip is read from a capture (BVH: the CMU library, Mixamo's,
// any whose joints are named as one of the maps below, or given a map of its own) into a pose that knows nothing of the
// actor who made it: each of the body's 21 bones as the way it points and how it's turned, in the frame of the actor's
// own facing, the hips' height over the floor, each ankle's lift off it and whether that foot is down. HeroRig fits it
// to whichever body plays it (RigInput.clip): its bones' own lengths along the clip's ways, its rest turned onto the
// actor's, its feet on its own ground and planted where the clip's are down, its hands' goals over the clip's arms.
//
// "In place" (the default): the clip's slow drift across the floor and its slow turning are taken out (a gaussian over
// `settle` s), so an actor telling a story stays on the spot and facing the way the body is put, while every shift of
// weight, step and turn of the shoulders stays in. What was taken out is kept as `travel` for a caller that would
// rather move the body by it (root motion).
import { type V3, sub, norm, cross, dot, len, clamp, smoothstep } from './math.js';

/** a quaternion: x, y, z, w */
export type Q = [number, number, number, number];
export const qmul = (a: ArrayLike<number>, b: ArrayLike<number>): Q => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
export const qrot = (q: ArrayLike<number>, v: ArrayLike<number>): V3 => {
  const x = q[0], y = q[1], z = q[2], w = q[3];
  const tx = 2 * (y * v[2] - z * v[1]), ty = 2 * (z * v[0] - x * v[2]), tz = 2 * (x * v[1] - y * v[0]);
  return [v[0] + w * tx + (y * tz - z * ty), v[1] + w * ty + (z * tx - x * tz), v[2] + w * tz + (x * ty - y * tx)];
};
export const qaxis = (axis: V3, a: number): Q => { const s = Math.sin(a / 2); return [axis[0] * s, axis[1] * s, axis[2] * s, Math.cos(a / 2)]; };
export const qnorm = (q: ArrayLike<number>): Q => { const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1; return [q[0] / l, q[1] / l, q[2] / l, q[3] / l]; };
/** the least turn taking the way a onto the way b (unit) */
export function qbetween(a: V3, b: V3): Q {
  const d = dot(a, b);
  if (d < -0.99999) {
    let ax = cross([1, 0, 0], a);
    if (len(ax) < 1e-4) ax = cross([0, 1, 0], a);
    return qaxis(norm(ax), Math.PI);
  }
  const c = cross(a, b);
  return qnorm([c[0], c[1], c[2], 1 + d]);
}

/** the body's bones a clip carries (HeroRig's CORE but its root), in the clip's order */
export const CLIP_BONES = ['pelvis', 'spine', 'chest', 'neck', 'head', 'clavL', 'uarmL', 'farmL', 'handL', 'clavR', 'uarmR', 'farmR',
  'handR', 'thighL', 'shinL', 'footL', 'toeL', 'thighR', 'shinR', 'footR', 'toeR'] as const;
export type ClipBone = (typeof CLIP_BONES)[number];
export const NCLIP = CLIP_BONES.length;
export const CLIP_INDEX: Record<ClipBone, number> = Object.fromEntries(CLIP_BONES.map((b, i) => [b, i])) as Record<ClipBone, number>;

/** each of the body's bones in a capture's skeleton: from one joint to another (its way), turned as a third is (its
 *  twist). A joint `<name>_end` is the end site under `<name>` */
export type BoneMap = Record<ClipBone, [from: string, to: string, rot: string]>;
const limbs = (L: string, R: string, j: (side: string) => Record<string, [string, string, string]>) => ({ ...j(L), ...j(R) });
/** the CMU motion capture library's skeleton (as converted to BVH by Bruce Hahne: Hips, LowerBack, Spine, Spine1,
 *  Neck, Neck1, Head, LeftShoulder ...) */
export const CMU_MAP: BoneMap = {
  pelvis: ['Hips', 'Spine', 'LowerBack'], spine: ['Spine', 'Spine1', 'Spine'], chest: ['Spine1', 'Neck1', 'Spine1'],
  neck: ['Neck1', 'Head', 'Neck1'], head: ['Head', 'Head_end', 'Head'],
  ...limbs('L', 'R', (T) => {
    const S = T === 'L' ? 'Left' : 'Right';
    return {
      ['clav' + T]: [S + 'Shoulder', S + 'Arm', S + 'Shoulder'], ['uarm' + T]: [S + 'Arm', S + 'ForeArm', S + 'Arm'],
      ['farm' + T]: [S + 'ForeArm', S + 'Hand', S + 'ForeArm'], ['hand' + T]: [S + 'Hand', S + 'HandIndex1', S + 'Hand'],
      ['thigh' + T]: [S + 'UpLeg', S + 'Leg', S + 'UpLeg'], ['shin' + T]: [S + 'Leg', S + 'Foot', S + 'Leg'],
      ['foot' + T]: [S + 'Foot', S + 'ToeBase', S + 'Foot'], ['toe' + T]: [S + 'ToeBase', S + 'ToeBase_end', S + 'ToeBase'],
    };
  }),
} as BoneMap;
/** Mixamo's skeleton (and the many that copy its names; a `mixamorig:` prefix is dropped) */
export const MIXAMO_MAP: BoneMap = {
  pelvis: ['Hips', 'Spine', 'Hips'], spine: ['Spine', 'Spine2', 'Spine1'], chest: ['Spine2', 'Neck', 'Spine2'],
  neck: ['Neck', 'Head', 'Neck'], head: ['Head', 'HeadTop_End', 'Head'],
  ...limbs('L', 'R', (T) => {
    const S = T === 'L' ? 'Left' : 'Right';
    return {
      ['clav' + T]: [S + 'Shoulder', S + 'Arm', S + 'Shoulder'], ['uarm' + T]: [S + 'Arm', S + 'ForeArm', S + 'Arm'],
      ['farm' + T]: [S + 'ForeArm', S + 'Hand', S + 'ForeArm'], ['hand' + T]: [S + 'Hand', S + 'HandMiddle1', S + 'Hand'],
      ['thigh' + T]: [S + 'UpLeg', S + 'Leg', S + 'UpLeg'], ['shin' + T]: [S + 'Leg', S + 'Foot', S + 'Leg'],
      ['foot' + T]: [S + 'Foot', S + 'ToeBase', S + 'Foot'], ['toe' + T]: [S + 'ToeBase', S + 'Toe_End', S + 'ToeBase'],
    };
  }),
} as BoneMap;

// ---------------------------------------------------------------- BVH
export interface Bvh {
  names: string[]; parent: number[]; offset: V3[];
  /** each joint's channels: where they start in a frame's numbers, and what they are ('Xposition', 'Zrotation' ...) */
  chan: { at: number; kinds: string[] }[];
  /** frames, seconds a frame, numbers a frame, the numbers */
  nf: number; dt: number; stride: number; data: Float32Array;
}
/** a BVH file's skeleton and motion. Joint names lose any `prefix:`; end sites are joints named `<parent>_end` */
export function parseBVH(text: string): Bvh {
  const tok = text.split(/\s+/).filter(Boolean);
  let p = 0;
  const names: string[] = [], parent: number[] = [], offset: V3[] = [], chan: Bvh['chan'] = [];
  const stack: number[] = [];
  let stride = 0, cur = -1;
  while (p < tok.length && tok[p] !== 'MOTION') {
    const t = tok[p++];
    if (t === 'ROOT' || t === 'JOINT' || t === 'End') {
      const name = t === 'End' ? `${names[stack[stack.length - 1]]}_end` : tok[p].replace(/^.*:/, '');
      p++;
      cur = names.length;
      names.push(name); parent.push(stack.length ? stack[stack.length - 1] : -1); offset.push([0, 0, 0]); chan.push({ at: stride, kinds: [] });
    } else if (t === '{') stack.push(cur);
    else if (t === '}') { stack.pop(); cur = stack.length ? stack[stack.length - 1] : -1; }
    else if (t === 'OFFSET') { offset[cur] = [+tok[p], +tok[p + 1], +tok[p + 2]]; p += 3; }
    else if (t === 'CHANNELS') {
      const n = +tok[p++];
      chan[cur] = { at: stride, kinds: tok.slice(p, p + n) };
      p += n; stride += n;
    }
  }
  p++; // MOTION
  let nf = 0, dt = 1 / 30;
  while (p < tok.length) {
    if (tok[p] === 'Frames:') { nf = +tok[p + 1]; p += 2; } else if (tok[p] === 'Frame' && tok[p + 1] === 'Time:') { dt = +tok[p + 2]; p += 3; break; } else p++;
  }
  nf = Math.min(nf, Math.floor((tok.length - p) / Math.max(stride, 1)));
  const data = new Float32Array(nf * stride);
  for (let i = 0; i < data.length; i++) data[i] = +tok[p + i];
  return { names, parent, offset, chan, nf, dt, stride, data };
}
const AXES: Record<string, V3> = { X: [1, 0, 0], Y: [0, 1, 0], Z: [0, 0, 1] };
/** every joint's place and turn in the capture's world at frame f (null: the rest, every channel zero) */
export function bvhPose(b: Bvh, f: number | null, pos: V3[] = [], rot: Q[] = []): { pos: V3[]; rot: Q[] } {
  const D = b.data, k0 = f === null ? -1 : f * b.stride;
  for (let j = 0; j < b.names.length; j++) {
    let q: Q = [0, 0, 0, 1];
    let tr: V3 = [b.offset[j][0], b.offset[j][1], b.offset[j][2]];
    const C = b.chan[j];
    let posSet = false;
    for (let c = 0; c < C.kinds.length; c++) {
      const v = k0 < 0 ? 0 : D[k0 + C.at + c], kind = C.kinds[c], ax = kind[0].toUpperCase();
      if (/position/i.test(kind)) {
        if (!posSet) { tr = b.parent[j] < 0 ? [b.offset[j][0], b.offset[j][1], b.offset[j][2]] : [0, 0, 0]; posSet = true; }
        tr[ax === 'X' ? 0 : ax === 'Y' ? 1 : 2] += v;
      } else q = qmul(q, qaxis(AXES[ax], (v * Math.PI) / 180));
    }
    const pj = b.parent[j];
    if (pj < 0) { pos[j] = tr; rot[j] = q; } else {
      const o = qrot(rot[pj], tr), pp = pos[pj];
      pos[j] = [pp[0] + o[0], pp[1] + o[1], pp[2] + o[2]];
      rot[j] = qnorm(qmul(rot[pj], q));
    }
  }
  return { pos, rot };
}

// ---------------------------------------------------------------- the clip
/** a clip's pose at a moment, the body's 21 bones (CLIP_BONES), in the frame of the actor's facing (x its left, y up,
 *  z forward: as HeroRig's body), lengths in the actor's legs (hip to ankle) */
export class ClipPose {
  /** each bone's way (unit) */
  dir = new Float32Array(NCLIP * 3);
  /** each bone's turn from the actor's rest (its twist read from it) */
  rot = new Float32Array(NCLIP * 4);
  /** the hips: across, over the floor, along */
  root: V3 = [0, 0, 0];
  /** each ankle's lift off the floor over its rest height, and how surely that foot is down (0..1) */
  lift: [number, number] = [0, 0];
  contact: [number, number] = [1, 1];
  constructor(
    /** the actor's rest: each bone's way with every joint at zero (the clip's, shared by every pose of it) */
    public rest: Float32Array = new Float32Array(NCLIP * 3),
    /** the hips' height over the floor and each ankle's at rest */
    public hipH = 1, public ankleH = 0.08,
  ) {}
}
const nl = (o: Float32Array, k: number) => { const l = Math.hypot(o[k], o[k + 1], o[k + 2]) || 1; o[k] /= l; o[k + 1] /= l; o[k + 2] /= l; };
const nl4 = (o: Float32Array, k: number) => { const l = Math.hypot(o[k], o[k + 1], o[k + 2], o[k + 3]) || 1; o[k] /= l; o[k + 1] /= l; o[k + 2] /= l; o[k + 3] /= l; };
/** a pose between two by k (0: a, 1: b), into out (which may be a or b): the ways and turns along the sphere's chord */
export function mixPose(a: ClipPose, b: ClipPose, k: number, out: ClipPose): ClipPose {
  const j = 1 - k;
  for (let i = 0; i < NCLIP * 3; i++) out.dir[i] = a.dir[i] * j + b.dir[i] * k;
  for (let i = 0; i < NCLIP; i++) nl(out.dir, i * 3);
  for (let i = 0; i < NCLIP; i++) {
    const o = i * 4, s = a.rot[o] * b.rot[o] + a.rot[o + 1] * b.rot[o + 1] + a.rot[o + 2] * b.rot[o + 2] + a.rot[o + 3] * b.rot[o + 3] < 0 ? -k : k;
    for (let c = 0; c < 4; c++) out.rot[o + c] = a.rot[o + c] * j + b.rot[o + c] * s;
    nl4(out.rot, o);
  }
  for (let c = 0; c < 3; c++) out.root[c] = a.root[c] * j + b.root[c] * k;
  for (let c = 0; c < 2; c++) { out.lift[c] = a.lift[c] * j + b.lift[c] * k; out.contact[c] = a.contact[c] * j + b.contact[c] * k; }
  if (out !== a && out !== b) { out.rest = k < 0.5 ? a.rest : b.rest; out.hipH = a.hipH * j + b.hipH * k; out.ankleH = a.ankleH * j + b.ankleH * k; }
  return out;
}

export interface ClipOpts {
  name?: string;
  /** frames a second kept (30) */
  fps?: number;
  /** the stretch of the capture taken (s) */
  from?: number; to?: number;
  /** its skeleton's map (found from its joints' names if not given) */
  map?: BoneMap;
  /** played round and round (its end crossfaded into its start over `blend` s) */
  loop?: boolean; blend?: number;
  /** the drift and slow turning taken out over about this long (s; 0.6). 0: none (the clip moves and turns as captured) */
  settle?: number;
  /** played this many times faster (1) */
  speed?: number;
}
export class Clip {
  name: string; fps: number; n: number; loop: boolean; blend: number;
  rest = new Float32Array(NCLIP * 3);
  hipH = 1; ankleH = 0.08;
  dir: Float32Array; rot: Float32Array; root: Float32Array; lift: Float32Array; contact: Float32Array;
  /** what the settling took out: the drift (across, along: legs) and the turn (rad, to the left +), from the start */
  travel: Float32Array;
  private a = new ClipPose(); private b = new ClipPose();
  constructor(name: string, fps: number, n: number, loop = false, blend = 0.5) {
    this.name = name; this.fps = fps; this.n = n; this.loop = loop; this.blend = blend;
    this.dir = new Float32Array(n * NCLIP * 3); this.rot = new Float32Array(n * NCLIP * 4); this.root = new Float32Array(n * 3);
    this.lift = new Float32Array(n * 2); this.contact = new Float32Array(n * 2); this.travel = new Float32Array(n * 3);
  }
  /** how long it runs (s); a loop's period is shorter by its blend */
  get len() { return (this.n - 1) / this.fps; }
  get period() { return this.loop ? this.len - this.blendS : this.len; }
  private get blendS() { return Math.min(this.blend, this.len * 0.3); }
  pose(): ClipPose { const p = new ClipPose(this.rest, this.hipH, this.ankleH); return p; }
  /** the pose t s in (a loop's wrapped round, its end crossfaded into its start; else held at its ends) */
  sample(t: number, out: ClipPose = this.pose()): ClipPose {
    out.rest = this.rest; out.hipH = this.hipH; out.ankleH = this.ankleH;
    if (!this.loop) return this.raw(clamp(t, 0, this.len), out);
    const X = this.blendS, P = this.len - X;
    const u = ((t % P) + P) % P;
    if (u >= X) return this.raw(u, out);
    this.raw(u + P, this.a); this.raw(u, this.b);
    this.a.rest = this.b.rest = this.rest;
    return mixPose(this.a, this.b, smoothstep(0, 1, u / X), out);
  }
  private raw(t: number, out: ClipPose): ClipPose {
    const f = clamp(t * this.fps, 0, this.n - 1), i0 = Math.floor(f), i1 = Math.min(i0 + 1, this.n - 1), k = f - i0, j = 1 - k;
    const D = this.dir, R = this.rot, d0 = i0 * NCLIP * 3, d1 = i1 * NCLIP * 3, r0 = i0 * NCLIP * 4, r1 = i1 * NCLIP * 4;
    for (let i = 0; i < NCLIP * 3; i++) out.dir[i] = D[d0 + i] * j + D[d1 + i] * k;
    for (let i = 0; i < NCLIP; i++) nl(out.dir, i * 3);
    for (let i = 0; i < NCLIP; i++) {
      const o = i * 4, s = R[r0 + o] * R[r1 + o] + R[r0 + o + 1] * R[r1 + o + 1] + R[r0 + o + 2] * R[r1 + o + 2] + R[r0 + o + 3] * R[r1 + o + 3] < 0 ? -k : k;
      for (let c = 0; c < 4; c++) out.rot[o + c] = R[r0 + o + c] * j + R[r1 + o + c] * s;
      nl4(out.rot, o);
    }
    for (let c = 0; c < 3; c++) out.root[c] = this.root[i0 * 3 + c] * j + this.root[i1 * 3 + c] * k;
    for (let c = 0; c < 2; c++) {
      out.lift[c] = this.lift[i0 * 2 + c] * j + this.lift[i1 * 2 + c] * k;
      out.contact[c] = this.contact[i0 * 2 + c] * j + this.contact[i1 * 2 + c] * k;
    }
    return out;
  }
}

const gauss = (v: Float64Array, sigma: number): Float64Array => {
  if (sigma <= 0) return v.slice();
  const r = Math.ceil(sigma * 3), w: number[] = [];
  for (let i = -r; i <= r; i++) w.push(Math.exp(-(i * i) / (2 * sigma * sigma)));
  const o = new Float64Array(v.length);
  for (let i = 0; i < v.length; i++) {
    let s = 0, ws = 0;
    for (let k = -r; k <= r; k++) { const j = clamp(i + k, 0, v.length - 1); s += v[j] * w[k + r]; ws += w[k + r]; }
    o[i] = s / ws;
  }
  return o;
};
/** the map a skeleton's joints' names fit */
export function mapFor(names: string[]): BoneMap {
  const has = (n: string) => names.includes(n);
  if (has('LowerBack') && has('Neck1')) return CMU_MAP;
  if (has('Spine2') && has('HeadTop_End')) return MIXAMO_MAP;
  throw new Error(`clip: no map for a skeleton with joints ${names.slice(0, 12).join(', ')} ... (pass ClipOpts.map)`);
}

/** a capture (BVH text) as a clip */
export function clipFromBVH(text: string, o: ClipOpts = {}): Clip {
  const b = parseBVH(text);
  const map = o.map ?? mapFor(b.names);
  const J = (n: string) => { const j = b.names.indexOf(n); if (j < 0) throw new Error(`clip: no joint ${n}`); return j; };
  const seg = CLIP_BONES.map((k) => map[k].map(J) as [number, number, number]);
  const rest = bvhPose(b, null);
  const footJ = [J(map.footL[0]), J(map.footR[0]), J(map.toeL[0]), J(map.toeR[0]), J(map.toeL[1]), J(map.toeR[1])];
  const legOf = (P: V3[], T: 'L' | 'R') => len(sub(P[J(map[`thigh${T}`][1])], P[J(map[`thigh${T}`][0])])) + len(sub(P[J(map[`shin${T}`][1])], P[J(map[`shin${T}`][0])]));
  const Ls = (legOf(rest.pos, 'L') + legOf(rest.pos, 'R')) / 2;
  const floorOf = (P: V3[]) => Math.min(...footJ.map((j) => P[j][1]));
  const hips = J(map.pelvis[0]), ankle = [J(map.footL[0]), J(map.footR[0])], hipJ = [J(map.thighL[0]), J(map.thighR[0])];
  const restFloor = floorOf(rest.pos);
  const fps = o.fps ?? 30, speed = o.speed ?? 1;
  const f0 = Math.max(0, Math.round((o.from ?? 0) / b.dt)), f1 = Math.min(b.nf, o.to != null ? Math.round(o.to / b.dt) : b.nf);
  const src = f1 - f0;
  if (src < 2) throw new Error('clip: fewer than two frames');
  // (every source frame posed once: what the clip keeps is read from these)
  const P: V3[][] = [], R: Q[][] = [];
  for (let f = f0; f < f1; f++) { const x = bvhPose(b, f); P.push(x.pos); R.push(x.rot); }
  // (the floor: the feet's lowest points over the clip, a low percentile of them; the facing and the hips' drift)
  const lows = P.map(floorOf).sort((x, y) => x - y);
  const floor = lows[Math.floor(lows.length * 0.05)];
  const yaw = new Float64Array(src), cx = new Float64Array(src), cz = new Float64Array(src);
  for (let i = 0; i < src; i++) {
    const l = sub(P[i][hipJ[0]], P[i][hipJ[1]]);
    let a = Math.atan2(-l[2], l[0]);
    if (i > 0) { while (a - yaw[i - 1] > Math.PI) a -= 2 * Math.PI; while (a - yaw[i - 1] < -Math.PI) a += 2 * Math.PI; }
    yaw[i] = a; cx[i] = P[i][hips][0]; cz[i] = P[i][hips][2];
  }
  const sig = (o.settle ?? 0.6) / b.dt;
  const yawS = o.settle === 0 ? yaw.map(() => yaw[0]) : gauss(yaw, sig), cxS = o.settle === 0 ? cx.map(() => cx[0]) : gauss(cx, sig), czS = o.settle === 0 ? cz.map(() => cz[0]) : gauss(cz, sig);
  // (each ankle's height over the floor standing on it: low in the clip, a foot is mostly down — the capture's own, not
  // the rest's, whose foot may be pitched — and a foot is down when it's near that and hardly moving, eased over a
  // tenth of a second)
  const flat = [0, 1].map((s) => { const h = P.map((x) => (x[ankle[s]][1] - floor) / Ls).sort((x, y) => x - y); return h[Math.floor(h.length * 0.1)]; });
  const down = [new Float64Array(src), new Float64Array(src)];
  for (let i = 0; i < src; i++) for (let s = 0; s < 2; s++) {
    const a = P[i][ankle[s]], q = P[Math.min(i + 1, src - 1)][ankle[s]], p = P[Math.max(i - 1, 0)][ankle[s]];
    const v = len(sub(q, p)) / (b.dt * (Math.min(i + 1, src - 1) - Math.max(i - 1, 0) || 1)) / Ls;
    const lift = (a[1] - floor) / Ls - flat[s];
    down[s][i] = (1 - smoothstep(0.04, 0.1, lift)) * (1 - smoothstep(0.25, 0.7, v));
  }
  const downS = down.map((d) => gauss(d, 0.04 / b.dt));
  const len0 = (src - 1) * b.dt / speed, n = Math.max(2, Math.round(len0 * fps) + 1);
  const C = new Clip(o.name ?? 'clip', fps, n, o.loop ?? false, o.blend ?? 0.5);
  C.ankleH = (flat[0] + flat[1]) / 2;
  // (the hips' height standing straight: over the hip joints, a leg, an ankle — the rest's own legs may be splayed)
  C.hipH = (rest.pos[hips][1] - (rest.pos[hipJ[0]][1] + rest.pos[hipJ[1]][1]) / 2) / Ls + 1 + C.ankleH;
  seg.forEach(([a, z], k) => { const d = norm(sub(rest.pos[z], rest.pos[a])); C.rest.set(d, k * 3); });
  const y0 = yawS[0], c0: V3 = [cxS[0], 0, czS[0]];
  let prev: Float32Array | null = null;
  for (let fi = 0; fi < n; fi++) {
    // (the nearest source frame: a capture at 120 a second kept at 30)
    const i = clamp(Math.round((fi / fps) * speed / b.dt), 0, src - 1);
    const H = qaxis([0, 1, 0], -yawS[i]), Pi = P[i], Ri = R[i];
    seg.forEach(([a, z, r], k) => {
      C.dir.set(qrot(H, norm(sub(Pi[z], Pi[a]))), (fi * NCLIP + k) * 3);
      let q = qnorm(qmul(H, Ri[r]));
      const o4 = (fi * NCLIP + k) * 4;
      if (prev && q[0] * prev[k * 4] + q[1] * prev[k * 4 + 1] + q[2] * prev[k * 4 + 2] + q[3] * prev[k * 4 + 3] < 0) q = [-q[0], -q[1], -q[2], -q[3]];
      C.rot.set(q, o4);
    });
    prev = C.rot.subarray(fi * NCLIP * 4, (fi + 1) * NCLIP * 4);
    const hp = qrot(H, [Pi[hips][0] - cxS[i], 0, Pi[hips][2] - czS[i]]);
    C.root.set([hp[0] / Ls, (Pi[hips][1] - floor) / Ls, hp[2] / Ls], fi * 3);
    for (let s = 0; s < 2; s++) {
      C.lift[fi * 2 + s] = (Pi[ankle[s]][1] - floor) / Ls - flat[s];
      C.contact[fi * 2 + s] = clamp(downS[s][i], 0, 1);
    }
    const tr = qrot(qaxis([0, 1, 0], -y0), [cxS[i] - c0[0], 0, czS[i] - c0[2]]);
    C.travel.set([tr[0] / Ls, tr[2] / Ls, yawS[i] - y0], fi * 3);
  }
  return C;
}

// ---------------------------------------------------------------- a pack of clips (one file: 'CLP1')
// Per clip: a JSON header (name, fps, frames, loop, blend, rest, hipH, ankleH) and its frames as 16-bit numbers: the
// ways and the turns at 1/32767 (each turn's w kept positive and rebuilt), the hips, the lifts at 1/8192 leg, the
// contacts at 1/255, the travel as 32-bit floats. About 270 bytes a frame: 8 kB a second at 30 frames.
export function packClips(clips: Clip[]): Uint8Array {
  const parts: Uint8Array[] = [];
  const u32 = (v: number) => { const a = new Uint8Array(4); new DataView(a.buffer).setUint32(0, v, true); return a; };
  parts.push(new TextEncoder().encode('CLP1'), u32(clips.length));
  for (const C of clips) {
    const head = new TextEncoder().encode(JSON.stringify({ name: C.name, fps: C.fps, n: C.n, loop: C.loop, blend: C.blend, hipH: C.hipH, ankleH: C.ankleH, rest: Array.from(C.rest, (x) => +x.toFixed(5)) }));
    parts.push(u32(head.length), head);
    const n = C.n, per = NCLIP * 3 + NCLIP * 3 + 3 + 2;
    const body = new DataView(new ArrayBuffer(n * (per * 2 + 2 + 12)));
    let at = 0;
    const i16 = (v: number, s: number) => { body.setInt16(at, clamp(Math.round(v * s), -32767, 32767), true); at += 2; };
    for (let f = 0; f < n; f++) {
      for (let i = 0; i < NCLIP * 3; i++) i16(C.dir[f * NCLIP * 3 + i], 32767);
      for (let k = 0; k < NCLIP; k++) {
        const o = (f * NCLIP + k) * 4, sg = C.rot[o + 3] < 0 ? -1 : 1;
        for (let c = 0; c < 3; c++) i16(C.rot[o + c] * sg, 32767);
      }
      for (let c = 0; c < 3; c++) i16(C.root[f * 3 + c], 8192);
      for (let c = 0; c < 2; c++) i16(C.lift[f * 2 + c], 8192);
      for (let c = 0; c < 2; c++) { body.setUint8(at, Math.round(clamp(C.contact[f * 2 + c], 0, 1) * 255)); at += 1; }
      for (let c = 0; c < 3; c++) { body.setFloat32(at, C.travel[f * 3 + c], true); at += 4; }
    }
    parts.push(new Uint8Array(body.buffer));
  }
  const total = parts.reduce((s, p) => s + p.length, 0), out = new Uint8Array(total);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
export function unpackClips(bytes: ArrayBuffer | Uint8Array): Clip[] {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  if (new TextDecoder().decode(u8.subarray(0, 4)) !== 'CLP1') throw new Error('clip: not a clip pack');
  let at = 4;
  const count = dv.getUint32(at, true); at += 4;
  const out: Clip[] = [];
  for (let ci = 0; ci < count; ci++) {
    const hl = dv.getUint32(at, true); at += 4;
    const h = JSON.parse(new TextDecoder().decode(u8.subarray(at, at + hl))); at += hl;
    const C = new Clip(h.name, h.fps, h.n, h.loop, h.blend);
    C.hipH = h.hipH; C.ankleH = h.ankleH; C.rest.set(h.rest);
    const i16 = (s: number) => { const v = dv.getInt16(at, true) / s; at += 2; return v; };
    for (let f = 0; f < C.n; f++) {
      for (let i = 0; i < NCLIP * 3; i++) C.dir[f * NCLIP * 3 + i] = i16(32767);
      for (let i = 0; i < NCLIP; i++) nl(C.dir, (f * NCLIP + i) * 3);
      for (let k = 0; k < NCLIP; k++) {
        const o = (f * NCLIP + k) * 4, x = i16(32767), y = i16(32767), z = i16(32767);
        C.rot[o] = x; C.rot[o + 1] = y; C.rot[o + 2] = z; C.rot[o + 3] = Math.sqrt(Math.max(0, 1 - x * x - y * y - z * z));
        nl4(C.rot, o);
      }
      for (let c = 0; c < 3; c++) C.root[f * 3 + c] = i16(8192);
      for (let c = 0; c < 2; c++) C.lift[f * 2 + c] = i16(8192);
      for (let c = 0; c < 2; c++) { C.contact[f * 2 + c] = dv.getUint8(at) / 255; at += 1; }
      for (let c = 0; c < 3; c++) { C.travel[f * 3 + c] = dv.getFloat32(at, true); at += 4; }
    }
    // (the turns kept with w positive: made continuous again frame to frame, for the sampler's blends)
    for (let f = 1; f < C.n; f++) for (let k = 0; k < NCLIP; k++) {
      const o = (f * NCLIP + k) * 4, p = ((f - 1) * NCLIP + k) * 4;
      if (C.rot[o] * C.rot[p] + C.rot[o + 1] * C.rot[p + 1] + C.rot[o + 2] * C.rot[p + 2] + C.rot[o + 3] * C.rot[p + 3] < 0) for (let c = 0; c < 4; c++) C.rot[o + c] = -C.rot[o + c];
    }
    out.push(C);
  }
  return out;
}

// ---------------------------------------------------------------- playing
/** clips played one after another, each crossfaded into the next: `play` a clip (from its start, or at a moment of a
 *  clock, so a body that wakes is where it would have been), `update(dt)` for this frame's pose */
export class ClipPlayer {
  clip: Clip | null = null;
  t = 0;
  speed = 1;
  private from: { clip: Clip; t: number; speed: number } | null = null;
  private fade = 0; private fadeT = 0;
  private A: ClipPose | null = null; private Bp: ClipPose | null = null; private out: ClipPose | null = null;
  /** play `clip` from t s in (0), crossfaded from what played over `fade` s (0.4) */
  play(clip: Clip, o: { at?: number; fade?: number; speed?: number } = {}) {
    if (clip === this.clip && o.at === undefined) return;
    if (this.clip && (o.fade ?? 0.4) > 0) { this.from = { clip: this.clip, t: this.t, speed: this.speed }; this.fade = o.fade ?? 0.4; this.fadeT = 0; } else this.from = null;
    this.clip = clip; this.t = o.at ?? 0; this.speed = o.speed ?? 1;
  }
  stop() { this.clip = null; this.from = null; }
  /** whether a clip that doesn't loop has run out (less `ahead` s) */
  done(ahead = 0) { return !!this.clip && !this.clip.loop && this.t >= this.clip.len - ahead; }
  update(dt: number): ClipPose | null {
    const C = this.clip;
    if (!C) return null;
    this.t += dt * this.speed;
    this.out ??= C.pose();
    if (!this.from) return C.sample(this.t, this.out);
    this.from.t += dt * this.from.speed;
    this.fadeT += dt;
    const k = smoothstep(0, 1, this.fadeT / this.fade);
    if (k >= 1) { this.from = null; return C.sample(this.t, this.out); }
    this.A ??= C.pose(); this.Bp ??= C.pose();
    this.from.clip.sample(this.from.t, this.A); C.sample(this.t, this.Bp);
    return mixPose(this.A, this.Bp, k, this.out);
  }
}
