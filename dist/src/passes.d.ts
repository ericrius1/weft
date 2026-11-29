import type { Kit, View } from './kit';
import type { Shader } from './shader';
import { Binder, type Bindable } from './binder';
import { Ref, Texture, TexView, StorageBuffer, RunAction, isDepthFormat } from './resources';
import { DrawBundle, type DrawBundleOptions } from './bundle';
type Num = number | (() => number);
type Nums = number[] | (() => number[]);
export type BindOf<S> = S extends Shader<object, infer B> ? Partial<Record<B, Bindable>> : Record<string, Bindable>;
export interface RunItem {
    label: string;
    enabled?: boolean | (() => boolean);
    encode(enc: GPUCommandEncoder, ts?: GPUComputePassTimestampWrites | GPURenderPassTimestampWrites): void;
    /** true for passes that can carry timestamp writes */
    timed?: boolean;
}
/** a raw step: anything you'd do with the command encoder yourself (copies, clears, other libraries) */
export declare class RawItem implements RunItem {
    readonly fn: (enc: GPUCommandEncoder) => void;
    readonly label: string;
    enabled: boolean;
    constructor(fn: (enc: GPUCommandEncoder) => void, label?: string);
    encode(enc: GPUCommandEncoder): void;
}
export type AnyPipelineRecord = PipelineRecord<GPURenderPipeline | GPUComputePipeline>;
type AnyPipeline = GPURenderPipeline | GPUComputePipeline;
/** An app's compile scheduler (kit.compiler), for browsers that compile pipelines one at a time (WebKit): weft asks it
 *  when each record may compile. While it `holding`, a record built is `deferred` (kit.ready() doesn't wait for it);
 *  one needed before it compiled — its draw encoded, or its pipeline read — is made on the spot by `now`. Records
 *  sharing a compile are each asked for while it hasn't landed, and the first ask it lets through starts the one
 *  compile (asked only for the first, a compile it held back for that one — a mirror's view, not in the first frame —
 *  kept a twin the first frame waits on waiting too, and the load never finished); one made on the spot is made for
 *  all of them. */
export interface Compiler {
    readonly holding: boolean;
    /** when `rec` may compile: call start() (which asks the GPU) when it may, and settle with its result. `asked`
     *  says whether the GPU has nothing more to be asked for it — its compile made on the spot meanwhile, or already
     *  started by a record sharing it: start() then only hands that one's result on, so a scheduler needn't spend a turn
     *  on it */
    compile(rec: AnyPipelineRecord, start: () => Promise<unknown>, asked?: () => boolean): Promise<unknown>;
    /** `rec` is needed now: make it on the spot (rec.makeNow with kit.moduleNow) */
    now(rec: AnyPipelineRecord): void;
}
type PipelineDesc = GPURenderPipelineDescriptor | GPUComputePipelineDescriptor;
/** a value as text, every object's keys sorted and undefined left out (as JSON does): the same descriptor gives the same
 *  text however its objects were spelled. Anything but plain data (a GPU object) is written as its identity. */
export declare function stableKey(v: unknown): string;
/** what tells one pipeline from another: its descriptor with the label left out, the layout as the description of its
 *  bind group layouts (Binder.layoutKey: equal descriptions are the same layouts, kit.bindGroupLayout) and each stage's
 *  module as the shader and version it's made from */
export declare function pipelineKey(desc: PipelineDesc, layout: string, module: string): string;
export type DrawTags = Record<string, string | number | boolean>;
/** One GPU pipeline and its compile, shared by every record whose descriptor is the same (kit.pipelineCache, by
 *  pipelineKey). When its last record lets it go, a compiled current-version pipeline moves into `kit.warmPipelines`
 *  (bounded LRU) so revisiting a place reuses it with 0 ms compile; stale or failed ones leave at once. */
