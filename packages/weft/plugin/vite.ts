// Vite plugin: `import shader from './thing.wgsl'` → a weft Shader (code + reflection), with hot reload.
// Each shader module self-accepts; weft's runtime registry updates the shader object in place, and the kit rebuilds
// only the pipelines made from it, so simulations keep running through a shader edit. Editing an included file updates
// every shader that includes it.
//
//   import { weft } from '@ericrius1/weft/vite';
//   export default defineConfig({ plugins: [weft({ libs: { loom: '@ericrius1/loom' } })] });
//
// `#include "weft/…"` always resolves to this package's shader library; `libs` adds more prefixes, each a directory or
// a package name (its shader directory is the package.json's `weft.shaders` field, else `shaders/`).
import type { Plugin, ModuleNode } from 'vite';
import { readdirSync, statSync, readFileSync, mkdirSync, writeFileSync, existsSync, rmSync, appendFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { join, dirname, resolve, isAbsolute, relative, sep } from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { availableParallelism } from 'node:os';
import { Worker } from 'node:worker_threads';
import { compileWgsl, writeDeclaration, manifestEntry, buildShaderManifest, type CompiledShader, type CompileOptions, type ShaderManifest, type ShaderManifestEntry } from './wgsl.js';
export { buildShaderManifest, manifestEntry, type ShaderManifest, type ShaderManifestEntry };
import { splitDeclarations } from './lean.js';

export interface WeftOptions {
  /** prefix → a directory, or a package whose shaders `#include "prefix/…"` reaches (e.g. { loom: '@ericrius1/loom' }) */
  libs?: Record<string, string>;
  /** the module the generated shader modules import `defineShader` from (default: this package's runtime) */
  runtime?: string;
  /** module specifier the generated .d.wgsl.ts files import types from (default '@ericrius1/weft') */
  typesFrom?: string;
  /** write .d.wgsl.ts declarations next to the app's shaders (default true; never inside node_modules) */
  types?: boolean;
  /** import structs declared in project-local included .wgsl files instead of copying them into every .d.wgsl.ts (default false) */
  sharedTypes?: boolean;
  /** the browser given each shader's comment-free code, only what its entry points reach (plugin/lean.ts), so a
   *  change elsewhere in an included file leaves its pipelines in the browser's cache. Default true */
  lean?: boolean;
  /** wrap `@vertex` entry points taking `@builtin(instance_index)` with an override-gated Fibonacci reversed-Z
   *  micro-bias (`override WEFT_INST_BIAS: f32 = 0.0;`) for static non-indirect instanced draws. Default true */
  autoInstanceBias?: boolean;
  /** write a portable ShaderManifest JSON (`version: 1`, expanded WGSL + reflection + line map) on build:
   *  a path resolved from Vite `root` (e.g. `'../crates/world-native/shaders.manifest.json'`), or `false` (default) */
  manifest?: string | false;
  /** where compiled shaders are kept between runs, keyed by their expanded source (an unchanged shader isn't parsed
   *  again): a directory resolved from Vite `root`, or `false` for none. Default `node_modules/.cache/weft-wgsl`.
   *  The environment's `WEFT_WGSL_CACHE` overrides it (a directory, or `0` for none) */
  cache?: string | false;
}

/** the cache's size kept: past this many entries the oldest half goes */
const CACHE_KEEP = 3000;

/** compile every file, across worker threads when there are enough to share (WEFT_WGSL_WORKERS: how many; 0 for
 *  none): the results by file, a file that doesn't compile left out */
export async function compileAll(files: string[], o: CompileOptions): Promise<Map<string, CompiledShader>> {
  const out = new Map<string, CompiledShader>();
  const want = process.env.WEFT_WGSL_WORKERS !== undefined ? Number(process.env.WEFT_WGSL_WORKERS) : Math.min(8, availableParallelism() - 1);
  const n = Math.min(Math.floor(files.length / 8), want);
  let url: URL | undefined = new URL('./wgsl-worker.js', import.meta.url);
  try { if (url.protocol !== 'file:' || !existsSync(fileURLToPath(url))) url = undefined; } catch { url = undefined; }
  if (!url || !(n >= 2)) {
    for (const f of files) { try { out.set(f, compileWgsl(f, o)); } catch { /* reported when imported */ } }
    return out;
  }
  let next = 0;
  await Promise.all(Array.from({ length: n }, () => new Promise<void>((done) => {
    const w = new Worker(url!, { workerData: o });
    const feed = () => {
      if (next < files.length) w.postMessage(files[next++]);
      else { void w.terminate(); done(); }
    };
    w.on('message', (m: { file: string; s?: CompiledShader }) => { if (m.s) out.set(m.file, m.s); feed(); });
    // (a worker that fails leaves its file to be compiled when it's imported)
    w.on('error', () => done());
    feed();
  })));
  return out;
}

function pruneCache(dir: string) {
  try {
    const names = readdirSync(dir).filter((f) => f.endsWith('.json'));
    if (names.length <= CACHE_KEEP) return;
    const aged = names.map((f) => { const p = join(dir, f); return { p, t: statSync(p).mtimeMs }; }).sort((a, b) => a.t - b.t);
    for (const { p } of aged.slice(0, aged.length - (CACHE_KEEP >> 1))) rmSync(p, { force: true });
  } catch { /* none yet */ }
}

export const PACKAGE = '@ericrius1/weft';
/** this package's own shader library (dist/plugin/vite.js → shaders/) */
export const weftShaders = resolve(dirname(fileURLToPath(import.meta.url)), '../../shaders');

/** a lib given as a package name → its shader directory */
export function shaderDir(spec: string, root: string): string {
  if (isAbsolute(spec)) return spec;
  const req = createRequire(join(root, 'package.json'));
  const pkgJson = req.resolve(`${spec}/package.json`);
  const pkg = JSON.parse(readFileSync(pkgJson, 'utf8')) as { weft?: { shaders?: string } };
  return resolve(dirname(pkgJson), pkg.weft?.shaders ?? 'shaders');
}

const SKIP = new Set(['node_modules', 'dist', '.git', '.vercel', 'public', 'shots', '.data']);
function* walk(dir: string): Generator<string> {
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name) || name.startsWith('.')) continue;
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) yield* walk(p);
    else if (name.endsWith('.wgsl')) yield p;
  }
}

