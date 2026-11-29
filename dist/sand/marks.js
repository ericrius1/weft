import readShader from '../shaders/sand_read.wgsl';
import { Field, DESKTOP, PHONE } from './field.js';
export { MARK, Store } from './store.js';
import { MARK, Store } from './store.js';
/**
 *   import { SandMarks } from '@ericrius1/loom/sand/marks';
 *   const marks = new SandMarks(kit, phone);                 // bind marks.tex[0], marks.tex[1] as sandL0, sandL1
 *   marks.step([x, y, z], fx, fz, speed);                    // a foot set down
 *   each frame: marks.update(x, z, dt, blow); kit.run([...marks.passes(), scene]); SandView = marks.views()
 */
export class SandMarks {
    store = new Store();
    field;
    tex;
    owed = 0;
    base = performance.now();
    sweepIn = 2;
    hours = 1;
    /** the parallax march in the ground's shading (off on a phone) */
    parallax;
    /** what the ground's shading reads of the windows (sand_read's SV) */
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    view;
    constructor(kit, phone) {
        this.field = new Field(kit, phone ? PHONE : DESKTOP, this.store);
        this.tex = this.field.out;
        this.parallax = !phone;
        this.view = kit.uniforms(readShader.structs.SandView, 'sand.view');
    }
    /** what a ground's draw binds for #include "loom/sand_read" */
    bind() { return { SV: this.view, sandL0: this.tex[0], sandL1: this.tex[1] }; }
    /** a mark onto the sand (x, z its ends) */
    mark(kind, ax, az, bx, bz, w, depth, shelf = 'own', n = 0) {
        const m = { ax, az, bx, bz, w, depth, kind, t: this.hours, n, worn: this.store.worn, shelf };
        this.store.add(m);
        return m;
    }
    /** a soft breath over the sand at (x, z), `w` across: what was drawn or walked there smoothed away */
    soothe(x, z, w) {
        this.store.erase(x, z, w * 0.4, ['drawn', 'own']);
        this.store.transient({ ax: x, az: z, bx: x, bz: z, w, depth: 0.5, kind: MARK.breath, t: this.hours, n: 0, worn: this.store.worn, shelf: 'drawn' });
    }
    /** a foot set down at p, facing (fx, fz), at `speed` m/s, landing at `impact` m/s (0 a step) */
    step(p, fx, fz, speed, impact = 0) {
        const l = Math.hypot(fx, fz) || 1;
        const ux = fx / l, uz = fz / l;
        const len = 0.26;
        const depth = 0.02 + Math.min(speed, 8) * 0.004 + Math.min(impact, 12) * 0.005;
        // (the ankle's over the heel's back third)
        const hx = p[0] - ux * 0.06, hz = p[2] - uz * 0.06;
        this.mark(MARK.foot, hx, hz, hx + ux * (len - 0.1), hz + uz * (len - 0.1), 0.105, depth);
        // (a hard landing at a run skids: a long scuff behind it)
        if (impact > 6 && speed > 3)
            this.mark(MARK.scuff, hx - ux * 0.5, hz - uz * 0.5, hx, hz, 0.12, depth * 0.6);
    }
    /**
     * Every frame: follow (x, z); `blow` the sand blowing there (0..1.5). The wind's wear and softening, the windows'
     * steps. Returns nothing; passes() has the frame's work.
     */
    update(x, z, dt, blow) {
        this.hours = 1 + (performance.now() - this.base) / 3.6e6;
        // (3 e-folds in ~30 min of calm, ~1 min of a gale)
        this.store.worn += (0.0016 + 0.05 * blow) * dt;
        this.owed = Math.min(this.owed + (0.03 + 0.7 * blow) * dt, 40);
        this.owed -= this.field.update(x, z, dt, this.owed, this.hours);
        this.sweepIn -= dt;
        if (this.sweepIn <= 0) {
            this.sweepIn = 2;
            this.store.sweep();
        }
        const [l0, l1, now] = this.views();
        // (no marks at all: the ground's read skips the windows, parallax and all)
        if (this.store.count === 0)
            now[1] = 0;
        this.view.set({ l0, l1, now });
    }
    /** what the ground's shading reads of the windows: [l0, l1, now] (each window: corner m, m a texel, texels; now:
     *  the clock (h), on, -, parallax) */
    views() {
        return [this.field.view(0), this.field.view(1), [this.hours, 1, 0, this.parallax ? 1 : 0]];
    }
    passes() { return this.field.passes(); }
    /** the windows given back */
    dispose() { this.field.dispose(); }
}
//# sourceMappingURL=marks.js.map