export declare class SharedPipeline {
    readonly key: string;
    readonly shader: Shader;
    pipeline: AnyPipeline | null;
    error: string | null;
    /** its compile's ms, from its module made to the pipeline made */
    ms: number;
    /** shader version this compile was built from, and lean code length as a weight proxy */
    readonly shaderVersion: number;
    readonly weight: number;
    /** the records using it */
    readonly users: Set<AnyPipelineRecord>;
    /** settles once its pipeline is made (compiled, or made on the spot by a compile scheduler) or its compile fails */
    readonly done: Promise<AnyPipeline>;
    /** its compile, started by the first of its records' asks let through (nothing once it's landed) */
    start: () => Promise<AnyPipeline>;
    /** start() has been called: the GPU has been asked for it (calling it again asks nothing more) */
    asked: boolean;
    private settle;
    constructor(key: string, shader: Shader);
    /** its pipeline is made: every record using it has it (a later one, a compile finishing after one was made on the
     *  spot, is let go) */
    land(p: AnyPipeline): void;
    failed(e: unknown): void;
}
export declare class PipelineRecord<P extends GPURenderPipeline | GPUComputePipeline> {
    readonly kit: Kit;
    readonly label: string;
    shader: Shader;
    readonly describe: () => PipelineDesc;
    readonly layoutKey: () => string;
    /** the pipeline as it is (read `pipeline`, which a compile scheduler may make on the spot) */
    _pipe: P | null;
    pending: Promise<void> | null;
    error: string | null;
    /** ms from declared (or rebuilt) to its pipeline made: its own compile, or its wait for the one it shares */
    ms: number;
    builds: number;
    /** times its draw or compute came up in a run with no pipeline to run with (still compiling, or failed) and so did
     *  nothing; with kit.debug the first is warned of */
    skipped: number;
    /** waiting for kit.compiler to say when (kit.ready() doesn't wait for it) */
    deferred: boolean;
    /** drawn only while this says so (a scheduler holding a feature back until all of it has compiled) */
    gate: (() => boolean) | null;
    /** called when its pipeline changes (a compile landing, a hot reload), or fails with none to go on with */
    changed: (() => void) | null;
    /** the compile it uses, shared with every record of the same descriptor */
    entry: SharedPipeline | null;
    /** optional structured tags, owner and phase metadata (for schedulers and draw filtering without label regexes) */
    readonly tags?: DrawTags;
    readonly owner?: string;
    readonly phase?: string;
    private serial;
    private joined;
    private started;
    /** `describe`: its descriptor now (modules left out); `layoutKey`: its layout's description (Binder.layoutKey) */
    constructor(kit: Kit, label: string, shader: Shader, describe: () => PipelineDesc, layoutKey: () => string, meta?: {
        tags?: DrawTags;
        owner?: string;
        phase?: string;
    });
    private get self();
    get pipeline(): P | null;
    set pipeline(p: P | null);
    /** whether its pipeline is one another record compiled (it shares that one's compile) */
    get shared(): boolean;
    /** its pipeline from `module`, compiled asynchronously */
    make(module: GPUShaderModule): Promise<P>;
    /** its pipeline from `module`, on the spot (a compile scheduler's `now`) */
    makeNow(module: GPUShaderModule): P;
    /** wait for its pipeline (see kit.ready) */
    ready(): Promise<{
        pipelines: number;
        distinct: number;
        failed: number;
        errors: {
            label: string;
            message: string;
        }[];
    }>;
    /** its draw or compute had no pipeline to run with: counted, and with kit.debug the first time is said */
    skip(): void;
    build(): Promise<void>;
    /** the compile of its descriptor as it is now: the one made or under way for the same key, a warm cached one, or a new one */
    private join;
    /** ask for its compile (through the compile scheduler, if there's one): whichever ask is let through first starts it */
    private ask;
    /** let go of its compile (the last record using it retires it to the warm LRU cache, or drops it if uncompiled/stale) */
    private leave;
    /** forget it: it leaves kit.pipelines (kit.ready() and the overlay stop counting it) and lets go of its compile */
    dispose(): void;
}
/** what kit.ready() waits for: passes, computes, draws, bundles, pipeline records and lists of them (a run list:
 *  what has no pipeline in it is passed over) */
export type Waitable = RunItem | RunAction | PassItem | AnyPipelineRecord | null | undefined | false | readonly Waitable[];
/** the pipeline records of passes (their draws and bundles), computes, draws, bundles, run items made of passes (a
 *  MipChain) and lists of them, once each */
export declare function pipelinesOf(items: readonly Waitable[], out?: Set<AnyPipelineRecord>): AnyPipelineRecord[];
/** wait till none of `records()` is compiling, asking again after each wait (up to 20 times) for those declared or
 *  rebuilt meanwhile; those a compile scheduler holds back (deferred) aren't waited for */