export function weft(opts: WeftOptions = {}): Plugin {
  let root = process.cwd();
  let isBuild = false;
  let libs: Record<string, string> = { weft: weftShaders };
  const includers = new Map<string, Set<string>>();
  // (every shader file loaded, and its modification time then: a rebuilt package's dist — files deleted and written
  // again, or renamed into place — can drop the watcher's hold on them, so a page load checks them itself)
  const seen = new Map<string, number>();
  const mtime = (f: string) => { try { return statSync(f).mtimeMs; } catch { return -1; } };
  const typesFrom = opts.typesFrom ?? PACKAGE;
  const runtime = opts.runtime ?? `${PACKAGE}/runtime`;
  let cacheDir: string | undefined;
  const compileOpts = (): CompileOptions => ({ root, libs, lean: opts.lean, autoInstanceBias: opts.autoInstanceBias, cache: cacheDir });
  // (a build compiles each shader once: the start's pass, kept for its load. A dev server compiles again on every load,
  // as files change, from the disk cache when the source is unchanged)
  const memo = new Map<string, CompiledShader>();
  const compile = (file: string) => {
    const k = resolve(file);
    const hit = isBuild ? memo.get(k) : undefined;
    if (hit) return hit;
    const s = compileWgsl(file, compileOpts());
    if (isBuild) memo.set(k, s);
    return s;
  };
  const declare = (file: string, s: CompiledShader) => {
    if (opts.types === false || file.includes('/node_modules/') || file.includes('\\node_modules\\')) return;
    writeDeclaration(file, s, typesFrom, { file, root, sharedTypes: opts.sharedTypes });
  };
  // Production build deduplication pools: identical reflection StructLayouts and top-level WGSL declarations
  // (e.g. shared #include structs & helper functions) become shared virtual modules so Rollup emits them once.
  const sharedStructs = new Map<string, string>();
  const sharedDecls = new Map<string, string>();
  const manifestMap = new Map<string, ShaderManifestEntry>();
  let buildFailed = false;
  const hashOf = (s: string) => createHash('sha1').update(s).digest('hex').slice(0, 12);
  const STRUCT_MIN = 150;
  const DECL_MIN = 120;
  const V_STRUCT = 'virtual:weft-s/';
  const V_DECL = 'virtual:weft-d/';

  const moduleCode = (s: Omit<CompiledShader, 'includes' | 'structFiles'> & { error?: string }) => {
    if (!isBuild || s.error) {
      return `import { defineShader } from ${JSON.stringify(runtime)};\n` +
        `export default /*#__PURE__*/ defineShader(${JSON.stringify(s)});\n` +
        `if (import.meta.hot) import.meta.hot.accept();\n`;
    }
    const imports: string[] = [`import { defineShader } from ${JSON.stringify(runtime)};`];
    const seenS = new Map<string, string>();
    const seenD = new Map<string, string>();
    let si = 0, di = 0;

    // 1. Deduplicate large StructLayouts in reflect.structs
    const structEntries: string[] = [];
    for (const [name, layout] of Object.entries(s.reflect.structs)) {
      const json = JSON.stringify(layout);
      if (json.length >= STRUCT_MIN) {
        const h = hashOf(json);
        sharedStructs.set(h, json);
        let id = seenS.get(h);
        if (!id) { id = `_s${si++}`; seenS.set(h, id); imports.push(`import ${id} from ${JSON.stringify(V_STRUCT + h)};`); }
        structEntries.push(`${JSON.stringify(name)}:${id}`);
      } else {
        structEntries.push(`${JSON.stringify(name)}:${json}`);
      }
    }

    // 2. Deduplicate large top-level WGSL declarations verbatim (concatenation === s.code)
    const codeExprs: string[] = [];
    let lit = '';
    const flushLit = () => { if (lit) { codeExprs.push(JSON.stringify(lit)); lit = ''; } };
    for (const part of splitDeclarations(s.code)) {
      if (part.length >= DECL_MIN) {
        flushLit();
        const h = hashOf(part);
        sharedDecls.set(h, part);
        let id = seenD.get(h);
        if (!id) { id = `_d${di++}`; seenD.set(h, id); imports.push(`import ${id} from ${JSON.stringify(V_DECL + h)};`); }
        codeExprs.push(id);
      } else {
        lit += part;
      }
    }
    flushLit();
    const codeExpr = codeExprs.length ? codeExprs.join('+') : '""';

    const { structs: _st, ...restReflect } = s.reflect;
    const reflectExpr = `{structs:{${structEntries.join(',')}},bindings:${JSON.stringify(restReflect.bindings)},entries:${JSON.stringify(restReflect.entries)},overrides:${JSON.stringify(restReflect.overrides)}}`;
    return `${imports.join('\n')}\n` +
      `export default /*#__PURE__*/ defineShader({id:${JSON.stringify(s.id)},label:${JSON.stringify(s.label)},code:${codeExpr},files:${JSON.stringify(s.files)},runs:${JSON.stringify(s.runs)},reflect:${reflectExpr}});\n`;
  };

  return {
    name: 'weft-wgsl',
    enforce: 'pre',
    // the packages import .wgsl files, which only this plugin understands: keep them out of the dependency pre-bundle
    // (and box3d.js, whose wasm sits beside its module: `new URL('box3d.wasm', import.meta.url)`)
    config: () => ({ optimizeDeps: { exclude: [PACKAGE, '@ericrius1/loom', 'box3d.js'] } }),
    configResolved(c) {
      root = c.root;
      isBuild = c.command === 'build';
      libs = { weft: weftShaders };
      for (const [k, v] of Object.entries(opts.libs ?? {})) libs[k] = shaderDir(v, root);
      const env = process.env.WEFT_WGSL_CACHE;
      cacheDir = opts.cache === false || env === '0' ? undefined
        : env ? resolve(env) : resolve(root, typeof opts.cache === 'string' ? opts.cache : 'node_modules/.cache/weft-wgsl');
    },
    async buildStart() {
      sharedStructs.clear();
      sharedDecls.clear();
      manifestMap.clear();
      memo.clear();
      buildFailed = false;
      if (opts.types === false) return;
      if (cacheDir) pruneCache(cacheDir);
      const files = [...walk(root)];
      const done = await compileAll(files, compileOpts());
      for (const f of files) {
        const s = done.get(f);
        if (!s) continue;
        if (isBuild) memo.set(resolve(f), s);
        try { declare(f, s); } catch { /* reported when imported */ }
      }
    },
    resolveId(id) {
      if (id.startsWith(V_STRUCT) || id.startsWith(V_DECL)) return `\0${id}`;
      return null;
    },
    load(id) {
      if (id.startsWith(`\0${V_STRUCT}`)) {
        const json = sharedStructs.get(id.slice(V_STRUCT.length + 1));
        return json !== undefined ? `export default ${json};\n` : null;
      }
      if (id.startsWith(`\0${V_DECL}`)) {
        const text = sharedDecls.get(id.slice(V_DECL.length + 1));
        return text !== undefined ? `export default ${JSON.stringify(text)};\n` : null;
      }
      const [file, query] = id.split('?');
      if (!file.endsWith('.wgsl') || (query && /raw|url/.test(query))) return null;
      try {
        const s = compile(file);
        seen.set(file, mtime(file));
        for (const inc of s.includes) {
          seen.set(inc, mtime(inc));
          this.addWatchFile(inc);
          let set = includers.get(inc);
          if (!set) includers.set(inc, (set = new Set()));
          set.add(file);
        }
        declare(file, s);
        if (isBuild && opts.manifest) manifestMap.set(s.id, manifestEntry(s));
        const { includes: _i, structFiles: _sf, ...rest } = s;
        return moduleCode(rest);
      } catch (e) {
        const msg = (e as Error).message;
        if (isBuild) this.error(msg);
        this.warn(msg);
        const id0 = file.startsWith(root) ? file.slice(root.length + 1) : file;
        return moduleCode({ id: id0, label: id0.split('/').pop()!, code: '', files: [id0], runs: [], error: msg,
          reflect: { structs: {}, bindings: {}, entries: [], overrides: {} } });
      }
    },
    buildEnd(err) {
      if (err) buildFailed = true;
    },
    closeBundle(err) {
      if (err || buildFailed || !isBuild || !opts.manifest) return;
      const outPath = resolve(root, opts.manifest);
      const shaders: Record<string, ShaderManifestEntry> = {};
      for (const id of [...manifestMap.keys()].sort()) shaders[id] = manifestMap.get(id)!;
      mkdirSync(dirname(outPath), { recursive: true });
      writeFileSync(outPath, JSON.stringify({ version: 1, shaders } satisfies ShaderManifest, null, 2) + '\n');
    },
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        // (a page load: any shader changed on disk since it was loaded is loaded again, it and what includes it)
        if (req.headers.accept?.includes('text/html')) {
          for (const [f, t] of seen) {
            const now = mtime(f);
            if (now === t) continue;
            seen.set(f, now);
            for (const file of [f, ...(includers.get(f) ?? [])]) {
              for (const m of server.moduleGraph.getModulesByFile(file) ?? []) server.moduleGraph.invalidateModule(m);
            }
          }
        }
        next();
      });
    },
    handleHotUpdate(ctx) {
      if (!ctx.file.endsWith('.wgsl')) return;
      const mods = new Set<ModuleNode>(ctx.modules);
      for (const entry of includers.get(ctx.file) ?? []) {
        for (const m of ctx.server.moduleGraph.getModulesByFile(entry) ?? []) mods.add(m);
      }
      return [...mods];
    },
  };
}

