import { type V3 } from './math.js';
/** a quaternion: x, y, z, w */
export type Q = [number, number, number, number];
export declare const qmul: (a: ArrayLike<number>, b: ArrayLike<number>) => Q;
export declare const qrot: (q: ArrayLike<number>, v: ArrayLike<number>) => V3;
export declare const qaxis: (axis: V3, a: number) => Q;
export declare const qnorm: (q: ArrayLike<number>) => Q;
/** the least turn taking the way a onto the way b (unit) */
export declare function qbetween(a: V3, b: V3): Q;
/** the body's bones a clip carries (HeroRig's CORE but its root), in the clip's order */
export declare const CLIP_BONES: readonly ["pelvis", "spine", "chest", "neck", "head", "clavL", "uarmL", "farmL", "handL", "clavR", "uarmR", "farmR", "handR", "thighL", "shinL", "footL", "toeL", "thighR", "shinR", "footR", "toeR"];
export type ClipBone = (typeof CLIP_BONES)[number];
export declare const NCLIP: 21;
export declare const CLIP_INDEX: Record<ClipBone, number>;
/** each of the body's bones in a capture's skeleton: from one joint to another (its way), turned as a third is (its
 *  twist). A joint `<name>_end` is the end site under `<name>` */
export type BoneMap = Record<ClipBone, [from: string, to: string, rot: string]>;
/** the CMU motion capture library's skeleton (as converted to BVH by Bruce Hahne: Hips, LowerBack, Spine, Spine1,
 *  Neck, Neck1, Head, LeftShoulder ...) */
export declare const CMU_MAP: BoneMap;
/** Mixamo's skeleton (and the many that copy its names; a `mixamorig:` prefix is dropped) */
export declare const MIXAMO_MAP: BoneMap;
export interface Bvh {
    names: string[];
    parent: number[];
    offset: V3[];
    /** each joint's channels: where they start in a frame's numbers, and what they are ('Xposition', 'Zrotation' ...) */
    chan: {
        at: number;
        kinds: string[];
    }[];
    /** frames, seconds a frame, numbers a frame, the numbers */
    nf: number;
    dt: number;
    stride: number;
    data: Float32Array;
}
/** a BVH file's skeleton and motion. Joint names lose any `prefix:`; end sites are joints named `<parent>_end` */
export declare function parseBVH(text: string): Bvh;
/** every joint's place and turn in the capture's world at frame f (null: the rest, every channel zero) */
export declare function bvhPose(b: Bvh, f: number | null, pos?: V3[], rot?: Q[]): {
    pos: V3[];
    rot: Q[];
};
/** a clip's pose at a moment, the body's 21 bones (CLIP_BONES), in the frame of the actor's facing (x its left, y up,
 *  z forward: as HeroRig's body), lengths in the actor's legs (hip to ankle) */
export declare class ClipPose {
    /** the actor's rest: each bone's way with every joint at zero (the clip's, shared by every pose of it) */
    rest: Float32Array;
    /** the hips' height over the floor and each ankle's at rest */
    hipH: number;
    ankleH: number;
    /** each bone's way (unit) */
    dir: Float32Array<ArrayBuffer>;
    /** each bone's turn from the actor's rest (its twist read from it) */
    rot: Float32Array<ArrayBuffer>;
    /** the hips: across, over the floor, along */
    root: V3;
    /** each ankle's lift off the floor over its rest height, and how surely that foot is down (0..1) */
    lift: [number, number];
    contact: [number, number];
    constructor(
    /** the actor's rest: each bone's way with every joint at zero (the clip's, shared by every pose of it) */
    rest?: Float32Array, 
    /** the hips' height over the floor and each ankle's at rest */
    hipH?: number, ankleH?: number);
}
/** a pose between two by k (0: a, 1: b), into out (which may be a or b): the ways and turns along the sphere's chord */
export declare function mixPose(a: ClipPose, b: ClipPose, k: number, out: ClipPose): ClipPose;
export interface ClipOpts {
    name?: string;
    /** frames a second kept (30) */
    fps?: number;
    /** the stretch of the capture taken (s) */
    from?: number;
    to?: number;
    /** its skeleton's map (found from its joints' names if not given) */
    map?: BoneMap;
    /** played round and round (its end crossfaded into its start over `blend` s) */
    loop?: boolean;
    blend?: number;
    /** the drift and slow turning taken out over about this long (s; 0.6). 0: none (the clip moves and turns as captured) */
    settle?: number;
    /** played this many times faster (1) */
    speed?: number;
}
export declare class Clip {
    name: string;
    fps: number;
    n: number;
    loop: boolean;
    blend: number;
    rest: Float32Array<ArrayBuffer>;
    hipH: number;
    ankleH: number;
    dir: Float32Array;
    rot: Float32Array;
    root: Float32Array;
    lift: Float32Array;
    contact: Float32Array;
    /** what the settling took out: the drift (across, along: legs) and the turn (rad, to the left +), from the start */
    travel: Float32Array;
    private a;
    private b;
    constructor(name: string, fps: number, n: number, loop?: boolean, blend?: number);
    /** how long it runs (s); a loop's period is shorter by its blend */
    get len(): number;
    get period(): number;
    private get blendS();
    pose(): ClipPose;
    /** the pose t s in (a loop's wrapped round, its end crossfaded into its start; else held at its ends) */
    sample(t: number, out?: ClipPose): ClipPose;
    private raw;
}
/** the map a skeleton's joints' names fit */
export declare function mapFor(names: string[]): BoneMap;
/** a capture (BVH text) as a clip */
export declare function clipFromBVH(text: string, o?: ClipOpts): Clip;
export declare function packClips(clips: Clip[]): Uint8Array;
export declare function unpackClips(bytes: ArrayBuffer | Uint8Array): Clip[];
/** clips played one after another, each crossfaded into the next: `play` a clip (from its start, or at a moment of a
 *  clock, so a body that wakes is where it would have been), `update(dt)` for this frame's pose */
export declare class ClipPlayer {
    clip: Clip | null;
    t: number;
    speed: number;
    private from;
    private fade;
    private fadeT;
    private A;
    private Bp;
    private out;
    /** play `clip` from t s in (0), crossfaded from what played over `fade` s (0.4) */
    play(clip: Clip, o?: {
        at?: number;
        fade?: number;
        speed?: number;
    }): void;
    stop(): void;
    /** whether a clip that doesn't loop has run out (less `ahead` s) */
    done(ahead?: number): boolean;
    update(dt: number): ClipPose | null;
}
//# sourceMappingURL=clip.d.ts.map