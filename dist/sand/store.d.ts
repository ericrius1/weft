/**
 * Everything that marks the sand (loom/sand, after Earth's web/src/sand/store.ts), as small records on the CPU: a mark is
 * a capsule — two ends (x, z), a width, a kind, a depth, when it was made — kept in a 16 m grid on shelves of their
 * own: your footprints (the last 4,000) and what you drew with the sand (about 12,000). The textures the ground reads
 * (field.ts) are only a picture of these round the eye, drawn again from here as their windows move.
 *
 * The wind wears marks away (the field's settling does it on the GPU); each mark keeps how worn the sand already was
 * when it was made (`worn`, the wind's integral then), so one drawn again into a window later comes back as worn as it
 * should be, and once it would be under a millimetre it's let go.
 */
/** what made it: field.wgsl's profiles by number */
export declare const MARK: {
    readonly foot: 0;
    readonly shoe: 1;
    readonly paw: 2;
    readonly rake: 3;
    readonly board: 4;
    readonly groove: 5;
    readonly ring: 6;
    readonly tyre: 7;
    readonly dimple: 8;
    readonly scuff: 9;
    readonly breath: 10;
};
export type MarkKind = (typeof MARK)[keyof typeof MARK];
/** the floats a mark is on the GPU (field.wgsl Mark): a, b, width, depth, kind, made, tines / ring's band, - x3 */
export declare const MARK_FLOATS = 12;
export type Shelf = 'own' | 'drawn';
export interface Mark {
    ax: number;
    az: number;
    bx: number;
    bz: number;
    /** across (m) */
    w: number;
    /** how deep it presses (m, positive) */
    depth: number;
    kind: MarkKind;
    /** the sand clock when made (h since the field's base) */
    t: number;
    /** a rake's tines, a ring's band (m) */
    n: number;
    /** the wind's wear (wind's integral) when made */
    worn: number;
    shelf: Shelf;
}
/** how much of the wind's integral wears a mark away (e-folds per unit) */
export declare const WEAR = 1;
export declare class Store {
    private shelves;
    private grid;
    /** set when a mark's gone (the coarse window is drawn again from what's left) */
    removed: boolean;
    /** marks added since the field last took them */
    fresh: Mark[];
    /** the wind's integral now (field.ts advances it) */
    worn: number;
    get count(): number;
    size(s: Shelf): number;
    private key;
    private cells;
    add(m: Mark): void;
    private drop;
    /** a mark pressed once into the windows and not kept */
    transient(m: Mark): void;
    /** the marks of `shelves` whose middle is within r of (x, z) taken out */
    erase(x: number, z: number, r: number, shelves: Shelf[]): void;
    /** the marks whose capsule reaches the rect (m), wider than `minW` */
    query(x0: number, z0: number, x1: number, z1: number, minW: number, out?: Mark[]): Mark[];
    /** how much of a mark the wind's left (0..1) */
    left(m: Mark): number;
    /** the marks the wind has worn under a millimetre let go */
    sweep(): void;
}
/** a mark's floats for the GPU, its depth as the wind's left it */
export declare function packMark(m: Mark, left: number, out: Float32Array, i: number): void;
//# sourceMappingURL=store.d.ts.map