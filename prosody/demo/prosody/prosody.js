/* Prosody control panel
 * ------------------------------------------------------------------
 * Three voice signals, each 0..1:
 *   pitch   - detected voice pitch, placed between "low Hz" and "high Hz"
 *   volume  - loudness, from Andrea's sound.ui (sound.level)
 *   sustain - how long one sound has been held ("ahhhh"): 0 for normal
 *             syllables, rising once a steady sound lasts past ~0.3 s
 *
 * "start listening" opens the mic (sound.ui) and the browser's speech
 * recognition together. Words are typed out as you say them, and each word
 * keeps the voice it was said with: its average pitch, its loudest moment
 * and its longest held sound. Recognition lags the audio a little, so a word
 * takes the audio from LAG seconds before it appeared up to LAG before the
 * next word appeared; the newest word stays open while you keep talking, so
 * holding "ahhhh" keeps slanting it.
 *
 * The page opens on DEFAULT_TEXT. Until a word is recognised, the text that is
 * already there (the default or typed text) follows the mic live, word by word,
 * so the demo works in browsers with no speech to text. The first recognised
 * words replace the default sentence.
 *
 * The axes are read from the font itself (its fvar table), so the panel
 * always matches the Fontra build: Prosody[wght,BSLN,slnt].ttf has
 *   wght  Weight    300 .. 700   (default 400)
 *   BSLN  Baseline -500 .. 500   (default 0, font units: moves the letter up/down)
 *   slnt  Slant    -12 .. 0      (default 0, negative leans right)
 * Fixed mapping: pitch -> BSLN, volume -> wght, sustain -> slnt. The text is
 * live text: every letter is a <span> with its own font-variation-settings,
 * so the browser draws the real interpolated outlines from the font.
 * The size slider sets one font-size for the whole sentence.
 * ------------------------------------------------------------------ */
(() => {
'use strict';

const $ = (id) => document.getElementById(id);
const clamp = (v, lo = 0, hi = 1) => (v < lo ? lo : v > hi ? hi : v);
const lerp = (a, b, t) => a + (b - a) * t;
const ease = (dt, tau) => (tau <= 0 ? 1 : 1 - Math.exp(-dt / tau));
const SVGNS = 'http://www.w3.org/2000/svg';
const FAMILY = 'Prosody';

// ---------------------------------------------------------------- settings
const DEFAULTS = {
  layout: { size: 150, lineHeight: 1.7, tracking: 0.02 },
  input: { pitchLow: 90, pitchHigh: 380, sustainFull: 1.5, gate: 0.08, loudAbove: 40 },
};
const SUSTAIN_START = 0.3; // seconds: a held sound shorter than this is a normal syllable (no slant)
const LAG = 0.4;           // seconds the speech recogniser runs behind the audio
// fixed mapping: pitch moves the baseline, volume sets the weight, sustain sets the slant.
// min/max are the axis values at the low/quiet/short and high/loud/long ends.
const MAP = {
  BSLN: { source: 'pitch',   min: -350, max: 350, name: 'baseline' },
  wght: { source: 'volume',  min: 300,  max: 700, name: 'weight' },
  slnt: { source: 'sustain', min: 0,    max: -12, name: 'slant' },
};
// signal shown before listening starts, so the sentence sits at rest
const IDLE = { pitch: 0.5, volume: 0.25, sustain: 0 };
// values set by dragging the baseline / weight / slant sliders; they hold every letter
// until the next "start listening", when the voice takes over again
const OVR = {};

const DEFAULT_TEXT = 'big jazzy saxophones played very quick waltz motifs';
const KEY = 'prosody-panel-v5', OLD_KEY = 'prosody-panel-v4'; // v4's settings carry over, its text does not
const S = structuredClone(DEFAULTS);
let savedVoices = [];
try {
  const now = JSON.parse(localStorage.getItem(KEY) || 'null');
  const saved = now || JSON.parse(localStorage.getItem(OLD_KEY) || 'null');
  if (saved) {
    Object.assign(S.layout, saved.layout);
    Object.assign(S.input, saved.input);
    if (now && typeof now.text === 'string') $('text').value = now.text;
    savedVoices = now && Array.isArray(now.voices) ? now.voices : [];
  }
} catch { /* storage blocked: use defaults */ }
if (!$('text').value.trim()) { $('text').value = DEFAULT_TEXT; savedVoices = []; }
let saveTimer = 0;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify({ ...S, text: $('text').value, voices: words.map((w) => (w.typed ? null : w.sig)) }));
      const { minDb, maxDb, band, bandMode, gainDb, autoRange, attack, sustain, release } = soundConfig;
      localStorage.setItem(KEY + '-sound', JSON.stringify({ minDb, maxDb, band, bandMode, gainDb, autoRange, attack, sustain, release }));
    } catch { /* ignore */ }
  }, 300);
}

