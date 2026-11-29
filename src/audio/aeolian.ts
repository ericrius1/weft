/**
 * Wind over sand, heard (loom): a procedural soundscape (Web Audio, no samples) driven by the same wind a host's picture
 * shows (loom/sand/aeolian), so a gust you see lifting the sand is the gust you hear, and by the sand itself
 * (loom/sand/bend's avalanches, footsteps, shaping it).
 *
 *   import { AeolianSoundscape } from '@ericrius1/loom/audio/aeolian';
 *   const sound = new AeolianSoundscape();                   // or (offlineContext) to render it to a file
 *   on a gesture: sound.resume();  each frame: sound.update(dt, { speed, coming, dir, ear, fwd, up });
 *   sound.footstep(speed); sound.avalanche(slid.mass, slid.x, slid.z); sound.hand('rise', x, z, dt)
 *
 *   the body of the wind   brown noise low-passed, its cutoff and level rising with the wind's speed at your ears
 *   its flow               pink noise through three wandering band-passes, the gust's swell pushing them up; a part
 *                          of it comes from upwind (HRTF), and a gust still coming is heard there before it arrives
 *   the sand's hiss        saltation: grains hopping at the surface past ~6 m/s, a high hiss and a crackle of
 *                          impacts whose rate and level go as the sand flux (Bagnold's cube of the speed past it)
 *   aeolian tones          the wind shedding vortices off thin edges whistles at f = St·V/d (Strouhal 0.2): two
 *                          edges, 2.5 and 6 mm, gliding up and down with every gust
 *   the dunes singing      sand avalanching down a slip face booms at 70-105 Hz (Dumas, Mauritania, the Kelso
 *                          dunes): when your bent sand slides, the boom comes from where it slid, as loud as the
 *                          slide; and now and then a far dune sings on its own, somewhere out in the erg
 *   your feet, your hands  a soft crunch every step; the sand rising, digging, drawing, a wave going out
 *
 * Every layer follows the wind continuously (setTargetAtTime), so there are no steps and no loops you can hear.
 */
import { saltation } from '../sand/aeolian.js';

export type V3 = [number, number, number];

export interface AeolianHearing {
  /** the wind's speed at the ears with its gust (m/s), and the gust a little way upwind (what's coming) */
  speed: number;
  coming: number;
  /** which way it blows (toward, x z) */
  dir: [number, number];
  /** the ears and the way they face */
  ear: V3;
  fwd: V3;
  up: V3;
}

const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const sstep = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };

function noiseBuffer(ac: BaseAudioContext, seconds: number, kind: 'white' | 'pink' | 'brown', seed: number): AudioBuffer {
  const n = Math.floor(ac.sampleRate * seconds);
  const b = ac.createBuffer(2, n, ac.sampleRate);
  let s = seed >>> 0;
  const rnd = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 2147483648 - 1; };
  for (let c = 0; c < 2; c++) {
    const d = b.getChannelData(c);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, last = 0;
    for (let i = 0; i < n; i++) {
      const w = rnd();
      if (kind === 'white') d[i] = w * 0.5;
      else if (kind === 'pink') {
        // (Paul Kellet's refined pink filter)
        b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852;
        b3 = 0.8665 * b3 + w * 0.3104856; b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898;
        d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
        b6 = w * 0.115926;
      } else {
        last = (last + 0.02 * w) / 1.02;
        d[i] = last * 3.2;
      }
    }
    // (the loop's ends crossfaded so it never clicks)
    const fade = Math.floor(ac.sampleRate * 0.05);
    for (let i = 0; i < fade; i++) { const k = i / fade; d[i] = d[i] * k + d[n - fade + i] * (1 - k); }
  }
  return b;
}

