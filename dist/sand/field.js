/**
 * The sand's two windows round the player (loom/sand: shaders/sand_field.wgsl; after Earth's web/src/sand/field.ts): square
 * textures that wrap round as they move, each snapped to its own texels so nothing swims, a picture of the store's
 * marks (store.ts) round them —
 *   0  2 cm a texel (a phone's 3), 2048 across (41 m; a phone's 1024, 31 m): footprints, grooves, the sand settling
 *      and the wind softening it (simulated: field.wgsl sim)
 *   1  8 cm (a phone's 10), the same count across (164 m / 102 m): the trails and the drawings from further off
 * When a window moves, the strip it uncovers is cleared and the store's marks that touch it are pressed in again (as
 * worn as the wind has left them); a new mark goes into every window it shows in. The near window steps while
 * anything's settling or the wind is softening it, and twice a second otherwise; the coarse one when it has
 * something new.
 */
import { Ref } from '@ericrius1/weft';
import fieldShader from '../shaders/sand_field.wgsl';
import { MARK_FLOATS, WEAR, packMark } from './store.js';
export const DESKTOP = [
    { n: 2048, texel: 0.02, sim: true, minW: 0 },
    { n: 2048, texel: 0.08, sim: false, minW: 0 },
];
export const PHONE = [
    { n: 1024, texel: 0.03, sim: true, minW: 0 },
    { n: 1024, texel: 0.1, sim: false, minW: 0 },
];
/** marks a step takes (the rest wait for the next: pressing one twice changes nothing) */
const MAX_MARKS = 4096;
/** a window moves this many texels at a time */
const SNAP = 16;
export class Field {
    kit;
    store;
    levels;
    redrawT = 0;
    buf = new Float32Array(MAX_MARKS * MARK_FLOATS);
    list = [];
    settle = 0;
    /** what the ground reads: each window's published texture (the near one's ping-pong follows its steps) */
    out;
    /** its computes (to wait on their pipelines) */
    computes = [];
    constructor(kit, specs, store) {
        this.kit = kit;
        this.store = store;
        this.levels = specs.map((spec, i) => {
            const L = `sand${i}`;
            const make = (j) => kit.texture({ label: `${L}.${j}`, format: 'r32uint', size: [spec.n, spec.n], usage: ['storage', 'sample'] });
            const tex = spec.sim ? kit.pingpong((j) => make(j), `${L}.tex`) : make('tex');
            const u = kit.uniforms(fieldShader.structs.SandU, `${L}.u`);
            const marks = kit.storage({ label: `${L}.marks`, count: MAX_MARKS, stride: MARK_FLOATS * 4 });
            const wg = [spec.n / 16, spec.n / 16];
            const run = [];
            if (spec.sim) {
                const pp = tex;
                const c = kit.compute(fieldShader, { label: `${L}.sim`, entry: 'sim', workgroups: wg, bind: { S: u, marks, sandIn: pp.read, sandOut: pp.write } });
                this.computes.push(c);
                run.push(c, pp.swap);
            }
            else {
                const c = kit.compute(fieldShader, { label: `${L}.stamp`, entry: 'stamp', workgroups: wg, bind: { S: u, marks, sandRw: tex } });
                this.computes.push(c);
                run.push(c);
            }
            return { spec, tex, u, marks, queue: [], origin: [0, 0], prev: [NaN, NaN], run, idle: 1e9, redraw: true, worn: 0 };
        });
        this.out = this.levels.map((l) => new Ref(() => (l.spec.sim ? l.tex.read.get() : l.tex), 'sand.out'));
    }
    /** what the ground's view of each window is: its first texel's corner (m), metres a texel, texels across */
    view(i) {
        const l = this.levels[i];
        if (!l || Number.isNaN(l.prev[0]))
            return [0, 0, 1, 0];
        return [l.prev[0] * l.spec.texel, l.prev[1] * l.spec.texel, l.spec.texel, l.spec.n];
    }
    /** follow (x, z); this frame's new marks in; `dt` s; the softening owed (texel-steps, taken up to 0.2 a step:
     *  returns how much was); the sand clock (h) */
    update(x, z, dt, soften, hours) {
        let took = 0;
        this.list = [];
        const store = this.store;
        const fresh = store.fresh;
        this.redrawT -= dt;
        if (store.removed && this.redrawT <= 0) {
            store.removed = false;
            this.redrawT = 0.5;
            for (const l of this.levels)
                if (!l.spec.sim)
                    l.redraw = true;
        }
        for (const l of this.levels) {
            const { n, texel } = l.spec;
            const ox = Math.floor(x / texel / SNAP) * SNAP - n / 2, oz = Math.floor(z / texel / SNAP) * SNAP - n / 2;
            const moved = ox !== l.origin[0] || oz !== l.origin[1] || Number.isNaN(l.prev[0]);
            const was = l.redraw ? [NaN, NaN] : [...l.prev];
            l.origin = [ox, oz];
            if (moved || l.redraw) {
                // (the strip it uncovered — or all of it — pressed again from the store)
                const x0 = ox * texel, z0 = oz * texel, s = n * texel;
                const add = (ax, az, bx, bz) => { if (bx > ax && bz > az)
                    store.query(ax, az, bx, bz, l.spec.minW, l.queue); };
                if (Number.isNaN(was[0]))
                    add(x0, z0, x0 + s, z0 + s);
                else {
                    const px0 = was[0] * texel, pz0 = was[1] * texel;
                    if (x0 < px0)
                        add(x0, z0, Math.min(px0, x0 + s), z0 + s);
                    if (x0 + s > px0 + s)
                        add(Math.max(px0 + s, x0), z0, x0 + s, z0 + s);
                    const cx0 = Math.max(x0, px0), cx1 = Math.min(x0 + s, px0 + s);
                    if (z0 < pz0)
                        add(cx0, z0, cx1, Math.min(pz0, z0 + s));
                    if (z0 + s > pz0 + s)
                        add(cx0, Math.max(pz0 + s, z0), cx1, z0 + s);
                }
                l.redraw = false;
            }
            for (const m of fresh) {
                if (m.w < l.spec.minW)
                    continue;
                const x0 = ox * texel, z0 = oz * texel, s = n * texel, r = m.w + m.n + 0.5;
                if (Math.max(m.ax, m.bx) + r < x0 || Math.min(m.ax, m.bx) - r > x0 + s || Math.max(m.az, m.bz) + r < z0 || Math.min(m.az, m.bz) - r > z0 + s)
                    continue;
                l.queue.push(m);
            }
            l.idle += dt;
            const busy = l.queue.length > 0 || moved || Number.isNaN(was[0]) || (l.spec.sim && soften > 0.05);
            if (l.spec.sim) {
                if (busy)
                    this.settle = 4;
                this.settle -= dt;
            }
            const due = busy || (l.spec.sim ? this.settle > 0 || l.idle > 0.5 : l.idle > 5 && store.worn - l.worn > 0.02);
            if (!due)
                continue;
            const take = l.queue.splice(0, MAX_MARKS);
            for (let i = 0; i < take.length; i++)
                packMark(take[i], store.left(take[i]), this.buf, i);
            if (take.length)
                l.marks.write(this.buf.subarray(0, take.length * MARK_FLOATS));
            const prev = Number.isNaN(was[0]) ? [ox - 1e6, oz - 1e6] : was;
            // (the near window takes up to 0.08 of the softening a step; the coarse one fades by the wear since it last ran)
            const step = l.spec.sim ? (took = Math.min(soften, 0.08)) : Math.exp(-(store.worn - l.worn) * WEAR);
            l.worn = store.worn;
            l.u.set({
                win: [ox, oz, prev[0], prev[1]], grid: [n, texel, take.length, 0],
                sim: [Math.min(l.idle, 2), step, hours, 0],
                // (34 degrees between texels)
                look: [Math.tan((34 * Math.PI) / 180) * texel, 0, 0, 0],
            });
            l.prev = [ox, oz];
            l.idle = 0;
            this.list.push(...l.run);
        }
        fresh.length = 0;
        return took;
    }
    passes() { return this.list; }
    /** its textures, buffers and computes given back */
    dispose() {
        for (const l of this.levels) {
            if (l.spec.sim) {
                const pp = l.tex;
                this.kit.release(pp.read.get(), pp.write.get());
            }
            else
                this.kit.release(l.tex);
            this.kit.release(l.marks);
        }
        for (const c of this.computes)
            c.dispose();
    }
}
//# sourceMappingURL=field.js.map