// ---------------------------------------------------------------- sound (Andrea's sound.ui)
const soundConfig = {
  band: 'mid',      // voice lives in 250–4000 Hz
  bandMode: 'average',
  minDb: -72,
  maxDb: -32,
  attack: 0.02,
  release: 0.25,
  outMin: 0,
  outMax: 1,
};
try {
  const saved = JSON.parse(localStorage.getItem(KEY + '-sound') || localStorage.getItem(OLD_KEY + '-sound') || 'null');
  if (saved) Object.assign(soundConfig, saved);
} catch { /* ignore */ }
const sound = new SoundUI(soundConfig);
const gui = new lil.GUI({ title: 'sound.ui' });
sound.addToGui(gui);
gui.onChange(() => save());
sound.on('error', (e) => toast(e.message));

// ---------------------------------------------------------------- pitch detection
// Normalised autocorrelation on the analyser's waveform. Returns Hz or -1.
let timeBuf = null;
function detectPitch() {
  const a = sound.analyser;
  if (!a) return -1;
  if (!timeBuf || timeBuf.length !== a.fftSize) timeBuf = new Float32Array(a.fftSize);
  a.getFloatTimeDomainData(timeBuf);
  const buf = timeBuf, n = buf.length, sr = sound.ctx.sampleRate;
  let rms = 0;
  for (let i = 0; i < n; i++) rms += buf[i] * buf[i];
  if (Math.sqrt(rms / n) < 0.0008) return -1; // near silence
  const minLag = Math.floor(sr / 700), maxLag = Math.min(Math.floor(sr / 60), (n >> 1) - 1);
  const W = n - maxLag;
  let best = -1, bestLag = -1;
  const corr = new Float32Array(maxLag + 2);
  for (let lag = minLag; lag <= maxLag + 1; lag++) {
    let s = 0, e1 = 0, e2 = 0;
    for (let i = 0; i < W; i++) {
      const x = buf[i], y = buf[i + lag];
      s += x * y; e1 += x * x; e2 += y * y;
    }
    corr[lag] = s / (Math.sqrt(e1 * e2) || 1);
  }
  // first strong peak (avoids octave-down errors), else the global best
  for (let lag = minLag + 1; lag <= maxLag; lag++) {
    const c = corr[lag];
    if (c > corr[lag - 1] && c >= corr[lag + 1]) {
      if (c > 0.9) { best = c; bestLag = lag; break; }
      if (c > best) { best = c; bestLag = lag; }
    }
  }
  if (best < 0.5 || bestLag < 0) return -1;
  const y0 = corr[bestLag - 1], y1 = corr[bestLag], y2 = corr[bestLag + 1];
  const shift = (y0 - y2) / (2 * (y0 - 2 * y1 + y2) || 1);
  return sr / (bestLag + clamp(shift, -0.5, 0.5));
}

