/*!
 * 《幕》MuK v2 — Opening module: a line-drawn red velvet stage that parts and
 * gets out of the way of the REAL page underneath.
 * ---------------------------------------------------------------------------
 * Implements DESIGN-BRIEF §3.7 (art, timing, reveal contract) and §3.8 (curves).
 *
 * Full-viewport, transparent Canvas 2D overlay. Nothing painted here is UI or
 * page content: no title card, no logo, no captions, no timecode, no scrubber.
 * The canvas is fully transparent wherever the gap is; the DOM page beneath is
 * already laid out and scroll-locked at its final position. Only a quiet
 * 「跳過」 text sits bottom-right (plus an optional sound affordance, off by
 * default and not created unless `showSound: true`).
 *
 * Timeline (landscape, seconds):
 *   0.00–0.50  dark — valance/curtain/floor barely visible, lamp unlit
 *   0.50–1.70  lamp — ease-out gain; light reaches the hem by ~1.45s
 *   1.70–2.90  open — cubic-bezier(.65,0,.35,1); gap 0 → 100vw (≥95vw by 2.85s)
 *   2.90–3.20  hold — page fully revealed; only the warm spill on paper fades
 *   3.20–3.50  release — overlay opacity fades; page already interactive
 * Portrait uses slightly tighter beats: 0.45 / 1.45 / 2.50 / 2.75 / 3.05.
 *
 * Public API:  window.PilotOpening = {
 *   replay(), skip(), isDone(), seek(t), setSound(bool), isSoundOn(),
 *   mount(), destroy(), version, timings, cues, stats()
 * }
 * Hooks:
 *   <html class="muk-opening-pending">  removed once the closed stage has painted
 *   <html class="muk-opening-active">   while scroll is locked / page inert
 *   <html class="muk-opening-done"> / <body class="muk-opening-done"> when done
 *   document events  "muk:opening:start" / "muk:opening:done"
 *   window.onOpeningStart() / window.onOpeningDone()  (v2 app.js compatibility)
 * Review helpers: ?t=2.2 freezes the stage; ?t=3.8 shows the post-opening page.
 * Test-only: ?opening=0 skips, ?opening=1 forces, ?sound=1 forces cues on.
 * Options: set window.MUK_OPENING_OPTIONS before loading this script.
 * ---------------------------------------------------------------------------
 */