/** Where a page's film frames land: the dev (and preview) server takes POSTs from a page rendering a film frame by
 *  frame (see Capture) and writes them under `dir`/<name>/ — `/__film/frame?name=&i=` a JPEG as frames/f00012.jpg,
 *  `/__film/audio?name=` a WAV as audio.wav, `/__film/meta?name=` JSON as meta.json. Use a preview server for long
 *  films: a dev server reloads the page when a source file is saved.
 *
 *    plugins: [weft(), filmSink({ dir: resolve(__dirname, '../film') })]
 */
export function filmSink(opts: { dir: string; route?: string }): Plugin {
  const route = opts.route ?? '/__film';
  type Use = (path: string, fn: (req: IncomingMessage, res: ServerResponse) => void) => void;
  const mount = (use: Use) => use(route, (req, res) => {
    const url = new URL(req.url ?? '/', 'http://x');
    const name = (url.searchParams.get('name') ?? 'film').replace(/[^\w.-]/g, '');
    const dir = resolve(opts.dir, name);
    if (req.method !== 'POST') { res.statusCode = 405; res.end(); return; }
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      const body = Buffer.concat(chunks);
      const i = Number(url.searchParams.get('i') ?? 0);
      if (url.pathname === '/frame') { mkdirSync(join(dir, 'frames'), { recursive: true }); writeFileSync(join(dir, 'frames', `f${String(i).padStart(5, '0')}.jpg`), body); }
      else if (url.pathname === '/audio') { mkdirSync(dir, { recursive: true }); writeFileSync(join(dir, 'audio.wav'), body); }
      else if (url.pathname === '/meta') { mkdirSync(dir, { recursive: true }); writeFileSync(join(dir, 'meta.json'), body); }
      else { res.statusCode = 404; res.end(); return; }
      res.end('ok');
    });
  });
  return {
    name: 'weft-film-sink',
    configureServer(server) { mount((p, fn) => server.middlewares.use(p, fn)); },
    configurePreviewServer(server) { mount((p, fn) => server.middlewares.use(p, fn)); },
  };
}