// ---------------------------------------------------------------- voice signals
const sig = { ...IDLE };
const readout = { hz: 0, db: null, held: 0 };
let listening = false;
let hold = 0, gap = 0, noteHz = 0, voiced = false;

// volume is measured against the room: the quietest level heard recently is the
// floor (it creeps up slowly, drops at once), and "loud" is loudAbove dB over it.
// That way any mic, loud or quiet, gives the same 0..1 range.
let floorDb = null, env = 0;
function roomVolume(dt) {
  const db = sound.readout.db;
  if (!Number.isFinite(db) || db <= -159) return env;
  floorDb = floorDb == null ? db : Math.min(db, floorDb + 1.5 * dt);
  const raw = clamp((db - floorDb - 4) / Math.max(6, S.input.loudAbove));
  env += (raw - env) * ease(dt, raw > env ? 0.02 : 0.25);
  return env;
}

function micSignals(dt) {
  const vol = roomVolume(dt);
  const hz = detectPitch();
  voiced = vol > S.input.gate && hz > 0;
  readout.db = sound.readout.db;
  if (voiced) {
    readout.hz = hz;
    const t = clamp(Math.log(hz / S.input.pitchLow) / Math.log(S.input.pitchHigh / S.input.pitchLow));
    sig.pitch += (t - sig.pitch) * ease(dt, 0.06);
    // sustain: one steady sound. Stay within 2.5 semitones of the held note
    // (the note may drift slowly); a new note starts the count again.
    if (noteHz && Math.abs(12 * Math.log2(hz / noteHz)) < 2.5) {
      hold += dt;
      noteHz *= Math.pow(hz / noteHz, ease(dt, 0.5));
    } else { noteHz = hz; hold = 0; }
    gap = 0;
  } else {
    // a tiny dropout (< 0.08 s) does not break a held sound; a consonant does
    gap += dt;
    if (gap > 0.08) { noteHz = 0; hold = 0; }
  }
  sig.volume = vol;
  readout.held = hold;
  sig.sustain = clamp((hold - SUSTAIN_START) / Math.max(0.1, S.input.sustainFull - SUSTAIN_START));
}

function idleSignals(dt) {
  voiced = false;
  for (const k in IDLE) sig[k] += (IDLE[k] - sig[k]) * ease(dt, 0.4);
  readout.db = null;
}

// the last few seconds of voice, so each word can look back at how it was said
const history = [];
function pushHistory(now) {
  history.push({ t: now, pitch: sig.pitch, volume: sig.volume, sustain: sig.sustain, hold, voiced });
  while (history.length && history[0].t < now - 20) history.shift();
}

// ---------------------------------------------------------------- words
// words[k] = { appear: time it showed up in the transcript (null if typed), sig: its voice, done,
//              typed: not spoken, so it follows the mic live until speech is recognised }
let words = [];
const splitWords = (text) => text.split(/\s+/).filter(Boolean);

// keep words[] the same length as the text's words; new typed words have no voice
function syncWords(text, now) {
  const n = splitWords(text).length;
  if (words.length > n) words.length = n;
  while (words.length < n) words.push({ appear: listening ? now : null, sig: null, done: !listening, typed: !listening });
}

// voice of one word over [t0, t1]: average pitch, loudest moment, longest hold
function summarise(t0, t1) {
  let n = 0, p = 0, v = 0, su = 0;
  for (const f of history) {
    if (f.t <= t0 || f.t > t1) continue;
    v = Math.max(v, f.volume);
    su = Math.max(su, f.sustain);
    if (f.voiced) { p += f.pitch; n++; }
  }
  if (!n && v < 0.02) return null; // silence: leave the word at rest
  return { pitch: n ? p / n : IDLE.pitch, volume: v, sustain: su };
}

