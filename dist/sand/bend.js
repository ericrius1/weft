/**
 * Sand that's been shaped (loom/sand): a heightfield added to a host's ground, 25 cm a cell, kept on the CPU in 8 m
 * tiles where anything's been shaped (so walking, collisions and the picture all read the same numbers); a host copies
 * the tiles it changed (`ver`, `texels`) into a GPU window round the eye for its ground's shader to add.
 *
 *   import { BendField } from '@ericrius1/loom/sand/bend';
 *   const bend = new BendField((x, z) => myGround(x, z));
 *   bend.pillar(x, z, 1, groundY, 5);  each frame: const slid = bend.step(dt, blow, windDir);
 *   walking: myGround(x, z) + bend.heightAt(x, z)
 *
 * Each cell holds the height added (or dug, negative) over the dune, and how packed it is (0 loose .. 1 bent hard).
 * Bent sand is packed: it stands nearly vertical. Packing wears off over a couple of minutes (faster the harder the
 * sand is blowing), and as it goes the steepest step the sand holds falls toward the angle of repose (31°), so a
 * pillar's edges crumble first, then it slumps into a cone. Loose sand on a slope steeper than it holds slides down to
 * its neighbour; none is made or lost (raising a pillar draws its sand from a moat round it, a crater heaps its sand on
 * its rim). A strong wind also carries loose bent sand downwind, so a slumped form grows a tail.
 *
 * What slid each step (its mass and where) is the avalanche a host can hear the dunes sing with (audio/aeolian).
 */