type Middleware = (req: IncomingMessage, res: ServerResponse, next: () => void) => void;
const both = (name: string, use: Middleware, apply?: 'serve'): Plugin => ({
  name, ...(apply ? { apply } : {}),
  configureServer(server) { server.middlewares.use(use); },
  configurePreviewServer(server) { server.middlewares.use(use); },
});

const resolveRemoteUrl = (entry: string, origin?: string) =>
  origin && !/^https?:\/\//i.test(entry) ? `${origin.replace(/\/+$/, '')}/${entry.replace(/^\/+/, '')}` : entry;

/** The big assets on R2 (San Francisco's and Boulder's): an app's /assets beside it in development, its big files
 *  content-addressed on R2 once published (tools/publish-assets.mjs) and listed in a map, path under /assets → URL or
 *  origin-relative object key (`objects/<sha256>/<name>`).
 *  - dev and preview: an asset that isn't on this disk is redirected to its R2 copy, so a worktree or a fresh clone works
 *    without every file (one that is here is always served from here: edit away). The map is re-read when it changes.
 *  - a build: the map shipped as dist/assets/remote.json (Assets.init reads it), and the files that live only on R2
 *    (`omit`) left out of dist.
 *
 *    plugins: [weft(), remoteAssets({ origin: 'https://assets.example.com', omit: /^tiles\/.*\.pack$/ })]
 */
