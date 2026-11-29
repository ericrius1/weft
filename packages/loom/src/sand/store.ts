/**
 * Everything that marks the sand (loom/sand, after Earth's web/src/sand/store.ts), as small records on the CPU: a mark is
 * a capsule — two ends (x, z), a width, a kind, a depth, when it was made — kept in a 16 m grid on shelves of their
 * own: your footprints (the last 4,000) and what you drew with the sand (about 12,000). The textures the ground reads
 * (field.ts) are only a picture of these round the eye, drawn again from here as their windows move.
 *
 * The wind wears marks away (the field's settling does it on the GPU); each mark keeps how worn the sand already was
 * when it was made (`worn`, the wind's integral then), so one drawn again into a window later comes back as worn as it
 * should be, and once it would be under a millimetre it's let go.
 */

/** what made it: field.wgsl's profiles by number */
export const MARK = {
  foot: 0, shoe: 1, paw: 2, rake: 3, board: 4, groove: 5, ring: 6, tyre: 7, dimple: 8, scuff: 9, breath: 10,
} as const;
export type MarkKind = (typeof MARK)[keyof typeof MARK];

/** the floats a mark is on the GPU (field.wgsl Mark): a, b, width, depth, kind, made, tines / ring's band, - x3 */
export const MARK_FLOATS = 12;

export type Shelf = 'own' | 'drawn';

export interface Mark {
  ax: number; az: number; bx: number; bz: number;
  /** across (m) */
  w: number;
  /** how deep it presses (m, positive) */
  depth: number;
  kind: MarkKind;
  /** the sand clock when made (h since the field's base) */
  t: number;
  /** a rake's tines, a ring's band (m) */
  n: number;
  /** the wind's wear (wind's integral) when made */
  worn: number;
  shelf: Shelf;
}

const CELL = 16;
const CAPS: Record<Shelf, number> = { own: 4000, drawn: 12000 };
/** how much of the wind's integral wears a mark away (e-folds per unit) */
export const WEAR = 1;

export class Store {
  private shelves: Record<Shelf, Mark[]> = { own: [], drawn: [] };
  private grid = new Map<number, Mark[]>();
  /** set when a mark's gone (the coarse window is drawn again from what's left) */
  removed = false;
  /** marks added since the field last took them */
  fresh: Mark[] = [];
  /** the wind's integral now (field.ts advances it) */
  worn = 0;

  get count() { return this.shelves.own.length + this.shelves.drawn.length; }
  size(s: Shelf) { return this.shelves[s].length; }

  private key(cx: number, cz: number) { return (cx + 32768) * 65536 + (cz + 32768); }
  private cells(m: Mark, f: (k: number) => void) {
    const r = m.w * 0.5 + (m.kind === MARK.ring ? m.n : 0) + 0.5;
    const x0 = Math.floor((Math.min(m.ax, m.bx) - r) / CELL), x1 = Math.floor((Math.max(m.ax, m.bx) + r) / CELL);
    const z0 = Math.floor((Math.min(m.az, m.bz) - r) / CELL), z1 = Math.floor((Math.max(m.az, m.bz) + r) / CELL);
    for (let cz = z0; cz <= z1; cz++) for (let cx = x0; cx <= x1; cx++) f(this.key(cx, cz));
  }

  add(m: Mark) {
    const list = this.shelves[m.shelf];
    list.push(m);
    this.cells(m, (k) => { let c = this.grid.get(k); if (!c) this.grid.set(k, (c = [])); c.push(m); });
    this.fresh.push(m);
    if (list.length > CAPS[m.shelf]) this.drop(list.splice(0, list.length - CAPS[m.shelf]));
  }

  private drop(gone: Mark[]) {
    if (!gone.length) return;
    const set = new Set(gone);
    for (const m of gone) this.cells(m, (k) => {
      const c = this.grid.get(k);
      if (!c) return;
      const kept = c.filter((x) => !set.has(x));
      if (kept.length) this.grid.set(k, kept); else this.grid.delete(k);
    });
    this.removed = true;
  }

  /** a mark pressed once into the windows and not kept */
  transient(m: Mark) { this.fresh.push(m); }

  /** the marks of `shelves` whose middle is within r of (x, z) taken out */
  erase(x: number, z: number, r: number, shelves: Shelf[]) {
    const gone = this.query(x - r, z - r, x + r, z + r, 0).filter((m) => shelves.includes(m.shelf) && Math.hypot((m.ax + m.bx) / 2 - x, (m.az + m.bz) / 2 - z) < r);
    if (!gone.length) return;
    const set = new Set(gone);
    for (const s of shelves) this.shelves[s] = this.shelves[s].filter((m) => !set.has(m));
    this.drop(gone);
  }

  /** the marks whose capsule reaches the rect (m), wider than `minW` */
  query(x0: number, z0: number, x1: number, z1: number, minW: number, out: Mark[] = []) {
    const seen = new Set<Mark>();
    for (let cz = Math.floor(z0 / CELL); cz <= Math.floor(z1 / CELL); cz++) for (let cx = Math.floor(x0 / CELL); cx <= Math.floor(x1 / CELL); cx++) {
      const c = this.grid.get(this.key(cx, cz));
      if (!c) continue;
      for (const m of c) {
        if (m.w < minW || seen.has(m)) continue;
        const r = m.w * 0.5 + (m.kind === MARK.ring ? m.n : 0) + 0.3;
        if (Math.max(m.ax, m.bx) + r < x0 || Math.min(m.ax, m.bx) - r > x1 || Math.max(m.az, m.bz) + r < z0 || Math.min(m.az, m.bz) - r > z1) continue;
        seen.add(m);
        out.push(m);
      }
    }
    return out;
  }

  /** how much of a mark the wind's left (0..1) */
  left(m: Mark) { return Math.exp(-(this.worn - m.worn) * WEAR); }

  /** the marks the wind has worn under a millimetre let go */
  sweep() {
    for (const s of Object.keys(this.shelves) as Shelf[]) {
      const gone: Mark[] = [];
      const kept = this.shelves[s].filter((m) => {
        const ok = m.depth * this.left(m) > 0.001;
        if (!ok) gone.push(m);
        return ok;
      });
      if (gone.length) { this.shelves[s] = kept; this.drop(gone); }
    }
  }
}

/** a mark's floats for the GPU, its depth as the wind's left it */
export function packMark(m: Mark, left: number, out: Float32Array, i: number) {
  const o = i * MARK_FLOATS;
  out[o] = m.ax; out[o + 1] = m.az; out[o + 2] = m.bx; out[o + 3] = m.bz;
  out[o + 4] = m.w; out[o + 5] = m.depth * left; out[o + 6] = m.kind; out[o + 7] = m.t;
  out[o + 8] = m.n; out[o + 9] = 0; out[o + 10] = 0; out[o + 11] = 0;
}
