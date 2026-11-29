// Sand in the air (loom/sand): grains hopping, plumes off the brinks, veils off far crests, stepped on the GPU and
// drawn by a host's own shader that defines its ground, wind and light and then #include "loom/sand_blown" (see that
// file for the five functions it asks for).
//
//   import { BlownSand } from '@ericrius1/loom/sand/blown';
//   import blownShader from './blown.wgsl';                  // the host's: its functions, then the include
//   const blown = new BlownSand(kit, blownShader, { G: myGlobals }, { count: 40960 });
//   blown.draw(scenePass, { phase: 'air' });                 // after the sky: it's seen against it
//   each frame: blown.update(dt, eye, time); kit.run([blown.step, scene])
//
// Idle sand costs a dispatch over the pool (dead grains return at once) and a draw whose dead instances are clipped.
import type { Compute, Draw, Kit, RenderPass, StorageBuffer, UniformBuffer } from '@ericrius1/weft';

export interface BlownOptions {
  /** the pool's size (a desktop's 40k, a phone's 10k) */
  count: number;
  /** where the saltation grains end and the plumes end (shares of the pool) */
  split?: [number, number];
  /** the share of the dead that may be born each frame */
  birth?: number;
  /** how thick each kind is drawn ([grains, plumes, veils], 1 as designed) and the grains' size (1) */
  look?: [number, number, number, number];
  label?: string;
}

export class BlownSand {
  readonly pool: StorageBuffer;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  readonly u: UniformBuffer<any>;
  readonly step: Compute;
  private frame = 0;
  private readonly count: number;
  private readonly split: [number, number];
  private readonly birth: number;
  /** how thick each kind is drawn and the grains' size (see BlownOptions.look): change it any time */
  look: [number, number, number, number];

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  constructor(private kit: Kit, private shader: any, private bind: Record<string, unknown>, o: BlownOptions) {
    this.count = o.count;
    this.split = o.split ?? [0.55, 0.88];
    this.birth = o.birth ?? 0.06;
    this.look = o.look ?? [1, 1, 1, 1];
    const label = o.label ?? 'sand.blown';
    this.pool = kit.storage({ label, size: o.count * 32 });
    this.u = kit.uniforms(shader.structs.BlownU, `${label}.u`);
    this.step = kit.compute(shader, { label: `${label}.step`, entry: 'blownStep', threads: [o.count], bind: { ...bind, BU: this.u, blownGrains: this.pool } as never });
  }

  /** its draw into a pass (after the sky); `bind` the host's own resources for its functions (default the step's) */
  draw(pass: RenderPass, o: { bind?: Record<string, unknown>; phase?: string; label?: string } = {}): Draw {
    return pass.draw(this.shader, {
      label: o.label ?? 'sand.blown', vertex: 'vsBlown', fragment: 'fsBlown', topology: 'triangle-strip', count: 4, instances: this.count,
      cull: 'none', blend: 'premultiplied', depthWrite: false, bind: { ...(o.bind ?? this.bind), BU: this.u, blownGrainsR: this.pool } as never,
      ...(o.phase ? { phase: o.phase } : {}),
    });
  }

  /** every frame, before the step runs: dt (s), the eye (m), a clock for the eddies (s) */
  update(dt: number, eye: [number, number, number], time: number) {
    const n = this.count;
    this.u.set({ counts: [n, Math.floor(n * this.split[0]), Math.floor(n * this.split[1]), ++this.frame], step: [Math.min(dt, 0.05), this.birth, time, 0], eye: [eye[0], eye[1], eye[2], 0], look: this.look });
  }

  dispose() { this.step.dispose(); this.kit.release(this.pool); }
}
