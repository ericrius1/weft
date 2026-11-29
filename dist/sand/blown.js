export class BlownSand {
    kit;
    shader;
    bind;
    pool;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    u;
    step;
    frame = 0;
    count;
    split;
    birth;
    /** how thick each kind is drawn and the grains' size (see BlownOptions.look): change it any time */
    look;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    constructor(kit, shader, bind, o) {
        this.kit = kit;
        this.shader = shader;
        this.bind = bind;
        this.count = o.count;
        this.split = o.split ?? [0.55, 0.88];
        this.birth = o.birth ?? 0.06;
        this.look = o.look ?? [1, 1, 1, 1];
        const label = o.label ?? 'sand.blown';
        this.pool = kit.storage({ label, size: o.count * 32 });
        this.u = kit.uniforms(shader.structs.BlownU, `${label}.u`);
        this.step = kit.compute(shader, { label: `${label}.step`, entry: 'blownStep', threads: [o.count], bind: { ...bind, BU: this.u, blownGrains: this.pool } });
    }
    /** its draw into a pass (after the sky); `bind` the host's own resources for its functions (default the step's) */
    draw(pass, o = {}) {
        return pass.draw(this.shader, {
            label: o.label ?? 'sand.blown', vertex: 'vsBlown', fragment: 'fsBlown', topology: 'triangle-strip', count: 4, instances: this.count,
            cull: 'none', blend: 'premultiplied', depthWrite: false, bind: { ...(o.bind ?? this.bind), BU: this.u, blownGrainsR: this.pool },
            ...(o.phase ? { phase: o.phase } : {}),
        });
    }
    /** every frame, before the step runs: dt (s), the eye (m), a clock for the eddies (s) */
    update(dt, eye, time) {
        const n = this.count;
        this.u.set({ counts: [n, Math.floor(n * this.split[0]), Math.floor(n * this.split[1]), ++this.frame], step: [Math.min(dt, 0.05), this.birth, time, 0], eye: [eye[0], eye[1], eye[2], 0], look: this.look });
    }
    dispose() { this.step.dispose(); this.kit.release(this.pool); }
}
//# sourceMappingURL=blown.js.map