// the end of the sound going on at time t: if a held sound ("ahhhh") is
// running then, follow it until it stops, so the whole hold stays with its word
function holdEnd(t) {
  let i = history.findIndex((f) => f.t >= t);
  if (i < 0) return t;
  let end = history[i].t;
  if (!(history[i].hold > 0)) return end;
  for (i++; i < history.length && history[i].hold > 0 && history[i].hold >= history[i - 1].hold; i++) end = history[i].t;
  return end;
}

// give every spoken word that is still open its share of the audio.
// word k = from the end of word k-1 to the end of the sound it was recognised on
// (the newest word stays open until now, so you can keep holding it)
function stampWords(now) {
  let prevEnd = null, k = 0;
  while (k < words.length) {
    const w = words[k];
    if (w.appear == null) { prevEnd = null; k++; continue; }
    let j = k; // words that appeared together share their stretch of audio
    while (j + 1 < words.length && words[j + 1].appear === w.appear) j++;
    const newest = j === words.length - 1 && listening;
    const end = newest ? now : holdEnd(w.appear - LAG);
    const start = Math.max(prevEnd ?? -Infinity, w.appear - LAG - 1.2);
    if (!w.done) {
      // split the stretch before the recognition point evenly; a hold running past it
      // belongs to the last word of the group (the one being said when it was heard)
      const base = Math.min(end, w.appear - LAG);
      const span = Math.max(0, base - start) / (j - k + 1);
      for (let m = k; m <= j; m++) {
        const sm = summarise(start + span * (m - k), m === j ? end : start + span * (m - k + 1));
        if (sm) words[m].sig = sm;
        if (!newest && now - end > 0.5) words[m].done = true;
      }
    }
    prevEnd = end;
    k = j + 1;
  }
}

// typed words follow the voice live. Each word hears it WORD_DELAY later than the one before,
// so the voice runs through the sentence as a melody and every word keeps one style.
const WORD_DELAY = 0.09;
function followVoice(now, dt) {
  const live = listening && !heard;
  words.forEach((w, k) => {
    if (!w.typed || (!live && !w.sig)) return;
    let to = IDLE;
    if (live) {
      const t = now - k * WORD_DELAY;
      let i = history.length - 1;
      while (i > 0 && history[i].t > t) i--;
      const f = history[i] || IDLE;
      // in silence the pitch has no meaning, so the word comes back to the line
      to = { pitch: lerp(IDLE.pitch, f.pitch, clamp(f.volume / 0.15)), volume: f.volume, sustain: f.sustain };
    }
    w.sig = w.sig || { ...IDLE };
    for (const key in IDLE) w.sig[key] += (to[key] - w.sig[key]) * ease(dt, live ? (key === 'sustain' && to[key] < w.sig[key] ? 0.25 : 0.05) : 0.4);
  });
}

// axis value for a word: its voice signal mapped onto the axis's range
function axisValue(tag, s) {
  const m = MAP[tag];
  if (!m) return fontAxes.find((a) => a.tag === tag).def; // any other axis stays at its default
  return lerp(m.min, m.max, clamp(s[m.source]));
}

