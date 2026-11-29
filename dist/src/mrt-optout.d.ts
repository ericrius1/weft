import type { Shader } from './shader';
/** an output added to a fragment entry: zero at `loc`, or (`alpha`) its colour's (@location(0) vec4f) alpha times that
 *  gain, clamped to 0..1, in every channel (the TAAU's reactive mask, written over the pass's reactive target) */
export interface ExtraOutput {
    loc: number;
    alpha?: number;
}
/**
 * Rewrite a WGSL fragment entry point `fsName` so it also outputs `vec4f(0.0)` at `@location(loc)`.
 * Returns the transformed WGSL source string, or `null` if the entry signature cannot be safely wrapped.
 */
export declare function wrapFragmentZeroLocation(code: string, fsName: string, loc: number): string | null;
/**
 * Rewrite a WGSL fragment entry point `fsName` so it also writes `outs` (each a zero, or its colour's alpha times a
 * gain): the entry's own body becomes a helper the new entry calls. Returns the transformed WGSL source, or `null` if
 * the entry can't be safely wrapped (it already writes one of those locations, or an alpha is asked of an entry
 * without a `vec4f` colour at @location(0)).
 */
export declare function wrapFragmentOutputs(code: string, fsName: string, outs: ExtraOutput[]): string | null;
/** Return a cached derived `Shader` whose fragment entry `fsName` writes `vec4f(0.0)` to `@location(loc)`. */
export declare function shaderWithZeroLocation<S extends Shader>(shader: S, fsName: string, loc: number): S;
/** Return a cached derived `Shader` whose fragment entry `fsName` also writes `outs` (wrapFragmentOutputs), with its
 *  reflection's target locations updated; the shader itself when it can't be wrapped */
export declare function shaderWithOutputs<S extends Shader>(shader: S, fsName: string, outs: ExtraOutput[]): S;
//# sourceMappingURL=mrt-optout.d.ts.map