export declare function settle(records: () => AnyPipelineRecord[]): Promise<{
    pipelines: number;
    distinct: number;
    failed: number;
    errors: {
        label: string;
        message: string;
    }[];
}>;
export interface ComputeOptions<S extends Shader = Shader> {
    label?: string;
    entry?: string;
    bind?: BindOf<S>;
    constants?: Record<string, number>;
    /** workgroup counts, or `threads` (divided by the shader's @workgroup_size, rounded up) */
    workgroups?: Nums;
    threads?: Nums;
    indirect?: {
        buffer: StorageBuffer | GPUBuffer | Ref;
        offset?: number;
    };
    view?: View;
    shared?: Record<number, Record<string, unknown>>;
    enabled?: boolean | (() => boolean);
    /** structured metadata for compile schedulers and frame routing (replaces label regexes) */
    tags?: DrawTags;
    owner?: string;
    phase?: string;
}
export declare class Compute<S extends Shader = Shader> implements RunItem {
    private kit;
    readonly shader: S;
    readonly opts: ComputeOptions<S>;
    readonly label: string;
    readonly timed = true;
    readonly tags?: DrawTags;
    readonly owner?: string;
    readonly phase?: string;
    enabled: boolean | (() => boolean);
    binder: Binder;
    pipe: PipelineRecord<GPUComputePipeline>;
    private entry;
    private unsub;
    constructor(kit: Kit, shader: S, opts: ComputeOptions<S>);
    /** wait for its pipeline alone (see kit.ready) */
    ready(): Promise<{
        pipelines: number;
        distinct: number;
        failed: number;
        errors: {
            label: string;
            message: string;
        }[];
    }>;
    /** recompute bindings + pipeline (hot reload) */
    rebuild(): void;
    set(name: keyof NonNullable<ComputeOptions<S>['bind']> & string, value: Bindable): this;
    /** its entry's @workgroup_size (looked up when it's declared and when its shader changes, not every frame) */
    get workgroupSize(): number[];
    private wgSize;
    encode(enc: GPUCommandEncoder, ts?: GPUComputePassTimestampWrites): void;
    /** stop it for good: no more hot rebuilds, and its pipeline leaves the kit */
    dispose(): void;
}
export type Target = Texture | TexView | Ref | 'screen';
export interface ColorAttachment {
    target: Target;
    /** clear colour, or false to load what's there */
    clear?: GPUColor | false;
    /** multisample resolve target */
    resolve?: Target;
    store?: boolean;
    /** this attachment is the TAAU's reactive mask (TaauOptions.reactive: r8unorm, or a multisampled stand-in resolved
     *  into it, as the colour is). It must be the pass's last colour attachment, and it isn't counted in
     *  `pass.formats().colors` (given there as `reactive`), so a draw that picks its shader by the number of colour
     *  targets picks as it did without. Only the draws given `reactive` write it, at whatever location it has */
    reactive?: boolean;
}
export interface DepthAttachment {
    target: Texture | TexView | Ref;
    clear?: number | false;
    store?: boolean;
    readOnly?: boolean;
}
export interface RenderPassOptions {
    label?: string;
    color?: ColorAttachment[];
    depth?: DepthAttachment;
    view?: View;
    /** swap some shared-group values for this pass only: { 1: { shadowTex: dummy } } */
    shared?: Record<number, Record<string, unknown>>;
    viewport?: Nums;
    enabled?: boolean | (() => boolean);
    /** draw another pass's draws (and its bundles' draws, one by one) from this pass's view, into its own targets — a
     *  probe's cube faces, a second camera — instead of draws of its own. The two passes' targets must have the same
     *  formats and samples (the draws' pipelines are made for the source's). */
    replay?: RenderPass;
    /** (with replay) which of the source's draws to draw: what moves (a dragon, creatures) left out of a probe's capture */
    replayFilter?: (d: Draw) => boolean;
    /** optional ordered draw phases (e.g. ['opaque', 'alpha', 'water', 'translucent', 'skim']). When set, draws and
     *  bundles insert into their declared phase in registration order instead of appending to the end of `draws`. */
    phases?: readonly string[];
    /** automatic subtle per-shader hardware depth bias for opaque triangle draws in this pass, preventing inter-draw
     *  coplanar z-fighting with zero extra pipelines and zero GPU cost. Default true for passes with both colour and
     *  writable depth attachments; ignored for depth-only (shadow) and read-only depth passes. */
    autoDepthBias?: boolean;
}
/** what a draw's calls go into: a render pass, a render bundle (bundle.ts), or a recorder of the calls */
export interface DrawEncoder {
    setPipeline(pipeline: GPURenderPipeline): void;
    setBindGroup(index: number, bindGroup: GPUBindGroup): void;
    setVertexBuffer(slot: number, buffer: GPUBuffer, offset?: number): void;
    setIndexBuffer(buffer: GPUBuffer, format: GPUIndexFormat, offset?: number): void;
    draw(count: number, instances?: number, first?: number, firstInstance?: number): void;
    drawIndexed(count: number, instances?: number, first?: number, baseVertex?: number, firstInstance?: number): void;
    drawIndirect(buffer: GPUBuffer, offset: number): void;
    drawIndexedIndirect(buffer: GPUBuffer, offset: number): void;
}
/** forget the pipeline, vertex/index buffers and groups a pass has set (after a bundle or code outside weft changed them) */
export declare function forgetPassState(enc: DrawEncoder): void;
export type BlendMode = 'opaque' | 'alpha' | 'premultiplied' | 'add' | 'add-alpha' | 'multiply' | 'max' | GPUBlendState;
export type DepthLayer = number | 'terrain' | 'base' | 'detail' | 'decal' | 'overlay';
export interface DrawOptions<S extends Shader = Shader> {
    label?: string;
    vertex?: string;
    /** fragment entry; null for a depth-only draw */
    fragment?: string | null;
    bind?: BindOf<S>;
    constants?: Record<string, number>;
    topology?: GPUPrimitiveTopology;
    cull?: GPUCullMode;
    frontFace?: GPUFrontFace;
    blend?: BlendMode | BlendMode[];
    writeMask?: number | number[];
    depthWrite?: boolean;
    depthCompare?: GPUCompareFunction;
    /** reversed-Z: positive bias pulls toward the camera */
    depthBias?: number;
    depthBiasSlopeScale?: number;
    depthBiasClamp?: number;
    /** semantic depth layer for reversed-Z coplanar tie-breaking ('terrain' < 'base' < 'detail' < 'decal' < 'overlay',
     *  or an integer: < 0 = unbiased reference, 0 = base, > 0 = higher layers). Ignored when `depthBias` is set explicitly. */
    depthLayer?: DepthLayer;
    /** when `cull: 'none'` is used on an opaque triangle draw in a color+depth pass with `autoDepthBias`, weft
     *  automatically draws front faces (`cull: 'back'`) ahead of back faces (`cull: 'front'`, lower non-negative bias)
     *  so touching solids never z-fight and hidden interior back faces are Early-Z rejected. Set false to opt out (e.g. thin foliage). */
    backFaceBias?: boolean;
    /** automatic Fibonacci per-instance reversed-Z micro-bias for static non-indirect instanced opaque triangle draws
     *  whose vertex shader uses `@builtin(instance_index)`. Set false to opt out (e.g. CPU-compacted dynamic instances). */
    instanceBias?: boolean;
    unclippedDepth?: boolean;
    /** alpha to coverage (a multisampled pass only: on a one-sample pass it's drawn without). A fragment shader that
     *  declares `override ALPHA_TO_COVERAGE: bool` is told whether it's on, so it can cut out by alpha (discard) where
     *  it isn't */
    alphaToCoverage?: boolean;
    /** a translucent thing that moves by itself (falling water, spray, sparks, a flame): its coverage — its colour's alpha
     *  at @location(0), times this (0..1, 1 the alpha as it is) — is written over the pass's reactive attachment
     *  (ColorAttachment.reactive; blended 'over', 1 − Π(1 − a), whatever the draw's own blend), so the TAAU lets this
     *  frame's colour in there instead of a history it can't reproject (it writes no depth, so no motion). The shader is
     *  wrapped for it as it is for the G-buffer's opt-out; a pass without a reactive attachment draws it as it is. Keep
     *  it to things that do move: a static translucent draw keeps its anti-aliasing better without */
    reactive?: number;
    count?: Num;
    instances?: Num;
    first?: Num;
    firstInstance?: Num;
    baseVertex?: Num;
    indices?: {
        buffer: StorageBuffer | GPUBuffer | Ref;
        format?: GPUIndexFormat;
        offset?: number;
    };
    /** the draw's arguments read from a buffer (the GPU's: a cull's) at `offset`; `count` such draws (default 1),
     *  `stride` bytes apart (default 20 indexed, 16 not): a multi-draw, each draw's arguments its own — a cull's one draw
     *  per piece, those it culled with no instances. With `count` it's still one Draw (one pipeline, one bind, one
     *  record in a bundle), however many pieces */
    indirect?: {
        buffer: StorageBuffer | GPUBuffer | Ref;
        offset?: Num;
        count?: Num;
        stride?: number;
    };
    vertexBuffers?: {
        layout: GPUVertexBufferLayout;
        buffer: StorageBuffer | GPUBuffer | Ref;
        offset?: number;
    }[];
    enabled?: boolean | (() => boolean);
    /** issue the draw calls yourself (after the pipeline and bind groups are set) */
    encode?: (pass: GPURenderPassEncoder, draw: Draw<S>) => void;
    /** a draw to draw in this one's place while this one's pipeline has failed to compile (a plainer shader of the same
     *  thing, in place of a hole). Declare it in the same pass (the same bundle, for a bundled draw) with `enabled:
     *  false`, so it never draws by itself: it's drawn when this one would be (this one's `enabled`, with its own counts
     *  and bindings), and only then. Its pipeline compiles when it's declared, like any draw's. */
    fallback?: Draw<any>;
    /** structured metadata for compile schedulers, draw filtering and phased RenderPasses */
    tags?: DrawTags;
    owner?: string;
    phase?: string;
    /** tie-breaker within a RenderPass phase (lower draws first; default 0) */
    order?: number;
}
export declare class Draw<S extends Shader = Shader> {
    private kit;
    readonly pass: RenderPass;
    readonly shader: S;
    readonly opts: DrawOptions<S>;
    readonly bundle: DrawBundle | null;
    /** (a compile scheduler checks this: weft's records support deferral) */
    static scheduled: boolean;
    readonly label: string;
    readonly tags?: DrawTags;
    readonly owner?: string;
    readonly phase?: string;
    readonly order: number;
    binder: Binder;
    pipe: PipelineRecord<GPURenderPipeline>;
    /** secondary back-face pipeline (`cull: 'front'`, lower non-negative depth bias) created for opaque `cull: 'none'` draws */
    backPipe: PipelineRecord<GPURenderPipeline> | null;
    private vs;
    private fs;
    private effShader;
    private unsub;
    private on_;
    /** `bundle`: the DrawBundle it's baked into (pass.bundle().draw makes these) */
    constructor(kit: Kit, pass: RenderPass, shader: S, opts: DrawOptions<S>, bundle?: DrawBundle | null);
    /** wait for its pipeline(s) alone (see kit.ready) */
    ready(): Promise<{
        pipelines: number;
        distinct: number;
        failed: number;
        errors: {
            label: string;
            message: string;
        }[];
    }>;
    /** drawn or not (a function is asked each frame) */
    get enabled(): boolean | (() => boolean);
    set enabled(v: boolean | (() => boolean));
    /** internal: whether this draw participates in same-pipeline per-draw viewport maxDepth tiering */
    get viewportTierEligible(): boolean;
    private wantsBackBias;
    private resolveEffShader;
    private pickEntries;
    rebuild(): void;
    set(name: keyof NonNullable<DrawOptions<S>['bind']> & string, value: Bindable): this;
    private descriptor;
    encode(pe: GPURenderPassEncoder): void;
    /** its calls, into a pass or a bundle (nothing while it's off or its pipeline isn't ready); `view` and `shared` in
     *  place of its pass's (a pass replaying it: RenderPassOptions.replay) */
    encodeInto(enc: DrawEncoder, view?: View, shared?: Record<number, Record<string, unknown>>): void;
    private falling;
    private emit;
    private emitPipe;
    /** (bundles) whether an option is asked each frame: enabled, the counts, the indirect offset and count, a
     *  scheduler's gate */
    get watched(): boolean;
    /** (bundles) those options' values now, into out */
    state(out: number[]): number[];
    /** (bundles) whether a vertex, index or indirect buffer is given through a Ref */
    get refBuffers(): boolean;
    /** stop drawing it for good: it leaves its pass (or bundle), and its pipeline leaves the kit */
    dispose(): void;
}
/** what a pass draws, in order: draws, and bundles of static draws */
export type PassItem = Draw | DrawBundle;
export declare class RenderPass implements RunItem {
    private kit;
    readonly opts: RenderPassOptions;
    readonly label: string;
    readonly timed = true;
    enabled: boolean | (() => boolean);
    draws: PassItem[];
    private phaseIdx;
    private itemKey;
    constructor(kit: Kit, opts: RenderPassOptions);
    private resolvePhase;
    /** (a phased pass) whether its draws may be out of phase order: something was placed (place()), or pushed while
     *  placing; put back in order, stably, before the next insert and when the outermost place() ends */
    private unsorted;
    /** (a phased pass) its draws in phase order again, stably (ties keep their order: a place() beside its anchor, then
     *  declaration order). Without it, one place() whose anchor wasn't in the pass left its draws at the end whatever
     *  their phase, and every binary-searched insert after that could land on the wrong side of them: a site's glass
     *  drawn before its walls, the walls then drawn over it */
    private sortPhased;
    private insertPhased;
    draw<S extends Shader>(shader: S, opts?: DrawOptions<S>): Draw<S>;
    /** a bundle of static draws at this point of the pass's order: its draws are recorded once into a GPURenderBundle
     *  and replayed with one call a frame (see bundle.ts for what re-records it) */
    bundle(label?: string, opts?: DrawBundleOptions): DrawBundle;
    private placing;
    /** the draws and bundles `add` declares in this pass, put right before or after `anchor` in its order instead of at
     *  its end: a system declared late (a site streamed in, a chunk loaded on demand) drawn where it belongs, beside the
     *  opaque draws and before the translucent ones. `anchor` is a draw or bundle of this pass, or a label (the first
     *  item of this pass with it); null, or one not in the pass, leaves them at the end, where they were declared.
     *  `add` declares at once (what it declares after an await isn't placed); while it runs its draws are at the end of
     *  `draws`, as ever. A place inside `add` is fine. Returns what was placed, in order. */
    place(anchor: PassItem | string | null | undefined, where: 'before' | 'after', add: () => void): PassItem[];
    /** stop it for good: every draw and bundle in it is disposed */
    dispose(): void;
    /** wait for the pipelines of its draws (and bundles') alone (see kit.ready) */
    ready(): Promise<{
        pipelines: number;
        distinct: number;
        failed: number;
        errors: {
            label: string;
            message: string;
        }[];
    }>;
    /** a fullscreen triangle (the shader includes weft/fullscreen and has a fragment entry) */
    fullscreen<S extends Shader>(shader: S, opts?: DrawOptions<S>): Draw<S>;
    private replayChecked;
    private _replayDraws;
    private collectReplay;
    private targetFormat;
    /** the index of the colour attachment that's the reactive mask (ColorAttachment.reactive: always the last), or -1 */
    reactiveSlot(): number;
    /** the pass's targets as its draws see them: `colors` the colour targets they write themselves — the reactive mask
     *  (ColorAttachment.reactive, the last attachment) left out, so code that picks a shader by how many colour targets
     *  a pass has is told what it was before the mask, which is given as `reactive` */
    formats(): {
        colors: GPUTextureFormat[];
        reactive: GPUTextureFormat | undefined;
        depth: GPUTextureFormat | undefined;
        depthReadOnly: boolean;
        samples: number;
    };
    /** every attachment's format in order, the reactive mask's too (what a pipeline and a bundle are made for) */
    targetFormats(): {
        colors: GPUTextureFormat[];
        depth: GPUTextureFormat | undefined;
        depthReadOnly: boolean;
        samples: number;
    };
    /** zero-alloc format equality check for DrawBundle.stale() */
    formatsMatch(f: {
        colors: GPUTextureFormat[];
        depth: GPUTextureFormat | undefined;
        depthReadOnly: boolean;
        samples: number;
    }): boolean;
    private attachView;
    private _colorAtts;
    private _depthAtt;
    private _depthReadOnly;
    private _depthHasStencil;
    private _depthFmt;
    private _passDesc;
    private _pipeCount;
    private _pipeSeen;
    private _vpRect;
    private static readonly DEFAULT_CLEAR;
    private resolveViewportRect;
    encode(enc: GPUCommandEncoder, ts?: GPURenderPassTimestampWrites): void;
}
export { RunAction, isDepthFormat };
//# sourceMappingURL=passes.d.ts.map