// ---------------------------------------------------------------- speech to text
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let rec = null, prefix = '', finalText = '';
let heard = false;    // speech to text has written something since "start listening"
let recFails = 0;     // errors in a row; give up after a few instead of restarting for ever
const isDefault = () => $('text').value.trim() === DEFAULT_TEXT;
const textBefore = () => (isDefault() && !heard ? '' : $('text').value.trim()); // spoken words replace the default sentence
function setText(text) {
  $('text').value = text; words = [];
  syncWords(text, performance.now() / 1000);
  for (const w of words) Object.assign(w, { appear: null, done: true, typed: true });
}
const noSpeechToText = () => toast('this browser isn’t writing your words, but the letters still follow your voice');
function setTranscript(interim) {
  const said = (finalText + ' ' + interim).replace(/\s+/g, ' ').trim().toLowerCase();
  if (!said) return;
  if (!heard && isDefault()) words = [];
  heard = true; recFails = 0;
  $('text').value = (prefix + ' ' + said).trim();
  syncWords($('text').value, performance.now() / 1000);
}
function startSpeech() {
  if (!SR) { noSpeechToText(); return; }
  recFails = 0;
  prefix = textBefore();
  finalText = '';
  rec = new SR();
  rec.lang = 'en-US';
  rec.continuous = true;
  rec.interimResults = true;
  rec.onresult = (e) => {
    let interim = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const r = e.results[i];
      if (r.isFinal) finalText += ' ' + r[0].transcript;
      else interim += ' ' + r[0].transcript;
    }
    setTranscript(interim);
  };
  rec.onerror = (e) => { if (e.error !== 'no-speech' && e.error !== 'aborted') recFails++; };
  // Chrome ends recognition after a pause; start it again while listening
  rec.onend = () => {
    if (!listening) return;
    if (recFails >= 3) { if (!heard) noSpeechToText(); return; }
    prefix = textBefore(); finalText = '';
    try { rec.start(); } catch { /* already starting */ }
  };
  try { rec.start(); } catch { noSpeechToText(); }
}
function stopSpeech() {
  if (rec) { rec.onend = null; try { rec.stop(); } catch {} rec = null; }
}

// ---------------------------------------------------------------- font
// opentype.js reads the axes (fvar), advance widths and kerning; the browser draws the letters.
let font = null, fontB64 = '', fontAxes = [], fontFace = null;
let asc = 0.8, desc = 0.2; // hhea ascent/descent as a share of the em, to find each letter's baseline

function bufToB64(buf) {
  const u = new Uint8Array(buf); let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
  return btoa(s);
}
function b64ToBuffer(b64) {
  const bin = atob(b64), u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return u.buffer;
}
async function setFont(buffer, name) {
  const f = opentype.parse(buffer);
  const face = new FontFace(FAMILY, buffer);
  await face.load();
  if (fontFace) document.fonts.delete(fontFace);
  document.fonts.add(face);
  fontFace = face; font = f; fontB64 = bufToB64(buffer);
  const upm = f.unitsPerEm, hh = f.tables.hhea;
  asc = hh.ascender / upm; desc = -hh.descender / upm;
  fontAxes = (f.tables.fvar?.axes || []).map((a) => ({
    tag: a.tag, name: (a.name?.en || a.tag).toLowerCase(),
    min: a.minValue, max: a.maxValue, def: a.defaultValue,
    step: a.maxValue - a.minValue > 50 ? 1 : 0.1,
  }));
  $('fontname').textContent = name;
  buildAxisPanel();
  built = '';
}

$('upload').onclick = () => $('fontfile').click();
$('fontfile').onchange = async (e) => {
  const f = e.target.files[0];
  if (!f) return;
  try { await setFont(await f.arrayBuffer(), f.name.replace(/\.[^.]+$/, '')); }
  catch (err) { toast('could not read that font: ' + err.message); }
};

// ---------------------------------------------------------------- layout + draw
const stage = $('type');
const wrapEl = document.createElement('div');
wrapEl.className = 'wrap';
stage.append(wrapEl);
let built = '', letters = [], lineEls = [], fit = 1;

// wrap at the neutral size (so lines don't jump while the voice changes size)
function wrap(text, maxW, base) {
  const k = base / font.unitsPerEm, track = S.layout.tracking * base;
  const adv = (ch) => font.charToGlyph(ch).advanceWidth * k + track;
  const lines = [];
  let index = 0;
  for (const para of text.split('\n')) {
    let line = [], w = 0;
    for (const word of para.split(/( +)/)) {
      if (!word) continue;
      const ww = [...word].reduce((s, c) => s + adv(c), 0);
      if (line.length && w + ww > maxW && word.trim()) {
        while (line.length && line[line.length - 1].ch === ' ') line.pop();
        lines.push(line); line = []; w = 0;
      }
      for (const ch of word) line.push({ ch, i: index++ });
      w += ww;
    }
    lines.push(line);
    index++; // the \n
  }
  return lines;
}

