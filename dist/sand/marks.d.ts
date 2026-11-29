/**
 * Marks in the sand (loom/sand, after Earth's web/src/sand/sand.ts): footprints and what's drawn, kept as records
 * (store.ts), a host's ground reading a picture of them round the player (field.ts; in WGSL #include
 * "loom/sand_read" and sandMarksAt). What it adds to Earth's:
 *   - the sand clock (hours since the session began, from 1: 0 is "never turned");
 *   - the wind's wear: the sand blowing (wind.ts saltation) softens the near window on the GPU and wears every kept
 *     mark at the same pace, so in a calm your trail lasts half an hour and in a gale a minute;
 *   - a foot set down: a sole the shape of a bare foot, turned to the way you're going, deeper at a run and landing,
 *     a scuff behind a hard landing.
 */
import type { Kit, Ref, RunEntry, Texture, UniformBuffer } from '@ericrius1/weft';
import { Field } from './field.js';
export { MARK, Store, type Mark, type MarkKind, type Shelf } from './store.js';
import { Store, type Mark, type MarkKind, type Shelf } from './store.js';
export type V3 = [number, number, number];
/**
 *   import { SandMarks } from '@ericrius1/loom/sand/marks';
 *   const marks = new SandMarks(kit, phone);                 // bind marks.tex[0], marks.tex[1] as sandL0, sandL1
 *   marks.step([x, y, z], fx, fz, speed);                    // a foot set down
 *   each frame: marks.update(x, z, dt, blow); kit.run([...marks.passes(), scene]); SandView = marks.views()
 */
export declare class SandMarks {
    readonly store: Store;
    readonly field: Field;
    readonly tex: Ref<Texture>[];
    private owed;
    private readonly base;
    private sweepIn;
    hours: number;
    /** the parallax march in the ground's shading (off on a phone) */
    parallax: boolean;
    /** what the ground's shading reads of the windows (sand_read's SV) */
    readonly view: UniformBuffer<any>;
    constructor(kit: Kit, phone: boolean);
    /** what a ground's draw binds for #include "loom/sand_read" */
    bind(): {
        SV: UniformBuffer<any>;
        sandL0: Ref<Texture>;
        sandL1: Ref<Texture>;
    };
    /** a mark onto the sand (x, z its ends) */
    mark(kind: MarkKind, ax: number, az: number, bx: number, bz: number, w: number, depth: number, shelf?: Shelf, n?: number): Mark;
    /** a soft breath over the sand at (x, z), `w` across: what was drawn or walked there smoothed away */
    soothe(x: number, z: number, w: number): void;
    /** a foot set down at p, facing (fx, fz), at `speed` m/s, landing at `impact` m/s (0 a step) */
    step(p: V3, fx: number, fz: number, speed: number, impact?: number): void;
    /**
     * Every frame: follow (x, z); `blow` the sand blowing there (0..1.5). The wind's wear and softening, the windows'
     * steps. Returns nothing; passes() has the frame's work.
     */
    update(x: number, z: number, dt: number, blow: number): void;
    /** what the ground's shading reads of the windows: [l0, l1, now] (each window: corner m, m a texel, texels; now:
     *  the clock (h), on, -, parallax) */
    views(): [number[], number[], number[]];
    passes(): RunEntry[];
    /** the windows given back */
    dispose(): void;
}
//# sourceMappingURL=marks.d.ts.map