/** grains of sand striking sand: a sparse train of tiny ringing clicks (3-9 kHz, ~0.3 ms), ~2,500 a second */
function crackleBuffer(ac: BaseAudioContext, seconds: number): AudioBuffer {
  const sr = ac.sampleRate, n = Math.floor(sr * seconds);
  const b = ac.createBuffer(2, n, sr);
  let s = 0x9e3779b9;
  const rnd = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
  for (let c = 0; c < 2; c++) {
    const d = b.getChannelData(c);
    const grains = Math.floor(2500 * seconds);
    for (let g = 0; g < grains; g++) {
      const at = Math.floor(rnd() * (n - 64));
      const a = -Math.log(1 - rnd() * 0.999) * 0.12 * (rnd() < 0.5 ? -1 : 1);
      const f = 3000 + rnd() * 6000, tau = 0.0002 + rnd() * 0.0004;
      for (let i = 0; i < 48; i++) { const t = i / sr; d[at + i] += a * Math.exp(-t / tau) * Math.sin(2 * Math.PI * f * t); }
    }
  }
  return b;
}

interface Loop { src: AudioBufferSourceNode; gain: GainNode }

/** the soundscape's noise: made once (`AeolianSoundscape.buffers`, a slice at a time) and handed to it */
export interface AeolianBuffers { white: AudioBuffer; pink: AudioBuffer; brown: AudioBuffer; crackle: AudioBuffer }

export interface AeolianOptions {
  /** start silent (an automated test's page) */
  muted?: boolean;
  /** its noise, made ahead (`await AeolianSoundscape.buffers(ac)`): without it the constructor makes it on the spot */
  buffers?: AeolianBuffers;
}

export class AeolianSoundscape {
  readonly ac: BaseAudioContext;
  private readonly master: GainNode;
  private readonly bufs: AeolianBuffers;
  private readonly body: { lp: BiquadFilterNode; g: GainNode };
  private readonly flow: { bp: BiquadFilterNode; g: GainNode; base: number; ph: number }[] = [];
  private readonly upwind: { panner: PannerNode; g: GainNode; bp: BiquadFilterNode };
  private readonly hiss: { hp: BiquadFilterNode; g: GainNode };
  private readonly crackle: Loop & { hp: BiquadFilterNode };
  private readonly whistles: { bp: BiquadFilterNode; g: GainNode; d: number }[] = [];
  private readonly boom: { oscs: OscillatorNode[]; g: GainNode; panner: PannerNode; rough: GainNode };
  private readonly farBoom: { oscs: OscillatorNode[]; g: GainNode; panner: PannerNode; lp: BiquadFilterNode };
  private readonly hands: { bp: BiquadFilterNode; g: GainNode; panner: PannerNode; rumble: GainNode };
  private time = 0;
  private boomLevel = 0;
  private handLevel = 0;
  private handFreq = 600;
  private nextFar = 25 + Math.random() * 40;
  private farUntil = -1;
  running = false;
  /** debug: what each layer's doing (the panel or the console can show it) */
  readonly levels = { body: 0, flow: 0, hiss: 0, whistle: 0, boom: 0, far: 0 };

