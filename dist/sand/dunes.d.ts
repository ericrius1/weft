export declare const REPOSE_DEG = 31;
/** dry sand's angle of repose (as the shader's SAND_TAN_REPOSE) */
export declare const TAN_REPOSE: number;
/** a field of transverse dunes (the shader's DuneSet, field for field) */
export interface DuneSet {
    /** which way the wind blows (toward, unit): the slip faces face it */
    dir: [number, number];
    /** the wavelength and the tallest a dune gets (m) */
    lam: number;
    height: number;
    /** the height's noise: its scale along the wind and across it (m), where it fades in and reaches full, its seed */
    ampScale: [number, number];
    ampEdge: [number, number];
    ampSeed: [number, number];
    /** the crests' warp: strength (wavelengths), scale across and along (m); a finer one (strength 0: none) */
    warp1: [number, number, number];
    warpSeed1: [number, number];
    warp2: [number, number, number];
    warpSeed2: [number, number];
    /** how far the small dunes run ahead (wavelengths): the barchans' horns */
    run: number;
}
/** mega-dunes (the shader's DraaSet) */
export interface DraaSet {
    heights: [number, number];
    scales: [number, number];
    warp: [number, number];
    seed: [number, number];
}
/** one dune across its wave (`f` its place, 0 the trough): [height, how near the brink 0..1] */
export declare function duneProfile(f: number, H: number, lam: number, k: number): [number, number];
/** a field of transverse dunes at (x, z), their height scaled by `supply` (0..1), sampled at spacing `lod` (m):
 *  [height, crest 0..1] */
export declare function transverseDunes(x: number, z: number, s: DuneSet, supply: number, lod: number): [number, number];
/** mega-dunes at (x, z) */
export declare function draa(x: number, z: number, s: DraaSet): number;
//# sourceMappingURL=dunes.d.ts.map