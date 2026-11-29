/** the speed dry sand starts to blow at (m/s, at 2 m) */
export declare const SALTATION_V = 6.2;
/** a place's winds: the prevailing way (toward), the mean, the swells and the veer ([amplitude, period s, phase]) */
export interface WindClimate {
    dir: [number, number];
    mean: number;
    swells: [number, number, number][];
    veer: [number, number, number][];
    /** the gust cells' size (m) */
    gustScale: number;
}
/** an erg's: 2-12 m/s, mean 7.2, gusting, the prevailing wind toward +z (a little +x) */
export declare const DESERT: WindClimate;
export interface Wind {
    /** the clock (s of the day, wrapped) */
    time: number;
    /** which way it blows now (toward, unit x z) */
    dir: [number, number];
    /** its speed here before the gusts (m/s) */
    speed: number;
    /** how far the gust field has been carried downwind (m): the speed's integral */
    travel: number;
}
/** the clock the wind runs on: seconds of the UTC day */
export declare const windClock: (ms?: number) => number;
/** the wind at clock time t (s) */
export declare function windAt(t: number, c?: WindClimate): Wind;
/** the gusts' factor on the wind's speed at (x, z): 0.35 .. 1.65, carried downwind (as the shader's sandGust) */
export declare function gustAt(x: number, z: number, w: Wind, c?: WindClimate): number;
/** how hard sand blows at wind speed v (m/s): 0 below saltation, ~0.2 at 10 m/s, ~0.8 at 14, capped at 1.5 */
export declare function saltation(v: number, threshold?: number): number;
//# sourceMappingURL=aeolian.d.ts.map