import { REPOSE_DEG } from './dunes.js';
export const CELL = 0.25;
export const TILE = 32;
export const TILE_M = CELL * TILE;
const TILE_CELLS = TILE * TILE;
/** the base dune's heights are cached at this many points across a tile (bilinear between) */
const BASE_N = 17;
/** the most tiles kept: the oldest flat ones go first */
const MAX_TILES = 900;
const TAN_LOOSE = Math.tan((REPOSE_DEG * Math.PI) / 180);
const TAN_PACKED = Math.tan((87 * Math.PI) / 180);
/** packing's life with no wind (s) */
const PACK_LIFE = 150;
const key = (tx, tz) => (tx + 32768) * 65536 + (tz + 32768);
/** the steepest rise sand of packing p holds between neighbouring cells (m) */
export const holdStep = (p) => (TAN_LOOSE + (TAN_PACKED - TAN_LOOSE) * p * p * p) * CELL;
export class BendField {
    ground;
    tiles = new Map();
    clock = 0;
    /** `ground`: the host's own ground under the shaped sand (its height, m) */
    constructor(ground) {
        this.ground = ground;
    }
    get size() { return this.tiles.size; }
    tile(tx, tz, make = false) {
        const k = key(tx, tz);
        let t = this.tiles.get(k) ?? null;
        if (!t && make) {
            const base = new Float32Array(BASE_N * BASE_N);
            const step = TILE_M / (BASE_N - 1);
            for (let j = 0; j < BASE_N; j++)
                for (let i = 0; i < BASE_N; i++)
                    base[j * BASE_N + i] = this.ground(tx * TILE_M + i * step, tz * TILE_M + j * step);
            t = { tx, tz, h: new Float32Array(TILE_CELLS), p: new Float32Array(TILE_CELLS), base, ver: 1, awake: 0, touched: this.clock };
            this.tiles.set(k, t);
            if (this.tiles.size > MAX_TILES)
                this.evict();
        }
        return t;
    }
    /** the base dune under cell (lx, lz) of a tile (its centre) */
    baseAt(t, lx, lz) {
        const s = (BASE_N - 1) / TILE;
        const fx = (lx + 0.5) * s, fz = (lz + 0.5) * s;
        const i = Math.min(BASE_N - 2, Math.floor(fx)), j = Math.min(BASE_N - 2, Math.floor(fz));
        const ax = fx - i, az = fz - j;
        const b = t.base;
        const r0 = b[j * BASE_N + i] * (1 - ax) + b[j * BASE_N + i + 1] * ax;
        const r1 = b[(j + 1) * BASE_N + i] * (1 - ax) + b[(j + 1) * BASE_N + i + 1] * ax;
        return r0 * (1 - az) + r1 * az;
    }
    evict() {
        const flat = [...this.tiles.values()].filter((t) => t.awake <= 0 && t.h.every((v) => Math.abs(v) < 1e-3)).sort((a, b) => a.touched - b.touched);
        for (const t of flat.slice(0, Math.max(1, this.tiles.size - MAX_TILES + 32)))
            this.tiles.delete(key(t.tx, t.tz));
        if (this.tiles.size > MAX_TILES) {
            // (still too many: the least recently touched go, bent or not)
            const old = [...this.tiles.values()].sort((a, b) => a.touched - b.touched);
            for (const t of old.slice(0, this.tiles.size - MAX_TILES))
                this.tiles.delete(key(t.tx, t.tz));
        }
    }
    /** a cell's (tile, index) by its global cell coordinates */
    cell(cx, cz, make) {
        const tx = Math.floor(cx / TILE), tz = Math.floor(cz / TILE);
        const t = this.tile(tx, tz, make);
        if (!t)
            return null;
        return [t, (cz - tz * TILE) * TILE + (cx - tx * TILE)];
    }
    /** the added height (m) and packing at a cell's centre */
    cellValue(cx, cz) {
        const c = this.cell(cx, cz, false);
        return c ? [c[0].h[c[1]], c[0].p[c[1]]] : [0, 0];
    }
    /** the added height at (x, z), bilinear over the cells' centres (as common.wgsl bendAt) */
    heightAt(x, z) {
        if (!this.tiles.size)
            return 0;
        const qx = x / CELL - 0.5, qz = z / CELL - 0.5;
        const ix = Math.floor(qx), iz = Math.floor(qz);
        const fx = qx - ix, fz = qz - iz;
        const a = this.cellValue(ix, iz)[0], b = this.cellValue(ix + 1, iz)[0];
        const c = this.cellValue(ix, iz + 1)[0], d = this.cellValue(ix + 1, iz + 1)[0];
        return (a * (1 - fx) + b * fx) * (1 - fz) + (c * (1 - fx) + d * fx) * fz;
    }
    /** the total sand the players have moved about (m³): conserved by everything but the brushes' own sources */
    volume() {
        let v = 0;
        for (const t of this.tiles.values())
            for (let i = 0; i < TILE_CELLS; i++)
                v += t.h[i];
        return v * CELL * CELL;
    }
    touch(t) {
        t.ver++;
        t.awake = 4;
        t.touched = this.clock;
    }
    /**
     * Every cell within `r` of (x, z) visited: `f(dist, h, p, cx, cz)` returns its new [h, p] or null to leave it.
     * Returns the change in volume (m³).
     */
    brush(x, z, r, f) {
        const c0x = Math.floor((x - r) / CELL), c1x = Math.floor((x + r) / CELL);
        const c0z = Math.floor((z - r) / CELL), c1z = Math.floor((z + r) / CELL);
        let dv = 0;
        for (let cz = c0z; cz <= c1z; cz++) {
            for (let cx = c0x; cx <= c1x; cx++) {
                const px = (cx + 0.5) * CELL, pz = (cz + 0.5) * CELL;
                const d = Math.hypot(px - x, pz - z);
                if (d > r)
                    continue;
                const c = this.cell(cx, cz, true);
                const [t, i] = c;
                const out = f(d, t.h[i], t.p[i], cx, cz);
                if (!out)
                    continue;
                dv += (out[0] - t.h[i]) * CELL * CELL;
                t.h[i] = out[0];
                t.p[i] = Math.min(1, Math.max(0, out[1]));
                this.touch(t);
            }
        }
        return dv;
    }
    /** every cell within `r` of the segment a → b visited: `f(dist, along 0..1, h, p, cx, cz)` as brush's */
    capsule(ax, az, bx, bz, r, f) {
        const c0x = Math.floor((Math.min(ax, bx) - r) / CELL), c1x = Math.floor((Math.max(ax, bx) + r) / CELL);
        const c0z = Math.floor((Math.min(az, bz) - r) / CELL), c1z = Math.floor((Math.max(az, bz) + r) / CELL);
        const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
        let dv = 0;
        for (let cz = c0z; cz <= c1z; cz++) {
            for (let cx = c0x; cx <= c1x; cx++) {
                const px = (cx + 0.5) * CELL - ax, pz = (cz + 0.5) * CELL - az;
                const s = l2 > 1e-9 ? Math.min(1, Math.max(0, (px * dx + pz * dz) / l2)) : 0;
                const d = Math.hypot(px - dx * s, pz - dz * s);
                if (d > r)
                    continue;
                const [t, i] = this.cell(cx, cz, true);
                const out = f(d, s, t.h[i], t.p[i], cx, cz);
                if (!out)
                    continue;
                dv += (out[0] - t.h[i]) * CELL * CELL;
                t.h[i] = out[0];
                t.p[i] = Math.min(1, Math.max(0, out[1]));
                this.touch(t);
            }
        }
        return dv;
    }
    /** take volume `v` (m³) evenly from the ring between r0 and r1 round (x, z) (a negative v heaps it there) */
    drawFrom(x, z, r0, r1, v) {
        if (Math.abs(v) < 1e-9)
            return;
        const area = Math.PI * (r1 * r1 - r0 * r0);
        const dh = v / area;
        this.brush(x, z, r1, (d, h, p) => {
            if (d < r0)
                return null;
            // (a soft-edged ring: deepest in its middle)
            const w = Math.sin(((d - r0) / (r1 - r0)) * Math.PI) * 1.57;
            return [h - dh * w, v > 0 ? p * 0.5 : 0];
        });
    }
    /** the ground's total height (dune + bent) at a cell */
    total(t, i) { return this.baseAt(t, i % TILE, Math.floor(i / TILE)) + t.h[i]; }
    /**
     * A pillar: the sand in a disc of radius `r` round (x, z) raised to `top` metres over `ground` (the surface where it
     * was begun), flat-topped with sheer sides, packed hard; its sand drawn from a moat round it.
     */
    pillar(x, z, r, ground, top) {
        const dv = this.brush(x, z, r, (d, h, _p, cx, cz) => {
            const edge = 1 - smooth01((d - (r - 0.3)) / 0.3);
            const want = ground + top * edge * (1 - 0.04 * (d / r) * (d / r)) - this.baseOfCell(cx, cz);
            if (want <= h + 1e-4)
                return null;
            return [want, 1];
        });
        this.drawFrom(x, z, r + 0.25, r * 2.4 + 1.2, dv);
    }
    /** a wall: the sand along a → b, `w` thick, raised to `top` over `ground`, packed; drawn from both sides */
    wall(ax, az, bx, bz, w, ground, top) {
        const len = Math.hypot(bx - ax, bz - az);
        const half = w / 2;
        // (its crest rounded, its faces battered a little: packed sand, not masonry)
        const dv = this.capsule(ax, az, bx, bz, half, (d, _s, h, _p, cx, cz) => {
            const x = d / half;
            const want = ground + top * (1 - x * x * x * x) - this.baseOfCell(cx, cz);
            if (want <= h + 1e-4)
                return null;
            return [want, 1];
        });
        // (drawn from a trench either side)
        const mx = (ax + bx) / 2, mz = (az + bz) / 2;
        this.drawFrom(mx, mz, Math.max(half + 0.3, len / 2 + half), len / 2 + half + 2.5, dv);
    }
    /** stairs from (ax, az) to (bx, bz), `w` wide, rising from `ground` to `rise` metres over their run in 30 cm steps */
    stairs(ax, az, bx, bz, w, ground, rise) {
        const len = Math.hypot(bx - ax, bz - az);
        if (len < 0.5)
            return;
        const dv = this.capsule(ax, az, bx, bz, w / 2, (d, s, h, _p, cx, cz) => {
            // (treads square to the run: each 30 cm higher than the last)
            const step = Math.floor((s * rise) / 0.3 + 1e-4) * 0.3;
            const want = ground + Math.min(rise, step + 0.3) - this.baseOfCell(cx, cz);
            const edge = 1 - smooth01((d - (w / 2 - 0.15)) / 0.15);
            const target = h + (want - h) * edge;
            if (target <= h + 1e-4)
                return null;
            return [target, 1];
        });
        this.drawFrom((ax + bx) / 2, (az + bz) / 2, len / 2 + w / 2, len / 2 + w / 2 + 3, dv);
    }
    /** a dune: loose sand heaped round (x, z) at `rate` m/s for dt (it slumps into a cone at the angle of repose) */
    mound(x, z, r, rate, dt) {
        const dv = this.brush(x, z, r, (d, h, p) => [h + rate * dt * Math.exp(-(d * d) / (r * r * 0.25)), p * 0.2]);
        this.drawFrom(x, z, r * 2, r * 4 + 4, dv);
    }
    /** a crater: the sand dug out of a bowl round (x, z) at `rate` m/s, heaped on its rim, loose */
    dig(x, z, r, rate, dt) {
        const dv = this.brush(x, z, r, (d, h) => [h - rate * dt * (1 - (d / r) * (d / r)), 0]);
        this.drawFrom(x, z, r, r * 1.7, dv);
    }
    /** the sand round (x, z) smoothed back toward the dune it was, and loosened */
    smooth(x, z, r, k) {
        this.brush(x, z, r, (d, h, p) => [h * (1 - k * (1 - d / r)), p * (1 - k)]);
    }
    /** every packed form within r of (x, z) let go: the sand loosens and slumps */
    release(x, z, r) {
        const tx0 = Math.floor((x - r) / TILE_M), tx1 = Math.floor((x + r) / TILE_M);
        const tz0 = Math.floor((z - r) / TILE_M), tz1 = Math.floor((z + r) / TILE_M);
        for (let tz = tz0; tz <= tz1; tz++)
            for (let tx = tx0; tx <= tx1; tx++) {
                const t = this.tile(tx, tz);
                if (!t)
                    continue;
                for (let i = 0; i < TILE_CELLS; i++)
                    t.p[i] = Math.min(t.p[i], 0.25);
                this.touch(t);
            }
    }
    baseOfCell(cx, cz) {
        const c = this.cell(cx, cz, true);
        return this.baseAt(c[0], c[1] % TILE, Math.floor(c[1] / TILE));
    }
    /**
     * The sand settles for dt seconds: packing wears off (faster with `blow`, the sand blowing 0..1.5 here), loose
     * sand steeper than it holds slides, and with a wind (`wind` its way, toward) loose bent sand creeps downwind.
     * Works only on the tiles still settling, within `budgetMs`. Returns what slid.
     */
    step(dt, blow = 0, wind = [0, 1], budgetMs = 2.5) {
        this.clock += dt;
        const t0 = performance.now();
        let mass = 0, mx = 0, mz = 0;
        const decay = Math.exp(-(dt / PACK_LIFE) * (1 + 4 * blow));
        const awake = [...this.tiles.values()].filter((t) => t.awake > 0);
        for (const t of awake) {
            t.awake -= dt;
            let packed = false;
            for (let i = 0; i < TILE_CELLS; i++) {
                if (t.p[i] > 0) {
                    t.p[i] *= decay;
                    if (t.p[i] < 0.01)
                        t.p[i] = 0;
                    else
                        packed = true;
                }
            }
            // (packed sand left anywhere: keep it ticking, it'll crumble)
            if (packed)
                t.awake = Math.max(t.awake, 1);
        }
        const iters = 3;
        for (let it = 0; it < iters; it++) {
            for (const t of awake) {
                if (performance.now() - t0 > budgetMs)
                    break;
                const moved = this.settleTile(t, blow, wind, dt / iters);
                if (moved.mass > 1e-6) {
                    mass += moved.mass;
                    mx += moved.x * moved.mass;
                    mz += moved.z * moved.mass;
                    this.touch(t);
                }
            }
        }
        return { mass, x: mass > 0 ? mx / mass : 0, z: mass > 0 ? mz / mass : 0 };
    }
    /** one settling sweep over a tile and its seams with the +x and +z neighbours */
    settleTile(t, blow, wind, dt) {
        let mass = 0, mx = 0, mz = 0;
        const ox = t.tx * TILE, oz = t.tz * TILE;
        // (the wind's creep: the downwind neighbour on the stronger axis)
        const creep = blow > 0.05 ? Math.min(0.3, blow * 0.6 * dt) : 0;
        const wx = Math.abs(wind[0]) > Math.abs(wind[1]) ? Math.sign(wind[0]) : 0;
        const wz = wx === 0 ? Math.sign(wind[1]) : 0;
        for (let lz = 0; lz < TILE; lz++) {
            for (let lx = 0; lx < TILE; lx++) {
                const i = lz * TILE + lx;
                const hi = this.total(t, i);
                for (let k = 0; k < 2; k++) {
                    const nx = lx + (k === 0 ? 1 : 0), nz = lz + (k === 1 ? 1 : 0);
                    let nt = t, ni = 0;
                    if (nx < TILE && nz < TILE)
                        ni = nz * TILE + nx;
                    else {
                        const c = this.cell(ox + nx, oz + nz, false);
                        if (!c) {
                            // (a missing neighbour is the plain dune: only make it if sand's going to spill into it)
                            if (Math.abs(t.h[i]) < 1e-4)
                                continue;
                            const made = this.cell(ox + nx, oz + nz, true);
                            nt = made[0];
                            ni = made[1];
                        }
                        else {
                            nt = c[0];
                            ni = c[1];
                        }
                    }
                    const hj = this.total(nt, ni);
                    const d = hi - hj;
                    const hold = holdStep(Math.min(t.p[i], nt.p[ni]));
                    if (Math.abs(d) <= hold)
                        continue;
                    const m = (Math.abs(d) - hold) * 0.22;
                    if (d > 0) {
                        t.h[i] -= m;
                        nt.h[ni] += m;
                        nt.p[ni] = Math.min(nt.p[ni], t.p[i] * 0.3);
                    }
                    else {
                        t.h[i] += m;
                        nt.h[ni] -= m;
                        t.p[i] = Math.min(t.p[i], nt.p[ni] * 0.3);
                    }
                    if (nt !== t)
                        this.touch(nt);
                    mass += m;
                    mx += (ox + lx) * CELL * m;
                    mz += (oz + lz) * CELL * m;
                }
            }
        }
        // the wind's creep: loose sand the players moved, carried a little downwind (from a snapshot of the tile, so it
        // moves one cell a step, not along the whole sweep)
        if (creep > 0) {
            const snap = t.h.slice();
            let moved = false;
            for (let lz = 0; lz < TILE; lz++)
                for (let lx = 0; lx < TILE; lx++) {
                    const i = lz * TILE + lx;
                    if (snap[i] <= 0.002 || t.p[i] >= 0.3)
                        continue;
                    const nx = lx + wx, nz = lz + wz;
                    const inside = nx >= 0 && nx < TILE && nz >= 0 && nz < TILE;
                    // (a trace isn't worth a new tile downwind)
                    const c = this.cell(ox + nx, oz + nz, !inside && snap[i] > 0.01);
                    if (!c)
                        continue;
                    const m = snap[i] * creep * (1 - t.p[i] / 0.3);
                    t.h[i] -= m;
                    c[0].h[c[1]] += m;
                    moved = true;
                    if (c[0] !== t)
                        this.touch(c[0]);
                }
            if (moved)
                this.touch(t);
        }
        return { mass: mass * CELL * CELL, x: mass > 0 ? mx / mass : 0, z: mass > 0 ? mz / mass : 0 };
    }
    /** a tile's texels for the GPU (rg32float: height, packing) */
    texels(t) {
        const out = (t.gpu ??= new Float32Array(TILE_CELLS * 2));
        for (let i = 0; i < TILE_CELLS; i++) {
            out[i * 2] = t.h[i];
            out[i * 2 + 1] = t.p[i];
        }
        return out;
    }
}
function smooth01(x) {
    const t = Math.min(1, Math.max(0, x));
    return t * t * (3 - 2 * t);
}
//# sourceMappingURL=bend.js.map