// rebuild the spans only when the text, width or base size changes
function build(text, W) {
  const key = text + '|' + Math.round(W) + '|' + S.layout.size + '|' + S.layout.tracking;
  if (key === built) return;
  built = key;
  const lines = wrap(text, (W - 80) / 1.25, S.layout.size);
  wrapEl.replaceChildren();
  letters = []; lineEls = [];
  // word number of every character in the text
  const wordOf = []; let wn = -1;
  for (let i = 0; i < text.length; i++) { if (/\S/.test(text[i]) && (i === 0 || /\s/.test(text[i - 1]))) wn++; wordOf[i] = wn; }
  for (const line of lines) {
    const el = document.createElement('div');
    el.className = 'line';
    let prev = null;
    for (const c of line) {
      const sp = document.createElement('span');
      sp.textContent = c.ch;
      const g = font.charToGlyph(c.ch);
      letters.push({ el: sp, i: c.i, w: wordOf[c.i], ch: c.ch, kern: prev ? font.getKerningValue(prev, g) / font.unitsPerEm : 0 });
      prev = g;
      el.append(sp);
    }
    if (!line.length) el.textContent = '​';
    wrapEl.append(el);
    lineEls.push(el);
  }
}

function draw(now) {
  if (!font) return;
  const text = $('text').value;
  const W = stage.clientWidth, H = stage.clientHeight;
  if (!W || !H) return;
  build(text, W);
  const base = S.layout.size;
  for (const L of lineEls) L.style.height = (S.layout.lineHeight * base) + 'px';
  if (lineEls.length) wrapEl.style.paddingTop = wrapEl.style.paddingBottom = (base * 0.3) + 'px';
  for (const lt of letters) {
    let s = words[lt.w]?.sig || IDLE; const ghost = false;
    if (OVR.pitch != null || OVR.volume != null || OVR.sustain != null) s = { ...s, ...OVR };
    const fs = base;
    const fvs = fontAxes.map((a) => `"${a.tag}" ${axisValue(a.tag, s).toFixed(1)}`).join(', ');
    const st = lt.el.style;
    st.fontSize = fs.toFixed(1) + 'px';
    st.fontVariationSettings = fvs;
    st.marginLeft = lt.kern ? (lt.kern * fs).toFixed(1) + 'px' : '';
    st.marginRight = (S.layout.tracking * base).toFixed(1) + 'px';
    st.opacity = ghost ? '0.16' : '';
    lt.fvs = fvs; lt.fs = fs; lt.ghost = ghost;
  }
  // shrink everything if a loud, high line would run off the page
  const target = Math.min(1, (W - 60) / (wrapEl.offsetWidth || 1), (H - 10) / (wrapEl.offsetHeight || 1));
  fit += (target - fit) * (target < fit ? 0.35 : 0.05);
  wrapEl.style.transform = `scale(${fit.toFixed(4)})`;
}

// ---------------------------------------------------------------- panel
// ---------------------------------------------------------------- panel
function makeCtl(parent, o) {
  const row = document.createElement('div');
  row.className = 'ctl ' + (o.cls || '');
  row.innerHTML = `<label>${o.label}</label><input type="range" min="${o.min}" max="${o.max}" step="${o.step}"><output></output>`;
  const input = row.querySelector('input'), out = row.querySelector('output');
  const refresh = (v = o.get()) => { input.value = v; out.textContent = o.fmt ? o.fmt(v) : v; };
  input.addEventListener('input', () => { o.set(+input.value); refresh(+input.value); save(); });
  refresh();
  parent.append(row);
  return { row, input, out, refresh };
}

