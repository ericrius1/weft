export declare const CELL = 0.25;
export declare const TILE = 32;
export declare const TILE_M: number;
export interface Tile {
    tx: number;
    tz: number;
    /** added height (m) and packing (0..1), row-major (z rows) */
    h: Float32Array;
    p: Float32Array;
    base: Float32Array;
    /** bumped on every change (the GPU's window copies a tile when its version moves on) */
    ver: number;
    /** seconds left to keep settling it (renewed whenever anything moves in it) */
    awake: number;
    /** the clock when last touched (the oldest flat tiles are let go first) */
    touched: number;
    /** the tile and its rgba texels for the GPU (h, p, -, -), filled when asked */
    gpu?: Float32Array;
}
export interface Avalanche {
    /** sand slid this step (m³) and the middle of where it slid */
    mass: number;
    x: number;
    z: number;
}
/** the steepest rise sand of packing p holds between neighbouring cells (m) */
export declare const holdStep: (p: number) => number;
export declare class BendField {
    private ground;
    readonly tiles: Map<number, Tile>;
    private clock;
    /** `ground`: the host's own ground under the shaped sand (its height, m) */
    constructor(ground: (x: number, z: number) => number);
    get size(): number;
    tile(tx: number, tz: number, make?: boolean): Tile | null;
    /** the base dune under cell (lx, lz) of a tile (its centre) */
    private baseAt;
    private evict;
    /** a cell's (tile, index) by its global cell coordinates */
    private cell;
    /** the added height (m) and packing at a cell's centre */
    cellValue(cx: number, cz: number): [number, number];
    /** the added height at (x, z), bilinear over the cells' centres (as common.wgsl bendAt) */
    heightAt(x: number, z: number): number;
    /** the total sand the players have moved about (m³): conserved by everything but the brushes' own sources */
    volume(): number;
    private touch;
    /**
     * Every cell within `r` of (x, z) visited: `f(dist, h, p, cx, cz)` returns its new [h, p] or null to leave it.
     * Returns the change in volume (m³).
     */
    private brush;
    /** every cell within `r` of the segment a → b visited: `f(dist, along 0..1, h, p, cx, cz)` as brush's */
    private capsule;
    /** take volume `v` (m³) evenly from the ring between r0 and r1 round (x, z) (a negative v heaps it there) */
    private drawFrom;
    /** the ground's total height (dune + bent) at a cell */
    private total;
    /**
     * A pillar: the sand in a disc of radius `r` round (x, z) raised to `top` metres over `ground` (the surface where it
     * was begun), flat-topped with sheer sides, packed hard; its sand drawn from a moat round it.
     */
    pillar(x: number, z: number, r: number, ground: number, top: number): void;
    /** a wall: the sand along a → b, `w` thick, raised to `top` over `ground`, packed; drawn from both sides */
    wall(ax: number, az: number, bx: number, bz: number, w: number, ground: number, top: number): void;
    /** stairs from (ax, az) to (bx, bz), `w` wide, rising from `ground` to `rise` metres over their run in 30 cm steps */
    stairs(ax: number, az: number, bx: number, bz: number, w: number, ground: number, rise: number): void;
    /** a dune: loose sand heaped round (x, z) at `rate` m/s for dt (it slumps into a cone at the angle of repose) */
    mound(x: number, z: number, r: number, rate: number, dt: number): void;
    /** a crater: the sand dug out of a bowl round (x, z) at `rate` m/s, heaped on its rim, loose */
    dig(x: number, z: number, r: number, rate: number, dt: number): void;
    /** the sand round (x, z) smoothed back toward the dune it was, and loosened */
    smooth(x: number, z: number, r: number, k: number): void;
    /** every packed form within r of (x, z) let go: the sand loosens and slumps */
    release(x: number, z: number, r: number): void;
    private baseOfCell;
    /**
     * The sand settles for dt seconds: packing wears off (faster with `blow`, the sand blowing 0..1.5 here), loose
     * sand steeper than it holds slides, and with a wind (`wind` its way, toward) loose bent sand creeps downwind.
     * Works only on the tiles still settling, within `budgetMs`. Returns what slid.
     */
    step(dt: number, blow?: number, wind?: [number, number], budgetMs?: number): Avalanche;
    /** one settling sweep over a tile and its seams with the +x and +z neighbours */
    private settleTile;
    /** a tile's texels for the GPU (rg32float: height, packing) */
    texels(t: Tile): Float32Array;
}
//# sourceMappingURL=bend.d.ts.map