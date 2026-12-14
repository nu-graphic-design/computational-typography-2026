/* Design features: six panels, each a big glyph that acts out one rule of the type design.
   Outlines come from js/glyph-outlines.js (default instance, weight 400), drawn in font units
   with the baseline at y = 0 and y pointing down, so they sit exactly on the live text. */
(function () {
  const G = window.GLYPH_OUTLINES;
  const host = document.getElementById('features');
  if (!G || !host) return;
  const NS = 'http://www.w3.org/2000/svg';
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

  const mk = (parent, tag, attrs = {}, text) => {
    const e = document.createElementNS(NS, tag);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (text != null) e.textContent = text;
    parent && parent.appendChild(e);
    return e;
  };
  const d = (cmds, dx = 0) => cmds.map(k => k[0] === 'Z' ? 'Z' :
    k[0] + k.slice(1).map((v, i) => i % 2 ? -v : v + dx).join(' ')).join(' ');

  // outline + its points: squares on the curve, circles on the off-curve handles
  function points(g, cmds, dx = 0, o = {}) {
    const grp = mk(g, 'g', { class: 'ft-pts' });
    let px = 0, py = 0, start = null;
    const sq = (x, y) => mk(grp, 'rect', { x: x + dx - 7, y: -y - 7, width: 14, height: 14 });
    for (const k of cmds) {
      if (k[0] === 'M') { [px, py] = [k[1], k[2]]; start = [px, py]; sq(px, py); }
      else if (k[0] === 'L') { [px, py] = [k[1], k[2]]; sq(px, py); }
      else if (k[0] === 'Q') {
        mk(grp, 'path', { d: `M${px + dx} ${-py} L${k[1] + dx} ${-k[2]} L${k[3] + dx} ${-k[4]}`, class: 'ft-handle' });
        mk(grp, 'circle', { cx: k[1] + dx, cy: -k[2], r: 5.5 });
        [px, py] = [k[3], k[4]]; sq(px, py);
      } else if (k[0] === 'C') {
        mk(grp, 'path', { d: `M${px + dx} ${-py} L${k[1] + dx} ${-k[2]} M${k[3] + dx} ${-k[4]} L${k[5] + dx} ${-k[6]}`, class: 'ft-handle' });
        mk(grp, 'circle', { cx: k[1] + dx, cy: -k[2], r: 5.5 }); mk(grp, 'circle', { cx: k[3] + dx, cy: -k[4], r: 5.5 });
        [px, py] = [k[5], k[6]]; sq(px, py);
      }
    }
    return grp;
  }
  const glyphText = (g, ch, x = 0, cls = 'ft-glyph', feat) =>
    mk(g, 'text', { x, y: 0, class: cls, 'font-size': 1000, ...(feat ? { style: `font-feature-settings:${feat}` } : {}) }, ch);

  function panel(title, body, view) {
    const p = document.createElement('article');
    p.className = 'feat';
    const art = document.createElement('div'); art.className = 'feat-art';
    const svg = mk(art, 'svg', { viewBox: view.join(' '), preserveAspectRatio: 'xMidYMid meet', 'aria-hidden': 'true' });
    const txt = document.createElement('div'); txt.className = 'feat-text';
    txt.innerHTML = `<h3>${title}</h3><p>${body}</p>`;
    p.append(art, txt); host.appendChild(p);
    return { p, svg };
  }

  // each panel loops through phases (class names on the panel) while it is on screen
  function loop(p, phases) {
    let i = 0, t = 0, on = false;
    const step = () => {
      if (!on) return;
      const [cls, ms, fn] = phases[i];
      p.dataset.phase = cls; if (fn) fn();
      i = (i + 1) % phases.length;
      t = setTimeout(step, ms);
    };
    new IntersectionObserver(([e]) => {
      if (e.isIntersecting && !on) { on = true; i = 0; step(); }
      else if (!e.isIntersecting && on) { on = false; clearTimeout(t); }
    }, { threshold: .35 }).observe(p);
    if (reduce) p.dataset.phase = phases[phases.length > 1 ? 1 : 0][0];
  }

  // a viewBox (box aspect 1 : 1.05) that fits a font-unit box (y up) with some air round it
  const FIT = (x1, y1, x2, y2, pad = 50) => {
    const S = Math.max(x2 - x1, (y2 - y1) / 1.05) + 2 * pad, cx = (x1 + x2) / 2, cy = -(y1 + y2) / 2;
    return [cx - S / 2, cy - S * 1.05 / 2, S, S * 1.05];
  };

  // 1. o: the bowl is the trace of one broad pen at 31 degrees
  {
    const { p, svg } = panel('Calligraphic pen',
      'Every round letter is traced with a digital calligraphy pen held at 31°, 65% round. The nib leaves the bowl thickest along a 45° axis and thinnest across it, so o, b, d, p and q all lean the same way.',
      FIT(23, -4, 396, 357, 40));
    glyphText(svg, 'o');
    const nibs = mk(svg, 'g', { class: 'ft-nibs' });
    G.o.centre.filter((_, i) => i % 2 === 0).forEach(([x, y, th], i) => {
      const e = mk(nibs, 'ellipse', { cx: x, cy: -y, rx: 36, ry: 23, transform: `rotate(-31 ${x} ${-y})` });
      e.style.transitionDelay = `${i * 90}ms`;
    });
    loop(p, [['solid', 2200], ['trace', 3600], ['solid', 600]]);
  }

  // 3. t: every stroke ends in a straight cut; zoom into the top of the t
  {
    const { p, svg } = panel('Stroke ends',
      'To mimic note glyphs even more, some of the letterforms such as b, d, h, k, l, and t have a diagonal cut across the top, like connecting diagonal bars on some music notes.',
      FIT(15, 0, 266, 711, 60));
    glyphText(svg, 't');
    const marks = mk(svg, 'g', { class: 'ft-marks' });
    // square markers on the corners: on-curve points joined by straight lines
    let prev = null;
    for (const k of G.t.cmds) {
      if (k[0] === 'L' && prev) {
        for (const [x, y] of [prev, [k[1], k[2]]]) mk(marks, 'rect', { x: x - 11, y: -y - 11, width: 22, height: 22 });
      }
      if (k[0] !== 'Z') prev = k[0] === 'Q' ? [k[3], k[4]] : [k[k.length - 2], k[k.length - 1]];
    }
    const full = FIT(15, 0, 266, 711, 60), zoom = FIT(60, 560, 230, 720, 20);
    let raf = 0;
    const zoomTo = (to, ms = 1100) => {
      cancelAnimationFrame(raf);
      const from = svg.getAttribute('viewBox').split(' ').map(Number), t0 = performance.now();
      const tick = now => {
        const k = Math.min(1, (now - t0) / ms), e = k < .5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2;
        svg.setAttribute('viewBox', from.map((v, i) => v + (to[i] - v) * e).join(' '));
        if (k < 1) raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    };
    loop(p, [['solid', 2000, () => zoomTo(full)], ['zoom', 3400, () => zoomTo(zoom)]]);
  }

  // 5. d: one stem, three readings
  {
    const { p, svg } = panel('Note glyphs',
      'Stylistic sets exist to grant the ability to notate music with this typeface. In set 2, d and p become quarter notes, and set 3 adds the flags of an eigth note.',
      FIT(23, -330, 560, 711, 30));
    const a = glyphText(svg, 'd', 0, 'ft-glyph ft-v0');
    const b = glyphText(svg, 'd', 0, 'ft-glyph ft-v1', '"ss02"');
    const c = glyphText(svg, 'd', 0, 'ft-glyph ft-v2', '"ss03"');
    const cap = mk(svg, 'text', { x: 0, y: 260, class: 'ft-cap' }, 'letter');
    loop(p, [['v0', 1800, () => cap.textContent = 'letter'], ['v1', 1800, () => cap.textContent = 'quarter note (ss02)'],
      ['v2', 1800, () => cap.textContent = 'eighth note (ss03)']]);
  }

  // 6. i j: the dots are whole notes
  {
    const { p, svg } = panel('Note head tittles',
      'The tittles on i and j are tipped oval note heads, the same shape as the o.',
      FIT(39, -277, 640, 486, 40));
    const jx = G.i.adv + 40;
    glyphText(svg, 'i'); glyphText(svg, 'j', jx);
    // the dot is the contour that sits highest
    const dots = mk(svg, 'g', { class: 'ft-dots' });
    for (const [ch, dx] of [['i', 0], ['j', jx]]) {
      const cs = []; let cur;
      for (const k of G[ch].cmds) { if (k[0] === 'M') { cur = [k]; cs.push(cur); } else cur.push(k); }
      const top = cs.filter(c => Math.min(...c.filter(k => k.length > 2).map(k => k[k.length - 1])) > 380).flat();
      const g = mk(dots, 'g', { class: 'ft-dot' });
      mk(g, 'path', { d: d(top, dx), class: 'ft-line' });
      points(g, top, dx);
    }
    loop(p, [['solid', 2000], ['dots', 3200]]);
  }
})();
