# Changelog

## 0.2.31

Memory-safe `textureFromBitmaps` / `loadImageTexture` / `loadImageArray` (`src/images.ts`): when `max` downsamples an image array, downsample layer by layer through a single-layer scratch texture (8× lower peak VRAM on 8-layer arrays), release the scratch via `kit.release()` so proxied kits remove it from tracking, and `close()` decoded `ImageBitmap`s after upload.

## 0.2.30

Idle-sleeping low `maxFps` caps in `kit.loop()` (`src/kit.ts`): when `kit.maxFps <= 15` (e.g. an unfocused desktop window), the loop sleeps via `setTimeout` instead of spinning `requestAnimationFrame` every 60–120 Hz vsync (letting OS compositors and ProMotion idle cleanly), and wakes on the very next vsync when `kit.maxFps` is raised or cleared.

## 0.2.29

Frames-in-flight cap, paced `roomy` recovery on Apple GPUs, pauseable `FrameBudget`, and clean-exit `LoadGuard`; 100% backwards-compatible.

- **Frames-in-flight cap (`src/kit.ts` `KitOptions.maxInFlight` / `kit.maxInFlight`)**: `kit.loop()` waits on `queue.onSubmittedWorkDone()` when `inFlight >= maxInFlight` (default `2`, `0` on WebKit where the callback lags ~40 ms, `0` disables; manual `step()` unaffected, 2 s safety escape). Prevents Metal/D3D12 command queues from backing up 350–500 ms under GPU contention.
- **Paced `roomy` recovery & `FrameBudget.paused` (`src/budget.ts`)**: `paceFrames()` (used on Apple GPUs / WebKit where GPU timestamps overlap) now calls `watchRoomPaced()` so governors can step quality back up after 30 s of smooth full-scale frames instead of only ever stepping down. `FrameBudget.paused` freezes scaling, starvation, and recovery while a desktop window is unfocused or background-throttled.
- **Clean-exit `LoadGuard` (`src/device.ts`)**: listens to `beforeunload` in addition to `pagehide` and exposes `guard.clear()` so intentional quits within the settle window never trigger false profile downgrades.

## 0.2.28

The TAAU's reactive mask: translucent things that move by themselves stay crisp.

