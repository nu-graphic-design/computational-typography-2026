(function (global, factory) {
  if (typeof module === 'object' && typeof module.exports === 'object') module.exports = factory();
  else global.SoundUI = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
'use strict';
/**
 * sound.ui.js
 * ------------------------------------------------------------------
 * Config-driven browser audio → number mapper, in the lil.gui style:
 * you own a plain `config` object, the analyser reads it every frame,
 * and any GUI (or your own code) can mutate it live.
 *
 *   import GUI from 'lil-gui';
 *   import { SoundUI } from './sound.ui.js';
 *
 *   const config = { minDb: -70, maxDb: -15, outMin: 0, outMax: 100 };
 *   const sound  = new SoundUI(config);        // fills in missing defaults
 *   sound.addToGui(new GUI());                 // optional
 *   startButton.onclick = () => sound.start(); // must follow a user gesture
 *
 *   function frame() {
 *     mesh.scale.setScalar(sound.value);       // mapped output
 *     requestAnimationFrame(frame);
 *   }
 *
 * Pipeline (per frame):
 *   FFT → band select (low | mid | high | full) → dB (+gainDb)
 *       → normalise between minDb..maxDb (or auto-range) → 0..1
 *       → envelope (attack / sustain / release)
 *       → outMin..outMax
 * ------------------------------------------------------------------
 */
 
const FFT_SIZES = [256, 512, 1024, 2048, 4096, 8192, 16384, 32768];
const DB_FLOOR = -160; // what silence / -Infinity is clamped to
 
/** Frequency band presets in Hz: [low, high]. */
const BANDS = {
  low: [20, 250],       // kick, bass
  mid: [250, 4000],     // vocals, snare, most instruments
  high: [4000, 20000],  // hi-hats, cymbals, sibilance
  full: [20, 20000],
};
 
const defaults = {
  enabled: true,
 
  // Input
  source: 'mic',            // 'mic' | 'tab' (tab / system audio via screen-share picker)
  fftSize: 2048,
  analyserSmoothing: 0,     // WebAudio's built-in spectral smoothing (0..0.99)
  gainDb: 0,                // offset added to the measured level
 
  // Frequency band
  band: 'full',             // 'low' | 'mid' | 'high' | 'full' (see BANDS)
  bandMode: 'average',      // 'average' (mean power) | 'energy' (summed power) | 'peak' (loudest bin)
 
  // dB window that maps to 0..1
  minDb: -80,
  maxDb: -20,
  autoRange: false,         // track the window automatically
  autoRangeSpeed: 6,        // dB per second the window relaxes toward the signal
  autoRangeMinSpan: 12,     // never let the window shrink below this many dB
 
  // Output mapping
  outMin: 0,
  outMax: 100,
 
  // Smoothing (seconds)
  attack: 0.02,             // rise time constant
  sustain: 0,               // freeze the envelope after a rise before releasing
  release: 0.25,            // fall time constant
};
 
/**
 * Control layout used by addToGui(). Usable by any GUI library.
 * Hidden from the GUI but still settable in code: fftSize,
 * analyserSmoothing, autoRangeSpeed, autoRangeMinSpan.
 */
const schema = {
  Input: [
    { key: 'enabled' },
    { key: 'source', options: ['mic', 'tab'] },
    { key: 'gainDb', min: -30, max: 30, step: 0.5, name: 'gain (dB)' },
  ],
  'Input Frequency (Hz)': [
    { key: 'band', options: Object.keys(BANDS) },
    { key: 'bandMode', options: ['average', 'energy', 'peak'], name: 'mode' },
  ],
  'Input Range (dB)': [
    { key: 'minDb', min: -120, max: 0, step: 1, name: 'min dB', listen: true },
    { key: 'maxDb', min: -120, max: 0, step: 1, name: 'max dB', listen: true },
    { key: 'autoRange', name: 'auto range' },
  ],
  Output: [
    { key: 'outMin', min: -100, max: 100, step: 1, name: 'out min' },
    { key: 'outMax', min: -100, max: 100, step: 1, name: 'out max' },
  ],
  Smoothing: [
    { key: 'attack', min: 0, max: 1, step: 0.005, name: 'attack (s)' },
    { key: 'sustain', min: 0, max: 2, step: 0.01, name: 'sustain (s)' },
    { key: 'release', min: 0, max: 3, step: 0.01, name: 'release (s)' },
  ],
  Readout: [
    { key: 'db', min: -120, max: 0, readonly: true, name: 'level (dB)' },
    { key: 'raw', min: 0, max: 1, readonly: true, name: 'raw 0..1' },
    { key: 'level', min: 0, max: 1, readonly: true, name: 'smoothed 0..1' },
    { key: 'value', readonly: true, name: 'output' },
  ],
};
 
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const smoothCoef = (dt, tau) => (tau <= 0 ? 1 : 1 - Math.exp(-dt / tau));
 
class SoundUI {
  /**
   * @param {object} config Your config object. Missing keys are filled in
   *                        place, so your reference stays live.
   */
  constructor(config = {}) {
    for (const k in defaults) if (!(k in config)) config[k] = defaults[k];
    this.config = config;
 
    // Kept separate from config so config stays serialisable (gui.save()).
    this.readout = { db: DB_FLOOR, raw: 0, level: 0, value: config.outMin };
 
    this.ctx = null;
    this.analyser = null;
    this.sourceNode = null;
    this.stream = null;
    this.running = false;
 
    this._bins = null;
    this._env = 0;
    this._sustainUntil = 0;
    this._lastTime = 0;
    this._floor = config.minDb;
    this._ceil = config.maxDb;
    this._raf = 0;
    this._listeners = {};
  }
 
  /** Current mapped output (outMin..outMax). */
  get value() { return this.readout.value; }
  /** Current smoothed normalised level (0..1). */
  get level() { return this.readout.level; }
 
  // ---------------------------------------------------------------- events
  /** Events: 'update', 'error'. Returns an unsubscribe fn. */
  on(evt, fn) {
    (this._listeners[evt] ||= []).push(fn);
    return () => this.off(evt, fn);
  }
  off(evt, fn) {
    const l = this._listeners[evt];
    if (l) this._listeners[evt] = l.filter((f) => f !== fn);
  }
  _emit(evt, data) {
    for (const fn of this._listeners[evt] || []) fn(data, this);
  }
 
  // ---------------------------------------------------------------- sources
  _ensureContext() {
    if (!this.ctx) this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    return this.ctx.resume();
  }
 
  /**
   * Start capturing from config.source. Call from a click/tap handler.
   * @param {{loop?: boolean}} opts loop=false if you'll call update() yourself.
   */
  async start({ loop = true } = {}) {
    await this._ensureContext();
    // Raw signal: browser voice processing would distort level readings.
    const audio = { echoCancellation: false, noiseSuppression: false, autoGainControl: false };
    let stream;
    try {
      if (this.config.source === 'tab') {
        // Chrome needs video:true for the picker; the user must tick "share audio".
        stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio });
        if (!stream.getAudioTracks().length) {
          stream.getTracks().forEach((t) => t.stop());
          throw new Error('No audio was shared. Pick a tab and turn on "Share tab audio".');
        }
      } else {
        stream = await navigator.mediaDevices.getUserMedia({ audio });
      }
    } catch (err) {
      this._emit('error', err);
      throw err;
    }
    this._attach(this.ctx.createMediaStreamSource(stream), stream);
    if (loop) this._startLoop();
    return this;
  }
 
  /** Analyse an <audio>/<video> element. Playback is kept audible. */
  async connectElement(el, { loop = true } = {}) {
    await this._ensureContext();
    // createMediaElementSource can only be called once per element.
    el.__soundUiNode ||= this.ctx.createMediaElementSource(el);
    el.__soundUiNode.connect(this.ctx.destination);
    this._attach(el.__soundUiNode, null);
    if (loop) this._startLoop();
    return this;
  }
 
  /** Analyse any existing Web Audio node (pass its context too). */
  connectNode(node, { loop = true } = {}) {
    this.ctx = node.context;
    this._attach(node, null);
    if (loop) this._startLoop();
    return this;
  }
 
  _attach(node, stream) {
    this._detach();
    const a = (this.analyser = this.ctx.createAnalyser());
    a.fftSize = this.config.fftSize;
    a.smoothingTimeConstant = this.config.analyserSmoothing;
    node.connect(a);
    this.sourceNode = node;
    this.stream = stream;
    this._bins = new Float32Array(a.frequencyBinCount);
    this.running = true;
    // End cleanly if the user stops sharing from the browser bar.
    stream?.getAudioTracks()[0]?.addEventListener('ended', () => this.stop());
  }
 
  _detach() {
    if (this.sourceNode && this.analyser) {
      try { this.sourceNode.disconnect(this.analyser); } catch { /* already gone */ }
    }
    this.stream?.getTracks().forEach((t) => t.stop());
    this.analyser = this.sourceNode = this.stream = null;
    this.running = false;
  }
 
  stop() {
    cancelAnimationFrame(this._raf);
    this._raf = 0;
    this._detach();
    this._env = 0;
    Object.assign(this.readout, { db: DB_FLOOR, raw: 0, level: 0 });
    this.readout.value = this._map(0);
  }
 
  async destroy() {
    this.stop();
    if (this.ctx && this.ctx.state !== 'closed') await this.ctx.close();
    this.ctx = null;
    this._listeners = {};
  }
 
  _startLoop() {
    cancelAnimationFrame(this._raf);
    const tick = (t) => {
      this._raf = requestAnimationFrame(tick);
      this.update(t / 1000);
    };
    this._raf = requestAnimationFrame(tick);
  }
 
  // ---------------------------------------------------------------- analysis
  /** Band level in dB, before gain. */
  measureDb() {
    const c = this.config;
    const a = this.analyser;
    const bins = this._bins;
    a.getFloatFrequencyData(bins);
 
    const n = bins.length;
    const hzPerBin = this.ctx.sampleRate / 2 / n;
    const [lowHz, highHz] = BANDS[c.band] || BANDS.full;
    const lo = clamp(Math.floor(lowHz / hzPerBin), 0, n - 1);
    const hi = clamp(Math.ceil(highHz / hzPerBin), lo, n - 1);
 
    if (c.bandMode === 'peak') {
      let m = -Infinity;
      for (let i = lo; i <= hi; i++) if (bins[i] > m) m = bins[i];
      return m;
    }
    // Sum in the power domain, not in dB.
    let sum = 0;
    for (let i = lo; i <= hi; i++) sum += 10 ** (bins[i] / 10);
    if (c.bandMode === 'average') sum /= hi - lo + 1;
    return 10 * Math.log10(sum);
  }
 
  _map(t) {
    const c = this.config;
    return c.outMin + clamp(t, 0, 1) * (c.outMax - c.outMin);
  }
 
  /**
   * Advance one frame. Called automatically by the internal loop; call it
   * yourself (with start({loop:false})) to sync with your own render loop.
   * @param {number} now seconds
   * @returns {number} mapped output value
   */
  update(now = performance.now() / 1000) {
    const c = this.config;
    const r = this.readout;
    const dt = this._lastTime ? clamp(now - this._lastTime, 0, 0.1) : 1 / 60;
    this._lastTime = now;
    if (!this.analyser || !c.enabled) return r.value;
 
    // Apply live config to the analyser (lil.gui-style: no onChange wiring needed).
    const a = this.analyser;
    const fft = FFT_SIZES.includes(+c.fftSize) ? +c.fftSize : 2048;
    if (a.fftSize !== fft) {
      a.fftSize = fft;
      this._bins = new Float32Array(a.frequencyBinCount);
    }
    const sm = clamp(c.analyserSmoothing, 0, 0.99);
    if (a.smoothingTimeConstant !== sm) a.smoothingTimeConstant = sm;
 
    // 1. Measure
    let db = this.measureDb() + c.gainDb;
    if (!Number.isFinite(db)) db = DB_FLOOR;
    db = Math.max(db, DB_FLOOR);
 
    // 2. dB window (manual or auto-tracking)
    if (c.autoRange) {
      const k = c.autoRangeSpeed * dt;
      this._ceil = Math.max(db, this._ceil - k);
      this._floor = clamp(Math.min(db, this._floor + k), -120, 0);
      if (this._ceil - this._floor < c.autoRangeMinSpan) {
        this._floor = this._ceil - c.autoRangeMinSpan;
      }
      c.minDb = Math.round(this._floor);
      c.maxDb = Math.round(this._ceil);
    } else {
      this._floor = c.minDb;
      this._ceil = c.maxDb;
    }
    const span = this._ceil - this._floor || 1e-6;
    const raw = clamp((db - this._floor) / span, 0, 1);
 
    // 3. Envelope: attack / sustain / release, frame-rate independent
    if (raw >= this._env) {
      this._env += (raw - this._env) * smoothCoef(dt, c.attack);
      this._sustainUntil = now + c.sustain;
    } else if (now >= this._sustainUntil) {
      this._env += (raw - this._env) * smoothCoef(dt, c.release);
    }
    const level = this._env;
 
    // 4. Output
    r.db = Math.round(db * 10) / 10;
    r.raw = raw;
    r.level = level;
    r.value = this._map(level);
    this._emit('update', r);
    return r.value;
  }
 
  // ---------------------------------------------------------------- GUI
  /**
   * Build controls in a lil.gui instance (or anything with the same
   * add/addFolder API). Returns the created folder.
   */
  addToGui(gui, title = 'Sound') {
    const root = gui.addFolder(title);
    const actions = {
      start: () => this.start().catch((e) => console.warn('[sound.ui]', e.message)),
      stop: () => this.stop(),
    };
    root.add(actions, 'start').name('Start listening');
    root.add(actions, 'stop').name('Stop');
 
    for (const [folderName, items] of Object.entries(schema)) {
      const folder = root.addFolder(folderName);
      for (const it of items) {
        const target = it.readonly ? this.readout : this.config;
        let ctrl;
        if (it.options) ctrl = folder.add(target, it.key, it.options);
        else if (typeof target[it.key] === 'boolean') ctrl = folder.add(target, it.key);
        else if (it.min !== undefined) ctrl = folder.add(target, it.key, it.min, it.max, it.step);
        else ctrl = folder.add(target, it.key);
 
        if (it.name) ctrl.name(it.name);
        if (it.listen || it.readonly) ctrl.listen();
        if (it.readonly) ctrl.disable();
        if (it.key === 'source') ctrl.onChange(() => this.running && actions.start());
      }
      if (folderName !== 'Readout' && folderName !== 'Input Range (dB)') folder.close();
    }
    return root;
  }
}
 
SoundUI.SoundUI = SoundUI;
SoundUI.FFT_SIZES = FFT_SIZES;
SoundUI.BANDS = BANDS;
SoundUI.defaults = defaults;
SoundUI.schema = schema;
return SoundUI;
});