  /** `given`: an offline context to render it to a file (a test, a preview), the speakers' own by default; `out`
   *  where it plays (the context's destination by default) */
  constructor(given?: BaseAudioContext, out?: AudioNode, opts: AeolianOptions = {}) {
    const ac = (this.ac = given ?? new AudioContext({ latencyHint: 'interactive' }));
    if (given) this.running = true;
    const silent = !!opts.muted;
    this.master = ac.createGain();
    this.master.gain.value = silent ? 0 : 1.35;
    const comp = ac.createDynamicsCompressor();
    comp.threshold.value = -12;
    comp.ratio.value = 4;
    comp.attack.value = 0.01;
    comp.release.value = 0.25;
    // (and a soft ceiling after it: nothing ever clips)
    const soft = ac.createWaveShaper();
    const curve = new Float32Array(2049);
    for (let i = 0; i < curve.length; i++) { const x = (i / 1024 - 1) * 1.5; curve[i] = Math.tanh(x) / Math.tanh(1.5) * 0.92; }
    soft.curve = curve;
    soft.oversample = '2x';
    this.master.connect(comp).connect(soft).connect(out ?? ac.destination);
    this.bufs = opts.buffers ?? { white: noiseBuffer(ac, 6, 'white', 11), pink: noiseBuffer(ac, 7.3, 'pink', 23), brown: noiseBuffer(ac, 8.1, 'brown', 37), crackle: crackleBuffer(ac, 4) };
    const loop = (buf: AudioBuffer, into: AudioNode, rate = 1): AudioBufferSourceNode => {
      const s = ac.createBufferSource();
      s.buffer = buf;
      s.loop = true;
      s.playbackRate.value = rate;
      s.connect(into);
      s.start(0, Math.random() * buf.duration);
      return s;
    };
    const gain = (v = 0) => { const g = ac.createGain(); g.gain.value = v; return g; };
    const filter = (type: BiquadFilterType, f: number, q = 0.7) => { const b = ac.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; return b; };
    const hrtf = (refDistance: number, rolloff = 1) => {
      const p = new PannerNode(ac, { panningModel: 'HRTF', distanceModel: 'inverse', refDistance, rolloffFactor: rolloff, maxDistance: 10000 });
      return p;
    };

    // the body of the wind
    {
      const lp = filter('lowpass', 200, 0.6);
      const g = gain();
      loop(this.bufs.brown, lp);
      lp.connect(g).connect(this.master);
      this.body = { lp, g };
    }
    // its flow: three wandering bands
    for (const [base, q] of [[340, 1.3], [820, 1.8], [1700, 2.4]] as const) {
      const bp = filter('bandpass', base, q);
      const g = gain();
      loop(this.bufs.pink, bp, 0.97 + Math.random() * 0.06);
      bp.connect(g).connect(this.master);
      this.flow.push({ bp, g, base, ph: Math.random() * 10 });
    }
    // what's coming, from upwind
    {
      const bp = filter('bandpass', 500, 0.9);
      const g = gain();
      const panner = hrtf(20, 0.6);
      loop(this.bufs.pink, bp, 0.91);
      bp.connect(g).connect(panner).connect(this.master);
      this.upwind = { panner, g, bp };
    }
    // the sand's hiss and the grains' crackle
    {
      const hp = filter('highpass', 3800, 0.5);
      const shelf = filter('peaking', 7500, 0.8);
      shelf.gain.value = 5;
      const g = gain();
      loop(this.bufs.white, hp);
      hp.connect(shelf).connect(g).connect(this.master);
      this.hiss = { hp, g };
      const chp = filter('highpass', 2200, 0.6);
      const cg = gain();
      const src = loop(this.bufs.crackle, chp);
      chp.connect(cg).connect(this.master);
      this.crackle = { src, gain: cg, hp: chp };
    }
    // aeolian whistles off two thin edges
    for (const d of [0.0025, 0.006]) {
      const bp = filter('bandpass', 500, 32);
      const g = gain();
      loop(this.bufs.white, bp, 1.03);
      bp.connect(g).connect(this.master);
      this.whistles.push({ bp, g, d });
    }
    // the dunes singing: a boom where the sand slid, and far ones out in the erg
    const singer = (f0: number, out: AudioNode) => {
      const oscs: OscillatorNode[] = [];
      for (const [k, a] of [[1, 1], [2.01, 0.42], [3.03, 0.16], [4.05, 0.06]] as const) {
        const o = ac.createOscillator();
        o.type = 'sine';
        o.frequency.value = f0 * k;
        const g = gain(a);
        o.connect(g).connect(out);
        o.start();
        oscs.push(o);
      }
      return oscs;
    };
    {
      // (its roughness: the avalanche's grains, a growl at ~25 Hz on the tone's level)
      const rough = gain(0.6);
      const g = gain();
      const panner = hrtf(8, 0.8);
      const oscs = singer(95, rough);
      const lfoLp = filter('lowpass', 30, 0.7);
      const lfoAmt = gain(0.5);
      loop(this.bufs.brown, lfoLp);
      lfoLp.connect(lfoAmt).connect(rough.gain);
      rough.connect(g).connect(panner).connect(this.master);
      this.boom = { oscs, g, panner, rough };
    }
    {
      const lp = filter('lowpass', 420, 0.5);
      const g = gain();
      const panner = hrtf(60, 0.5);
      const oscs = singer(88, lp);
      lp.connect(g).connect(panner).connect(this.master);
      this.farBoom = { oscs, g, panner, lp };
    }
    // the hands on the sand: the sand rising or scraping where you aim, and a rumble under it
    {
      const bp = filter('bandpass', 600, 1.2);
      const g = gain();
      const panner = hrtf(4, 1);
      loop(this.bufs.pink, bp, 1.1);
      const rlp = filter('lowpass', 140, 0.7);
      const rumble = gain();
      loop(this.bufs.brown, rlp, 0.8);
      bp.connect(g).connect(panner);
      rlp.connect(rumble).connect(panner);
      panner.connect(this.master);
      this.hands = { bp, g, panner, rumble };
    }
  }

