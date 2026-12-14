// CMDY website
(() => {
    const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

    // ------------------------------------------------------------------
    // Hero: the word in outline view
    // Font units: 1000 per em, one grid unit = 87.5, cap height = 8 units.
    // ------------------------------------------------------------------
    const UNIT = 87.5, SIDE = 69;
    const LETTERS = [ // letter, pen position, grid columns used by the glyph
        ['C', 0, 6], ['M', 647, 6], ['D', 1294, 6], ['Y', 1936, 6]
    ];
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.getElementById('artwork');
    const grid = document.getElementById('grid');
    const lens = document.getElementById('lens-circle');
    const readout = document.getElementById('readout');
    const hero = document.querySelector('.hero');

    const line = (x1, y1, x2, y2) => {
        const l = document.createElementNS(NS, 'line');
        l.setAttribute('x1', x1); l.setAttribute('y1', y1); l.setAttribute('x2', x2); l.setAttribute('y2', y2);
        grid.appendChild(l);
    };
    for (const [, pen, cols] of LETTERS) {
        const x0 = pen + SIDE;
        for (let c = 0; c <= cols; c++) line(x0 + c * UNIT, 0, x0 + c * UNIT, -8 * UNIT);
        for (let r = 0; r <= 8; r++) line(x0, -r * UNIT, x0 + cols * UNIT, -r * UNIT);
    }

    const setLens = (x, y) => { lens.setAttribute('cx', x); lens.setAttribute('cy', y); };
    const toArtwork = (clientX, clientY) => {
        const p = svg.createSVGPoint(); p.x = clientX; p.y = clientY;
        return p.matrixTransform(svg.getScreenCTM().inverse());
    };
    const fmt = v => (v < 0 ? '−' : '') + Math.abs(v).toFixed(1);
    const showInfo = (x, y) => {
        const hit = LETTERS.find(([, pen, cols]) => x >= pen + SIDE - UNIT / 2 && x <= pen + SIDE + (cols + 0.5) * UNIT);
        const v = -y / UNIT;
        if (!hit || v < -1 || v > 9) { readout.textContent = 'Move the pointer over the letters'; readout.classList.add('idle'); return; }
        const u = (x - hit[1] - SIDE) / UNIT;
        readout.textContent = `${hit[0]}    x ${fmt(u)} u    y ${fmt(v)} u`;
        readout.classList.remove('idle');
    };

    let sweeping = false;
    svg.addEventListener('pointermove', e => {
        sweeping = false;
        const p = toArtwork(e.clientX, e.clientY);
        setLens(p.x, p.y);
        showInfo(p.x, p.y);
    });
    svg.addEventListener('pointerleave', () => {
        setLens(-2000, -350);
        readout.textContent = 'Move the pointer over the letters'; readout.classList.add('idle');
    });
    readout.classList.add('idle');

    // one sweep across the word when the page opens, so the anchors are seen once
    if (!reduceMotion) {
        document.fonts.ready.then(() => {
            sweeping = true;
            const start = performance.now(), dur = 2600;
            const step = now => {
                if (!sweeping) return;
                const t = Math.min(1, (now - start) / dur);
                const e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
                setLens(-500 + e * 3600, -350 - 120 * Math.sin(e * Math.PI));
                if (t < 1) requestAnimationFrame(step); else setLens(-2000, -350);
            };
            requestAnimationFrame(step);
        });
    }

    // Outline / Preview, like Cmd+Y
    const toggle = document.getElementById('view-toggle');
    const setPreview = on => {
        hero.classList.toggle('preview', on);
        toggle.setAttribute('aria-pressed', on);
        toggle.querySelector('.view-name').textContent = on ? 'Preview' : 'Outline';
    };
    toggle.addEventListener('click', () => setPreview(!hero.classList.contains('preview')));
    addEventListener('keydown', e => {
        if (e.key.toLowerCase() !== 'y' || e.altKey) return;
        const t = e.target;
        if (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return;
        if (e.metaKey || e.ctrlKey) e.preventDefault();
        setPreview(!hero.classList.contains('preview'));
    });

    // ------------------------------------------------------------------
    // Type tester
    // ------------------------------------------------------------------
    const text = document.getElementById('tester-text');
    const size = document.getElementById('tester-size');
    const sizeOut = document.getElementById('tester-size-out');
    const radios = [...document.querySelectorAll('.segmented [role="radio"]')];
    const pick = btn => {
        radios.forEach(b => { b.setAttribute('aria-checked', b === btn); b.tabIndex = b === btn ? 0 : -1; });
        text.className = 'tester-text style-' + btn.dataset.style;
    };
    radios.forEach((b, i) => {
        b.addEventListener('click', () => pick(b));
        b.addEventListener('keydown', e => {
            const d = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
            if (!d) return;
            e.preventDefault();
            const next = radios[(i + d + radios.length) % radios.length];
            pick(next); next.focus();
        });
    });
    pick(radios.find(b => b.getAttribute('aria-checked') === 'true'));
    const setSize = () => {
        text.style.fontSize = size.value + 'px';
        sizeOut.textContent = size.value + ' px';
    };
    size.addEventListener('input', setSize);
    if (innerWidth < 720) size.value = 64;
    setSize();
    text.addEventListener('paste', e => {   // keep pasted text plain
        e.preventDefault();
        document.execCommand('insertText', false, e.clipboardData.getData('text/plain'));
    });

    // ------------------------------------------------------------------
    // Specimen sheets: caption each image, open it larger on click
    // (process-media writes plain <img> tags into <main>)
    // ------------------------------------------------------------------
    const dialog = document.getElementById('lightbox');
    const big = document.getElementById('lightbox-img');
    document.getElementById('lightbox-close').addEventListener('click', () => dialog.close());
    dialog.addEventListener('click', e => { if (e.target === dialog) dialog.close(); });

    document.querySelectorAll('.sheets img').forEach(img => {
        // file names look like 02-specimen-07-grid-and-unit-size.png
        const m = img.getAttribute('src').match(/specimen-(\d+)-(.+)\.\w+$/);
        const num = m ? m[1] : '';
        const name = m ? m[2].replace(/-/g, ' ') : img.alt;
        const title = name.charAt(0).toUpperCase() + name.slice(1);
        img.alt = `Specimen sheet ${num}: ${title}`;
        img.tabIndex = 0;
        const fig = document.createElement('figure');
        img.replaceWith(fig);
        fig.appendChild(img);
        const cap = document.createElement('figcaption');
        cap.innerHTML = `<span>${num}</span><b>${title}</b>`;
        fig.appendChild(cap);
        const open = () => { big.src = img.src; big.alt = img.alt; dialog.showModal(); };
        img.addEventListener('click', open);
        img.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
    });
})();