(function () {
  'use strict';

  const VERSION = '3.0.0';
  const TAU = Math.PI * 2;

  const LANDSCAPE = { dark: 0.5, light: 1.7, open: 2.9, hold: 3.2, end: 3.5 };
  const PORTRAIT = { dark: 0.45, light: 1.45, open: 2.5, hold: 2.75, end: 3.05 };
  const CUES_LANDSCAPE = { light: 0.58, curtain: 1.75 };
  const CUES_PORTRAIT = { light: 0.53, curtain: 1.5 };

  const DEFAULTS = {
    autoStart: true,
    // Sound: 'auto' reads localStorage[soundStorageKey] === 'on'; true/false force it.
    sound: 'auto',
    soundStorageKey: ['muk-sound', 'muk_sound'], // demo colophon key + dev/v2 app.js key
    audioBase: 'assets/audio/',
    showSound: false,            // no sound chrome on the opening by default (§3.7.7/8)
    landscapeTimings: LANDSCAPE,
    portraitTimings: PORTRAIT,
    landscapeCues: CUES_LANDSCAPE,
    portraitCues: CUES_PORTRAIT,
    timings: null,               // explicit override (merged over the orientation preset)
    cues: null,
    force: false,                // ignore prefers-reduced-motion (demo/review only)
    sessionOnce: true,
    sessionKey: 'muk-opening-seen',
    skipOnParams: ['month', 'show', 'day', 'programme', 'detail'],
    skipOnHash: true,
    focusAfter: true,
    focusSelector: '[data-muk-opening-focus], main h1, h1',
    zIndex: 2147483000,
    skipLabel: '跳過',
    soundLabel: '聲音',
    onStart: null,
    onDone: null
  };

  const AUDIO = { light: 'f07_light_switch.mp3', curtain: 'f04_curtain.mp3' };

  /* ------------------------------ tiny utils ------------------------------ */
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  function smoothstep(a, b, x) {
    const t = clamp((x - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
  }
  const easeInOutSine = (t) => -(Math.cos(Math.PI * clamp(t, 0, 1)) - 1) / 2;
  const easeOutCubic = (t) => 1 - Math.pow(1 - clamp(t, 0, 1), 3);
  const easeOutSine = (t) => Math.sin((Math.PI / 2) * clamp(t, 0, 1));
  const easeInOutCubic = (t) => {
    t = clamp(t, 0, 1);
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  };

  // CSS-style cubic-bezier(x1,y1,x2,y2); bisection is plenty for one value/frame.
  function cubicBezier(x1, y1, x2, y2) {
    const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx;
    const cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
    const sx = (t) => ((ax * t + bx) * t + cx) * t;
    const sy = (t) => ((ay * t + by) * t + cy) * t;
    return function (x) {
      x = clamp(x, 0, 1);
      let lo = 0, hi = 1, t = x;
      for (let i = 0; i < 26; i++) {
        t = (lo + hi) / 2;
        if (sx(t) < x) lo = t; else hi = t;
      }
      return sy((lo + hi) / 2);
    };
  }
  const EASE_CURTAIN = cubicBezier(0.65, 0, 0.35, 1);   // §3.8 --ease-curtain
  const EASE_OUT = cubicBezier(0.23, 1, 0.32, 1);       // §3.8 --ease-out

  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function mkCanvas(w, h) {
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w));
    c.height = Math.max(1, Math.round(h));
    return c;
  }
  const rgb = (r, g, b) =>
    'rgb(' + Math.round(clamp(r, 0, 255)) + ',' + Math.round(clamp(g, 0, 255)) + ',' + Math.round(clamp(b, 0, 255)) + ')';
  const rgba = (r, g, b, a) => 'rgba(' + r + ',' + g + ',' + b + ',' + clamp(a, 0, 1).toFixed(3) + ')';

  /* ------------------------------- options -------------------------------- */
  const userOpts = (typeof window.MUK_OPENING_OPTIONS === 'object' && window.MUK_OPENING_OPTIONS) || {};
  const OPTS = Object.assign({}, DEFAULTS, userOpts);
  const START_PORTRAIT = (window.innerHeight || 800) > (window.innerWidth || 1280);
  const T = Object.assign({}, START_PORTRAIT ? OPTS.portraitTimings : OPTS.landscapeTimings, userOpts.timings || {});
  T.end = Math.max(T.hold + 0.05, T.end);
  const CUES = Object.assign({}, START_PORTRAIT ? OPTS.portraitCues : OPTS.landscapeCues, userOpts.cues || {});

  const html = document.documentElement;

  /* -------------------------------- state --------------------------------- */
  const S = {
    T, cues: CUES, opts: OPTS,
    booted: false,
    done: false,
    mode: 'idle',              // idle | arming | running | frozen | skipping | done
    frozen: false,
    reduced: false,
    t: 0,
    prevT: 0,
    startAt: 0,
    raf: 0,
    skipTimer: 0,
    released: false,
    overlay: null,
    spillEl: null,
    canvas: null,
    ctx: null,
    btnSound: null,
    btnSkip: null,
    attached: false,
    inerted: [],
    soundOn: false,
    soundExplicit: false,
    audio: {},
    fired: { light: false, curtain: false },
    layers: null,
    layout: null,
    W: 0, H: 0, dpr: 1,
    dust: [],
    dustSprite: null,
    grain: null,
    resizeTimer: 0,
    buildMs: 0,
    buildCount: 0,
    frames: 0,
    frameMs: 0,
    lastTick: 0
  };
  const R = {};

  /* ------------------------------ timeline -------------------------------- */
  function stateAt(t) {
    const T = S.T;
    const gain = t <= T.dark ? 0 : easeOutCubic(clamp((t - T.dark) / Math.max(0.001, T.light - T.dark), 0, 1));
    const open = t <= T.light ? 0 : EASE_CURTAIN(clamp((t - T.light) / Math.max(0.001, T.open - T.light), 0, 1));
    const hemAt = Math.max(T.dark + 0.2, T.light - 0.25); // light reaches the hem by ~1.45s (landscape)
    const front = t <= T.dark ? 0 : easeOutSine(clamp((t - T.dark) / Math.max(0.001, hemAt - T.dark), 0, 1));
    return { gain, open, front };
  }
  function overlayOpacityAt(t) {
    const T = S.T;
    if (t <= T.hold) return 1;
    return clamp(1 - easeOutCubic((t - T.hold) / Math.max(0.001, T.end - T.hold)), 0, 1);
  }
  function spillAt(t, open) {
    const T = S.T;
    let k = clamp(open * 1.7, 0, 1);
    if (t > T.open) k *= 1 - smoothstep(T.open, T.hold, t);
    return k;
  }

  /* ================================ LAYOUT ================================ */
  function computeLayout() {
    const W = Math.max(300, Math.round(window.innerWidth || (document.documentElement && document.documentElement.clientWidth) || 1280));
    const H = Math.max(300, Math.round(window.innerHeight || (document.documentElement && document.documentElement.clientHeight) || 800));
    const dpr = Math.min(2, Math.max(1, window.devicePixelRatio || 1));
    const portrait = H > W;
    const floorFrac = portrait ? 0.15 : 0.145;           // floor at ~85–85.5vh
    const floorH = Math.max(48, Math.round(H * floorFrac));
    const floorY = H - floorH;
    const edgeMargin = Math.round(clamp(W * 0.03, 14, 48));
    const halfW = W / 2;
    const pelmetH = clamp(H * 0.072, 52, 86);            // valance body ~8–12vh deep with the swag dip
    const dip = clamp(H * 0.030, 22, 38);
    const pelSwags = W < 620 ? 3 : 5;
    const foldsPerSide = portrait ? 36 : (W >= 1800 ? 33 : 30); // 28–36 landscape, 36–44 portrait
    const waveAmp = portrait ? 2.4 : clamp(W * 0.0022, 2.2, 3.8); // 2–4px hand wobble
    const fixtureY = pelmetH * 0.68 + 10;
    const srcY = fixtureY + 4;
    const travelTotal = halfW + edgeMargin + 30;         // curtains exit fully; gap > 100vw at o=1
    const lensFrac = portrait ? 0.012 : 0.014;
    const hemGather = 0.045;
    // light cone base: landscape ≈44vw, portrait ≈54vw
    const coneBase = portrait ? 0.018 : 0.014;
    const coneGrowth = portrait ? 0.252 : 0.205;
    return {
      W, H, dpr, portrait, floorH, floorY, edgeMargin, halfW,
      pelmetH, dip, pelSwags, foldsPerSide, waveAmp, fixtureY, srcY,
      travelTotal, lensFrac, hemGather, coneBase, coneGrowth
    };
  }

  // Hand wobble (amplitude 2–4px, wavelength ~190–290px) shared by fold
  // boundaries, the seam and the leading edges.
  function waveAt(L, x, y) {
    const ph = x / L.W;
    return L.waveAmp * (
      0.62 * Math.sin((TAU * y) / 270 + 0.6 + 1.1 * ph) +
      0.38 * Math.sin((TAU * y) / 186 + 2.1 + 1.9 * ph)
    );
  }

  function coneHalfAt(L, y) {
    const t = clamp((y - L.srcY) / Math.max(1, L.floorY - L.srcY), 0, 1);
    return (L.coneBase + L.coneGrowth * t) * L.W;
  }

  // Fold x at height y: gentle gather toward the seam near the hem + hand wobble.
  function foldX(L, x, y) {
    return L.halfW + (x - L.halfW) * (1 - L.hemGather * smoothstep(0.72, 1, y / L.floorY)) + waveAt(L, x, y);
  }

  /* ============================= LIGHT MAPS =============================== */
  // Low-res screen-space light fields (tens of thousands of pixels, once per
  // layout), multiplied/added over the full-res velvet at build time.
  function buildLightMaps(L) {
    const lw = Math.round(clamp(L.W / 6, 170, 300));
    const lh = Math.max(64, Math.round((lw * L.floorY) / L.W));
    const lit = mkCanvas(lw, lh), dark = mkCanvas(lw, lh), bloomLit = mkCanvas(lw, lh), bloomDark = mkCanvas(lw, lh);
    const li = lit.getContext('2d').createImageData(lw, lh);
    const di = dark.getContext('2d').createImageData(lw, lh);
    const bli = bloomLit.getContext('2d').createImageData(lw, lh);
    const bdi = bloomDark.getContext('2d').createImageData(lw, lh);
    const ld = li.data, dd = di.data, bld = bli.data, bdd = bdi.data;
    const W = L.W, floorY = L.floorY, srcY = L.srcY;
    const hotW = Math.max(28, (L.coneBase + L.coneGrowth * 0.42) * W * 0.78);
    const span = Math.max(1, floorY - srcY);
    for (let j = 0; j < lh; j++) {
      const yPx = ((j + 0.5) / lh) * floorY;
      const dy = Math.max(0, yPx - srcY);
      const t = clamp(dy / span, 0, 1);
      const half = (L.coneBase + L.coneGrowth * t) * W;
      const vprof = 0.34 + 0.66 * Math.exp(-Math.pow((t - 0.42) / 0.40, 2));
      for (let i = 0; i < lw; i++) {
        const u = (i + 0.5) / lw;
        const dx = (u - 0.5) * W;
        const c = clamp(1 - Math.abs(dx) / Math.max(1, half), 0, 1);
        const cone = Math.pow(c, 0.72);   // wider, softer shoulder than smoothstep
        const core = Math.exp(-Math.pow(dx / (0.40 * half + 1), 2));
        const hot = Math.exp(-(Math.pow(dx / hotW, 2) + Math.pow((t - 0.40) / 0.30, 2)));
        const side = 1 - 0.30 * smoothstep(0.68, 1.0, Math.abs(u - 0.5) * 2);

        let Lv = 0.08 + (cone * (0.20 + 0.36 * vprof + 0.12 * core) + 0.16 * hot * cone) * side;
        Lv = clamp(Lv, 0, 1);
        let Ld = 0.038 + (cone * (0.055 + 0.075 * vprof + 0.035 * core) + 0.05 * hot * cone) * side;
        Ld = clamp(Ld, 0, 1);

        const o = (j * lw + i) * 4;
        ld[o] = 255 * Lv; ld[o + 1] = 194 * Lv; ld[o + 2] = 143 * Lv; ld[o + 3] = 255;
        dd[o] = 255 * Ld; dd[o + 1] = 204 * Ld; dd[o + 2] = 163 * Ld; dd[o + 3] = 255;

        const aLit = clamp(0.02 + 0.13 * hot * cone + 0.075 * cone * (0.25 + 0.75 * vprof), 0, 0.6) * side;
        bld[o] = 255; bld[o + 1] = 152; bld[o + 2] = 92; bld[o + 3] = 255 * aLit;
        const aDark = clamp(0.012 + 0.05 * hot * cone + 0.03 * cone * vprof, 0, 0.3) * side;
        bdd[o] = 255; bdd[o + 1] = 150; bdd[o + 2] = 96; bdd[o + 3] = 255 * aDark;
      }
    }
    lit.getContext('2d').putImageData(li, 0, 0);
    dark.getContext('2d').putImageData(di, 0, 0);
    bloomLit.getContext('2d').putImageData(bli, 0, 0);
    bloomDark.getContext('2d').putImageData(bdi, 0, 0);
    return { lit, dark, bloomLit, bloomDark };
  }

  /* ================================ GRAIN ================================= */
  function grainTile() {
    if (S.grain) return S.grain;
    const n = 128;
    const c = mkCanvas(n, n);
    const x = c.getContext('2d');
    const id = x.createImageData(n, n);
    const rng = mulberry32(0x6A1);
    for (let i = 0; i < n * n; i++) {
      const v = 128 + (rng() - 0.5) * 58;
      id.data[i * 4] = v; id.data[i * 4 + 1] = v; id.data[i * 4 + 2] = v; id.data[i * 4 + 3] = 255;
    }
    x.putImageData(id, 0, 0);
    S.grain = c;
    return c;
  }
  function addGrain(c, W, H, alpha) {
    c.save();
    c.globalCompositeOperation = 'overlay';
    c.globalAlpha = alpha;
    c.fillStyle = c.createPattern(grainTile(), 'repeat');
    c.fillRect(0, 0, W, H);
    c.restore();
  }

  /* ================================ ALBEDO ================================ */
  // Full-width velvet sheet at device resolution. 28–36 folds per side
  // (landscape), 36–44 (portrait), denser toward the outer quarters. Each fold
  // is a gradient band (valley → body → mid → ridge → valley) plus 4–5 hand
  // wobbled strokes: soft valley, crisp crease, soft sheen, crisp ridge, glint.
  function buildAlbedo(L) {
    const { W, H, floorY, dpr } = L;
    const cv = mkCanvas(W * dpr, floorY * dpr);
    const a = cv.getContext('2d');
    a.setTransform(dpr, 0, 0, dpr, 0, 0);
    a.lineCap = 'round';
    a.lineJoin = 'round';
    const rng = mulberry32(0x4D754B);

    // body: deep wine base, darker than the lit ridges
    let g = a.createLinearGradient(0, 0, 0, floorY);
    g.addColorStop(0, '#1e0c0a');
    g.addColorStop(0.24, '#31110e');
    g.addColorStop(0.55, '#37130f');
    g.addColorStop(0.82, '#28100c');
    g.addColorStop(1, '#1a0908');
    a.fillStyle = g;
    a.fillRect(0, 0, W, floorY);

    // fold boundaries, generated outward from the seam per side
    const bands = [];
    for (const side of ['L', 'R']) {
      const sideRng = mulberry32(side === 'L' ? 0x51 : 0x52);
      const N = L.foldsPerSide;
      const widths = [];
      for (let k = 0; k < N; k++) {
        const u = (k + 0.5) / N; // 0 at seam → 1 at outer edge
        widths.push((1.14 - 0.30 * u) * (0.80 + 0.40 * sideRng()));
      }
      const sum = widths.reduce((s, v) => s + v, 0);
      const ws = widths.map((w) => (w / sum) * L.halfW);
      const mean = L.halfW / N;
      const all = ws.concat([mean * 0.9, mean * 0.9, mean * 0.9]);
      if (side === 'R') {
        let x = L.halfW;
        for (const w of all) { bands.push({ x0: x, x1: x + w }); x += w; }
      } else {
        let x = L.halfW;
        for (const w of all) { bands.push({ x0: x - w, x1: x }); x -= w; }
      }
    }
    bands.sort((p, q) => p.x0 - q.x0);

    const steps = Math.max(36, Math.ceil(floorY / 11));
    const ys = new Array(steps + 1);
    for (let k = 0; k <= steps; k++) ys[k] = (k / steps) * floorY;

    for (let bi = 0; bi < bands.length; bi++) {
      const { x0, x1 } = bands[bi];
      if (x1 < -70 || x0 > W + 70) continue;
      const w = x1 - x0;
      const tone = 0.82 + 0.30 * rng();
      const cp = 0.40 + 0.22 * rng();

      // wobbly boundaries for this fold
      const Lx = new Array(steps + 1), Rx = new Array(steps + 1);
      for (let k = 0; k <= steps; k++) {
        const y = ys[k];
        Lx[k] = foldX(L, x0, y);
        Rx[k] = foldX(L, x1, y);
      }

      // 1. body band: valley → shoulder → mid → ridge → highlight → valley
      a.beginPath();
      a.moveTo(Lx[0], ys[0]);
      for (let k = 1; k <= steps; k++) a.lineTo(Lx[k], ys[k]);
      for (let k = steps; k >= 0; k--) a.lineTo(Rx[k], ys[k]);
      a.closePath();
      const gx = a.createLinearGradient(x0, 0, x1, 0);
      gx.addColorStop(0.00, rgb(26, 9, 8));
      gx.addColorStop(clamp(cp - 0.30, 0.01, 0.9), rgb(50, 18, 14));
      gx.addColorStop(clamp(cp - 0.14, 0.02, 0.92), rgb(80, 29, 22));
      gx.addColorStop(clamp(cp - 0.04, 0.03, 0.94), rgb(130 * tone, 51 * tone, 38 * tone));
      gx.addColorStop(cp, rgb(152 * tone, 64 * tone, 45 * tone));
      gx.addColorStop(clamp(cp + 0.05, 0.01, 0.97), rgb(180 * tone, 80 * tone, 56 * tone));
      gx.addColorStop(clamp(cp + 0.17, 0.02, 0.98), rgb(106 * tone, 38 * tone, 28 * tone));
      gx.addColorStop(clamp(cp + 0.36, 0.03, 0.99), rgb(58, 20, 16));
      gx.addColorStop(1.00, rgb(23, 8, 7));
      a.fillStyle = gx;
      a.fill();

      // 2. soft valley (deep shadow)
      a.beginPath();
      a.moveTo(Lx[0], ys[0]);
      for (let k = 1; k <= steps; k++) a.lineTo(Lx[k], ys[k]);
      a.strokeStyle = rgba(8, 3, 3, 0.30 + 0.22 * rng());
      a.lineWidth = clamp(w * 0.24, 1.0, 6.5);
      a.stroke();
      // 3. crisp crease
      a.beginPath();
      a.moveTo(Lx[0], ys[0]);
      for (let k = 1; k <= steps; k++) a.lineTo(Lx[k], ys[k]);
      a.strokeStyle = 'rgba(4,2,2,0.52)';
      a.lineWidth = clamp(w * 0.055, 0.7, 2.2);
      a.stroke();

      // 4. soft sheen along the crest + 5. crisp broken ridge highlight
      const xr = x0 + cp * w + (rng() - 0.5) * w * 0.05;
      a.beginPath();
      for (let k = 0; k <= steps; k++) {
        const x = foldX(L, xr, ys[k]);
        if (k === 0) a.moveTo(x, ys[k]); else a.lineTo(x, ys[k]);
      }
      const s1 = 0.18 + rng() * 0.16;
      const s2 = 0.44 + rng() * 0.16;
      const s3 = 0.72 + rng() * 0.12;
      const sheen = a.createLinearGradient(0, 0, 0, floorY);
      sheen.addColorStop(0, 'rgba(255,205,170,0.015)');
      sheen.addColorStop(s1, rgba(255, 208, 172, 0.07 + 0.12 * rng()));
      sheen.addColorStop(s2, rgba(255, 214, 180, 0.11 + 0.14 * rng()));
      sheen.addColorStop(s3, rgba(255, 202, 166, 0.04 + 0.09 * rng()));
      sheen.addColorStop(1, 'rgba(255,196,160,0.02)');
      a.strokeStyle = rgba(255, 172, 130, 0.03 + 0.04 * rng());
      a.lineWidth = clamp(w * 0.34, 1.2, 9);
      a.stroke();
      a.strokeStyle = sheen;
      a.lineWidth = clamp(w * 0.085, 0.6, 2.0);
      a.stroke();

      // 6. occasional secondary glint
      if (rng() < 0.4) {
        const xg = x0 + (cp - 0.13) * w;
        a.beginPath();
        for (let k = 0; k <= steps; k++) {
          const x = foldX(L, xg, ys[k]);
          if (k === 0) a.moveTo(x, ys[k]); else a.lineTo(x, ys[k]);
        }
        a.strokeStyle = 'rgba(255,226,198,0.09)';
        a.lineWidth = 0.8;
        a.stroke();
      }
    }

    // drape shadows: under the valance, at the hem, down the outer edges
    g = a.createLinearGradient(0, 0, 0, floorY);
    g.addColorStop(0, 'rgba(7,3,2,0.82)');
    g.addColorStop(0.12, 'rgba(7,3,2,0.36)');
    g.addColorStop(0.26, 'rgba(7,3,2,0)');
    g.addColorStop(0.80, 'rgba(5,2,2,0)');
    g.addColorStop(0.94, 'rgba(5,2,2,0.34)');
    g.addColorStop(1, 'rgba(4,2,2,0.66)');
    a.fillStyle = g;
    a.fillRect(0, 0, W, floorY);
    g = a.createLinearGradient(0, 0, W, 0);
    g.addColorStop(0, 'rgba(5,2,2,0.46)');
    g.addColorStop(0.07, 'rgba(5,2,2,0)');
    g.addColorStop(0.93, 'rgba(5,2,2,0)');
    g.addColorStop(1, 'rgba(5,2,2,0.46)');
    a.fillStyle = g;
    a.fillRect(0, 0, W, floorY);

    addGrain(a, W, floorY, 0.16);
    return cv;
  }

  /* ================================ LAMP ================================== */
  // Warm bulb bloom anchored at the fixture. Also baked into the dark/lit sheets.
  function drawLamp(ctx, L, k, dy) {
    if (k <= 0.004) return;
    const x = L.W / 2;
    const y = L.fixtureY + (dy || 0);
    const R = Math.max(L.W * 0.14, L.H * 0.18);
    let g = ctx.createRadialGradient(x, y, 0, x, y, R);
    g.addColorStop(0, rgba(255, 215, 166, 0.70 * k));
    g.addColorStop(0.16, rgba(255, 190, 132, 0.40 * k));
    g.addColorStop(0.48, rgba(255, 166, 100, 0.11 * k));
    g.addColorStop(1, 'rgba(255,150,90,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, L.W, L.floorY);
    const r = Math.max(14, L.H * 0.028);
    g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, rgba(255, 248, 230, 0.95 * k));
    g.addColorStop(0.35, rgba(255, 222, 180, 0.66 * k));
    g.addColorStop(1, 'rgba(255,196,140,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }

  // Small stage spotlight fixture: stem, dark shade, warm bulb. Never a lens flare.
  function drawFixture(ctx, L, k, dy) {
    if (k <= 0.01) return;
    const cx = L.W / 2;
    const baseY = L.fixtureY + (dy || 0);
    const sw = Math.max(10, L.H * 0.012);
    const sh = Math.max(9, L.H * 0.012);
    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    // stem
    ctx.strokeStyle = 'rgba(10,5,4,0.95)';
    ctx.lineWidth = Math.max(2, L.H * 0.0026);
    ctx.beginPath();
    ctx.moveTo(cx, -24 + (dy || 0));
    ctx.lineTo(cx, baseY - sh * 1.6);
    ctx.stroke();
    ctx.strokeStyle = rgba(196, 120, 82, 0.2 + 0.24 * k);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx - 1, -24 + (dy || 0));
    ctx.lineTo(cx - 1, baseY - sh * 1.6);
    ctx.stroke();
    // shade
    ctx.beginPath();
    ctx.moveTo(cx - sw * 0.52, baseY - sh * 1.75);
    ctx.lineTo(cx + sw * 0.52, baseY - sh * 1.75);
    ctx.lineTo(cx + sw, baseY - sh * 0.25);
    ctx.lineTo(cx - sw, baseY - sh * 0.25);
    ctx.closePath();
    const g = ctx.createLinearGradient(cx - sw, 0, cx + sw, 0);
    g.addColorStop(0, '#0a0504');
    g.addColorStop(0.5, '#3a1a12');
    g.addColorStop(1, '#0c0605');
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = rgba(255, 184, 124, 0.22 + 0.36 * k);
    ctx.lineWidth = 1;
    ctx.stroke();
    // bulb
    const by = baseY + 2;
    const bg = ctx.createRadialGradient(cx, by, 0, cx, by, sw * 0.66);
    bg.addColorStop(0, rgba(255, 247, 228, 0.5 + 0.5 * k));
    bg.addColorStop(0.42, rgba(255, 214, 168, 0.32 + 0.56 * k));
    bg.addColorStop(1, 'rgba(255,190,130,0)');
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.arc(cx, by, sw * 0.66, 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  /* ============================ CURTAIN TEXTURES ========================== */
  function buildTextures(L, maps) {
    const { W, floorY, dpr } = L;
    const dw = Math.round(W * dpr);
    const dh = Math.round(floorY * dpr);
    const albedo = buildAlbedo(L);
    const out = {};
    const states = [
      ['base', maps.dark, maps.bloomDark, 0.08],
      ['lit', maps.lit, maps.bloomLit, 1]
    ];
    for (const [name, map, bloom, lampK] of states) {
      const cv = mkCanvas(dw, dh);
      const c = cv.getContext('2d');
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      c.imageSmoothingEnabled = true;
      c.imageSmoothingQuality = 'high';
      c.drawImage(albedo, 0, 0, W, floorY);
      c.globalCompositeOperation = 'multiply';
      c.drawImage(map, 0, 0, W, floorY);
      c.globalCompositeOperation = 'lighter';
      c.drawImage(bloom, 0, 0, W, floorY);
      drawLamp(c, L, lampK, 0);
      c.globalCompositeOperation = 'source-over';
      out[name] = cv;
    }
    albedo.width = 0; albedo.height = 0;
    return out;
  }

  /* =============================== VALANCE ================================ */
  function pelmetCssH(L) { return L.pelmetH + L.dip + 10; }

  function paintPelmet(c, L, lit) {
    const { W, dpr } = L;
    const Hc = pelmetCssH(L);
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, W, Hc);
    c.lineCap = 'round';
    c.lineJoin = 'round';
    const ySeam = L.pelmetH * 0.42;
    const yTassel = ySeam + 13;
    const n = L.pelSwags;

    for (let i = 0; i < n; i++) {
      const x0 = (W * i) / n - 0.6;
      const x1 = (W * (i + 1)) / n + 0.6;
      const xm = (x0 + x1) / 2;
      const depth = L.dip * (0.86 + 0.14 * Math.abs(Math.sin(i * 1.7 + 0.6)));
      const yMid = L.pelmetH + depth;
      const ctrlY = 2 * yMid - ySeam;

      // swag body
      c.beginPath();
      c.moveTo(x0, 0);
      c.lineTo(x1, 0);
      c.lineTo(x1, ySeam);
      c.quadraticCurveTo(xm, ctrlY, x0, ySeam);
      c.closePath();
      const g = c.createLinearGradient(0, 0, 0, yMid);
      g.addColorStop(0, lit ? '#160a09' : '#0e0706');
      g.addColorStop(0.38, lit ? '#2b110e' : '#180a08');
      g.addColorStop(0.74, lit ? '#4d1c15' : '#28100d');
      g.addColorStop(1, lit ? '#78301f' : '#3a1610');
      c.fillStyle = g;
      c.fill();

      // gathered folds inside the swag
      for (let k = 1; k <= 4; k++) {
        const fx = x0 + (x1 - x0) * (k / 5);
        const dipF = (yMid - ySeam) * (0.52 + 0.42 * Math.sin((Math.PI * k) / 5));
        c.beginPath();
        c.moveTo(fx, 0);
        c.quadraticCurveTo(fx + (xm - fx) * 0.35, ySeam + dipF * 0.55, xm + (fx - xm) * 0.3, ySeam + dipF);
        c.strokeStyle = 'rgba(5,2,2,0.40)';
        c.lineWidth = 2.2;
        c.stroke();
        c.strokeStyle = lit ? 'rgba(255,160,108,0.10)' : 'rgba(255,150,100,0.035)';
        c.lineWidth = 1.2;
        c.stroke();
      }

      // gold braid along the lower edge
      c.beginPath();
      c.moveTo(x0, ySeam);
      c.quadraticCurveTo(xm, ctrlY, x1, ySeam);
      c.strokeStyle = lit ? 'rgba(126,78,40,0.88)' : 'rgba(62,38,22,0.72)';
      c.lineWidth = 4.6;
      c.stroke();
      c.strokeStyle = lit ? 'rgba(255,206,150,0.68)' : 'rgba(152,100,58,0.26)';
      c.lineWidth = 1.25;
      c.stroke();
    }

    // cusps: small brass bead + short tassel
    for (let i = 0; i <= n; i++) {
      const x = (W * i) / n;
      if (x < -4 || x > W + 4) continue;
      c.beginPath();
      c.moveTo(x, ySeam + 2);
      c.lineTo(x, yTassel);
      c.strokeStyle = lit ? 'rgba(214,150,92,0.72)' : 'rgba(96,62,36,0.42)';
      c.lineWidth = 2;
      c.stroke();
      c.beginPath();
      c.arc(x, ySeam, 2.6, 0, TAU);
      c.fillStyle = lit ? 'rgba(255,204,148,0.82)' : 'rgba(118,76,44,0.5)';
      c.fill();
    }

    // shadow under the proscenium
    const top = c.createLinearGradient(0, 0, 0, L.pelmetH * 0.62);
    top.addColorStop(0, 'rgba(4,2,2,0.92)');
    top.addColorStop(1, 'rgba(4,2,2,0)');
    c.fillStyle = top;
    c.fillRect(0, 0, W, L.pelmetH * 0.62);

    // warm wash from the lamp across the centre swags
    if (lit) {
      c.globalCompositeOperation = 'lighter';
      const wash = c.createRadialGradient(W / 2, 0, 0, W / 2, 0, W * 0.38);
      wash.addColorStop(0, 'rgba(255,186,124,0.42)');
      wash.addColorStop(0.34, 'rgba(255,152,96,0.17)');
      wash.addColorStop(1, 'rgba(255,140,80,0)');
      c.fillStyle = wash;
      c.fillRect(0, 0, W, Hc);
      c.globalCompositeOperation = 'source-over';
    }
  }

  function buildPelmet(L, lit) {
    const cv = mkCanvas(L.W * L.dpr, pelmetCssH(L) * L.dpr);
    paintPelmet(cv.getContext('2d'), L, lit);
    return cv;
  }

  /* ================================ FLOOR ================================= */
  function buildFloor(L) {
    const { W, floorH, dpr } = L;
    const w = Math.round(W * dpr);
    const h = Math.round(floorH * dpr);
    const base = mkCanvas(w, h);
    const bc = base.getContext('2d');
    bc.setTransform(dpr, 0, 0, dpr, 0, 0);
    let g = bc.createLinearGradient(0, 0, 0, floorH);
    g.addColorStop(0, '#1b0e0b');
    g.addColorStop(0.26, '#100807');
    g.addColorStop(0.68, '#080504');
    g.addColorStop(1, '#040303');
    bc.fillStyle = g;
    bc.fillRect(0, 0, W, floorH);
    // stage lip
    bc.fillStyle = 'rgba(3,1,1,0.82)';
    bc.fillRect(0, 0, W, 2.5);
    bc.fillStyle = 'rgba(255,176,116,0.20)';
    bc.fillRect(0, 2.5, W, 1);
    // floor boards
    const rng = mulberry32(0xF100);
    for (let i = 0; i < 8; i++) {
      const y = floorH * (0.16 + 0.1 * i + rng() * 0.03);
      const a = 0.028 + rng() * 0.03;
      const lg = bc.createLinearGradient(0, 0, W, 0);
      lg.addColorStop(0, 'rgba(255,180,120,0)');
      lg.addColorStop(0.3 + rng() * 0.14, rgba(255, 180, 120, a));
      lg.addColorStop(0.7 - rng() * 0.14, rgba(255, 180, 120, a));
      lg.addColorStop(1, 'rgba(255,180,120,0)');
      bc.fillStyle = lg;
      bc.fillRect(0, y, W, 1);
    }
    const glow = mkCanvas(w, h);
    const gc = glow.getContext('2d');
    gc.setTransform(dpr, 0, 0, dpr, 0, 0);
    gc.globalCompositeOperation = 'lighter';
    const cx = W / 2, cy = floorH * 0.42, rx = W * (L.portrait ? 0.38 : 0.31), ry = floorH * 0.54;
    gc.save();
    gc.translate(cx, cy);
    gc.scale(1, ry / rx);
    g = gc.createRadialGradient(0, 0, 0, 0, 0, rx);
    g.addColorStop(0, 'rgba(255,196,132,0.62)');
    g.addColorStop(0.30, 'rgba(255,168,104,0.32)');
    g.addColorStop(0.65, 'rgba(255,150,90,0.10)');
    g.addColorStop(1, 'rgba(255,140,80,0)');
    gc.fillStyle = g;
    gc.beginPath();
    gc.arc(0, 0, rx, 0, TAU);
    gc.fill();
    gc.restore();
    // hot core
    gc.save();
    gc.translate(cx, floorH * 0.34);
    gc.scale(1, 0.30);
    g = gc.createRadialGradient(0, 0, 0, 0, 0, W * 0.16);
    g.addColorStop(0, 'rgba(255,220,170,0.46)');
    g.addColorStop(0.5, 'rgba(255,180,120,0.13)');
    g.addColorStop(1, 'rgba(255,160,100,0)');
    gc.fillStyle = g;
    gc.beginPath();
    gc.arc(0, 0, W * 0.16, 0, TAU);
    gc.fill();
    gc.restore();
    // reflection streaks
    for (let i = 0; i < 4; i++) {
      const yy = floorH * (0.58 + i * 0.09);
      const lg = gc.createLinearGradient(W * 0.26, 0, W * 0.74, 0);
      lg.addColorStop(0, 'rgba(255,186,128,0)');
      lg.addColorStop(0.5, rgba(255, 186, 128, 0.09 - i * 0.018));
      lg.addColorStop(1, 'rgba(255,186,128,0)');
      gc.fillStyle = lg;
      gc.fillRect(W * 0.26, yy, W * 0.48, 1);
    }
    return { floorBase: base, floorGlow: glow };
  }

  /* ================================ DUST ================================== */
  function dustSprite() {
    if (S.dustSprite) return S.dustSprite;
    const n = 48;
    const c = mkCanvas(n, n);
    const x = c.getContext('2d');
    const g = x.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n / 2);
    g.addColorStop(0, 'rgba(255,238,212,1)');
    g.addColorStop(0.16, 'rgba(255,218,176,0.86)');
    g.addColorStop(0.44, 'rgba(255,184,132,0.28)');
    g.addColorStop(1, 'rgba(255,160,100,0)');
    x.fillStyle = g;
    x.fillRect(0, 0, n, n);
    S.dustSprite = c;
    return c;
  }

  function buildDust(L) {
    const rng = mulberry32(0x9D057);
    const n = L.portrait ? 36 : 52;
    const arr = [];
    const yMin = Math.max(L.srcY + L.H * 0.10, L.pelmetH + 34);
    const yMax = L.floorY * 0.93;
    for (let i = 0; i < n; i++) {
      const y = lerp(yMin, yMax, Math.pow(rng(), 0.82));
      const half = coneHalfAt(L, y) * 0.82;
      const x = clamp(L.W / 2 + (rng() * 2 - 1) * half, 6, L.W - 6);
      arr.push({
        x, y,
        r: 0.55 + rng() * 1.45,                       // 0.5–2px motes
        a: 0.22 + rng() * 0.55,
        ph: rng() * TAU,
        vy: 2 + rng() * 6,
        vx: (rng() - 0.5) * 4.4,
        wob: 3 + rng() * 8,
        tw: 0.9 + rng() * 1.8
      });
    }
    return arr;
  }

  /* ============================== BUILD ALL =============================== */
  function disposeLayers() {
    if (!S.layers) return;
    for (const k in S.layers) {
      const cv = S.layers[k];
      if (cv && cv.width) { cv.width = 0; cv.height = 0; }
    }
    S.layers = null;
  }

  function buildAll() {
    const t0 = performance.now();
    disposeLayers();
    const L = computeLayout();
    S.layout = L;
    S.W = L.W;
    S.H = L.H;
    S.dpr = L.dpr;
    const cv = S.canvas;
    if (!cv) return;
    cv.width = Math.round(L.W * L.dpr);
    cv.height = Math.round(L.H * L.dpr);
    S.ctx = cv.getContext('2d', { alpha: true });
    if (S.ctx) {
      S.ctx.imageSmoothingEnabled = true;
      S.ctx.imageSmoothingQuality = 'high';
    }
    const maps = buildLightMaps(L);
    const layers = buildTextures(L, maps);
    layers.pelmetBase = buildPelmet(L, false);
    layers.pelmetLit = buildPelmet(L, true);
    Object.assign(layers, buildFloor(L));
    S.layers = layers;
    S.dust = buildDust(L);
    dustSprite();
    S.buildMs = performance.now() - t0;
    S.buildCount++;
  }

  function layoutMatches() {
    if (!S.layout) return false;
    const W = Math.round(window.innerWidth || 0);
    const H = Math.round(window.innerHeight || 0);
    const dpr = Math.min(2, Math.max(1, window.devicePixelRatio || 1));
    return Math.abs(W - S.layout.W) < 1 && Math.abs(H - S.layout.H) < 1 && Math.abs(dpr - S.layout.dpr) < 0.01;
  }

  /* ================================ RENDER ================================ */
  function drawPanel(ctx, L, lay, side, edge, dx, dw, srcW, gain, frontY) {
    const W = L.W, floorY = L.floorY, dpr = L.dpr;
    const sx = side === 'left' ? 0 : W - srcW;
    ctx.save();
    ctx.beginPath();
    if (side === 'left') {
      ctx.moveTo(0, 0);
      for (let i = 0; i < edge.length; i++) ctx.lineTo(edge[i][0], edge[i][1]);
      ctx.lineTo(0, floorY);
    } else {
      ctx.moveTo(W, 0);
      for (let i = 0; i < edge.length; i++) ctx.lineTo(edge[i][0], edge[i][1]);
      ctx.lineTo(W, floorY);
    }
    ctx.closePath();
    ctx.clip();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.globalAlpha = 1;
    ctx.drawImage(lay.base, sx * dpr, 0, srcW * dpr, floorY * dpr, dx, 0, dw, floorY);
    if (gain > 0.001) {
      if (frontY === null || frontY >= floorY - 2) {
        ctx.globalAlpha = gain;
        ctx.drawImage(lay.lit, sx * dpr, 0, srcW * dpr, floorY * dpr, dx, 0, dw, floorY);
      } else if (frontY > 1) {
        // light descends from the fixture: fully lit above, feathered down to the front
        const feather = Math.min(floorY * 0.26, 220);
        const yTop = Math.max(0, frontY - feather);
        if (yTop > 1) {
          ctx.globalAlpha = gain;
          ctx.drawImage(lay.lit, sx * dpr, 0, srcW * dpr, yTop * dpr, dx, 0, dw, yTop);
        }
        const bands = 16;
        for (let i = 0; i < bands; i++) {
          const y0 = yTop + ((frontY - yTop) * i) / bands;
          const y1 = yTop + ((frontY - yTop) * (i + 1)) / bands;
          if (y1 - y0 < 0.25) continue;
          const tt = (i + 0.5) / bands;
          const a = gain * (1 - smoothstep(0, 1, tt));
          if (a < 0.004) continue;
          ctx.globalAlpha = a;
          ctx.drawImage(lay.lit, sx * dpr, y0 * dpr, srcW * dpr, (y1 - y0) * dpr, dx, y0, dw, y1 - y0);
        }
      }
    }
    ctx.globalAlpha = 1;
    ctx.restore();
  }

  function drawDust(ctx, L, t, k, frontY) {
    if (!S.dust.length || !S.dustSprite || k < 0.015) return;
    const limitY = frontY === null ? L.floorY : frontY + 26;
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < S.dust.length; i++) {
      const d = S.dust[i];
      if (d.y > limitY) continue;
      const x = d.x + Math.sin(t * 0.42 + d.ph) * d.wob + t * d.vx;
      const y = d.y - t * d.vy + Math.sin(t * 0.31 + d.ph * 1.7) * 4;
      if (y < L.pelmetH || y > L.floorY) continue;
      const tw = 0.62 + 0.38 * Math.sin(t * d.tw + d.ph * 2.1);
      const a = clamp(d.a * tw * k, 0, 1);
      if (a < 0.012) continue;
      const s = d.r * 13;
      ctx.globalAlpha = a;
      ctx.drawImage(S.dustSprite, x - s / 2, y - s / 2, s, s);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  function render(t) {
    const L = S.layout, lay = S.layers, ctx = S.ctx;
    if (!L || !lay || !ctx) return;
    const W = L.W, H = L.H, dpr = L.dpr, floorY = L.floorY;
    const { gain, open, front } = stateAt(t);
    const travel = open * L.travelTotal;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.clearRect(0, 0, W, H);

    // ---- leading edges: travel off-screen, straighten as they leave ----
    const N = 96;
    const edgeL = new Array(N + 1), edgeR = new Array(N + 1);
    let maxL = -1e9, minR = 1e9;
    for (let i = 0; i <= N; i++) {
      const y = (i / N) * floorY;
      const baseX = L.halfW + waveAt(L, L.halfW, y) * (1 - open);
      const lens = open * W * L.lensFrac * Math.sin(Math.PI * (y / floorY));
      const xl = baseX - travel - lens;
      const xr = baseX + travel + lens;
      edgeL[i] = [xl, y];
      edgeR[i] = [xr, y];
      if (xl > maxL) maxL = xl;
      if (xr < minR) minR = xr;
    }

    const frontY = front < 0.999 ? front * floorY : null;
    const srcW = L.halfW + L.edgeMargin;
    const destW = Math.max(0, srcW - travel * 0.5);
    if (destW > 1.5) {
      if (maxL > 1) drawPanel(ctx, L, lay, 'left', edgeL, 0, destW, srcW, gain, frontY);
      if (minR < W - 1) drawPanel(ctx, L, lay, 'right', edgeR, W - destW, destW, srcW, gain, frontY);
    }

    // ---- floor + pool (fades as the curtains leave, so the page is fully revealed) ----
    const floorA = 1 - smoothstep(0.5, 0.96, open);
    if (floorA > 0.003) {
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = floorA;
      ctx.drawImage(lay.floorBase, 0, floorY, W, L.floorH);
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = floorA * (0.16 + 0.84 * gain);
      ctx.drawImage(lay.floorGlow, 0, floorY, W, L.floorH);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    }

    // ---- leading-edge shadow (soft, slightly onto the gap) ----
    const visL = maxL > 0.5, visR = minR < W - 0.5;
    if (visL || visR) {
      ctx.lineCap = 'butt';
      ctx.lineJoin = 'round';
      const edges = (open < 0.004) ? [edgeL] : [edgeL, edgeR];
      for (let e = 0; e < edges.length; e++) {
        const pts = edges[e];
        ctx.beginPath();
        for (let i = 0; i < pts.length; i++) { if (i === 0) ctx.moveTo(pts[i][0], pts[i][1]); else ctx.lineTo(pts[i][0], pts[i][1]); }
        ctx.strokeStyle = 'rgba(5,2,2,0.40)';
        ctx.lineWidth = clamp(W * 0.007, 6, 12);
        ctx.stroke();
        ctx.beginPath();
        for (let i = 0; i < pts.length; i++) { if (i === 0) ctx.moveTo(pts[i][0], pts[i][1]); else ctx.lineTo(pts[i][0], pts[i][1]); }
        ctx.strokeStyle = 'rgba(3,1,1,0.56)';
        ctx.lineWidth = clamp(W * 0.0024, 1.6, 3.4);
        ctx.stroke();
      }
    }

    // ---- warm rim along the inner edges once they part ----
    if (open > 0.004) {
      ctx.globalCompositeOperation = 'lighter';
      for (let e = 0; e < 2; e++) {
        if (e === 0 ? !visL : !visR) continue;
        const pts = e === 0 ? edgeL : edgeR;
        const dir = e === 0 ? -1 : 1; // toward the curtain interior
        const rims = [[-1.5, 7, 0.13], [3.2, 10, 0.15], [5.6, 2.1, 0.46]];
        for (let r = 0; r < rims.length; r++) {
          const off = rims[r][0] * dir;
          const al = rims[r][2] * open;
          ctx.beginPath();
          for (let i = 0; i < pts.length; i++) {
            const x = pts[i][0] + off;
            if (i === 0) ctx.moveTo(x, pts[i][1]); else ctx.lineTo(x, pts[i][1]);
          }
          ctx.strokeStyle = rgba(255, 188, 130, al);
          ctx.lineWidth = rims[r][1];
          ctx.stroke();
        }
      }
      ctx.globalCompositeOperation = 'source-over';
    }

    // ---- valance lifts away as the curtain parts ----
    const ph = pelmetCssH(L);
    const liftP = easeInOutSine(clamp(open * 1.12, 0, 1));
    const lift = (ph + 14) * liftP;
    const valA = 1 - smoothstep(0.86, 0.995, open);
    if (valA > 0.004) {
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = valA;
      ctx.drawImage(lay.pelmetBase, 0, -lift, W, ph);
      if (gain > 0.001) {
        ctx.globalAlpha = gain * valA;
        ctx.drawImage(lay.pelmetLit, 0, -lift, W, ph);
      }
      ctx.globalAlpha = 1;
    }

    // ---- spotlight fixture + lamp bloom (lift with the valance) ----
    const fixA = 1 - smoothstep(0.62, 0.95, open);
    if (fixA > 0.004) {
      ctx.globalAlpha = fixA;
      drawFixture(ctx, L, 0.16 + 0.84 * gain, -lift);
      ctx.globalAlpha = 1;
    }
    const lampK = (0.05 + 0.95 * gain) * (1 - smoothstep(0.55, 0.92, open));
    if (lampK > 0.004) {
      ctx.globalCompositeOperation = 'lighter';
      drawLamp(ctx, L, lampK, -lift);
      ctx.globalCompositeOperation = 'source-over';
    }

    // ---- dust catching the cone (fades as the stage clears) ----
    const dustK = gain * (1 - smoothstep(0.5, 0.92, open));
    if (dustK > 0.015) drawDust(ctx, L, t, dustK, front < 0.999 ? frontY : null);

    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
  }

  /* ============================== OVERLAY DOM ============================= */
  function buildOverlayDom() {
    const root = document.createElement('div');
    root.className = 'muk-opening';
    root.id = 'muk-opening';
    root.setAttribute('role', 'region');
    root.setAttribute('aria-label', '開場');
    root.style.zIndex = String(OPTS.zIndex);

    // Warm spill on the paper sits between the real page and the (transparent)
    // stage canvas: it only shows where the curtain has opened.
    const spill = document.createElement('div');
    spill.className = 'muk-opening__spill';
    spill.setAttribute('aria-hidden', 'true');
    root.appendChild(spill);

    const canvas = document.createElement('canvas');
    canvas.className = 'muk-opening__canvas';
    canvas.setAttribute('aria-hidden', 'true');
    root.appendChild(canvas);

    let soundBtn = null;
    if (OPTS.showSound) {
      soundBtn = document.createElement('button');
      soundBtn.type = 'button';
      soundBtn.className = 'muk-opening__sound';
      const glyph = document.createElement('span');
      glyph.className = 'muk-opening__glyph';
      glyph.setAttribute('aria-hidden', 'true');
      glyph.textContent = '音';
      const slabel = document.createElement('span');
      slabel.className = 'muk-opening__label';
      slabel.textContent = OPTS.soundLabel;
      const state = document.createElement('span');
      state.className = 'muk-opening__state';
      state.setAttribute('aria-hidden', 'true');
      state.textContent = '關';
      soundBtn.appendChild(glyph);
      soundBtn.appendChild(slabel);
      soundBtn.appendChild(state);
      soundBtn.addEventListener('click', function (e) {
        e.preventDefault();
        e.stopPropagation();
        setSound(!S.soundOn);
      });
      root.appendChild(soundBtn);
    }

    // NB: do not name this `skip` — it would shadow the module's skip() function.
    const skipBtn = document.createElement('button');
    skipBtn.type = 'button';
    skipBtn.className = 'muk-opening__skip';
    skipBtn.setAttribute('aria-label', '跳過開場');
    skipBtn.title = '跳過開場（Esc）';
    const sk = document.createElement('span');
    sk.textContent = OPTS.skipLabel;
    skipBtn.appendChild(sk);
    skipBtn.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      skip();
    });
    root.appendChild(skipBtn);

    S.overlay = root;
    S.spillEl = spill;
    S.canvas = canvas;
    S.btnSound = soundBtn;
    S.btnSkip = skipBtn;
    updateSoundUI();
  }

  function inertSiblings() {
    S.inerted = [];
    const kids = Array.from(document.body.children);
    for (let i = 0; i < kids.length; i++) {
      const el = kids[i];
      if (el === S.overlay) continue;
      const tag = el.tagName;
      if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'LINK' || tag === 'NOSCRIPT' || tag === 'TEMPLATE') continue;
      if (!el.inert) { S.inerted.push(el); el.inert = true; }
    }
  }
  function uninert() {
    for (let i = 0; i < S.inerted.length; i++) {
      try { S.inerted[i].inert = false; } catch (e) { /* noop */ }
    }
    S.inerted = [];
  }

  function attachOverlay() {
    if (S.attached || !S.overlay) return;
    S.attached = true;

    R.click = function (e) {
      if (e.target && e.target.closest && e.target.closest('button')) return;
      skip();
    };
    S.overlay.addEventListener('click', R.click);

    R.wheel = function (e) {
      if (S.done || S.mode === 'skipping') return;
      e.preventDefault();
      skip();
    };
    window.addEventListener('wheel', R.wheel, { passive: false });

    R.touchmove = function (e) {
      if (S.done || S.mode === 'skipping') return;
      e.preventDefault();
      skip();
    };
    window.addEventListener('touchmove', R.touchmove, { passive: false });

    R.keydown = function (e) {
      if (S.done || S.mode === 'skipping') return;
      if (e.key === 'Escape') { e.preventDefault(); skip(); return; }
      // Keyboard activation on a focused control is handled explicitly (rather
      // than relying on the browser to synthesise a click) so Enter/Space on
      // 「跳過」 works identically in every browser and automation driver.
      const btn = e.target && e.target.closest ? e.target.closest('button') : null;
      if (btn) {
        if (e.key === ' ' || e.key === 'Enter' || e.code === 'Space') {
          e.preventDefault();
          if (e.repeat) return;
          if (btn === S.btnSkip) skip();
          else if (btn === S.btnSound) setSound(!S.soundOn);
        }
        return;
      }
      if (e.key === ' ' || e.key === 'Enter' || e.code === 'Space') { e.preventDefault(); skip(); return; }
      if (['PageDown', 'PageUp', 'Home', 'End', 'ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight'].indexOf(e.key) !== -1) e.preventDefault();
    };
    window.addEventListener('keydown', R.keydown, true);

    R.resize = function () {
      clearTimeout(S.resizeTimer);
      S.resizeTimer = setTimeout(function () {
        if (S.done || S.mode === 'skipping' || !S.overlay || !S.overlay.isConnected) return;
        buildAll();
        const t = currentT();
        S.t = t;
        S.prevT = t;
        render(t);
        applyFrame(t);
      }, 120);
    };
    window.addEventListener('resize', R.resize);
    window.addEventListener('orientationchange', R.resize);
    inertSiblings();
  }

  // Stop listening / unlock the page, but keep the overlay in the DOM so it can
  // fade (natural release at hold, or a 200ms skip fade).
  function releaseInteractions() {
    if (R.click && S.overlay) S.overlay.removeEventListener('click', R.click);
    if (R.wheel) window.removeEventListener('wheel', R.wheel);
    if (R.touchmove) window.removeEventListener('touchmove', R.touchmove);
    if (R.keydown) window.removeEventListener('keydown', R.keydown, true);
    if (R.resize) {
      window.removeEventListener('resize', R.resize);
      window.removeEventListener('orientationchange', R.resize);
    }
    R.click = R.wheel = R.touchmove = R.keydown = R.resize = null;
    clearTimeout(S.resizeTimer);
    S.attached = false;
    uninert();
    html.classList.remove('muk-opening-active');
  }

  function ensureMounted() {
    if (!S.overlay) buildOverlayDom();
    if (S.overlay.parentNode !== document.body) document.body.appendChild(S.overlay);
    S.overlay.hidden = false;
    S.overlay.classList.remove('is-skipping', 'is-releasing', 'is-quiet', 'is-frozen');
    S.overlay.style.pointerEvents = '';
    S.overlay.style.opacity = '1';
    S.overlay.removeAttribute('aria-hidden');
    if (S.spillEl) S.spillEl.style.opacity = '0';
    html.classList.add('muk-opening-active');
    if (!S.attached) attachOverlay();
    updateSoundUI();
  }

  function removePending() { html.classList.remove('muk-opening-pending'); }

  /* ================================ AUDIO ================================= */
  function resolveSound() {
    if (OPTS.sound === true) return true;
    if (OPTS.sound === false) return false;
    const keys = Array.isArray(OPTS.soundStorageKey) ? OPTS.soundStorageKey : [OPTS.soundStorageKey];
    for (let i = 0; i < keys.length; i++) {
      try {
        const v = localStorage.getItem(keys[i]);
        if (v === 'on' || v === '1' || v === 'true') return true;
      } catch (e) { /* noop */ }
    }
    return false;
  }

  function initAudio() {
    if (S.audio.light) return;
    let base = String(OPTS.audioBase || '');
    if (base && base.charAt(base.length - 1) !== '/') base += '/';
    try {
      const a1 = new Audio(base + AUDIO.light);
      const a2 = new Audio(base + AUDIO.curtain);
      a1.preload = 'auto'; a2.preload = 'auto';
      a1.volume = 0.85; a2.volume = 0.82;
      S.audio.light = a1;
      S.audio.curtain = a2;
    } catch (e) { /* audio optional */ }
  }
  function playCue(name) {
    if (!S.soundOn) return;
    initAudio();
    const a = S.audio[name];
    if (!a) return;
    try {
      a.currentTime = 0;
      const p = a.play();
      if (p && p.catch) p.catch(function () {});
    } catch (e) { /* autoplay refusal is swallowed silently */ }
  }
  function stopAudio() {
    for (const k in S.audio) {
      const a = S.audio[k];
      if (!a) continue;
      try { a.pause(); a.currentTime = 0; } catch (e) { /* noop */ }
    }
  }
  function pauseAudio() {
    for (const k in S.audio) {
      const a = S.audio[k];
      if (!a) continue;
      try { a.pause(); } catch (e) { /* noop */ }
    }
  }
  function setSound(on) {
    S.soundOn = !!on;
    S.soundExplicit = true;
    if (S.soundOn) {
      initAudio();
      const t = currentT();
      S.fired.light = t >= S.cues.light;
      S.fired.curtain = t >= S.cues.curtain;
    } else {
      pauseAudio();
    }
    updateSoundUI();
  }
  function updateSoundUI() {
    const b = S.btnSound;
    if (!b) return;
    b.classList.toggle('is-on', S.soundOn);
    b.setAttribute('aria-pressed', S.soundOn ? 'true' : 'false');
    b.setAttribute('aria-label', '開場聲音：' + (S.soundOn ? '開' : '關'));
    b.title = '開場聲音';
    const st = b.querySelector('.muk-opening__state');
    if (st) st.textContent = S.soundOn ? '開' : '關';
  }
  function fireCues(prev, cur) {
    if (!S.soundOn || S.frozen) return;
    if (!S.fired.light && cur >= S.cues.light && prev < S.cues.light) { S.fired.light = true; playCue('light'); }
    if (!S.fired.curtain && cur >= S.cues.curtain && prev < S.cues.curtain) { S.fired.curtain = true; playCue('curtain'); }
  }

  /* ================================ EVENTS ================================ */
  function announce(kind) {
    const detail = { t: S.t, reason: S.reason || null, timeline: S.T };
    try {
      document.dispatchEvent(new CustomEvent('muk:opening:' + kind, { detail: detail }));
    } catch (e) { /* noop */ }
    try {
      if (kind === 'start') {
        if (typeof window.onOpeningStart === 'function') window.onOpeningStart(detail);
        if (typeof OPTS.onStart === 'function') OPTS.onStart(detail);
      } else if (kind === 'done') {
        if (typeof window.onOpeningDone === 'function') window.onOpeningDone(detail);
        if (typeof OPTS.onDone === 'function') OPTS.onDone(detail);
      }
    } catch (e) {
      if (window.console && console.error) console.error('[PilotOpening] hook error', e);
    }
  }

  /* =============================== SESSION ================================ */
  function seenBefore() {
    if (!OPTS.sessionOnce) return false;
    try { return sessionStorage.getItem(OPTS.sessionKey) === '1'; } catch (e) { return false; }
  }
  function markSeen(reason) {
    if (!OPTS.sessionOnce) return;
    const markReasons = ['timeline', 'skip', 'reduced-motion', 'deeplink'];
    if (markReasons.indexOf(reason) === -1) return;
    try { sessionStorage.setItem(OPTS.sessionKey, '1'); } catch (e) { /* noop */ }
  }

  function focusPage() {
    if (!OPTS.focusAfter) return;
    const reason = S.reason;
    if (['timeline', 'skip', 'reduced-motion'].indexOf(reason) === -1) return;
    try {
      const el = OPTS.focusSelector ? document.querySelector(OPTS.focusSelector) : null;
      if (!el || (S.overlay && S.overlay.contains(el))) return;
      if (!el.hasAttribute('tabindex')) el.setAttribute('tabindex', '-1');
      el.focus({ preventScroll: true });
    } catch (e) { /* noop */ }
  }

  /* =============================== TIMELINE =============================== */
  function currentT() {
    if (S.mode === 'running') return clamp((performance.now() - S.startAt) / 1000, 0, S.T.end);
    return S.t;
  }

  function applyFrame(t) {
    const { open } = stateAt(t);
    if (S.spillEl) {
      const k = spillAt(t, open);
      S.spillEl.style.opacity = k <= 0.001 ? '0' : k.toFixed(3);
    }
    if (S.overlay) {
      const op = overlayOpacityAt(t);
      S.overlay.style.opacity = op >= 0.999 ? '1' : op.toFixed(3);
    }
  }

  function tick(now) {
    if (S.mode !== 'running') return;
    const T = S.T;
    const t = clamp((now - S.startAt) / 1000, 0, T.end);
    S.t = t;
    fireCues(S.prevT, t);
    render(t);
    applyFrame(t);
    S.prevT = t;
    S.frames++;
    if (S.lastTick) {
      const dt = now - S.lastTick;
      if (dt > 0 && dt < 250) S.frameMs = S.frameMs ? S.frameMs * 0.9 + dt * 0.1 : dt;
    }
    S.lastTick = now;

    if (!S.released && t >= T.hold) {
      S.released = true;
      releaseInteractions();
      if (S.overlay) {
        S.overlay.classList.add('is-releasing');
        S.overlay.style.pointerEvents = 'none';
        S.overlay.setAttribute('aria-hidden', 'true');
      }
    }
    if (t >= T.end) { finish('timeline'); return; }
    S.raf = requestAnimationFrame(tick);
  }

  function finish(reason) {
    if (S.done) return;
    clearTimeout(S.skipTimer);
    S.done = true;
    S.reason = reason || 'timeline';
    S.mode = 'done';
    S.frozen = false;
    cancelAnimationFrame(S.raf);
    clearTimeout(S.resizeTimer);
    removePending();
    stopAudio();
    releaseInteractions();
    if (S.overlay) {
      S.overlay.style.opacity = '0';
      S.overlay.setAttribute('aria-hidden', 'true');
      if (S.overlay.parentNode) S.overlay.parentNode.removeChild(S.overlay);
    }
    html.classList.add('muk-opening-done');
    if (document.body) document.body.classList.add('muk-opening-done');
    markSeen(S.reason);
    focusPage();
    announce('done');
  }

  function startTimeline(fromT) {
    cancelAnimationFrame(S.raf);
    clearTimeout(S.skipTimer);
    S.done = false;
    S.frozen = false;
    S.released = false;
    S.mode = 'running';
    S.t = clamp(fromT || 0, 0, S.T.end);
    S.prevT = S.t;
    S.fired.light = S.t >= S.cues.light;
    S.fired.curtain = S.t >= S.cues.curtain;
    html.classList.remove('muk-opening-done');
    if (document.body) document.body.classList.remove('muk-opening-done');
    ensureMounted();
    if (!S.layers || !layoutMatches()) buildAll();
    render(S.t);
    applyFrame(S.t);
    S.startAt = performance.now() - S.t * 1000;
    S.lastTick = 0;
    S.frameMs = 0;
    S.frames = 0;
    announce('start');
    S.raf = requestAnimationFrame(tick);
  }

  // Skip: page is immediately live; canvas fades over 200ms, then teardown.
  function skip() {
    if (S.done || S.mode === 'skipping') return;
    S.reason = 'skip';
    S.mode = 'skipping';
    cancelAnimationFrame(S.raf);
    clearTimeout(S.skipTimer);
    removePending();
    stopAudio();
    releaseInteractions();
    if (S.overlay) {
      S.overlay.classList.add('is-skipping');
      S.overlay.style.pointerEvents = 'none';
      S.overlay.setAttribute('aria-hidden', 'true');
      void S.overlay.offsetWidth;   // commit the transition before changing opacity
      S.overlay.style.opacity = '0';
    }
    if (S.spillEl) S.spillEl.style.opacity = '0';
    S.skipTimer = setTimeout(function () { finish('skip'); }, 200);
  }

  function replay() {
    clearTimeout(S.skipTimer);
    try { if (window.scrollY) window.scrollTo(0, 0); } catch (e) { /* noop */ }
    S.done = false;
    S.frozen = false;
    S.released = false;
    S.reason = null;
    cancelAnimationFrame(S.raf);
    stopAudio();
    S.fired.light = false;
    S.fired.curtain = false;
    if (S.reduced && !OPTS.force) {
      removePending();
      ensureMounted();
      render(0);
      applyFrame(0);
      finish('reduced-motion');
      return;
    }
    ensureMounted();
    if (!S.layers || !layoutMatches()) buildAll();
    startTimeline(0);
  }

  // Freeze at t seconds for review/storyboards. null resumes (replay).
  function seek(t) {
    if (t === null || t === undefined) { replay(); return; }
    clearTimeout(S.skipTimer);
    cancelAnimationFrame(S.raf);
    const tt = clamp(Number(t) || 0, 0, S.T.end);
    S.reason = null;
    S.done = false;
    S.frozen = true;
    S.mode = 'frozen';
    S.released = false;
    S.t = tt;
    S.prevT = tt;
    if (tt >= S.T.end) { finish('frozen-end'); return; }
    html.classList.remove('muk-opening-done');
    if (document.body) document.body.classList.remove('muk-opening-done');
    ensureMounted();
    if (!S.layers || !layoutMatches()) buildAll();
    S.overlay.classList.add('is-frozen');
    S.overlay.classList.toggle('is-quiet', tt < 0.7);
    render(S.t);
    applyFrame(S.t);
  }

  function destroy() {
    clearTimeout(S.skipTimer);
    cancelAnimationFrame(S.raf);
    clearTimeout(S.resizeTimer);
    releaseInteractions();
    stopAudio();
    if (S.overlay && S.overlay.parentNode) S.overlay.parentNode.removeChild(S.overlay);
    html.classList.remove('muk-opening-active');
    html.classList.remove('muk-opening-pending');
    S.mode = 'done';
    S.done = true;
    S.frozen = false;
  }

  function stats() {
    const L = S.layout;
    return {
      version: VERSION,
      buildMs: Math.round(S.buildMs * 10) / 10,
      buildCount: S.buildCount,
      frames: S.frames,
      avgFrameMs: S.frameMs ? Math.round(S.frameMs * 100) / 100 : null,
      fps: S.frameMs ? Math.round(1000 / S.frameMs) : null,
      mode: S.mode,
      t: S.t,
      soundOn: S.soundOn,
      timeline: S.T,
      cues: S.cues,
      layout: L ? {
        W: L.W, H: L.H, dpr: L.dpr, portrait: L.portrait,
        floorY: L.floorY, floorVh: Math.round((L.floorY / L.H) * 1000) / 10,
        pelmetVh: Math.round(((L.pelmetH + L.dip) / L.H) * 1000) / 10,
        foldsPerSide: L.foldsPerSide,
        gapAtFullOpenVw: Math.round((2 * (L.travelTotal + L.W * L.lensFrac)) / L.W * 1000) / 10
      } : null
    };
  }

  /* ================================= BOOT ================================= */
  function boot() {
    if (S.booted) return;
    S.booted = true;

    const q = new URLSearchParams(location.search);
    const op = q.get('opening');
    if (op === '0' || op === 'off' || op === 'false') { finish('disabled'); return; }
    const forced = op === '1' || op === 'on' || op === 'true';

    S.reduced = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    S.soundOn = q.get('sound') === '1' ? true : q.get('sound') === '0' ? false : (S.soundExplicit ? S.soundOn : resolveSound());

    // Review freeze: ?t=2.2 (also ?t=3.8 → post-opening page). Dev-only.
    const tRaw = q.get('t');
    if (tRaw !== null && tRaw !== '' && isFinite(parseFloat(tRaw))) {
      const ft = clamp(parseFloat(tRaw), 0, S.T.end);
      if (ft >= S.T.end) { finish('frozen-end'); return; }
      S.frozen = true;
      ensureMounted();
      buildAll();
      S.t = ft;
      S.mode = 'frozen';
      S.overlay.classList.add('is-frozen');
      S.overlay.classList.toggle('is-quiet', ft < 0.7);
      render(S.t);
      applyFrame(S.t);
      S.raf = requestAnimationFrame(function () {
        S.raf = requestAnimationFrame(function () { removePending(); });
      });
      return;
    }

    if (S.reduced && !OPTS.force) { finish('reduced-motion'); return; }

    const deep = !forced && (
      OPTS.skipOnParams.some(function (k) { return q.has(k); }) ||
      (OPTS.skipOnHash && location.hash && location.hash.length > 1)
    );
    if (deep) { finish('deeplink'); return; }

    if (!forced && seenBefore()) { finish('seen'); return; }

    ensureMounted();
    if (S.soundOn) initAudio();   // stay truly silent (and load no audio) by default
    buildAll();
    render(0);
    applyFrame(0);

    if (!OPTS.autoStart) {
      S.mode = 'idle';
      removePending();
      return;
    }

    // Two frames so the closed stage is composited before the page beneath is
    // allowed to paint; the page was already laid out underneath.
    S.mode = 'arming';
    S.raf = requestAnimationFrame(function () {
      S.raf = requestAnimationFrame(function () {
        if (S.done || S.mode !== 'arming') return;
        removePending();
        startTimeline(0);
      });
    });
  }

  /* =============================== PUBLIC API ============================= */
  window.PilotOpening = {
    version: VERSION,
    timings: Object.assign({}, S.T),
    cues: Object.assign({}, S.cues),
    replay: replay,
    skip: skip,
    isDone: function () { return !!S.done; },
    seek: seek,
    setSound: setSound,
    isSoundOn: function () { return !!S.soundOn; },
    mount: function () { if (!S.booted) boot(); return window.PilotOpening; },
    destroy: destroy,
    stats: stats,
    __muk: true
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    setTimeout(boot, 0);
  }
})();