  /** its noise made a buffer at a time with `pause` (a frame's breath) between, so no frame waits on it */
  static async buffers(ac: BaseAudioContext, pause: () => Promise<void> = () => new Promise((r) => setTimeout(r, 0))): Promise<AeolianBuffers> {
    const white = noiseBuffer(ac, 6, 'white', 11); await pause();
    const pink = noiseBuffer(ac, 7.3, 'pink', 23); await pause();
    const brown = noiseBuffer(ac, 8.1, 'brown', 37); await pause();
    const crackle = crackleBuffer(ac, 4); await pause();
    return { white, pink, brown, crackle };
  }

  /** a soundscape on the speakers with its noise made a slice at a time first */
  static async create(opts: Omit<AeolianOptions, 'buffers'> = {}, pause?: () => Promise<void>): Promise<AeolianSoundscape> {
    const ac = new AudioContext({ latencyHint: 'interactive' });
    return new AeolianSoundscape(ac, undefined, { ...opts, buffers: await AeolianSoundscape.buffers(ac, pause) });
  }

  private get live(): AudioContext | null { return typeof AudioContext !== 'undefined' && this.ac instanceof AudioContext ? this.ac : null; }
  resume() {
    const ac = this.live;
    if (ac) void ac.resume().then(() => { this.running = ac.state === 'running'; });
  }
  pause() { void this.live?.suspend(); this.running = false; }
  dispose() { void this.live?.close(); this.running = false; }
  /** (a preview) a far dune singing soon */
  singSoon(after = 0.5) { this.nextFar = this.time + after; }

  /** a foot set down at `speed` m/s (landing: `impact`) */
  footstep(speed: number, impact = 0) {
    if (!this.running) return;
    const ac = this.ac, t = ac.currentTime;
    const s = ac.createBufferSource();
    s.buffer = this.bufs.pink;
    const bp = ac.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 700 + Math.random() * 500 + speed * 60;
    bp.Q.value = 0.9;
    const hp = ac.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 160;
    const g = ac.createGain();
    const level = Math.min(0.5, 0.07 + speed * 0.025 + impact * 0.03);
    const dur = 0.09 + Math.min(0.12, impact * 0.015) + Math.random() * 0.04;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(level, t + 0.012);
    g.gain.exponentialRampToValueAtTime(level * 0.25, t + dur * 0.45);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(bp).connect(hp).connect(g).connect(this.master);
    s.start(t, Math.random() * 6, dur + 0.05);
  }

  /** the bending's sounds: what kind, where, how much (rise/dig/draw: per frame, wave/crumble: once) */
  hand(kind: 'rise' | 'dig' | 'wave' | 'draw' | 'crumble', x: number, z: number, k: number) {
    if (!this.running) return;
    const t = this.ac.currentTime;
    this.hands.panner.positionX.setTargetAtTime(x, t, 0.05);
    this.hands.panner.positionZ.setTargetAtTime(z, t, 0.05);
    if (kind === 'rise') { this.handLevel = Math.min(1, this.handLevel + k * 6); this.handFreq += (1500 - this.handFreq) * Math.min(1, k * 2); }
    else if (kind === 'dig') { this.handLevel = Math.min(1, this.handLevel + k * 5); this.handFreq += (450 - this.handFreq) * Math.min(1, k * 4); }
    else if (kind === 'draw') { this.handLevel = Math.min(0.6, this.handLevel + k * 1.5); this.handFreq += (2600 - this.handFreq) * 0.3; }
    else if (kind === 'wave') this.whoomp(x, z, 1);
    else if (kind === 'crumble') { this.whoomp(x, z, 0.6); this.boomLevel = Math.max(this.boomLevel, 0.6); }
  }

