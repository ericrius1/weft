// loom/sand: the CPU halves (run against dist: npm run build first). The GPU twins' constants are checked from the
// shaders' text.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pcg, hash2, vnoise, gnoise } from '../dist/sand/noise.js';
import { duneProfile, transverseDunes, draa, TAN_REPOSE } from '../dist/sand/dunes.js';
import { windAt, gustAt, saltation, SALTATION_V, DESERT } from '../dist/sand/aeolian.js';
import { BendField, CELL, holdStep } from '../dist/sand/bend.js';
import { Store, MARK } from '../dist/sand/store.js';

const shader = (f) => readFileSync(new URL(`../src/shaders/${f}`, import.meta.url), 'utf8');

test('noise hashes as WGSL u32 arithmetic does', () => {
  const M = (1n << 32n) - 1n;
  const ref = (x) => { const s = (x * 747796405n + 2891336453n) & M; const w = (((s >> ((s >> 28n) + 4n)) ^ s) * 277803737n) & M; return Number((w >> 22n) ^ w); };
  for (const x of [0, 1, 7, 12345, 0x7fffffff, 0xffffffff, 3000000000]) assert.equal(pcg(x), ref(BigInt(x)));
  assert.equal(hash2(-1, -2), pcg((0xffffffff + pcg(0xfffffffe)) >>> 0));
  for (let i = 0; i < 2000; i++) {
    const v = vnoise(i * 0.37 - 300, i * 0.21 + 11), g = gnoise(i * 0.37 - 300, i * 0.21 + 11);
    assert.ok(v >= 0 && v <= 1);
    assert.ok(Math.abs(g) < 1.2);
  }
});

test('dunes stand their slip faces at the angle of repose', () => {
  assert.ok(Math.abs(Number(shader('sand_dunes.wgsl').match(/SAND_TAN_REPOSE = ([0-9.]+)/)[1]) - TAN_REPOSE) < 1e-7);
  const H = 20, lam = 120, l = H / (TAN_REPOSE * lam), f = 1 - l / 2, df = 0.01 / lam;
  const slope = (duneProfile(f - df, H, lam, 0.85)[0] - duneProfile(f + df, H, lam, 0.85)[0]) / 0.02;
  assert.ok(Math.abs(slope - TAN_REPOSE) < 1e-3);
  const set = { dir: [0, 1], lam: 128, height: 22, ampScale: [640, 310], ampEdge: [0.2, 0.8], ampSeed: [3.1, 7.7], warp1: [0.62, 470, 1100], warpSeed1: [1.3, 0.4], warp2: [0.2, 140, 330], warpSeed2: [4.2, 2.6], run: 0.42 };
  let tall = 0;
  for (let i = 0; i < 3000; i++) {
    const [h] = transverseDunes(i * 3.1, i * 1.7, set, 1, 0.25);
    assert.ok(h >= 0 && h <= 22 + 1e-6);
    tall = Math.max(tall, h);
    assert.equal(transverseDunes(i * 3.1, i * 1.7, set, 0, 0.25)[0], 0);
  }
  assert.ok(tall > 10);
  const d = draa(300, -700, { heights: [74, 26], scales: [1150, 470], warp: [240, 1700], seed: [0, 0] });
  assert.ok(d > 0 && d < 100);
});

test("the wind's gusts travel as its speed's integral", () => {
  assert.ok(shader('sand_aeolian.wgsl').includes(`SAND_SALTATION_V = ${SALTATION_V}`));
  for (const t of [100, 5000, 40000]) {
    const v = windAt(t).speed, dv = (windAt(t + 0.5).travel - windAt(t - 0.5).travel);
    assert.ok(Math.abs(dv - v) < 0.02, `travel's rate ${dv} vs speed ${v}`);
    const g = gustAt(123, -456, windAt(t), DESERT);
    assert.ok(g >= 0.35 && g <= 1.65);
  }
  assert.equal(saltation(SALTATION_V - 0.1), 0);
  assert.ok(saltation(10) > 0.1 && saltation(10) < 0.3);
  assert.ok(saltation(14) > saltation(12));
  assert.equal(saltation(40), 1.5);
});

test('shaped sand: no sand made, packed stands, loose slumps to repose', () => {
  const f = new BendField(() => 0);
  f.pillar(0, 0, 1, 0, 5);
  assert.ok(Math.abs(f.heightAt(0, 0) - 5) < 0.1);
  assert.ok(Math.abs(f.volume()) < 0.05);
  const v0 = f.volume();
  for (let t = 0; t < 2; t += 0.05) f.step(0.05, 0, [0, 1], 1e9);
  assert.ok(f.heightAt(0, 0) > 4.5);
  f.release(0, 0, 10);
  for (let t = 0; t < 30; t += 0.05) f.step(0.05, 0, [0, 1], 1e9);
  assert.ok(f.heightAt(0, 0) < 4);
  assert.ok(Math.abs(f.volume() - v0) < 0.01);
  assert.ok(Math.abs(holdStep(0) / CELL - TAN_REPOSE) < 1e-9);
});

test('marks wear away with the wind and are let go under a millimetre', () => {
  const s = new Store();
  s.add({ ax: 0, az: 0, bx: 0.2, bz: 0, w: 0.1, depth: 0.03, kind: MARK.foot, t: 1, n: 0, worn: 0, shelf: 'own' });
  assert.equal(s.count, 1);
  s.worn = 1;
  assert.ok(Math.abs(s.left(s.query(-1, -1, 1, 1, 0)[0]) - Math.exp(-1)) < 1e-9);
  s.sweep();
  assert.equal(s.count, 1);
  s.worn = 4;
  s.sweep();
  assert.equal(s.count, 0);
});
