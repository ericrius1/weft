/**
 * The sand's two windows round the player (loom/sand: shaders/sand_field.wgsl; after Earth's web/src/sand/field.ts): square
 * textures that wrap round as they move, each snapped to its own texels so nothing swims, a picture of the store's
 * marks (store.ts) round them —
 *   0  2 cm a texel (a phone's 3), 2048 across (41 m; a phone's 1024, 31 m): footprints, grooves, the sand settling
 *      and the wind softening it (simulated: field.wgsl sim)
 *   1  8 cm (a phone's 10), the same count across (164 m / 102 m): the trails and the drawings from further off
 * When a window moves, the strip it uncovers is cleared and the store's marks that touch it are pressed in again (as
 * worn as the wind has left them); a new mark goes into every window it shows in. The near window steps while
 * anything's settling or the wind is softening it, and twice a second otherwise; the coarse one when it has
 * something new.
 */
import { Ref, type Compute, type Kit, type PingPong, type RunEntry, type StorageBuffer, type Texture, type UniformBuffer } from '@ericrius1/weft';
import { type Mark, type Store } from './store.js';
export interface LevelSpec {
    n: number;
    texel: number;
    sim: boolean;
    minW: number;
}
export declare const DESKTOP: LevelSpec[];
export declare const PHONE: LevelSpec[];
interface Level {
    spec: LevelSpec;
    tex: Texture | PingPong<Texture>;
    u: UniformBuffer<any>;
    marks: StorageBuffer;
    queue: Mark[];
    origin: [number, number];
    prev: [number, number];
    run: RunEntry[];
    idle: number;
    /** the wind's wear when it last stepped (the coarse window fades by what's worn since) */
    worn: number;
    redraw: boolean;
}
export declare class Field {
    private kit;
    private store;
    readonly levels: Level[];
    private redrawT;
    private buf;
    private list;
    private settle;
    /** what the ground reads: each window's published texture (the near one's ping-pong follows its steps) */
    readonly out: Ref<Texture>[];
    /** its computes (to wait on their pipelines) */
    readonly computes: Compute[];
    constructor(kit: Kit, specs: LevelSpec[], store: Store);
    /** what the ground's view of each window is: its first texel's corner (m), metres a texel, texels across */
    view(i: number): [number, number, number, number];
    /** follow (x, z); this frame's new marks in; `dt` s; the softening owed (texel-steps, taken up to 0.2 a step:
     *  returns how much was); the sand clock (h) */
    update(x: number, z: number, dt: number, soften: number, hours: number): number;
    passes(): RunEntry[];
    /** its textures, buffers and computes given back */
    dispose(): void;
}
export {};
//# sourceMappingURL=field.d.ts.map