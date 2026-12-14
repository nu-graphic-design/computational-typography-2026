/* prosody web specimen
   - Lays out the type sections from the Figma frame in Figma pixels (x from the left margin,
     baselines from each section's top). CSS turns every number into calc(var(--s) * n),
     so the page stays exact at 1440 px and scales down below it.
   - Voice rules: volume -> weight (wght 300-700), pitch -> baseline (BSLN -500..500),
     sustain -> slant (slnt 0..-12).
   - Plays the Cavalry clips when they scroll into view. Clips start muted (browsers only
     autoplay silent video); each has a sound button, and only one plays sound at a time. */
(() => {
  'use strict';

  const INK = '#111111', OFF = '#FAF8F3', BLK = '#141414', WHITE = '#FFFFFF';
  const VAR = { L: [300, 0], R: [400, 0], M: [550, 0], B: [700, 0], Li: [300, -12], Ri: [400, -12], Bi: [700, -12], R6: [400, -6] };
  const METRICS = [['ascender', 711], ['x-height', 353], ['baseline', 0], ['descender', -358]];
  const SOFT = 0.35;
  const u = n => `calc(var(--s) * ${+n.toFixed(3)})`;

  // ---------------------------------------------------------------- measuring (scale-free)
  const probe = document.createElement('div');
  probe.style.cssText = 'position:absolute;left:-99999px;top:0;visibility:hidden;white-space:pre';
  document.body.appendChild(probe);

  const vs = (v, bsln = 0) => { const [w, s] = VAR[v]; return `"wght" ${w}, "slnt" ${s}, "BSLN" ${bsln}`; };
  const widthCache = new Map();
  function widthOf(text, v = 'R', feat = 'normal') {           // advance width per 1 px of font size
    const key = text + '|' + v + '|' + feat;
    if (widthCache.has(key)) return widthCache.get(key);
    const s = document.createElement('span');
    s.textContent = text;
    s.style.cssText = `font-family:Prosody;font-size:1000px;line-height:1;font-variation-settings:${vs(v)};font-feature-settings:${feat}`;
    probe.appendChild(s);
    const w = s.getBoundingClientRect().width / 1000;
    s.remove();
    widthCache.set(key, w);
    return w;
  }
  // where the baseline sits inside a line-height:1 box, as a fraction of the font size
  function baselineRatio(family) {
    const s = document.createElement('span');
    s.style.cssText = `position:absolute;font-family:${family};font-size:1000px;line-height:1`;
    s.innerHTML = 'x<i style="display:inline-block;width:0;height:0;vertical-align:baseline"></i>';
    probe.appendChild(s);
    const r = s.querySelector('i').offsetTop / 1000;
    s.remove();
    return r;
  }
  let RP = 0.72, RT = 0.9;

  // ---------------------------------------------------------------- drawing helpers (Figma px)
  function el(parent, tag, cls, css) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (css) e.style.cssText = css;
    parent.appendChild(e);
    return e;
  }
  /** prosody text with its baseline at (x, base). returns its width in Figma px. */
  function P(parent, text, x, base, size, v = 'R', o = {}) {
    const e = el(parent, 'span', 'pr');
    e.textContent = text;
    e.setAttribute('aria-hidden', 'true');
    const bsln = Math.max(-500, Math.min(500, o.bsln || 0));
    const extra = ((o.bsln || 0) - bsln) * size / 1000;             // beyond the axis range: shift the box
    const w = widthOf(text, v, o.feat || 'normal') * size;
    const left = o.anchor === 'center' ? x - w / 2 : x;
    e.style.cssText = `position:absolute;left:${u(left)};top:${u(base - extra - RP * size)};font-size:${u(size)};` +
      `font-variation-settings:${vs(v, bsln)};color:${o.color || INK};` +
      (o.feat ? `font-feature-settings:${o.feat};` : '') +
      (o.rotate ? `transform:rotate(${o.rotate}deg);transform-origin:0 ${RP * 100}%;` : '');
    P.last = e;
    return w;
  }
  /** Teachers text with its top-left at (x, y). */
  function T(parent, text, x, y, size, o = {}) {
    const e = el(parent, 'p', 'tx');
    e.textContent = text;
    e.style.cssText = `position:absolute;left:${u(x)};top:${u(y)};font-size:${u(size)};font-weight:${o.weight || 400};` +
      `line-height:${o.lh ? u(o.lh) : 1.2};color:${o.color || INK};opacity:${o.op ?? 1};` +
      (o.w ? `width:${u(o.w)};` : 'white-space:nowrap;') + (o.align ? `text-align:${o.align};` : '') +
      (o.ls ? `letter-spacing:${u(o.ls)};` : '');
    return e;
  }
  /** Teachers text with its baseline at (x, base). */
  function Tb(parent, text, x, base, size, o = {}) {
    return T(parent, text, x, base - RT * size, size, { ...o, lh: size });
  }
  function hline(parent, x, y, w, sw = 1.2, op = 1, o = {}) {
    el(parent, 'i', 'hl', `position:absolute;left:${u(x)};top:${u(y - sw / 2)};width:${u(w)};height:0;` +
      `border-top:${u(sw)} ${o.dash ? 'dashed' : 'solid'} ${o.color || INK};opacity:${op}`);
  }
  function measure(parent, x, w, base, size, o = {}) {
    const which = o.which || ['ascender', 'x-height', 'baseline', 'descender'];
    const op = o.op ?? SOFT, sw = o.sw ?? 1.2;
    for (const [n, v] of METRICS) {
      if (!which.includes(n)) continue;
      const y = base - v * size / 1000;
      const lw = o.labels ? (o.lw ?? 100) : 0;
      hline(parent, x + lw, y, w - lw, n === 'baseline' ? sw * 1.6 : sw, n === 'baseline' ? Math.min(1, op * 1.8) : op, { color: o.color });
      if (o.labels) T(parent, n, o.lx ?? x, y - 15 * .6, 15, { op: .75 });
    }
  }
  function svg(parent, x, y, w, h) {
    const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    s.setAttribute('viewBox', `0 0 ${w} ${h}`);
    s.setAttribute('aria-hidden', 'true');
    s.style.cssText = `position:absolute;left:${u(x)};top:${u(y)};width:${u(w)};height:${u(h)};overflow:visible`;
    parent.appendChild(s);
    return s;
  }
  function sv(s, tag, attrs) {
    const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    s.appendChild(e);
    return e;
  }
  const height = (sec, h) => { sec.style.height = u(h); };

  // ---------------------------------------------------------------- prosody lines (pitch / volume / sustain per word)
  const varFor = (vol, sus) => (vol < .34 ? 'L' : vol < .67 ? 'R' : 'B') + (sus > .5 ? 'i' : '');
  function lineWidth(words, size) {
    return words.reduce((a, [w, p, vol, sus]) => a + widthOf(w, varFor(vol, sus)) * size, 0) + size * .28 * (words.length - 1);
  }
  /** set words on one line; pitch rides the BSLN axis. fits into maxw like the specimen generator. */
  function prosodyLine(parent, words, x, base, maxw, size, riseK, o = {}) {
    const k = Math.min(1, maxw / lineWidth(words, size));
    const sz = size * k;
    let cx = x;
    words.forEach(([w, p, vol, sus], i) => {
      const v = varFor(vol, sus);
      cx += P(parent, w, cx, base, sz, v, { bsln: riseK * (p - .5) * 1000, color: o.fills ? o.fills[i] : o.color }) + sz * .28;
    });
    return sz;
  }

  // ---------------------------------------------------------------- sections
  // "words rise fall swell and tilt": each word acts out its verb, one after another, then they
  // settle back and go again (only while the line is on screen).
  function wordsLine() {
    const s = document.getElementById('wordsLine');
    height(s, 589);
    const words = [['words', .5, .5, .1], ['rise', .95, .5, .1], ['fall', .05, .5, .1], ['swell', .5, 1, .1], ['and', .45, .3, 0], ['tilt', .6, .5, 1]];
    const riseK = 1.1, size = 120;
    const sz = size * Math.min(1, 1240 / lineWidth(words, size));
    const acts = [];
    let cx = 0;
    for (const [w, p, vol, sus] of words) {
      const v = varFor(vol, sus);
      const [wg, sl] = VAR[v];
      const bsln = riseK * (p - .5) * 1000;
      cx += P(s, w, cx, 249, sz, v, { bsln }) + sz * .28;
      const e = P.last;
      e.classList.add('act');
      e.style.fontVariationSettings = '';
      const rest = { w: 400, sl: 0, b: 0 };
      const act = { w: wg, sl, b: bsln };
      if (w === 'words' || w === 'and') { Object.assign(rest, act); }
      acts.push({ e, rest, act, moves: w !== 'words' && w !== 'and' });
    }
    const put = (a, st) => { a.e.style.setProperty('--w', st.w); a.e.style.setProperty('--sl', st.sl); a.e.style.setProperty('--bsln', st.b); };
    acts.forEach(a => put(a, a.rest));
    let timers = [], running = false;
    const clear = () => { timers.forEach(clearTimeout); timers = []; };
    const cycle = () => {
      let t = 400;
      acts.filter(a => a.moves).forEach(a => { timers.push(setTimeout(() => put(a, a.act), t)); t += 900; });
      timers.push(setTimeout(() => acts.forEach(a => put(a, a.rest)), t + 2600));
      timers.push(setTimeout(cycle, t + 4200));
    };
    new IntersectionObserver(([en]) => {
      if (en.isIntersecting && !running) { running = true; cycle(); }
      else if (!en.isIntersecting && running) { running = false; clear(); acts.forEach(a => put(a, a.rest)); }
    }, { threshold: .5 }).observe(s);
  }

  function pairing() {
    const s = document.getElementById('pairing');
    T(s, 'display', 0, 0, 20, { weight: 600 });
    T(s, 'font pairing', 620, 0, 20, { weight: 600 });
    const base = 200;
    measure(s, 0, 1240, base, 150, { which: ['baseline', 'x-height'] });
    P(s, 'prosody', 0, base, 150, 'R');
    Tb(s, 'Teachers', 620, base, 150 * 353 / 520);
    T(s, 'I chose a typeface that complimented prosody with simplicity. I was attracted to Teachers for being a geometric sans typeface. It has a round thin o, and even strokes while maintaining a lighter weight so prosody can be more of a headline.',
      620, base + 90, 24, { w: 600, lh: 34 });
    height(s, 530);
  }

  function modes() {
    // one big "o" per setting, each under its own rule and number, the axis name over the row
    const s = document.getElementById('modes');
    const rows = [['weight', ['L', 'R', 'M', 'B'].map(v => [String(VAR[v][0]), v, 0])],
      ['baseline', [-500, -250, 0, 250, 500].map(b => [b > 0 ? '+' + b : String(b).replace('-', '\u2212'), 'R', b])],
      ['slant', ['R', 'R6', 'Ri'].map(v => [String(VAR[v][1]).replace('-', '\u2212') + '\u00b0', v, 0])]];
    const cw = 1240 / 5, gap = 28;
    const sz = Math.min(340, (cw - gap - 10) / widthOf('o', 'B'));
    const xh = 353 * sz / 1000;
    let y = 0;
    for (const [name, cells] of rows) {
      const lift = name === 'baseline' ? 500 * sz / 1000 : 0;          // room for the shifted o's
      Tb(s, name, 0, y + 44, 44, { weight: 600 });
      const rule = y + 66, lab = rule + 36;
      const base = lab + 34 + lift + xh;
      if (lift) hline(s, 0, base, 1240 - gap, 1, SOFT * .5);
      cells.forEach(([label, v, bs], i) => {
        const x = i * cw;
        hline(s, x, rule, cw - gap, 4, 1);
        Tb(s, label, x, lab, 22, { weight: 500 });
        P(s, 'o', x, base, sz, v, { bsln: bs });
      });
      y = base + lift + 70;
    }
    height(s, y - 30);
  }

  function waterfall() {
    const s = document.getElementById('waterfall');
    const text = 'big jazzy saxophones played very quick waltz motifs';
    const top = Math.floor((1240 - 90) / widthOf(text, 'R'));
    const sizes = [top, ...[56, 44, 34, 26, 20, 16, 12].filter(z => z < top - 4)];
    let yy = 0;
    for (const sz of sizes) {
      yy += sz * .78 + 22;
      measure(s, 0, 1240, yy, sz, { which: ['baseline', 'x-height'], op: SOFT * .9, sw: 1 });
      T(s, `${sz} px`, 0, yy - 15, 13, { op: .75 });
      P(s, text, 90, yy, sz, 'R');
      yy += sz * .38 + 14;
    }
    // the e at three sizes on one baseline; its weight follows the scroll
    yy += 120;
    const cw = 1240 / 3, gap = 28, es = [];
    const big = Math.min(560, (cw - gap - 10) / widthOf('e', 'B'));
    const cells = [['small', Math.round(big * .32)], ['medium', Math.round(big * .6)], ['large', Math.round(big)]];
    const rule = yy + 66, lab = rule + 36, base = lab + 40 + 353 * big / 1000 + 20;
    cells.forEach(([name, sz], i) => {
      const x = i * cw;
      Tb(s, name, x, yy + 44, 44, { weight: 600 });
      hline(s, x, rule, cw - gap, 4, 1);
      Tb(s, `${sz} px`, x, lab, 22, { weight: 500 });
      P(s, 'e', x, base, sz, 'L'); es.push(P.last);
    });
    const wlab = T(s, 'weight 300', 0, base + 60, 22, { weight: 500 });
    height(s, base + 120);
    let raf = 0;
    const follow = () => {
      raf = 0;
      const r = s.getBoundingClientRect(), vh = innerHeight;
      const k = r.width / 1240;
      // the whole block (labels, e's, weight number), in screen px. The weight stays at 300 until
      // the block is fully on screen, then climbs to 700 as the block travels up to the top.
      const top = r.top + yy * k, h = (base + 80 - yy) * k;
      const start = vh * .92 - h, end = vh * .06;
      const p = Math.min(1, Math.max(0, (start - top) / Math.max(start - end, vh * .3)));
      const w = Math.round(300 + 400 * p);
      for (const e of es) e.style.fontVariationSettings = `"wght" ${w}, "BSLN" 0, "slnt" 0`;
      wlab.textContent = `weight ${w}`;
    };
    addEventListener('scroll', () => { if (!raf) raf = requestAnimationFrame(follow); }, { passive: true });
    addEventListener('resize', follow);
    follow();
  }

  const LETTERS = 'abcdefghijklmnopqrstuvwxyz'.split('');
  const FIGS_SYMS = '0123456789!"#$%&\'()*+,-./:;<=>?@[\\]^_`{|}~‘’“”'.split('');
  /** rows of glyphs on measure lines, wrapping to the width (as in the Figma glyph set) */
  function glyphRows(s, glyphs, y, size, o = {}) {
    const rowh = size * 1.45, base = y + size * .82, start = o.start ?? 110, w = o.w ?? 1240, x = o.x ?? 0;
    const rows = [[]];
    let cx = x + start;
    for (const g of glyphs) {
      const a = widthOf(g, 'R', o.feat) * size + size * .34;
      if (cx + a > x + w) { rows.push([]); cx = x + start; }
      rows[rows.length - 1].push([g, cx]); cx += a;
    }
    rows.forEach((row, r) => {
      const b = base + r * rowh;
      if (o.labels !== false) measure(s, r === 0 ? x : x + 100, r === 0 ? w : w - 100, b, size, { labels: r === 0, lx: x, sw: 1, op: SOFT * .8 });
      else measure(s, x + start - 10, w - start + 10, b, size, { which: ['baseline'], sw: 1, op: SOFT * .6 });
      for (const [g, gx] of row) P(s, g, gx, b, size, 'R', { feat: o.feat });
    });
    return rows.length * rowh;
  }
  function glyphs() {
    const s = document.getElementById('glyphs');
    T(s, 'letterforms', 0, 0, 24, { weight: 600 });
    glyphRows(s, LETTERS, 60.8, 130);
    T(s, 'figures + symbols', 0, 685.5, 24, { weight: 600 });
    glyphRows(s, FIGS_SYMS, 685.5 + 60.5, 100, { labels: false });
    T(s, 'stylistic alternates', 0, 1240.5, 24, { weight: 600 });
    [['quarter notes', '"ss02"', 3.7], ['eighth notes', '"ss03"', 417]].forEach(([lab, feat, gx]) => {
      T(s, lab, gx, 1301, 18);
      glyphRows(s, ['d', 'p'], 1501.5 - 130 * .82, 130, { x: gx, w: 373.3, start: 97, feat, labels: false });
    });
    height(s, 1620);
  }

  function inspector() {
    const s = document.getElementById('inspector');
    const size = 600, base = 470, w = 1240;
    measure(s, 0, w * .58, base, size, { op: SOFT * 1.4, labels: true });
    for (const [, v] of METRICS) T(s, String(v), w * .58 - 70, base - v * size / 1000 - 22, 15, { w: 70, align: 'right', op: .75 });
    P(s, 'g', w * .29, base, size, 'R', { anchor: 'center' });
    const rx = w * .64, rw = w - rx;
    T(s, 'weight', rx, 0, 20, { weight: 600 });
    ['L', 'R', 'M', 'B'].forEach((v, j) => {
      const cx = rx + j * rw / 4, b = 200;
      hline(s, cx, b, rw / 4 - 16, 1.5, .6);
      P(s, 'g', cx + 10, b, 130, v);
      T(s, String(VAR[v][0]), cx, b + 80, 16, { op: .8 });
    });
    T(s, 'slant', rx, 340, 20, { weight: 600 });
    ['R', 'R6', 'Ri'].forEach((v, j) => {
      const cx = rx + j * rw / 3, b = 540;
      hline(s, cx, b, rw / 3 - 16, 1.5, .6);
      P(s, 'g', cx + 14, b, 130, v);
      T(s, `${VAR[v][1]}°`, cx, b + 80, 16, { op: .8 });
    });
    height(s, 640);
  }

  function pen() {
    const s = document.getElementById('pen');
    const g = svg(s, 275, 0, 700, 330);
    const cx = 170, cy = 170, rad = Math.PI / 180;
    sv(g, 'ellipse', { cx, cy, rx: 120, ry: 78, fill: 'none', stroke: INK, 'stroke-width': 3, transform: `rotate(-31 ${cx} ${cy})` });
    sv(g, 'line', { x1: cx - 170, y1: cy, x2: cx + 170, y2: cy, stroke: INK, 'stroke-width': 1.2, 'stroke-dasharray': '5 5', opacity: .6 });
    sv(g, 'line', { x1: cx - Math.cos(31 * rad) * 170, y1: cy + Math.sin(31 * rad) * 170, x2: cx + Math.cos(31 * rad) * 170, y2: cy - Math.sin(31 * rad) * 170, stroke: INK, 'stroke-width': 1.5 });
    sv(g, 'path', { d: `M ${cx + 100} ${cy} C ${cx + 100} ${cy - 28} ${cx + 94} ${cy - 48} ${cx + 86} ${cy - 52}`, fill: 'none', stroke: INK, 'stroke-width': 1.5 });
    for (let i = 0; i < 28; i++) {
      const t = i / 28 * 2 * Math.PI, ex = 560 + 100 * Math.cos(t), ey = 170 + 100 * Math.sin(t);
      sv(g, 'ellipse', { cx: ex, cy: ey, rx: 24, ry: 24 * .65, fill: 'none', stroke: INK, 'stroke-width': 1.2, opacity: .7, transform: `rotate(-31 ${ex} ${ey})` });
    }
    T(s, '31°', 275 + cx + 132, cy - 60, 22, { weight: 600 });
    T(s, 'Calligraphic Pen', 0, 350, 24, { weight: 600, w: 1240, align: 'center' });
    T(s, 'angle 31° · roundness 65% · 12.5 pt', 0, 388, 18, { w: 1240, lh: 24, align: 'center' });
    height(s, 450);
  }

  // ---------------------------------------------------------------- application mockups
  function shadow(g, x, y, w, h, r, op, d) {
    [op * .5, op * .8, op].forEach((o, k) => sv(g, 'rect', { x: x + d - k * 3, y: y + d - k * 3, width: w, height: h, rx: r, fill: '#000', opacity: o / 2 }));
  }
  function book(s, x, y, w, h) {
    const g = svg(s, 0, 0, 1240, 560);
    shadow(g, x, y, w, h, 8, .3, 18);
    sv(g, 'rect', { x: x - 10, y: y - 8, width: w + 20, height: h + 16, rx: 10, fill: INK });
    sv(g, 'path', { d: `M ${x} ${y} L ${x + w / 2 - 6} ${y + 10} C ${x + w / 2} ${y + h * .4} ${x + w / 2} ${y + h * .6} ${x + w / 2 - 6} ${y + h - 10} L ${x} ${y + h} Z`, fill: OFF });
    sv(g, 'path', { d: `M ${x + w} ${y} L ${x + w / 2 + 6} ${y + 10} C ${x + w / 2} ${y + h * .4} ${x + w / 2} ${y + h * .6} ${x + w / 2 + 6} ${y + h - 10} L ${x + w} ${y + h} Z`, fill: OFF });
    sv(g, 'rect', { x: x + w / 2 - 24, y: y + 10, width: 48, height: h - 20, fill: '#000', opacity: .07 });
    const st = { fill: 'none', stroke: INK, 'stroke-width': 3 };
    sv(g, 'circle', { cx: x + w * .36, cy: y + h * .2, r: 44, ...st });
    sv(g, 'ellipse', { cx: x + w * .23, cy: y + h * .7, rx: w * .17, ry: h * .1, ...st });
    for (const [px, py, r] of [[.16, .7, 26], [.28, .72, 18], [.22, .66, 14]]) sv(g, 'ellipse', { cx: x + w * px, cy: y + h * py, rx: r, ry: r * .45, ...st, 'stroke-width': 2 });
    sv(g, 'path', { d: `M ${x + w * .08} ${y + h * .88} C ${x + w * .2} ${y + h * .84} ${x + w * .3} ${y + h * .9} ${x + w * .42} ${y + h * .86}`, ...st, 'stroke-width': 2, 'stroke-linecap': 'round' });
    const rx = x + w / 2 + 50, rw = w / 2 - 100;
    T(s, 'Bear knocked on the door and called up to the window:', rx, y + h * .1, 22, { w: rw, lh: 30 });
    prosodyLine(s, [['wake', .7, .8, .1], ['up,', 1, 1, .2], ['sleepy!', .8, 1, .9]], rx, y + h * .42, rw, 110, .6);
    T(s, 'Owl rolled over under the blanket and gave a', rx, y + h * .52, 22, { w: rw, lh: 30 });
    prosodyLine(s, [['looooong', .3, .4, 1], ['yawn.', .1, .2, .7]], rx, y + h * .8, rw, 90, .6);
    T(s, '11', x + w * .75 - 20, y + h - 40, 14, { w: 40, align: 'center' });
  }
  function sheet(s, x, y, w, h) {
    const g = svg(s, 0, 0, 1240, 1600);
    sv(g, 'line', { x1: x + w / 2, y1: y + h * .9, x2: x + w / 2, y2: y + h + 140, stroke: INK, 'stroke-width': 8, 'stroke-linecap': 'round' });
    sv(g, 'line', { x1: x + w / 2, y1: y + h + 140, x2: x + w / 2 - 120, y2: y + h + 190, stroke: INK, 'stroke-width': 6, 'stroke-linecap': 'round' });
    sv(g, 'line', { x1: x + w / 2, y1: y + h + 140, x2: x + w / 2 + 120, y2: y + h + 190, stroke: INK, 'stroke-width': 6, 'stroke-linecap': 'round' });
    sv(g, 'rect', { x: x - 16, y: y + h * .86, width: w + 32, height: 22, rx: 6, fill: INK });
    const hh = h * .88;
    shadow(g, x, y, w, hh, 2, .25, 12);
    sv(g, 'rect', { x, y, width: w, height: hh, rx: 2, fill: WHITE });
    T(s, 'Lullaby', x, y + 34, 30, { weight: 600, w, align: 'center' });
    T(s, 'words set in prosody', x, y + 74, 15, { w, align: 'center' });
    const sylls = [['hush', .4, .3, .6], ['lit', .6, .4, 0], ['tle', .5, .3, 0], ['ba', .8, .8, .1], ['by,', .3, .4, .9],
      ['don’t', .5, .5, 0], ['say', .7, .6, .2], ['a', .4, .3, 0], ['word', .2, .4, 1]];
    const gp = 13;
    [sylls.slice(0, 5), sylls.slice(5)].forEach((chunk, k) => {
      const sy = y + 150 + k * hh * .4;
      for (let i = 0; i < 5; i++) sv(g, 'line', { x1: x + 30, y1: sy + i * gp, x2: x + w - 30, y2: sy + i * gp, stroke: INK, 'stroke-width': 1.2 });
      sv(g, 'line', { x1: x + 30, y1: sy, x2: x + 30, y2: sy + 4 * gp, stroke: INK, 'stroke-width': 1.2 });
      sv(g, 'line', { x1: x + w - 30, y1: sy, x2: x + w - 30, y2: sy + 4 * gp, stroke: INK, 'stroke-width': 1.2 });
      chunk.forEach(([syl, p, v, su], i) => {
        const nx = x + 80 + i * (w - 130) / chunk.length, ny = sy + 4 * gp - p * 4 * gp;
        sv(g, 'ellipse', { cx: nx, cy: ny, rx: gp * .62, ry: gp * .45, fill: INK, transform: `rotate(-20 ${nx} ${ny})` });
        sv(g, 'line', { x1: nx + gp * .55, y1: ny - 2, x2: nx + gp * .55, y2: ny - gp * 3.2, stroke: INK, 'stroke-width': 2 });
        P(s, syl, nx - 10, sy + 4 * gp + 70 - p * 30, 40, varFor(v, su));
      });
    });
    T(s, '1', x, y + hh - 34, 13, { w, align: 'center' });
  }
  function rng(seed) {                                    // small seeded random, so the poster is the same every load
    return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  }
  function poster(s, x, y, w, h) {
    const g = svg(s, 0, 0, 1240, 1600);
    shadow(g, x, y, w, h, 2, .35, 16);
    sv(g, 'rect', { x, y, width: w, height: h, fill: BLK });
    const r = rng(4), cx0 = x + w * .3, cx1 = x + w * .95;
    const pick = a => a[Math.floor(r() * a.length)];
    for (let k = 0; k < 10; k++) {
      const y0 = y + h * .1 + k * h * .062;
      const curve = t => y0 + h * .05 - h * .04 * Math.pow(Math.sin(t * Math.PI), .7);
      for (let j = 0; j < 5; j++) {
        const pts = [];
        for (let i = 0; i <= 24; i++) { const t = i / 24; pts.push(`${(cx0 + (cx1 - cx0) * t).toFixed(1)},${(curve(t) + j * 3.2).toFixed(1)}`); }
        sv(g, 'polyline', { points: pts.join(' '), fill: 'none', stroke: OFF, 'stroke-width': 1.1 });
      }
      for (let n = 0; n < 4; n++) {
        const t = .05 + r() * .9, px = cx0 + (cx1 - cx0) * t, py = curve(t) + pick([-4, 0, 3.2, 6.4, 9.6, 12.8]);
        const note = pick(['o.quarter', 'd.quarter', 'p.quarter', 'o', 'd']);
        P(s, note[0], px, py + 14, 44, 'R', { color: OFF, feat: note.length > 1 ? '"ss02"' : undefined });
      }
    }
    for (const [gx, gy] of [[.08, .35], [.16, .5], [.12, .2]]) P(s, 'd', x + w * gx, y + h * gy, 34, 'R', { color: OFF, feat: '"ss03"' });
    prosodyLine(s, [['sing', .6, .4, 0], ['it', .3, .3, 0], ['loud,', .9, 1, .1], ['hold', .4, .5, .9], ['it', .2, .3, .2], ['long.', .5, .4, 1]],
      x + w * .3, y + h * .84, w * .62, 44, .5, { color: OFF });
  }
  // photo mockups (images), placed in Figma px like everything else
  function img(parent, src, alt, x, y, w, h, cls = '') {
    const e = el(parent, 'img', 'app-img ' + cls);
    e.src = src; e.alt = alt; e.loading = 'lazy'; e.decoding = 'async';
    e.style.cssText = `position:absolute;left:${u(x)};top:${u(y)};width:${u(w)};height:${u(h)}`;
    return e;
  }
  function apps() {
    const s = document.getElementById('apps');
    // two matching frames side by side: the picture book and the sheet-music photo
    const gap = 30, fw = (1240 - gap) / 2, fh = fw * 1300 / 1400;          // frame matches the photo, so the whole score shows
    const book = el(s, 'div', 'app-frame', `left:0;top:0;width:${u(fw)};height:${u(fh)}`);
    const bw = fw - 40, bh = bw * 1714 / 2325;
    img(book, 'media/picture-book-mockup.webp', 'open picture book: the boy lept up into the night sky, set in prosody', 20, (fh - bh) / 2, bw, bh);
    T(s, 'picture book', 0, fh + 18, 18, { op: .8 });
    const sheet = el(s, 'div', 'app-frame', `left:${u(fw + gap)};top:0;width:${u(fw)};height:${u(fh)}`);
    img(sheet, 'media/sheet-music-photo.jpg', 'photo of a sheet-music score with its lyrics set in prosody', 0, 0, fw, fh, 'app-photo');
    T(s, 'sheet music', fw + gap, fh + 18, 18, { op: .8 });
    height(s, fh + 70);
  }

  // ---------------------------------------------------------------- video
  // Chrome, Edge and Firefox play VP9 WebM with a real alpha channel. Safari can't show WebM alpha,
  // so it gets the H.264 MP4, which was flattened onto the same #FFF96A yellow and looks the same here.
  const isSafari = /^((?!chrome|android|crios|fxios|edg).)*safari/i.test(navigator.userAgent);
  function pickSource(v) {
    if (v.src || !(v.dataset.webm || v.dataset.mp4)) return;
    const webmOK = !isSafari && v.canPlayType('video/webm; codecs="vp9"');
    v.src = webmOK && v.dataset.webm ? v.dataset.webm : v.dataset.mp4;
  }

  const allVideos = () => [document.getElementById('heroSong'), ...document.querySelectorAll('video[data-clip]')];
  function setButton(btn, on) {
    if (!btn) return;
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    btn.setAttribute('aria-label', on ? 'sound off' : 'sound on');
  }
  // ---- sound follows the scroll ----
  // Whichever animation fills most of the screen plays its music; the others go quiet.
  // Browsers only allow sound after the visitor's first click / tap / key press, so until
  // then everything plays muted and the sound comes in on that first interaction.
  const SOUND = { on: true, entries: [], active: null };
  function addSound(entry) {
    entry.ratio = 0; SOUND.entries.push(entry);
    new IntersectionObserver(([e]) => { entry.ratio = e.isIntersecting ? e.intersectionRatio : 0; direct(); },
      { threshold: [0, .2, .4, .5, .6, .8, 1] }).observe(entry.area);
    entry.btn.addEventListener('click', () => {
      if (SOUND.active === entry && entry.playing()) { SOUND.on = false; direct(); }
      else { SOUND.on = true; direct(entry); }
    });
  }
  function direct(force) {
    let best = force || null;
    if (!best) for (const e of SOUND.entries) if (e.ratio >= .5 && (!best || e.ratio > best.ratio)) best = e;
    for (const e of SOUND.entries) if (e !== best) e.off();
    SOUND.active = best;
    if (best && SOUND.on) best.on(); else if (best) best.off();
  }
  function muteOthers() { SOUND.on = false; direct(); }        // e.g. the live demo starts listening
  for (const ev of ['pointerdown', 'keydown', 'touchstart'])
    window.addEventListener(ev, function unlock() {
      for (const x of ['pointerdown', 'keydown', 'touchstart']) window.removeEventListener(x, unlock, true);
      setTimeout(() => { if (SOUND.on) direct(); }, 0);
    }, true);

  function hero() {
    const v = document.getElementById('heroVideo');
    const staff = document.querySelector('.hero-staff');
    // the poster's own staff lines (in its 1400 x 1560 canvas (the 1134 x 1472 poster, padded so no letter is clipped)), carried on across the whole page
    for (const y of [411, 467, 522, 578, 633, 1041, 1097, 1152, 1208, 1263]) el(staff, 'i', '', `top:calc(var(--ph) * ${y + 44} / 1560)`);
    pickSource(v);
    // "Lover Girl" plays from a separate audio file that starts with the poster (the render's audio
    // is the same song from 0:00). It plays full while the letters land, then softens and keeps
    // going quietly under the page instead of fading out. The video itself stays muted.
    const song = document.getElementById('heroSong');
    const btn = document.getElementById('heroSound');
    const LOUD = 1, SOFT_VOL = 0.22, SOFTEN_AT = 6.6, SOFTEN_FOR = 2.5;
    let ramp = 0;
    const soften = () => {
      cancelAnimationFrame(ramp);
      const step = () => {
        const t = song.currentTime;
        const k = Math.min(1, Math.max(0, (t - SOFTEN_AT) / SOFTEN_FOR));
        song.volume = LOUD + (SOFT_VOL - LOUD) * k;
        if (k < 1 && !song.paused) ramp = requestAnimationFrame(step);
      };
      ramp = requestAnimationFrame(step);
    };
    let started = false;
    addSound({
      area: document.getElementById('hero'), btn,
      playing: () => !song.paused,
      on() {
        if (!song.paused) return;
        if (!started) { v.currentTime = 0; song.currentTime = 0; song.volume = LOUD; v.play().catch(() => {}); }
        else song.volume = SOFT_VOL;
        song.play().then(() => { started = true; setButton(btn, true); soften(); })
          .catch(() => setButton(btn, false));
      },
      off() { if (!song.paused) song.pause(); setButton(btn, false); },
    });
    v.play().catch(() => {});
  }

  function clips() {
    const io = new IntersectionObserver(entries => {
      for (const e of entries) {
        const v = e.target;
        if (e.isIntersecting) { pickSource(v); v.play().catch(() => {}); }
        else v.pause();
      }
    }, { threshold: .25 });
    for (const v of document.querySelectorAll('video[data-clip]')) {
      io.observe(v);
      const row = v.closest('.clip-full');
      const btn = row && row.querySelector('.note-btn');
      if (!btn) continue;
      setButton(btn, false);
      addSound({
        area: row, btn,
        playing: () => !v.muted && !v.paused,
        on() {
          if (!v.muted && !v.paused) return;
          v.muted = false; setButton(btn, true);
          v.play().catch(() => { v.muted = true; setButton(btn, false); v.play().catch(() => {}); });
        },
        off() { v.muted = true; setButton(btn, false); },
      });
    }
  }

  function demo() {
    // the live prosody.html: when it starts listening, quiet the page so the mic hears only you
    const f = document.getElementById('demoFrame');
    f.addEventListener('load', () => {
      let d; try { d = f.contentDocument; } catch (e) { return; }
      const b = d && d.getElementById('listen');
      if (b) b.addEventListener('click', () => muteOthers());
    });
  }

  // ---------------------------------------------------------------- go
  hero();
  clips();
  demo();
  Promise.all([document.fonts.load('400 100px Prosody'), document.fonts.load('400 100px Teachers'), document.fonts.load('600 100px Teachers')])
    .then(() => document.fonts.ready)
    .then(() => {
      RP = baselineRatio('Prosody');
      RT = baselineRatio('Teachers');
      wordsLine(); pairing(); modes(); waterfall(); glyphs(); inspector(); apps();
      document.documentElement.classList.add('ready');
    });
})();