const axisUI = {};
function buildAxisPanel() {
  $('axes').replaceChildren();
  for (const k in axisUI) delete axisUI[k];
  // one meter per mapped axis, in the order baseline, weight, slant
  for (const tag in MAP) {
    const meta = fontAxes.find((a) => a.tag === tag);
    if (!meta) continue;
    const m = MAP[tag];
    const fmt = meta.step < 1 ? (v) => v.toFixed(1) : (v) => String(Math.round(v));
    const col = document.createElement('div');
    col.className = 'axis';
    col.innerHTML = `<div class="axis-head"><span class="name">${m.name}</span><span class="src">${m.source}</span></div>`;
    const ui = { main: makeCtl(col, { label: '', min: 0, max: 1, step: 0.001, cls: 'main live', get: () => OVR[m.source] ?? sig[m.source], set: (v) => { OVR[m.source] = v; }, fmt: (v) => fmt(lerp(m.min, m.max, v)) }) };
    // the voice moves it while listening; drag it to set the axis by hand
    axisUI[tag] = ui;
    $('axes').append(col);
  }
}

const L = S.layout, I = S.input;
const globalsUI = [
  makeCtl($('g-layout'), { label: 'size', min: 30, max: 320, step: 1, get: () => L.size, set: (v) => { L.size = v; built = ''; }, fmt: (v) => v + 'px' }),
  makeCtl($('g-layout'), { label: 'line<br>height', min: 0.8, max: 3.5, step: 0.05, get: () => L.lineHeight, set: (v) => (L.lineHeight = v), fmt: (v) => v.toFixed(2) }),
  makeCtl($('g-layout'), { label: 'tracking', min: -0.1, max: 0.4, step: 0.005, get: () => L.tracking, set: (v) => { L.tracking = v; built = ''; }, fmt: (v) => v.toFixed(2) }),
  makeCtl($('g-input'), { label: 'loud<br>(dB over room)', min: 10, max: 60, step: 1, get: () => I.loudAbove, set: (v) => (I.loudAbove = v), fmt: (v) => v }),
  makeCtl($('g-input'), { label: 'low<br>(Hz)', min: 50, max: 400, step: 1, get: () => I.pitchLow, set: (v) => (I.pitchLow = v), fmt: (v) => v }),
  makeCtl($('g-input'), { label: 'high<br>(Hz)', min: 150, max: 1000, step: 1, get: () => I.pitchHigh, set: (v) => (I.pitchHigh = v), fmt: (v) => v }),
  makeCtl($('g-input'), { label: 'hold for<br>full slant', min: 0.5, max: 4, step: 0.05, get: () => I.sustainFull, set: (v) => (I.sustainFull = v), fmt: (v) => v.toFixed(2) + 's' }),
];
// sound.ui's own auto range can move min/max dB; keep our sliders in step
const dbCtls = [];

$('reset').onclick = () => {
  // clear the text and the voices it was said with
  // (if this browser isn't writing words, go back to the default sentence so there is something to move)
  setText(listening && !heard ? DEFAULT_TEXT : ''); prefix = ''; finalText = '';
  try { rec?.abort(); } catch {}
  save();
};
$('text').addEventListener('input', () => { syncWords($('text').value, performance.now() / 1000); save(); });
$('advanced').onclick = () => { document.body.classList.toggle('advanced'); $('advanced').classList.toggle('on'); };

