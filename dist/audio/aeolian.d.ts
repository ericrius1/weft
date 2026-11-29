export type V3 = [number, number, number];
export interface AeolianHearing {
    /** the wind's speed at the ears with its gust (m/s), and the gust a little way upwind (what's coming) */
    speed: number;
    coming: number;
    /** which way it blows (toward, x z) */
    dir: [number, number];
    /** the ears and the way they face */
    ear: V3;
    fwd: V3;
    up: V3;
}
export declare class AeolianSoundscape {
    readonly ac: BaseAudioContext;
    private readonly master;
    private readonly bufs;
    private readonly body;
    private readonly flow;
    private readonly upwind;
    private readonly hiss;
    private readonly crackle;
    private readonly whistles;
    private readonly boom;
    private readonly farBoom;
    private readonly hands;
    private time;
    private boomLevel;
    private handLevel;
    private handFreq;
    private nextFar;
    private farUntil;
    running: boolean;
    /** debug: what each layer's doing (the panel or the console can show it) */
    readonly levels: {
        body: number;
        flow: number;
        hiss: number;
        whistle: number;
        boom: number;
        far: number;
    };
    /** `given`: an offline context to render it to a file (a test, a preview), the speakers' own by default; `out`
     *  where it plays (the context's destination by default) */
    constructor(given?: BaseAudioContext, out?: AudioNode);
    private get live();
    resume(): void;
    pause(): void;
    dispose(): void;
    /** (a preview) a far dune singing soon */
    singSoon(after?: number): void;
    /** a foot set down at `speed` m/s (landing: `impact`) */
    footstep(speed: number, impact?: number): void;
    /** the bending's sounds: what kind, where, how much (rise/dig/draw: per frame, wave/crumble: once) */
    hand(kind: 'rise' | 'dig' | 'wave' | 'draw' | 'crumble', x: number, z: number, k: number): void;
    /** a deep whoomp of sand thrown out, and its hiss trailing */
    private whoomp;
    /** sand slid this frame (bend.ts avalanche: m³ and where): the dune sings from there */
    avalanche(mass: number, x: number, z: number): void;
    /** every frame: the wind at the ears, the ears' pose */
    update(dt: number, h: AeolianHearing): void;
}
//# sourceMappingURL=aeolian.d.ts.map