export function remoteAssets(opts: {
  /** the assets folder (default public/assets, under the Vite root) */
  assets?: string;
  /** the map (default remote-assets.json beside the Vite config's root) */
  map?: string;
  /** base origin used to resolve relative entries in the map (e.g. `objects/<sha256>/<name>`); absolute URLs stay as-is */
  origin?: string;
  /** the URL prefix the assets are served under (default '/assets/'; anywhere in the path: a page under a base) */
  prefix?: string;
  /** what a build leaves out of dist (paths under assets): R2 serves it */
  omit?: RegExp | ((rel: string) => boolean);
  /** the shipped map's name under dist/<assets> (default remote.json; null: not shipped) */
  ship?: string | null;
} = {}): Plugin {
  let root = process.cwd(), outDir = 'dist';
  const prefix = opts.prefix ?? '/assets/';
  const origin = opts.origin?.replace(/\/+$/, '') || undefined;
  const assetsDir = () => resolve(root, opts.assets ?? 'public/assets');
  const mapPath = () => resolve(root, opts.map ?? 'remote-assets.json');
  let map: Record<string, string> = {}, at = -1;
  const lookup = (rel: string) => {
    try { const t = statSync(mapPath()).mtimeMs; if (t !== at) { map = JSON.parse(readFileSync(mapPath(), 'utf8')); at = t; } } catch { return undefined; }
    const v = map[rel];
    return v ? resolveRemoteUrl(v, origin) : undefined;
  };
  const use: Middleware = (req, res, next) => {
    const path = (req.url ?? '').split('?')[0];
    const i = path.indexOf(prefix);
    if (i < 0) return next();
    let rel: string;
    try { rel = decodeURIComponent(path.slice(i + prefix.length)); } catch { return next(); }
    if (!rel || rel.includes('..') || existsSync(resolve(assetsDir(), rel))) return next();
    const url = lookup(rel);
    if (!url) return next();
    res.statusCode = 302;
    res.setHeader('location', url);
    res.setHeader('cache-control', 'no-store');
    res.end();
  };
  const omitted = (rel: string) => (opts.omit instanceof RegExp ? opts.omit.test(rel) : opts.omit ? opts.omit(rel) : false);
  return {
    name: 'weft-remote-assets',
    configResolved(c) { root = c.root; outDir = resolve(c.root, c.build.outDir); },
    configureServer(server) { server.middlewares.use(use); },
    configurePreviewServer(server) { server.middlewares.use(use); },
    closeBundle() {
      if (!existsSync(outDir)) return;
      const dist = resolve(outDir, (opts.assets ?? 'public/assets').replace(/^public\/?/, '') || '.');
      const ship = opts.ship === undefined ? 'remote.json' : opts.ship;
      if (ship) {
        mkdirSync(dist, { recursive: true });
        if (!existsSync(mapPath())) writeFileSync(join(dist, ship), '{}');
        else if (!origin) writeFileSync(join(dist, ship), readFileSync(mapPath(), 'utf8'));
        else {
          const raw = JSON.parse(readFileSync(mapPath(), 'utf8')) as Record<string, string>;
          const resolved = Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, resolveRemoteUrl(v, origin)]));
          writeFileSync(join(dist, ship), JSON.stringify(resolved, null, 1) + '\n');
        }
      }
      if (!opts.omit || !existsSync(dist)) return;
      const drop = (dir: string) => {
        for (const name of readdirSync(dir)) {
          const p = join(dir, name);
          if (statSync(p).isDirectory()) drop(p);
          else if (omitted(relative(dist, p).split(sep).join('/'))) rmSync(p);
        }
      };
      drop(dist);
    },
  };
}

