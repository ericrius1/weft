/** PCG's output hash on a u32 */
export declare function pcg(x: number): number;
/** a lattice point's hash (WGSL sandHash) */
export declare const hash2: (ix: number, iy: number) => number;
/** a hash as 0..1 (24 bits) */
export declare const unit: (h: number) => number;
/** smoothstep that also runs downhill (a > b) */
export declare const smoothstep: (a: number, b: number, x: number) => number;
/** value noise, 0..1 */
export declare function vnoise(x: number, y: number): number;
/** gradient noise, about -1..1 */
export declare function gnoise(x: number, y: number): number;
export declare function smin(a: number, b: number, k: number): number;
export declare const smax: (a: number, b: number, k: number) => number;
//# sourceMappingURL=noise.d.ts.map