// listening: mic (sound.ui) for pitch / volume / sustain, speech recognition for the words
$('listen').onclick = async () => {
  if (listening) {
    listening = false; stopSpeech(); sound.stop();
    words.forEach((w) => (w.done = true));
    syncListen(); save(); return;
  }
  try {
    floorDb = null; env = 0;
    for (const k in OVR) delete OVR[k];
    await sound.start();
    if (!$('text').value.trim()) setText(DEFAULT_TEXT);
    heard = false;
    listening = true;
    startSpeech();
  } catch (e) { toast(e.message || 'microphone blocked'); }
  syncListen();
};
function syncListen() {
  $('listen').classList.toggle('on', listening);
  $('listen').textContent = listening ? 'stop listening' : 'start listening';
}
// exports: the same letters as live SVG text, with the font embedded, so the
// SVG opens anywhere and the PNG matches the screen
function svgString() {
  const W = stage.clientWidth, H = stage.clientHeight, box = stage.getBoundingClientRect();
  const esc = (c) => c.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  let body = '';
  for (const lt of letters) {
    if (!lt.ch.trim()) continue;
    const r = lt.el.getBoundingClientRect();
    const fs = lt.fs * fit;
    // the span's box runs from ascent above the baseline to descent below it
    const y = r.top - box.top + (r.height * asc) / (asc + desc);
    body += `<text x="${(r.left - box.left).toFixed(2)}" y="${y.toFixed(2)}" font-size="${fs.toFixed(2)}" style="font-variation-settings: ${lt.fvs.replace(/"/g, "'")}"${lt.ghost ? ' opacity="0.16"' : ''}>${esc(lt.ch)}</text>\n`;
  }
  return `<svg xmlns="${SVGNS}" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<style>@font-face { font-family: ${FAMILY}; src: url(data:font/ttf;base64,${fontB64}); }
text { font-family: ${FAMILY}; font-kerning: none; fill: #000; }</style>
<rect width="${W}" height="${H}" fill="#fff"/>
${body}</svg>`;
}
function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
const fileName = () => 'prosody-' + ($('text').value.trim().split(/\s+/).slice(0, 3).join('-') || 'blank').replace(/[^\w-]/g, '');
$('svg').onclick = () => download(new Blob([svgString()], { type: 'image/svg+xml' }), fileName() + '.svg');
$('png').onclick = () => {
  const img = new Image(), scale = 2;
  img.onload = () => {
    const c = document.createElement('canvas');
    c.width = stage.clientWidth * scale; c.height = stage.clientHeight * scale;
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    c.toBlob((b) => download(b, fileName() + '.png'));
  };
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svgString());
};

let toastTimer = 0;
function toast(msg) {
  let t = $('toast');
  if (!t) { t = document.createElement('div'); t.id = 'toast'; document.body.append(t); }
  t.textContent = msg;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.remove(), 4000);
}


// ---------------------------------------------------------------- loop
let last = 0, meterT = 0;
function frame(ms) {
  requestAnimationFrame(frame);
  const now = ms / 1000;
  const dt = last ? clamp(now - last, 0, 0.1) : 1 / 60;
  last = now;

  if (listening && sound.running) micSignals(dt);
  else idleSignals(dt);
  pushHistory(now);
  stampWords(now);
  followVoice(now, dt);

  // live sliders follow the voice
  for (const tag in axisUI) axisUI[tag].main.refresh(OVR[MAP[tag].source] ?? sig[MAP[tag].source]);
  if (soundConfig.autoRange) dbCtls.forEach((c) => c.refresh());

  meterT += dt;
  if (meterT > 0.1) {
    meterT = 0;
    const live = listening;
    $('m-pitch').textContent = live && voiced ? Math.round(readout.hz) + ' Hz' : '–';
    $('m-volume').textContent = live && readout.db != null ? Math.round(readout.db) + ' dB' : '–';
    $('m-sustain').textContent = live ? readout.held.toFixed(1) + ' s' : '–';
  }
  draw(now);
}

syncWords($('text').value, 0);
words.forEach((w, k) => { w.sig = savedVoices[k] || null; w.done = true; w.typed = !w.sig; });

setFont(b64ToBuffer(window.PROSODY_FONT.base64), window.PROSODY_FONT.name)
  .catch((e) => toast('could not load Prosody: ' + e.message))
  .finally(() => requestAnimationFrame(frame));

// for testing from the console: Prosody.state, Prosody.sig
window.Prosody = { state: S, sig, sound, get words() { return words; }, get axes() { return fontAxes; } };
})();