/** Where shot() posts its pictures (dev and preview): `/__shot?name=` a JPEG (or PNG, WebP: by its type) written to
 *  `dir`/<name>.jpg.
 *
 *    plugins: [weft(), shotSink({ dir: resolve(__dirname, '../shots') })]
 */
export function shotSink(opts: { dir: string; route?: string }): Plugin {
  const route = opts.route ?? '/__shot';
  return both('weft-shot-sink', (req, res, next) => {
    const url = new URL(req.url ?? '/', 'http://x');
    if (url.pathname !== route) return next();
    if (req.method !== 'POST') { res.statusCode = 405; res.end(); return; }
    const name = (url.searchParams.get('name') ?? 'shot').replace(/[^\w.-]/g, '') || 'shot';
    const type = String(req.headers['content-type'] ?? '');
    const ext = /png/.test(type) ? 'png' : /webp/.test(type) ? 'webp' : 'jpg';
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      mkdirSync(opts.dir, { recursive: true });
      writeFileSync(join(opts.dir, `${name}.${ext}`), Buffer.concat(chunks));
      res.end('ok');
    });
  });
}

/** Where perfBeacon() reports land on a dev or preview server (Boulder's): `/__beacon` JSON, each a line of
 *  `dir`/beacon.jsonl with the time, the user agent and the build (git describe). A report past 1 MB isn't kept.
 *
 *    plugins: [weft(), beaconSink({ dir: resolve(__dirname, '../shots/perf') })]
 */
