import type { Compute, Draw, Kit, RenderPass, StorageBuffer, UniformBuffer } from '@ericrius1/weft';
export interface BlownOptions {
    /** the pool's size (a desktop's 40k, a phone's 10k) */
    count: number;
    /** where the saltation grains end and the plumes end (shares of the pool) */
    split?: [number, number];
    /** the share of the dead that may be born each frame */
    birth?: number;
    /** how thick each kind is drawn ([grains, plumes, veils], 1 as designed) and the grains' size (1) */
    look?: [number, number, number, number];
    label?: string;
}
export declare class BlownSand {
    private kit;
    private shader;
    private bind;
    readonly pool: StorageBuffer;
    readonly u: UniformBuffer<any>;
    readonly step: Compute;
    private frame;
    private readonly count;
    private readonly split;
    private readonly birth;
    /** how thick each kind is drawn and the grains' size (see BlownOptions.look): change it any time */
    look: [number, number, number, number];
    constructor(kit: Kit, shader: any, bind: Record<string, unknown>, o: BlownOptions);
    /** its draw into a pass (after the sky); `bind` the host's own resources for its functions (default the step's) */
    draw(pass: RenderPass, o?: {
        bind?: Record<string, unknown>;
        phase?: string;
        label?: string;
    }): Draw;
    /** every frame, before the step runs: dt (s), the eye (m), a clock for the eddies (s) */
    update(dt: number, eye: [number, number, number], time: number): void;
    dispose(): void;
}
//# sourceMappingURL=blown.d.ts.map