  /** a deep whoomp of sand thrown out, and its hiss trailing */
  private whoomp(x: number, z: number, k: number) {
    const ac = this.ac, t = ac.currentTime;
    const s = ac.createBufferSource();
    s.buffer = this.bufs.brown;
    const lp = ac.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(320, t);
    lp.frequency.exponentialRampToValueAtTime(70, t + 1.2);
    const g = ac.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.45 * k, t + 0.04);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.6);
    const p = new PannerNode(ac, { panningModel: 'HRTF', refDistance: 5, positionX: x, positionY: 0.5, positionZ: z });
    s.connect(lp).connect(g).connect(p).connect(this.master);
    s.start(t, Math.random() * 6, 1.8);
    const h = ac.createBufferSource();
    h.buffer = this.bufs.white;
    const hp = ac.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 2500;
    const hg = ac.createGain();
    hg.gain.setValueAtTime(0, t);
    hg.gain.linearRampToValueAtTime(0.12 * k, t + 0.15);
    hg.gain.exponentialRampToValueAtTime(0.0001, t + 2.2);
    h.connect(hp).connect(hg).connect(p);
    h.start(t, Math.random() * 3.5, 2.4);
  }

  /** sand slid this frame (bend.ts avalanche: m³ and where): the dune sings from there */
  avalanche(mass: number, x: number, z: number) {
    if (mass <= 0) return;
    const t = this.ac.currentTime;
    this.boomLevel = Math.min(1, this.boomLevel + Math.sqrt(mass) * 0.6);
    this.boom.panner.positionX.setTargetAtTime(x, t, 0.1);
    this.boom.panner.positionY.setTargetAtTime(0.5, t, 0.1);
    this.boom.panner.positionZ.setTargetAtTime(z, t, 0.1);
  }

  /** every frame: the wind at the ears, the ears' pose */
  update(dt: number, h: AeolianHearing) {
    if (!this.running) return;
    const ac = this.ac, t = ac.currentTime;
    this.time += dt;
    const L = ac.listener;
    if (L.positionX) {
      L.positionX.setTargetAtTime(h.ear[0], t, 0.02);
      L.positionY.setTargetAtTime(h.ear[1], t, 0.02);
      L.positionZ.setTargetAtTime(h.ear[2], t, 0.02);
      L.forwardX.setTargetAtTime(h.fwd[0], t, 0.02);
      L.forwardY.setTargetAtTime(h.fwd[1], t, 0.02);
      L.forwardZ.setTargetAtTime(h.fwd[2], t, 0.02);
      L.upX.setTargetAtTime(h.up[0], t, 0.02);
      L.upY.setTargetAtTime(h.up[1], t, 0.02);
      L.upZ.setTargetAtTime(h.up[2], t, 0.02);
    }
    const V = h.speed;
    const k = (x: number) => Math.max(0, x);
    const lag = 0.25;
    // the body: cutoff and level with the speed (the ear's own turbulence grows fast past ~8 m/s)
    const body = 0.1 + 0.46 * Math.pow(clamp(V / 14), 1.7);
    this.body.lp.frequency.setTargetAtTime(90 + V * 32, t, lag);
    this.body.g.gain.setTargetAtTime(body, t, lag);
    this.levels.body = body;
    // the flow: each band wandering on its own slow phase, pushed up by the gust
    const gustK = clamp(V / 12);
    let flowSum = 0;
    for (const f of this.flow) {
      const wander = Math.sin(this.time * 0.13 + f.ph) * 0.25 + Math.sin(this.time * 0.37 + f.ph * 2.1) * 0.12;
      f.bp.frequency.setTargetAtTime(f.base * (0.65 + 0.7 * gustK + wander), t, 0.4);
      const g = 0.045 + 0.15 * Math.pow(gustK, 1.4) * (0.75 + 0.25 * Math.sin(this.time * 0.21 + f.ph));
      f.g.gain.setTargetAtTime(g, t, 0.35);
      flowSum += g;
    }
    this.levels.flow = flowSum;
    // what's coming: from upwind, louder the stronger the gust ahead of you than here
    const ahead = k(h.coming - V);
    const ux = -h.dir[0], uz = -h.dir[1];
    this.upwind.panner.positionX.setTargetAtTime(h.ear[0] + ux * 25, t, 0.2);
    this.upwind.panner.positionY.setTargetAtTime(h.ear[1] + 2, t, 0.2);
    this.upwind.panner.positionZ.setTargetAtTime(h.ear[2] + uz * 25, t, 0.2);
    this.upwind.bp.frequency.setTargetAtTime(380 + h.coming * 45, t, 0.4);
    this.upwind.g.gain.setTargetAtTime(0.05 + 0.12 * clamp(h.coming / 12) + 0.45 * clamp(ahead / 4), t, 0.5);
    // the sand's hiss: as the sand flux
    const salt = saltation(V);
    const hiss = 0.22 * Math.pow(clamp(salt), 0.6);
    this.hiss.g.gain.setTargetAtTime(hiss, t, 0.3);
    this.hiss.hp.frequency.setTargetAtTime(3200 + 1800 * clamp(salt), t, 0.5);
    this.crackle.gain.gain.setTargetAtTime(0.5 * Math.pow(clamp(salt), 0.7), t, 0.3);
    this.crackle.src.playbackRate.setTargetAtTime(0.55 + 0.9 * clamp(salt), t, 0.5);
    this.levels.hiss = hiss;
    // aeolian tones: f = 0.2 V / d
    let wh = 0;
    for (const w of this.whistles) {
      const f = clamp((0.2 * V) / w.d, 120, 4000);
      w.bp.frequency.setTargetAtTime(f, t, 0.15);
      const g = 0.11 * sstep(6.5, 13, V) * (w.d < 0.004 ? 0.6 : 1);
      w.g.gain.setTargetAtTime(g, t, 0.4);
      wh += g;
    }
    this.levels.whistle = wh;
    // the dunes singing where the sand slid (decaying as it settles)
    this.boomLevel *= Math.exp(-dt * 1.4);
    const bl = 0.2 * this.boomLevel;
    this.boom.g.gain.setTargetAtTime(bl, t, 0.12);
    const pitch = 92 + 10 * Math.sin(this.time * 0.07);
    this.boom.oscs.forEach((o, i) => o.frequency.setTargetAtTime(pitch * [1, 2.01, 3.03, 4.05][i], t, 0.5));
    this.levels.boom = bl;
    // and a far dune, now and then: somewhere out there, a long swell
    if (this.time > this.nextFar && this.farUntil < 0) {
      const a = Math.random() * Math.PI * 2, r = 250 + Math.random() * 500;
      this.farBoom.panner.positionX.setValueAtTime(h.ear[0] + Math.cos(a) * r, t);
      this.farBoom.panner.positionY.setValueAtTime(h.ear[1] + 10, t);
      this.farBoom.panner.positionZ.setValueAtTime(h.ear[2] + Math.sin(a) * r, t);
      const f0 = 76 + Math.random() * 28;
      this.farBoom.oscs.forEach((o, i) => o.frequency.setValueAtTime(f0 * [1, 2.01, 3.03, 4.05][i], t));
      const dur = 7 + Math.random() * 5;
      const g = this.farBoom.g.gain;
      g.cancelScheduledValues(t);
      g.setValueAtTime(0, t);
      g.linearRampToValueAtTime(0.16, t + dur * 0.4);
      g.linearRampToValueAtTime(0.11, t + dur * 0.7);
      g.linearRampToValueAtTime(0, t + dur);
      this.farUntil = this.time + dur;
    }
    if (this.farUntil > 0 && this.time > this.farUntil) { this.farUntil = -1; this.nextFar = this.time + 40 + Math.random() * 80; }
    this.levels.far = this.farUntil > 0 ? 1 : 0;
    // the hands: what the bending's doing, fading when it stops
    this.handLevel *= Math.exp(-dt * 5);
    this.hands.bp.frequency.setTargetAtTime(this.handFreq, t, 0.08);
    this.hands.g.gain.setTargetAtTime(0.35 * this.handLevel, t, 0.06);
    this.hands.rumble.gain.setTargetAtTime(0.5 * this.handLevel, t, 0.08);
  }
}