export function beaconSink(opts: { dir: string; route?: string; file?: string }): Plugin {
  const route = opts.route ?? '/__beacon';
  let build: string | undefined;
  const describe = () => { try { return execSync('git describe --always --dirty', { cwd: opts.dir, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch { return ''; } };
  return both('weft-beacon-sink', (req, res, next) => {
    if ((req.url ?? '').split('?')[0] !== route) return next();
    if (req.method !== 'POST') { res.statusCode = 405; res.end(); return; }
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (c: Buffer) => { size += c.length; if (size <= 1 << 20) chunks.push(c); });
    req.on('end', () => {
      if (size > 1 << 20) { res.statusCode = 413; res.end(); return; }
      mkdirSync(opts.dir, { recursive: true });
      const text = Buffer.concat(chunks).toString('utf8');
      let body: unknown;
      try { body = JSON.parse(text); } catch { body = text.slice(0, 4000); }
      build ??= describe();
      appendFileSync(join(opts.dir, opts.file ?? 'beacon.jsonl'), JSON.stringify({ at: new Date().toISOString(), build, ua: req.headers['user-agent'], body }) + '\n');
      res.end('ok');
    });
  });
}

/** A build's early start (Boulder's idea, San Francisco's plugin): index.html itself asks for the files the first view
 *  needs — the R2 map, packs' indexes, the small binaries — before the bundle's even fetched, each kept as its fetch's
 *  promise in window[`global`] (Assets' `early` takes each once), and connects at once to the hosts the R2 map points at
 *  (preconnect), for the first tiles. Dev servers are left alone.
 *
 *    plugins: [weft(), earlyFetch({ files: (has) => ['remote.json', ...has('tiles', /\.json$/), 'trees.bin'] })]
 */
export function earlyFetch(opts: {
  /** the files under assets to fetch early: a list, or a function given `has(dir, re)` (the files in a folder under
   *  assets matching re, as paths) that returns one. remote.json is always asked for fresh (no-cache) */
  files: string[] | ((has: (dir: string, re?: RegExp) => string[]) => string[]);
  /** the assets folder (default public/assets) and the URL path they're served at, relative to the page (default
   *  'assets/') */
  assets?: string;
  prefix?: string;
  /** the R2 map whose hosts are preconnected to (default remote-assets.json; null: none) */
  map?: string | null;
  /** base origin used to resolve relative entries in the map when computing preconnect hosts */
  origin?: string;
  /** the global the fetches are kept in (default '__early') */
  global?: string;
}): Plugin {
  let build = false, root = process.cwd();
  const origin = opts.origin?.replace(/\/+$/, '') || undefined;
  return {
    name: 'weft-early-fetch',
    configResolved(c) { build = c.command === 'build'; root = c.root; },
    transformIndexHtml(html) {
      if (!build) return html;
      const assets = resolve(root, opts.assets ?? 'public/assets');
      const has = (dir: string, re?: RegExp) => {
        const d = resolve(assets, dir);
        return existsSync(d) ? readdirSync(d).filter((f) => !re || re.test(f)).map((f) => `${dir}/${f}`) : [];
      };
      const listed = typeof opts.files === 'function' ? opts.files(has) : opts.files;
      const files = listed.filter((f) => f === 'remote.json' || existsSync(resolve(assets, f)));
      let hosts: string[] = [];
      const map = opts.map === undefined ? 'remote-assets.json' : opts.map;
      if (map) {
        try { hosts = [...new Set(Object.values(JSON.parse(readFileSync(resolve(root, map), 'utf8')) as Record<string, string>).map((u) => new URL(resolveRemoteUrl(u, origin)).origin))]; } catch { /* none */ }
      }
      const g = JSON.stringify(opts.global ?? '__early'), pre = JSON.stringify(opts.prefix ?? 'assets/');
      const code = `(function(){var e=window[${g}]={},f=${JSON.stringify(files)};for(var i=0;i<f.length;i++){e[f[i]]=fetch(${pre}+f[i],f[i]==='remote.json'?{cache:'no-cache'}:{}).catch(function(){return null;});}})();`;
      const tags = [...hosts.map((h) => `<link rel="preconnect" href="${h}" crossorigin />`), `<script>${code}</script>`].join('\n  ');
      return /<meta charset[^>]*>/i.test(html) ? html.replace(/(<meta charset[^>]*>)/i, `$1\n  ${tags}`) : html.replace(/<head>/i, `<head>\n  ${tags}`);
    },
  };
}