- **A reactive mask (`src/taau.ts`, `shaders/taaureactive.wgsl`)**: `new Taau(kit, hdr, depth, { reactive })` takes a
  one-sample r8unorm mask at the render size and, where it's set, raises this frame's share of the blend to
  `1 − (1 − a)(1 − min(mask × params.reactive, params.reactiveMax))` (`reactiveMax` 0.8: some history kept, so the
  jitter's flicker is still smoothed). The mask is read once per output pixel, the most of the four render texels round
  it (one gather). Falling water's marks (20–40 m/s), spray and sparks write no depth and so no motion: reprojected by
  the camera their history trailed them. FSR's reactive mask, in weft. `params.debug` shows its share in magenta.
- **Draws write it without a shader change (`src/passes.ts`, `src/mrt-optout.ts`)**: `ColorAttachment.reactive` marks
  a pass's last colour attachment as the mask (a multisampled stand-in resolved into it in an MSAA pass), and
  `DrawOptions.reactive` (0..1) has the draw write its colour's alpha at `@location(0)` times that there, blended 'over'
  (1 − Π(1 − a)), wherever the mask sits in that pass: the fragment entry is wrapped as for the G-buffer's opt-out
  (`wrapFragmentOutputs` / `shaderWithOutputs`, of which `wrapFragmentZeroLocation` is now one case, its code byte for
  byte as before). Nothing else writes it.
- **`pass.formats().colors` leaves the mask out** (it's `formats().reactive`; `pass.targetFormats()` has every
  attachment, for pipelines and bundles), so code that picks a variant by how many colour targets a pass has picks as it
  did; the G-buffer's zero at 2 isn't given to a pass whose third attachment is the mask.
- The TAAU's own resolves take the mask as an argument (0 without one): an app without a mask gets a one-time recompile
  of its resolve and the same picture. World, at Iguazú's and Skógafoss's falls at 1080p on a 5090 (MSAA 4, motion, the
  mask on the scene, the falls' site pass, the spray's and the mist's): no pass measurably slower (within ±0.05 ms,
  unlocked).

## 0.2.27

A phased pass draws in phase order, however its draws arrived.

- **Phased passes stay sorted (`src/passes.ts`)**: `RenderPass` with `phases` puts its draws back in phase order, stably, before
  each phased insert and when the outermost `place()` ends. Before, a `place()` whose anchor wasn't in the pass left its draws
  at the end whatever their phase, and each binary-searched insert after that could land on the wrong side of them: on
  World's San Francisco sheet a site's glass and translucent draws were drawn before later sites' walls (the Academy's
  jellies and its tank's water drawn over by the hall). Within a phase, `place()` still puts its draws beside its anchor.

## 0.2.26

Anti-z-fighting fixes for replay passes, stronger inter-shader/viewport bias separation, and faster `separateCoplanar()`; 100% backwards-compatible.

- **Replay-pass viewport tiering & `_baseMaxDepth` headroom (`src/passes.ts`)**: `RenderPass.encode()` now runs same-pipeline viewport `maxDepth` tiering and inherits `depthTex._baseMaxDepth` on `replay` passes (e.g., per-space foreign site passes) as well as direct passes, and clearing passes with `autoDepthBias` always reserve `VIEWPORT_BASE_MAX_D` (`1 - 4e-5`) headroom so downstream `clear: false` / `replay` passes never clamp their tiers against `1.0`.
- **Stronger disjoint bias bands & viewport tiers (`src/passes.ts`)**: increased per-shader front slot spacing (`s * 28` ULPs, `s * 0.035` slope, 7× wider) and back slot spacing (`s * 8`, `s * 0.012`) across strictly disjoint `terrain < back < base < detail < decal < overlay` bands, and widened viewport tiering step from `1.2e-6` to `4e-6`.
- **Sparse-plane `separateCoplanar()` optimization (`src/coplanar.ts`)**: builds vertex position keys and directed half-edge maps only for triangles in plane buckets (and 26-normal × ±1-plane neighbors) containing overlapping pairs, cutting allocation and runtime dramatically on large meshes with sparse overlaps.

## 0.2.25

Faster shader builds (Vite plugin); output byte-identical.

- **One parse a shader** (`plugin/wgsl.ts` `reflectWgsl`): `WgslReflect` is built from the tree the plugin parses for its own
  entry walk, not from a second parse (406 shaders: 45.8 s → 27 s).
- **Compile cache** (`CompileOptions.cache`, `WeftOptions.cache`, `WEFT_WGSL_CACHE`): reflection and lean code kept on disk,
  keyed by the expanded source and the compiler's own code, default `node_modules/.cache/weft-wgsl`, the oldest half
  dropped past 3000 entries. Warm: 2.1 s for 406 shaders.
- **One compile a shader a build, across workers** (`plugin/vite.ts` `compileAll`, `plugin/wgsl-worker.ts`): the start's
  pass runs on worker threads (`WEFT_WGSL_WORKERS`) and a build keeps its results for the loads, which compiled
  everything a second time. A World build: 141 s → 70 s cold, 45 s warm.
- Generated declarations compare a struct's file with the shader's own by resolved path (a Windows path written two
  ways made a shader import its own structs from itself).

## 0.2.24

WGSL identifier compliance fix for opaque MRT `@location(2)` zero opt-out wrappers (`src/mrt-optout.ts`).

- Replaced leading `__` double-underscore prefixes (reserved/illegal under WGSL §2.2 in Tint) with `weft_z` / `WeftZ` / `w_` prefixes and comment-masked parameter lists.

## 0.2.23

Automatic opaque MRT `@location(2)` zero opt-out wrapper and strictly conservative `f16` Hi-Z rounding; 100% backwards-compatible.

- **Opaque non-G-buffer `@location(2)` zero opt-out (`src/mrt-optout.ts`, `src/passes.ts`)**: when an opaque, depth-writing draw enters a render pass with `> 2` color attachments and its fragment entry does not declare `@location(2)`, `weft` automatically derives a cached shader wrapper that outputs `vec4f(0.0)` at `@location(2)` (handling both `@location(0) vec4f` and multi-output struct returns, `@builtin(front_facing)`, `@builtin(frag_depth)`, and comments while preserving 1-based line numbers). This prevents opaque non-G-buffer draws from inheriting stale G-buffer pixels underneath while translucent/blended draws keep `writeMask: 0`.
- **Strictly conservative `f16` Hi-Z bounds (`shaders/hiz.wgsl`)**: `first` widens `[lo, hi]` by 1 `f16` ULP (`2^-10`) before storing to `rg16float`, preventing round-to-nearest narrowing at kilometer ranges.

## 0.2.22

Non-contiguous MRT target write masks, `weft/gbuf` thin G-buffer packing helpers, and conservative min/max Hi-Z linear-depth pyramids (`HiZ` / `kit.hiz`); 100% backwards-compatible.

- **Location-aware fragment target `writeMask` (`plugin/wgsl.ts`, `src/passes.ts`)**: `reflectWgsl()` records `EntryInfo.targetLocations` (sorted `@location(N)` indices for fragment entries), and `RenderPass` sets `writeMask: 0` on any pass attachment index absent from `targetLocations` rather than assuming contiguous `0..targets-1`. A static shader writing `@location(0)` and `@location(2)` (skipping a `@location(1)` motion target) now leaves location 1 untouched while writing location 2 cleanly.
- **`weft/gbuf` WGSL include (`shaders/gbuf.wgsl`)**: octahedral unit normal packing (`octEncode`/`octDecode`) and thin `rgba16float` G-buffer pack/unpack helpers (`packGbuf`, `gbufValid`, `gbufNormal`, `gbufMirror`, `gbufRough`, `gbufAmbShare`).
- **Conservative min/max Hi-Z pyramid (`src/hiz.ts`, `shaders/hiz.wgsl`, `kit.hiz`)**: `new HiZ(kit, src, opts)` / `kit.hiz(src, opts)` builds a half-res-to-1×1 `rg16float` min/max linear-depth pyramid via `textureLoad` (no `float32-filterable` requirement, odd-dimension edge-conservative, automatic resize rebuild).

## 0.2.21

Automatic whole-engine coplanar & z-fighting elimination across `cull: 'none'` draws, same-pipeline multi-draws, static instanced draws, and custom mesh soups; 100% backwards-compatible.

- **Automatic `cull: 'none'` front-beats-back splitting (`passes.ts`)**: opaque triangle draws with `cull: 'none'` in color+writable-depth passes automatically compile a paired `.back` pipeline (`cull: 'front'`, strictly non-negative lower bias band `1..32` vs front `500..628`) and draw front faces before back faces (reversed automatically for mirrored/reflection views with `det(view) < 0`), eliminating touching-solid wall z-fighting while letting Early-Z reject hidden interior back faces. Opt out per draw with `DrawOptions.backFaceBias: false` (e.g. thin foliage).
- **Zero-extra-pipeline same-pipeline multi-draw viewport tiering (`passes.ts`, `resources.ts`)**: when multiple enabled opaque draws in a pass share one `GPURenderPipeline`, `RenderPass.encode()` steps `setViewport(..., 0, maxDepth)` upward from `0.99999` in `1.2e-6` increments (8 tiers, exact `z = 0` preserved for sky) with zero additional pipeline compiles, and stores `Texture._baseMaxDepth` so downstream `readOnly` or `clear: false` depth passes inherit matching depth range.
- **Automatic static-instance micro-bias (`plugin/wgsl.ts`, `plugin/vite.ts`, `passes.ts`)**: `injectInstanceBias()` wraps `@vertex` entries that read `@builtin(instance_index)` with an override-gated 32-tier Fibonacci reversed-Z offset (`override WEFT_INST_BIAS: f32 = 0.0;`, exact source line numbers preserved, shaders without `instance_index` left byte-identical, opt-out `WeftOptions.autoInstanceBias: false`). `RenderPass` automatically activates `WEFT_INST_BIAS: 5e-7` only on opaque non-indirect multi-instance (`instances !== 1`) draws (`DrawOptions.instanceBias: false` opts out).
- **Separated `shaderBiasSlot` & guaranteed non-overlapping layer bands (`passes.ts`)**: slots key on `(shader.id, vs, fs, constants)` across 32 slots, and semantic `depthLayer` bands (`terrain` `0` < `back` `1..32` < `base` `504..628` < `detail` `1804..1928` < `decal` `4404..4528` < `overlay` `9604..9728`) stay mathematically disjoint across float32 binades, viewport tiers, and instance bias.
- **`separateCoplanar()` v2, `StorageOptions.geometry`, and `TriangleSoup` (`coplanar.ts`, `resources.ts`, `mesh.ts`)**: centroid-relative plane bucketing + 26-neighbor normal check (fixes far-from-origin precision), directed opposite-half-edge manifold component growing with same-facing overlap exclusion (fixes shared-corner stacked boxes), signed-gap-preserving DFS separation (never collapses existing small gaps), `StorageOptions.geometry` for one-line auto-separation on GPU upload, and `TriangleSoup` / `packTag()` 9-float architectural soup builder with built-in coplanar separation.
- **Tests**: 117/117 passing in `@ericrius1/weft` and 58/58 passing in `@ericrius1/cast` (added coverage in `test/coplanar.test.mjs`).

## 0.2.20

Portable shader manifest emission (`ShaderManifest` v1) for native `wgpu` / offline tooling; 100% backwards-compatible.

- **`buildShaderManifest()` & `manifestEntry()` (`@ericrius1/weft/wgsl`, re-exported from `@ericrius1/weft/vite`)**: compiles `.wgsl` files into a deterministic, lexicographically sorted `{ version: 1, shaders }` JSON structure containing expanded WGSL (`code`), 16-hex SHA-256 (`sha256`), source `files`/`runs` line map, and full `wgsl_reflect` struct/binding/entry/override metadata (canonical pre-trim struct layouts even when `lean: true`).
- **`weft({ manifest })` Vite plugin option (`plugin/vite.ts`)**: when given a path resolved from Vite `root`, collects every compiled `.wgsl` module during `vite build` and writes the deterministic `ShaderManifest` JSON on `closeBundle()` without polluting `dist/`.
- **Tests**: added `test/manifest.test.mjs` covering `buildShaderManifest`, `manifestEntry`, `lean` parity, and Vite `closeBundle` emission.

## 0.2.19

Host-independent remote asset manifests in Vite plugins; 100% backwards-compatible.

- **`remoteAssets({ origin })` & `earlyFetch({ origin })` (`plugin/vite.ts`)**: accept an optional base `origin` to resolve origin-relative object keys (`objects/<sha256>/<name>`) in `remote-assets.json` during dev/preview redirects, `dist/assets/remote.json` emission, and preconnect host discovery, while leaving absolute `http(s)://` URLs untouched.

## 0.2.18

Engine-level coplanar anti-z-fighting architecture (zero extra pipelines, zero per-frame GPU overhead, 100% Early-Z/Hi-Z preserved); backwards-compatible.

- **Automatic shader-scoped hardware depth bias & semantic `depthLayer` (`passes.ts`)**: `RenderPass` automatically assigns subtle, strictly non-negative reversed-Z `(depthBias, depthBiasSlopeScale, depthBiasClamp)` per distinct opaque triangle shader (`3..48` ULPs, `0.02..0.32` slope scale, clamped at `5e-4`) so coplanar faces across different draws resolve deterministically even at 85° grazing angles without breaking `kit.pipelineCache` sharing or underflowing far horizons to `0.0`. Guards skip depth-only (shadow/resolve) passes, read-only depth passes, blended/translucent draws, `depthCompare: 'equal'`/`'always'`/`'less'`, non-triangle topologies, and draws with explicit `depthBias`. Optional `DrawOptions.depthLayer` (`'terrain' | 'base' | 'detail' | 'decal' | 'overlay'` or integer; `'terrain'`/`< 0` = exact unbiased `0`) sets explicit layer precedence (also honored on blended decals); `RenderPassOptions.autoDepthBias: false` opts a pass out.
- **Built-in coplanar overlap separation (`coplanar.ts`, `mesh.ts`, `@ericrius1/weft/coplanar`)**: fast O(T) plane-bucket + 2D sweep-and-prune `findCoplanar()` and `separateCoplanar()` supporting indexed/non-indexed and strided vertex buffers (back-to-back recess, twin separation, area-first then build-order same-facing layering, orthogonal shared-corner summing). Auto-enabled in `MeshBuilder.data()` / `MeshBuilder.upload()` (opt-out `{ separateCoplanar: false }`), plus a zero-WGSL `@ericrius1/weft/coplanar` subpath export safe for Web Workers.
- **Instanced & double-sided WGSL helpers (`shaders/frame.wgsl`)**: `clipBias(clip, id, cosTheta)` (Fibonacci-hashed 16-tier slope-aware reversed-Z micro-bias for instanced/batched geometry with stable IDs) and `clipAtFacing(p, n)` / `clipRelFacing(r, n)` (zero-pipeline backface micro-recess for `cull: 'none'` draws). Dead-code stripped by `leanWgsl` when unused.
- **Tests**: 109/109 passing (`test/coplanar.test.mjs`).

## 0.2.17

Per-frame CPU & allocation optimizations and deferred shader module creation; backwards-compatible (direct `UniformBuffer.view` writers must set `u.dirty = true`, documented in `AGENTS.md`).

- **Deferred `GPUShaderModule` creation when `kit.compiler?.holding` is active (`passes.ts`)**: `PipelineRecord.build()` / `join()` key pipelines off `shaderTag(this.shader)` without invoking `kit.module(this.shader)` until `SharedPipeline.start()` actually begins compiling, eliminating unused WGSL Tint parses on boot for parked off-site pipelines.
- **Dirty-tracked uniform uploads & compiled `StructView` field plans (`struct.ts`, `resources.ts`, `kit.ts`, `shader.ts`)**: `StructView` caches a null-prototype field plan with unrolled `vec2f`/`vec3f`/`vec4f`/`mat4x4f` writers and bit-exact 32-bit `setChanged()`; `UniformBuffer` tracks dirty instances in `kit.dirtyUniforms` so `Kit.run()` uploads only changed buffers in O(dirty) and checks HMR struct layout changes in O(1) via `structLayoutGen()`.
- **Zero-allocation math, camera, binder & pass hot paths (`math.ts`, `camera.ts`, `binder.ts`, `passes.ts`, `bundle.ts`, `resources.ts`)**: zero-alloc `frustumPlanes()`, `lookAt()`, aliasing-safe `mat4Mul()`, `Math.sqrt` in `len`/`dist`/`norm`, direct orthonormal `Camera.update()`, NaN-safe unrolled `Camera.sees()`, inlined `Binder.apply()` memo fast path, `TrackedEncoder` consecutive vertex/index buffer deduplication, cached `RenderPass` attachment/pass descriptors, zero-alloc `RenderPass.formatsMatch()`, zero-wrapper `StorageBuffer.write()`, and cached `Texture` block size.
- **Tests**: 104/104 passing (added invariants for `UniformBuffer` dirty/destroy tracking, deferred module creation under holding compiler, and `TrackedEncoder` vertex/index deduplication).

## 0.2.16

Native GPU-compressed textures (KTX2) and hardware capability detection; 100% backwards-compatible.

- **KTX2 v2.0 compressed texture loader (`ktx2.ts`)**: zero-dependency parser and minimal-header encoder (`parseKtx2`, `encodeKtx2`, `textureFromKtx2`, `loadKtx2Texture`, `loadCompressedOrImageTexture`, `bestCompressedFormat`, `supportsTextureFormat`) supporting BC1–BC7, ASTC 4×4–8×8, ETC2, and uncompressed RGBA with raw (scheme 0) and zlib (scheme 3) supercompression, exact block-aligned mip/layer uploads, and block-safe `max` top-mip trimming for mobile VRAM.
- **Hardware capability detection (`kit.ts`)**: `createKit` optionally requests `texture-compression-bc`, `texture-compression-astc`, `texture-compression-etc2`, `shader-f16`, and `subgroups` when offered by the adapter, exposed via `kit.caps` (`{ bc, astc, etc2, f16, subgroups, timestampQuery }`).
- **Exact compressed VRAM byte accounting & uploads (`resources.ts`)**: `compressedBlock(format)`, `Texture.bytes`, and `Texture.write()` compute true block-compressed byte sizes and block-aligned row extents across every mip and layer (4× lower than RGBA8 for BC7 / ASTC 4×4).

## 0.2.15

Boot-time speedups and TAAU motion validation; 100% backwards-compatible.

- **Production shader & reflection deduplication (`plugin/vite.ts`, `plugin/lean.ts`)**: in production builds (`!isServe`), repeated reflected `StructLayout` objects (>= 150 chars) and repeated top-level WGSL declarations (>= 120 chars, split verbatim via `splitDeclarations()`) are hoisted into shared virtual modules (`virtual:weft-s/*`, `virtual:weft-d/*`), and `defineShader(...)` calls are marked `/*#__PURE__*/` for tree-shaking. Generated `shader.code`, `files`, and `runs` stay byte-identical.
- **Non-blocking shader compilation in production (`kit.ts`, `passes.ts`)**: `kit.module()` skips awaiting `getCompilationInfo()` when `!kit.debug` so pipeline queueing isn't stalled on every module; on a pipeline compile failure, `kit.diagnoseShader(shader)` inspects compile info lazily and maps errors back to `file:line`.
- **Cached `GPUPipelineLayout`s (`kit.ts`, `binder.ts`)**: `kit.pipelineLayout(bgls, label, key)` caches `GPUPipelineLayout` by layout key across pipelines sharing the same bind-group layouts.
- **Async per-format mip warming (`images.ts`, `kit.ts`)**: `warmMips(kit, formats)` compiles only the requested formats asynchronously and returns a `Promise<void>`; `Kit` pre-warms `rgba8unorm` and `rgba8unorm-srgb` at startup, `loadImageTexture` / `loadImageArray` warm the target format in parallel with image fetch/decode, and `generateMips` defers remaining formats to idle.
- **Single HDR canvas configure & asset cache polish (`kit.ts`, `assets.ts`)**: skips redundant `ctx.configure()` when HDR setup already configured the canvas; memoizes `caches.open(name)` in `fetchKept`/`forgetExcept`, uses `cache: 'no-store'` on `Pack.range()` to avoid browser HTTP range-cache stalls, and adds `AssetsOptions.initial` (pre-seeded boot manifest entries) and `AssetsOptions.manifestCache` (HTTP cache mode for hashed manifests).
- **TAAU motion attachment validation (`taau.ts`, `shaders/motion.wgsl`)**: `new Taau(kit, hdr, depth, { motion })` now throws immediately if `motion.samples !== depth.samples` instead of failing later in WebGPU pass validation.

## 0.2.14

Foundation upgrades for multi-place residency, zero-alloc frames, and shader/pipeline economy; 100% backwards-compatible.

- **Warm pipeline LRU cache + shader-module release (`KitOptions.warmPipelines`, default 192)**: when a shared pipeline's last draw/compute disposes, a compiled current-version pipeline moves into `kit.warmPipelines` instead of being deleted immediately, so revisiting an evicted place pays 0 ms compile. Eviction past `warmLimit` (respecting `kit.pinPipelines(...)`) releases unused `GPUShaderModule`s from `kit.modules`. `kit.pipelineStats()` reports live, warm, module, hit and eviction counts.
- **Zero-alloc `kit.run()`**: reuses internal command-buffer and ran-label arrays and iterates `readonly RunEntry[]` directly without `items.filter(Boolean)` allocations per run.
- **Typed `tags`, `owner`, `phase`, `order` on `DrawOptions` / `ComputeOptions` and `PipelineRecord`**: enables tag-driven compile scheduling and draw routing without label regexes.
- **Phased `RenderPass` (`RenderPassOptions.phases`)**: draws and bundles declared on a phased pass automatically insert into their phase bucket in registration order (tie-broken by `order`), replacing manual draw-array splicing.
- **`FrameGraph` (`kit.graph(phases)`)**: explicit phase-ordered run-entry list that caches its flat `RunEntry[]` until registrations or owner enable flags change.
- **Shared `.d.wgsl.ts` struct types (`WeftOptions.sharedTypes`)**: when enabled, structs declared in project-local included `.wgsl` files are imported/re-exported via `import type` instead of copied inline into every including shader's `.d.wgsl.ts`.

## 0.2.13

Additions and fixes; nothing an app already draws changes, and the shaders are untouched.

- **`RenderPass.place(anchor, 'before' | 'after', add)`**: the draws and bundles `add` declares in the pass go next
  to `anchor` (a draw or bundle of the pass, or a label: the first item with it) instead of at the pass's end, and are
  returned. No anchor, or one not in the pass: they stay at the end. Calls nest; what was declared before a throw is
  still placed. In place of the "splice `pass.draws`" helper three projects carry.
- **Skipped draws made visible**: a draw or compute run with no pipeline (still compiling, or failed) is counted on
  its record (`draw.pipe.skipped`), and with `kit.debug` the first skip of each is warned of once. `kit.ready()`
  resolves with `errors: { label, message }[]` beside `failed`.
- **`DrawOptions.fallback`**: a draw (of the same pass, declared `enabled: false`) drawn in this one's place while
  this one's pipeline has failed to compile. Opt-in. A record whose compile fails with no pipeline to go on with now
  calls `changed()`, so a bundle records again.
- **`SerialCompiler` spends no frame on an ask that needs no compile**: one whose pipeline was made on the spot
  meanwhile, or a record sharing a compile already started. `Compiler.compile(rec, start, asked?)` gets the test as an
  optional third argument (`SharedPipeline.asked`); `stats.spared` counts them, and `stats.compiled` now counts only
  compiles asked of the GPU.
- **The uniform writer is compiled once per struct**: `set()` no longer searches the field list per key or parses a
  type per vector and matrix. The bytes written are the same (tested against the writer before it on every field
  type); 4-5x faster in Node (the Frame as `View.update` sets it 2,700 -> 680 ns; 42 fields of an app's globals in
  three sets 9,200 -> 1,860 ns).
- **`kit.lastNow`**: the timestamp of the animation frame the loop last stepped on, readable (it was private, and
  read through a cast).
- **`StorageBuffer`**: `write` warns once per buffer when it leaves data out (past the end, or a last 1-3 bytes
  short of a word; it always left them out). `destroyed` says it was freed; `ensure()` on a freed buffer makes it
  anew, counted by the kit again, and warns once.
- **`PipelineRecord.dispose()`** takes its failure out of `kit.errors` (unless another record of its label failed
  too).
- **`Profiler.dropped`**: the frame's timed passes past the 128 it has room for, which ran untimed; warned of once.
- **Less garbage a frame**: `Texture.attachment` and `TexView.attachment` keep a pass's attachment view until the
  texture is reallocated (it was looked up by a key string built per attachment per frame); a compute's workgroup
  size is looked up when it's declared, not each dispatch; `View.update` refills one object.
- AGENTS.md: `place`, `skipped`, `fallback`, `ready()`'s result, growing a uniform struct at its end,
  `alphaToCoverage` and `ALPHA_TO_COVERAGE`, `writeMask`, `vertexBuffers`, loom's `sim/lava`.
- The repo: `npm test` builds a package first when its `dist/` is older than its source (`tools/dist-fresh.mjs`).

## 0.2.12

Additions and fixes; nothing an app already does changes, and the shaders are untouched.

- **`SerialCompiler.urge(rec)`**: moves a queued pipeline ahead of the background compiles, behind any already urged
  (a site the visitor is coming near). The compiler is now a queue rather than a promise chain: still one compile at a
  time, with the same frames between them. `stats.urged` counts the promotions.
- **One retry for a transient compile failure**: a pipeline whose compile fails with a GPUPipelineError of reason
  `'internal'`, or with a message from the compiler service (Metal's `XPC_ERROR_CONNECTION_INTERRUPTED`), is asked
  for once more after 250 ms. A validation error fails at once, as before.
- **`generateMips(kit, tex, layer?)`**: regenerates one slice of a `2d-array` texture; without `layer`, every slice
  as before.
- **`Profiler.passSumMs` / `lastPassSumMs`**: the sum of the frame's own passes. Unlike the first-to-last span
  (`frameMs` / `lastFrameMs`), it leaves out other processes' GPU work between them; compare the two under
  contention.
- AGENTS.md: `urge`, `vol.dispose()`, single-layer mips, `loom/recess` and `passSumMs` in the pitfalls; Tint's
  copy of a runtime-indexed function-local constant table into thread memory, which Metal's compiler handles badly
  (keep such tables in buffers).

## 0.2.11

- **Every statement of a `switch` case is reflected.** wgsl_reflect 1.6.0 (the latest) keeps only the first two
  statements of each `case` and `default` body (its `_case_body` keeps one statement of what its recursion
  returns). A binding read only from a case's third statement on was left out of its entry's resources, so the
  pipeline layout lacked the group and the pipeline failed to build ("uses bindings in group N but [PipelineLayout]
  doesn't have a BindGroupLayout for this index"). An override read that way silently kept its default. The plugin
  now replaces that parser method with one that reads to the case's closing brace, as a block is read. It does so only
  while a probe at load shows the fault, so a fixed wgsl_reflect is used as it ships. No API change. The code given to
  the browser is unchanged: World's 249 entry shaders (with weft's, loom's and cast's libraries) are byte-identical
  once lean, and only reflections that were wrong differ. `test/reflect.test.mjs` (three tests that fail on 0.2.10).

## 0.2.10

- GPU error banners open by touch or keyboard, with wrapped, scrollable details, frame/device context, a copy button and a 44px close control. Inspecting an error does not enable the GPU profiler. The diagnostics overlay also fits narrow screens and has a close button.

## 0.2.9

Against 0.2.8. Additions only: an app that sets neither `View.globals` nor the TAAU's `motion` is given the same
shader code as 0.2.8 (every entry shader of weft, loom, the lab, Drake, San Francisco and World byte-identical once
lean), and every 0.2.8 `Frame` field keeps its offset.

- **A view's own globals** (`View.globals`): a view may bind its own copy of the app's globals struct at group 0,
  binding 1, in place of the kit's (a place mounted in another's frame, with its own sun and shadows). It must be laid
  out as the kit's struct; `null`, the default, binds the kit's. Only that view's group 0 changes; the bind group
  layouts are the same. `test/viewglobals.test.mjs`.
- **Motion for what moves by itself** (`Taau` option `motion`, `weft/motion`): a draw that moves (a followed car or bird,
  a skinned body, instances with their own frames, grass in the wind) writes a second colour target of the scene pass
  from its clip position now and last frame's (`motionOf(cur, prev)`, or `motionAt(fragPos, prev)` with one varying);
  the TAAU reprojects such a texel by that motion and checks its history against the distance that surface had, where
  the distance written with it is the depth buffer's (a static draw in front writes nothing and fails the match), and
  by the camera elsewhere, as before. A separate shader file (`taaumotion.wgsl`): an app without a motion target is
  given `taau.wgsl`'s code unchanged. `Frame.jitterNdc` (this frame's and last frame's jitter in NDC) after the 0.2.8
  fields (784 → 800 bytes; nothing moves; shaders that don't read it unchanged). `AGENTS.md` has the recipe.
  `test/motion.test.mjs`: the motion through the camera in float32 against a double pinhole, 5e-5 px at 1080p at the
  origin and 1,000 km out. `tools/shader-ab.mjs`: which shaders of some projects change between two libraries.

## 0.2.8

- **Camera-relative matrices**, for drawing far from the world's origin: `Camera.viewRel` (the view's rotation alone),
  `viewProjRel`, `invViewProjRel`, `prevViewProjRel` (last frame's, taken about this frame's eye) and `camLo` (what
  float32 loses of the eye's position: `position − fround(position)`). The `Frame` uniform carries them after its old
  fields (`viewProjRel, invViewProjRel, prevViewProjRel, camLo`): nothing that was there moves, and a shader that
  doesn't read them is given the same code as before. `weft/frame` gains `fromEye(p)` (`(p − camPos) − camLo`),
  `clipAt(p)` (a world position's clip position through the relative matrix: as `viewProj * p`, without the eye's
  large translation rounded into the product), `clipRel(r)` (a position already relative to the eye), `prevClipAt(p)`
  and `prevClipRel(r)` (last frame's clip position, for motion vectors) and `relFromDepth(uv, d)` (`worldFromDepth`
  relative to the eye). A draw through them is as sharp 6,000 km from the origin as at it (`test/camera.test.mjs`).
- **`AGENTS.md`'s cast section** covers cast 0.6.0: a reference pose for a built hand (`HandGoal.ref`), `neck.restAt`,
  `stopRest`/`stopW`, the bow grasp drawn in.
- **`AGENTS.md`'s cast section** covers cast 0.5.0: a neck held in the hand (`HandGoal.neck`) for a fretting or
  stopping hand, the bow hold and the pick as grasps, `elbowW` of 100 or more, `Pianist.blackIn`.
- **`AGENTS.md`'s cast section** covers cast 0.4.0: grasps (`grasp`, `graspGoal`, `HandGoal.pose`), `HandGoal.around`,
  the built hand's thumb, real pianists' hands as a prior (`HandGoal.prior`, `Pianist.forHand`), the hand's solve the
  same in every engine, a modelled face (`header.faceRig`) and lip timing from a recording (`lineFromWords`).
- **`AGENTS.md`'s cast section** covers the hand as a hand (cast 0.3.0's `fingers`): each `HandGoal` option for
  fingertips (`palmFree`, `tipW`, `square`, `lay`, `floor`), how an instrument gives a fretting or stopping hand its
  goal, `Pianist.forHand`, and a body file's own hand (`header.hand`, the optional `ring0`/`pinky0` bones).
- **`AGENTS.md`'s cast section** says how to play a score with cast's pianist, on the frames or on an audio clock
  (cast 0.2.0's `playScore(score, { clock })`).
- **`triangulate`** is exported from the package (the ear clipping MeshBuilder's polygons use): a footprint or a
  river's outline triangulated for a roof or a surface (Dublin's district), no copy in the project.
- **`AGENTS.md`**, shipped in the package (`node_modules/@ericrius1/weft/AGENTS.md`): a guide for coding agents in the
  projects. It covers the kit, loom's renderer and cast on one page: the model, setup, every call with its options, the WGSL
  side (group 0, reversed-Z, uv, includes, the shared helpers), the rules that cost hours (an uncompiled draw is
  skipped silently, one uniform value per run, draw order, the binding budget, WebKit's compiles), debugging, recipes,
  and where in the source to look.
- **`weft/skin`** (`shaders/skin.wgsl`): dual-quaternion skinning for a mesh posed on the CPU — four bones and weights
  blended into one dual quaternion (antipodal ones the short way round), a point and a direction through it, faded to
  linear blending where the bones are nearly half a turn apart (a lunge's thighs: no flip from frame to frame). The
  including file declares `DQ: array<vec4f>` (two a bone). The skinning Boulder's heroes and townsfolk, Seven Havens'
  and Codevember's shaman each carried a copy of; it also skins what's laid on a body at run time (cards anchored to
  its vertices: `skinBlend` from a packed `unpackBones` and unpacked weights).
- **`kit.ready(mipChain)`** waits for a `MipChain`'s own passes (pipelinesOf takes any run item made of passes), and
  `mipChain.ready()` does the same: a chain run before its pipelines compiled drew nothing and left the mips black
  (a texture's far mips then, seen at a grazing angle or from afar, black).

## 0.2.7

- **`Taau`** (`src/taau.ts`, `shaders/taau.wgsl`): temporal anti-aliasing that upscales. The view's camera is jittered
  by a Halton offset each frame (set for the next frame as its items run, so every pass of a frame sees one jitter);
  each frame's render-size samples are gathered into a history at the canvas's size (`output: 'render'` for AA alone),
  reprojected by the camera's motion — a matrix made in doubles from the camera's step alone, never from world
  positions, so a camera 2000 km up or at San Francisco's coordinates reprojects as precisely as one at the origin —
  or by the app's own motion vectors (`velocity`, rg: uv now − then); dropped where the depth it remembers (kept in
  its alpha) isn't the depth that should be there now (what moves by itself — a robot's arm, a pole — and what was
  uncovered), clipped to the frame's neighbourhood (variance box in YCoCg, blended in a tonemapped space after the
  app's `exposure`), less of it the faster it moves, a wide-kernel upsample wherever it can't be used, then sharpened by local contrast (`sharpen:
  false` saves that canvas-size texture). An MSAA scene's depth is read as it is (its first sample). The history drops
  on `Camera.cut()` (new: `camera.cuts`), on a jump (`jump`: a step far past the last one, a sharp turn), on a new
  output size; a render-scale change keeps it. `shift(dx, dy, dz)` carries it across a floating origin's move;
  `taau.jitter` the frame's jitter for ray marches that build their own rays. Tried in San Francisco, Boulder,
  Universe, PortfolioII's home and drake: at 0.5–0.6 of the canvas it comes close to native with TAA, and holds still
  far better than Boulder's and San Francisco's own temporal upscalers (Boulder's forest at 0.6: 0.16 % of pixels
  flickering against 2.24 %; its lab: 1.4 % against 10 %).
- **`RenderPassOptions.replay`** (and `replayFilter`): a pass draws another pass's draws — its bundles opened up —
  from its own view into its own targets (same formats), e.g. a probe's six cube faces seeing the scene.
- **Plugin**: a page load reloads any shader changed on disk since it was loaded (a rebuilt package's dist, deleted or
  renamed into place, could drop the watcher's hold and serve the old one).

## 0.2.6

- **`Pack.range(a, n, signal)`**: a run of a pack's bytes in one Range request, retried like a tile (San Francisco's
  streamer fetches a row's neighbouring tiles at once); `bytes()` goes through it.
- **`Assets` `early`**: the fetches a page started before its bundle ran, path → promise, each taken once by `init`
  (the manifest) or a plain `fetch(rel)`; `takeEarly(rel)`.
- **`earlyFetch()`** (plugin/vite.ts): a build's index.html asks for the first view's files itself (the R2 map, packs'
  indexes, small binaries) into `window.__early`, and preconnects to the R2 map's hosts. San Francisco's early start.

## 0.2.5

What San Francisco and Boulder each carried a copy of, shared: every addition is new, nothing before it changes.

- **Assets** (`Assets`, `Pack`, `inflate`, `decodeH16`): an app's files beside it under /assets in development and
  content-addressed on R2 once published, by a manifest (remote.json: path → URL) a build ships; with `keep`, the
  content-addressed objects (objects/<sha256>/…) held in Cache Storage for the next visit (Boulder's: the HTTP cache
  dropped two thirds of ~100 MB between two visits) and `forgetExcept` to let go of a past deploy's. A `Pack` is a layer
  too big to fetch whole, its tiles byte ranges of one file (San Francisco's terrain): a tile by Range request, retried
  with backoff, abortable, and from a server that ignores the range too. `decodeH16`/`unpackH16`/`packH16`: the h16
  height-tile codec (two byte planes of row-predicted, zig-zagged u16s, deflated). Tested without a network.
- **Images** (`loadImageTexture`, `loadImageArray`, `textureFromBitmaps`, `generateMips`, `warmMips`, `solidTexture`):
  Boulder's — decoded off the main thread, mip chains filled at once by a tiny pipeline made on the spot (MipChain's
  compile asynchronously: a one-off run right after would draw nothing), the common formats' pipelines warmed in the
  background so a texture arriving later doesn't stall the page on a compile; `max` keeps a big image from its first mip
  within a size (a phone's memory).
- **The device** (`isWebKit`, `isPhone`, `gpuName`, `isAppleGpu`) and **the load guard** (`LoadGuard`): a load that
  crashed the tab, the GPU or the machine steps the next one down a ladder of profiles, kept as the heaviest auto may
  choose; a GPU lost while shown does the same. Tested without a browser.
- **`FrameBudget`**: Boulder's and San Francisco's dynamic resolution (an `AutoResolution`), tuned on an iPhone 16e —
  paced by the frames on WebKit (whose timestamps and queue don't measure the GPU), a frame the CPU made late not
  counted, never back to a scale that missed in the last 45 s; the queue's time where there are no timestamps; the
  governor's `starved` and `roomy`; `keep`: the scale that held kept for the next visit. Tested without a GPU.
- **`shot(kit, name)`**: a picture of the view stepped by hand (`kit.step`, `Capture`), so it works in a hidden tab or
  pane and headless; posted to the dev server's **`shotSink`** (plugin/vite.ts), written to shots/<name>.jpg.
- **`perfBeacon(kit, { url })`**: every few seconds the frame rate, worst frame, GPU time, render scale and size — and
  the app's own fields — posted from a device you can't attach a profiler to; the dev server's **`beaconSink`**
  (Boulder's) logs them to shots/perf/beacon.jsonl.
- **`remoteAssets()`** (plugin/vite.ts): dev and preview send an asset not on this disk to its R2 copy (the map re-read
  when it changes); a build ships the map as assets/remote.json and leaves out what only R2 serves (`omit`).
- **`tools/publish-assets.mjs`** (in the package): an app's big files up to R2 as objects/<sha256>/<name> through
  Wrangler, the map written; `--match` globs, `--dry`.
- **`#include "weft/lodfade"`**: the dithered crossfade between two levels of detail (San Francisco's buildings'):
  `ign` (interleaved gradient noise), `lodFadeT`, `lodFadeDrop` — each pixel drawn by exactly one level.

## 0.2.4

- **A texture sized by the canvas, too small for its mips, is made big enough to hold them**: before the canvas is
  measured the render size is 1×1, and a texture of it with mips (loom's bloom, 6; its AO depth, 3) was a validation
  error at startup, its mip views errors after. Now such a texture's longer side is at least 2^(mips−1) until the canvas
  is sized (then it's reallocated at its real size, as before); a fixed size and `mips: 'full'` are as they were.
- **A shader can be told whether its draw's alpha to coverage is on**: a fragment shader declaring
  `override ALPHA_TO_COVERAGE: bool` gets 1 or 0 (unless the draw sets it), so on a one-sample pass — a phone's, loom's
  `msaa: 1` — it can cut out by alpha (discard) instead; such a draw isn't warned about. Tested without a GPU.

## 0.2.3

- **From GitHub only**: npm is retired — every project takes the `dist/weft` and `dist/loom` branches (README,
  Releasing), built from each push to main; the npm publishing workflow is gone (0.2.2 never made it there: npm refused
  the publish).
- **`profiler.trusted`**: whether the device's timestamps add up. A frame's GPU time can't stay far past the time
  between its frames, and an iPhone's (WebKit, iOS 26; Chrome there is WebKit too) came out at seconds a frame at 12
  frames a second — `AutoResolution` read that as hopelessly over budget and held the render at its least. Of the first
  60 frames read back, more than half over 200 ms and four times the frames' interval (`wallMs`, by the clock) and
  they're not trusted, for good (a warning says so); `AutoResolution` then paces by the frames' intervals, as it does
  with no timestamp-query at all.
- **`SerialCompiler`** (`src/compile.ts`), a compile scheduler for `kit.compiler`: one pipeline at a time, a frame
  apart. WebKit compiles them one by one and answers nothing else meanwhile: a hundred asked for at once — a world built
  in the background while another shows (Universe building Seven Havens' gardens) — showed no frame for ten seconds on
  an iPhone 16e. Nothing held back (kit.ready() waits for them all); one needed before its turn is made on the spot.

## 0.2.2

- **`AutoResolution` paces by the frames where the GPU can't time itself**: a phone's Safari has no `timestamp-query`, so there it never moved and a phone drew at the scale it started at. With no GPU timing it now watches the frames' intervals (a second's worth at a time, their slower quarter against the display's own interval, 60 Hz at the fastest, times `slack`, 1.25): over, down by about what it'd take to keep up; on time three seconds running, a step up, and a scale that ran late just after it was stepped up to isn't tried again for twenty seconds. `paced: false` keeps the old behaviour (stay put). After Universe's FramePace.
- **A compile scheduler is asked for every record sharing a compile** while it hasn't landed, the first ask it lets through starting the one compile. Asked only for the record that started it, a compile the scheduler held back for that one (a mirror's view of a house, not in the first frame) kept its twin, which the first frame waits on, waiting too: boulder's load never finished in Chrome.
- **A multi-draw indirect** (`indirect: { buffer, offset, count, stride }` on a draw): `count` indirect draws (default
  1), `stride` bytes apart (default 20 indexed, 16 not), each reading its own arguments — a GPU cull's one draw per
  piece, those it culled with no instances. Still one Draw (one pipeline, one bind, one record in a bundle) however
  many pieces, so a bundle replays them all with one call a frame; `count` may be a function (asked each frame, as
  the other counts are: a bundle records again when it moves). Without `count`, one draw, as before.
- **`kit.sibling(canvas, opts)`**: a kit for another canvas, drawn with this kit's device: an overlay at the display's
  full resolution over a world drawn at less (ericlevin.dev's way in: the page's words handed to the GPU over the
  world as it comes in), a second view. Its own size, frame, passes and resources; drive it by hand (beginFrame, run,
  endFrame) or with its own loop. The device's errors and its loss are reported by the kit that made it (it used to
  take a second `new Kit` on the same device, which reported every error twice), and a sibling has no debug overlay of
  its own (its errors still show).
- **`Texture.writeImage(source, o)`**: an image into a texture (a canvas, an ImageBitmap, a video or a VideoFrame, its
  own size read off it), all of it or a part (`from`, `size`, at `origin`), with `premultiply` (as filtering and mips
  want for anything with transparent edges) and `flipY`.
- **Draws and computes that would make the same pipeline share one** (`kit.pipelineCache`, `SharedPipeline`;
  `src/passes.ts`). A pipeline was made per draw and compute even when its descriptor was another's, and concurrent
  asynchronous creates of one descriptor each compiled from scratch: Seven Havens declares 206 at load — a character's
  near and far meshes, each classic, drawn and inked, in the scene and its shadow cascades; a mip chain's levels;
  bloom's steps — of which 108 are distinct. Now each record (`kit.pipelines`: a draw's or compute's label, errors,
  `ms`, wait) joins the compile of its descriptor's key: the descriptor with the label left out, the layout as the
  description of its bind group layouts (`Binder.layoutKey`: equal descriptions are already the same
  `GPUBindGroupLayout`s; a shared group's is now its structure, not its label) and each stage's module as its shader
  and version. Identical pipelines share one compile, in flight or done, and one GPU pipeline (labelled as the first
  record that asked for it). A hot edit makes new keys (the shader's version), so its records compile anew; a compile
  leaves the cache with its last record (disposed, or rebuilt into another) or when it fails — each record sharing it
  reports the failure under its own label, and the next record asking tries again. `record.shared` says a record
  waited on another's compile (its `ms` is that wait); the overlay counts the distinct pipelines and leaves those out of
  its slowest, marking how many records share each (`×n`). A compile scheduler is asked once per distinct pipeline,
  and a record made on the spot is made for all sharing its compile. Constants an entry doesn't read are left out of
  its descriptor, as if none were given. `PipelineRecord` takes a describe function now; `make` and `makeNow` are
  methods (a scheduler's `rec.makeNow(module)` as before).

  Seven Havens' production build on the PC (the 5090, headless Chrome, D3D12; median of three cold loads each, the
  0.2.1 engine and this one alternated; the same picture but for the film's grain):

  | | 0.2.1 | this |
  | --- | --- | --- |
  | GPU pipelines made at load | 206 | 108 |
  | their compiles' ms, summed | 110 s | 69 s |
  | the slowest compile | 2.3 s | 1.8 s |
  | `load.world` | 4.35 s | 4.01 s |
  | `load.ready` | 5.37 s | 5.00 s |
- **`kit.ready(...items)` waits for those alone**: computes, passes (their draws and bundles), draws, bundles, records,
  and lists of them, so a run list can be given as it is (`await kit.ready(items); kit.run(items)`; an empty list waits
  for nothing); `pass.ready()`, `compute.ready()`, `draw.ready()`, `bundle.ready()` for one. `kit.ready()` with nothing
  given is, as before, the whole app — every pipeline declared so far, and those declared while it waits — and its
  doc comment and the README say so: Seven Havens' canyon, awaiting it to run one fill, waited 2.5 to 3 s for every
  other shader. Both resolve with `distinct` beside `pipelines` and `failed`. loom's terrain waits for its own passes.
- **The profiler's smoothed times drop passes that stopped running** (`Profiler.stale`, 60 frames read back): a perf
  readout showed passes run only while loading as current costs. Timing again after a while off starts afresh.
- `npm test` covers the key and the sharing, the waits and the profiler without a GPU (a stand-in device;
  `test/hooks.mjs` lets Node load dist's extensionless imports).

## 0.2.1

- **Fulldome** (`Fulldome`, `domeLayout`; `src/dome.ts`, `shaders/dome.wgsl`): a planetarium's domemaster, a 180-degree
  equidistant fisheye with the zenith at the centre and the heading at the bottom rim, made from six perspective views
  of one moment — the four sides' upper halves and the zenith face's two halves, each widened by a margin (6 degrees)
  and all the same size, so one canvas renders every one — and stitched on the GPU, four taps a pixel, each seam
  feathered across the margin so one view's screen-space effects fade into the next's. The views' detail matches the
  dome's (size / pi pixels per radian) or `oversample`s it. `npm test` checks the whole hemisphere is covered and the
  orientation. Made for boulder's 5-minute 4K dome film ("A Boulder Christmas", rendered on an RTX 5090 at about half a
  second a frame with 1.4x oversampled views).
- **`Camera.shift`**: a lens shift (normalised device units), an off-axis frustum that keeps the camera's axis where it
  points while its frame slides across the image plane. Unlike `jitter` (the TAA's, in pixels) nothing per-frame resets
  it; the two add.
- **`Texture.read()` keeps its staging buffers** (two per size) instead of making and destroying one each call: a film
  reading a 4096 dome every frame allocated 67 MB a frame.
- **`viewRay` follows an off-axis projection.** It rebuilt the ray from `proj[0][0]` and `proj[1][1]` alone, so any
  shifted or jittered projection drew what used it (a sky, an atmosphere, fog) misaligned with the geometry: a lens
  shift put the sky's horizon in the middle of the frame, and the TAA's jitter moved the sky by its sub-pixel offset
  against everything else. It now adds `proj[2].xy`.

## 0.2.0

Measured on the lab's bench (`examples/lab/bench.html`: N cubes, each its own draw with its own group, all sharing a
16-binding environment group; `kit.run` CPU time, median of 300-400 frames, 0.1.1 and 0.2.0 run back to back the same
way, headless Chrome on an Apple-silicon Mac):

| | 0.1.1 | 0.2.0 | 0.2.0, bundled |
| --- | --- | --- | --- |
| 2,000 draws | 5.2 ms | 0.4 ms | 0.1 ms |
| 2,000 draws + 4 shadow cascades (10,000 draws) | 28 ms | 4.1 ms | 0.2 ms |
| 2,000 draws, each bound through a ping-pong Ref | 5.8 ms | 0.6 ms | (not for bundles) |

- **Every name an entry point reads counts, however deep.** wgsl_reflect missed a binding or override read only inside
  an index that follows a member access or another index (`world.levels[i32(u.level.x)]`, `data[0][u.i.x]`): the
  binding fell out of the pipeline layout ("uses bindings in group 2 but the PipelineLayout doesn't have a
  BindGroupLayout") and an override fell out of the constants, silently keeping its default. The plugin now walks every
  function an entry reaches through its whole syntax tree and adds what wgsl_reflect missed (parameters and locals that
  shadow a binding's name aren't it). `npm test` covers it. The stale compiled copies under `plugin/` are gone (the
  package's `exports` always pointed at `dist/`).
- **Bind groups by numbers, once per run epoch.** A group remembers the bind group it made and what that holds (uid and
  version per binding, compared as numbers: no key strings per draw). A group of direct resources is reused untouched
  until a resource is reallocated (`kit.resourceGen`) or a value is set on it; a group holding a `Ref` or a buffer range
  is resolved once per run epoch (`kit.bindEpoch`: each `kit.run`, and each `RunAction` in it, starts one), so draws
  sharing a group resolve it once; a resolution finding the same resources reuses that bind group or one of the last
  few (both sides of a ping-pong). `View.group0()` is made again only when the Frame buffer or the globals change.
  This is boulder's "run epoch" + "bind memo" patch, native. **The rule it rests on: a Ref's target changes only between
  epochs** — in a RunAction (as a ping-pong's swap does) or between runs, not inside a RawItem or a draw's callback.
  Resource `version` is an accessor now: bumping it by hand (after rewriting a texture) bumps `kit.resourceGen` too.
- **`pass.bundle(label)`: static draws in a GPURenderBundle** (`DrawBundle`, at that point of the pass's order, with
  `draw()` / `fullscreen()` like a pass). Its draws are recorded once and replayed with one call a frame. It re-records
  itself when a draw is added, disposed, set, switched on or off or rebuilt, when a pipeline lands or changes, when the
  pass's formats or view or a shared group's bind group change; after any reallocation it replays its draws' logic
  without the GPU and re-records only if their calls differ. Options given as functions are asked each frame. Plain
  options changed in place need `bundle.invalidate()`; Ref-bound draws make it re-record whenever the Ref moves (it
  warns once). `bundle.records` counts its recordings. A bundled draw can't have an `encode` callback.
- **Alpha to coverage needs samples**: a draw asking for it in a one-sample pass gets it turned off, with a one-time
  warning, instead of a pipeline that fails (and a draw that never draws).
- **Compile info timeout**: a module whose `getCompilationInfo` never answers (WebKit, now and then) is used as it is
  after 4 s (warned once), so it can't hold `kit.ready()` for ever.
- **Profiler raw samples**: `lastFrameMs`, `lastMs` (ms per pass label) and `serial` (bumped per frame read back), beside
  the smoothed `frameMs` / `ms`.
- **The loop can't die**: `step()` guards `beginFrame`, the frame callback and `endFrame`, `endFrame` guards the texture
  viewer, the profiler, the overlay and AutoResolution, and the rAF tick re-arms in a `finally` — whatever throws is
  reported and the next frame comes. `beginFrame` resets the frame's state before resizing (a resize that threw used to
  leave last frame's swapchain view to be drawn into). The overlay's texture viewer reports and lets go of a texture it
  can't show; a stat that throws shows its error.
- **Shared groups by include** (behaviour change): a shared group now serves the shaders that include the file declaring
  it (found from the declaring shader's `@group(n)` lines), not every shader using that group index. weft's own group-3
  shaders (painter, mip chain, texture viewer) work beside an app's shared group 3, and an app shader with its own
  bindings in a shared index (a tonemap in group 1) binds them per draw. A shader that re-declared a shared group's
  bindings by copy, without the include, used to get the shared group: include the file instead (the "not provided"
  error now says so).
- **HDR canvas (opt-in)**: `createKit(canvas, { hdr: true })` configures rgba16float with `toneMapping: { mode:
  'extended' }`, in Display P3 where supported, when the display reports `(dynamic-range: high)` and the browser can
  tone-map a canvas (`'force'` skips the display check); otherwise the canvas is SDR as before. `kit.hdr` says which:
  `{ enabled, format, colorSpace, toneMapping }`, and `kit.format` follows. The last pass writes colour in the canvas
  colour space with the sRGB transfer (which P3 shares), past 1 brighter than SDR white on HDR: the new
  `#include "weft/output"` has `canvasEncode(linear, p3)`. The lab's `?hdr` shows it.
- **Release and memory**: `destroy()` on a Texture, UniformBuffer or StorageBuffer frees it for good (it leaves the kit's
  sets, so a resize doesn't reallocate it and the run stops uploading it); `dispose()` on a Draw, DrawBundle,
  RenderPass, Compute, View, MipChain or Painter stops it and takes its pipelines out of `kit.pipelines`;
  `kit.release(...things)` does either. `kit.memory()` tallies the bytes of textures (`Texture.bytes`: every mip, layer
  and sample) and buffers (`kit.buffers` now tracks storage buffers); the overlay shows it.
- **Compile scheduler (opt-in)**: an app's `kit.compiler` says when each pipeline compiles (WebKit compiles one at a
  time): records built while it holds are `deferred` (`kit.ready()` doesn't wait for them) and made on the spot when
  first needed (`PipelineRecord.makeNow` with `kit.moduleNow`); `PipelineRecord.gate` holds a draw back. Boulder's
  `util/compile.ts` runs on it unchanged. Without a compiler nothing changes.
- `Capture` keeps the kit's canvas configuration (it used to reset it, dropping HDR) and reads an HDR canvas back as
  8-bit sRGB. `kit.configureCanvas(usage)`, `kit.warnOnce(key, message)`.
- `pass.draws` is `PassItem[]` (`Draw | DrawBundle`); `Draw.enabled` is an accessor; `Draw.dispose()` called twice no
  longer removes the pass's last draw. `MipChain` lets its old passes go when a resize rebuilds them.

## 0.1.1

- `Texture.readTexel(x, y)`: one texel back to the CPU without stalling the frame, staging buffers pooled so it can
  run every frame (picking, the depth under a cursor). Depth formats, which WebGPU only copies whole, are read by a
  one-thread compute.
- `Capture`: frames read back from the swapchain — `grab()` for screenshots (headless Chrome doesn't composite a
  WebGPU canvas into page screenshots), `step(dt)` / `blob()` for films rendered at a fixed step.
- `filmSink({ dir })` (from `@ericrius1/weft/vite`): a dev/preview-server middleware that writes a film's posted
  frames, soundtrack and metadata to disk.
- Profiler: a second `kit.run` in a frame resolved its timestamps to an offset WebGPU rejects (not a multiple of 256
  bytes), taking the frame's whole submit down; it now resolves from the 32-query block the range starts in.
- Draws skip `setPipeline` / `setBindGroup` when the pass already has that pipeline or group (consecutive draws with
  one pipeline, the frame group, shared groups). A draw's own `encode` callback resets the tracking.
- The package build (and so `npm publish`) runs from PowerShell and cmd too: `dist` is cleared with Node, not `rm -rf`.

## 0.1.0

- First release: the kit, the Vite plugin, the shader library.
