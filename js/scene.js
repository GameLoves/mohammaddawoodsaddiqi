/*!
 * scene.js: the WebGL particle field behind the portfolio.
 * three.js r149 (UMD, window.THREE), classic script, no modules, no addons.
 *
 * One THREE.Points cloud morphs between procedural shapes, one per section:
 *   core (hero) · helix (about) · lattice (expertise) · knot (work)
 *   galaxy (company) · wave (process) · portal (contact)
 * Every particle carries its position in the CURRENT shape (aPosA) and the NEXT
 * shape (aPosB). A single progress uniform drives the morph; each particle has its
 * own delay and eased curve plus a swarm arc, so transitions read as a flock
 * reorganising rather than a linear lerp.
 *
 * Contract: mounts on #webgl; adds html.no-webgl and exits if THREE / WebGL is
 * unavailable; follows section[data-scene]; listens for 'site:ready' (intro);
 * exposes window.SiteScene = { setScene, pause, resume, setIntensity, destroy, info }.
 */
(function () {
  'use strict';

  var win = window;
  var doc = document;
  var root = doc.documentElement;
  var canvas = doc.getElementById('webgl');
  if (!canvas) return;

  var THREE = win.THREE;
  function fail() { root.classList.add('no-webgl'); }
  if (!THREE || typeof THREE.WebGLRenderer !== 'function' || typeof THREE.ShaderMaterial !== 'function') { fail(); return; }

  /* ------------------------------------------------------------------ *
   * Environment & budgets
   * ------------------------------------------------------------------ */
  var mm = function (q) { try { return win.matchMedia ? win.matchMedia(q) : null; } catch (e) { return null; } };
  var mqReduce = mm('(prefers-reduced-motion: reduce)');
  var mqCoarse = mm('(pointer: coarse)');
  var reduced = !!(mqReduce && mqReduce.matches);

  function viewW() { return Math.max(1, root.clientWidth || win.innerWidth || 1); }
  function viewH() { return Math.max(1, win.innerHeight || root.clientHeight || 1); }

  var MOBILE = !!(mqCoarse && mqCoarse.matches) || viewW() < 760;
  var cores = navigator.hardwareConcurrency || 4;
  var memory = navigator.deviceMemory || 8;
  var LOW_END = cores <= 4 || memory <= 4;
  var COUNT = MOBILE ? (LOW_END ? 4500 : 6000) : (LOW_END ? 10000 : (viewW() >= 1800 ? 18000 : 16000));
  var DPR_CAP = MOBILE ? 1.25 : 1.75;

  var FOV = 45;
  var CAM_Z = 6;
  var STAG = 0.45;          // fraction of the morph used for per-particle delays
  var MORPH_DUR = 1.75;     // seconds
  var INTRO_DUR = 2.9;
  var DEFAULT_SCENE = 'core';

  /* ------------------------------------------------------------------ *
   * Context (created by hand so a failure is silent: three would log)
   * ------------------------------------------------------------------ */
  var ctxAttrs = {
    alpha: true, antialias: false, depth: false, stencil: false,
    premultipliedAlpha: true, preserveDrawingBuffer: false,
    powerPreference: 'high-performance', failIfMajorPerformanceCaveat: false
  };
  var gl = null;
  try {
    gl = canvas.getContext('webgl2', ctxAttrs) || canvas.getContext('webgl', ctxAttrs) || canvas.getContext('experimental-webgl', ctxAttrs);
  } catch (e) { gl = null; }
  if (!gl) { fail(); return; }

  var renderer;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas: canvas, context: gl, alpha: true, antialias: false, depth: false, stencil: false,
      premultipliedAlpha: true, powerPreference: 'high-performance'
    });
  } catch (e) { fail(); return; }
  renderer.setClearColor(0x000000, 0);
  renderer.sortObjects = false;

  /* ------------------------------------------------------------------ *
   * Small math helpers & seeded random
   * ------------------------------------------------------------------ */
  var TAU = Math.PI * 2;
  var GOLDEN = Math.PI * (3 - Math.sqrt(5));
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function damp(cur, target, rate, dt) { return cur + (target - cur) * (1 - Math.exp(-rate * dt)); }
  function norm3(x, y, z) { var l = Math.sqrt(x * x + y * y + z * z) || 1; return [x / l, y / l, z / l]; }

  function mulberry(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function gaussFrom(R) {
    var spare = null;
    return function () {
      if (spare !== null) { var s = spare; spare = null; return s; }
      var u = 0, v = 0;
      while (u === 0) u = R();
      while (v === 0) v = R();
      var m = Math.sqrt(-2 * Math.log(u));
      spare = m * Math.sin(TAU * v);
      return m * Math.cos(TAU * v);
    };
  }

  /* ------------------------------------------------------------------ *
   * Shape encoding. Each particle in a shape = (x, y, z, w) where
   *   w = role * 8 + level * 2 + t
   * role: per-particle animation in the vertex shader (see anim()),
   * level 0..3: brightness/size class, t: position on the brand gradient.
   * ------------------------------------------------------------------ */
  function enc(role, lvl, t) { return role * 8 + lvl * 2 + clamp(t, 0.004, 0.996); }

  // Ring normals for the hero core (shared by JS snapshot + GLSL)
  var N1 = norm3(0.34, 0.92, 0.22);
  var N2 = norm3(-0.55, 0.5, 0.67);

  // Animation constants shared by GLSL and the JS mirror
  var K = {
    swirl: 0.22, swirlAmp: 0.55, ring1: 0.2, ring2: -0.14, spin: 0.14, twist: 0.3, rim: -0.08,
    knotSpin: 0.11, knotWobble: 0.42,
    tunMin: -9.0, tunLen: 9.5, tunFlow: 0.42, tunR: 0.16, tunSpin: 0.12, tunTwist: 0.22
  };

  function writer(n) {
    var a = new Float32Array(n * 4);
    var i = 0;
    return {
      a: a,
      put: function (x, y, z, role, lvl, t) {
        if (i >= n) return false;
        var o = i * 4;
        a[o] = x; a[o + 1] = y; a[o + 2] = z; a[o + 3] = enc(role, lvl, t);
        i++;
        return true;
      },
      count: function () { return i; },
      full: function () { return i >= n; }
    };
  }

  function shuffle4(a, R) {
    var n = a.length / 4;
    for (var i = n - 1; i > 0; i--) {
      var j = Math.floor(R() * (i + 1));
      var oi = i * 4, oj = j * 4;
      for (var k = 0; k < 4; k++) { var t = a[oi + k]; a[oi + k] = a[oj + k]; a[oj + k] = t; }
    }
    return a;
  }

  function basis(n) {
    var ax = Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    var u = norm3(n[1] * ax[2] - n[2] * ax[1], n[2] * ax[0] - n[0] * ax[2], n[0] * ax[1] - n[1] * ax[0]);
    var v = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]];
    return [u, v];
  }

  /* ---------------- core: luminous shell, inner swirl, two orbit rings ---------------- */
  function genCore(n, R, G) {
    var w = writer(n);
    var RS = 1.3;
    var D = norm3(-0.7, 0.55, 0.45);
    var nShell = Math.floor(n * 0.40), nBelt = Math.floor(n * 0.09), nInner = Math.floor(n * 0.21), nR1 = Math.floor(n * 0.16);
    var j, x, y, z, r, phi, t;
    for (j = 0; j < nShell; j++) {
      y = 1 - 2 * (j + 0.5) / nShell;
      r = Math.sqrt(1 - y * y);
      phi = j * GOLDEN;
      x = Math.cos(phi) * r; z = Math.sin(phi) * r;
      var rr = RS * (1 + G() * 0.006);
      t = 0.5 - 0.5 * (x * D[0] + y * D[1] + z * D[2]);
      w.put(x * rr, y * rr, z * rr, 10, 1, t * 0.97);
    }
    // denser equator: a luminous belt
    for (j = 0; j < nBelt; j++) {
      y = G() * 0.07;
      var rb = Math.sqrt(Math.max(0, RS * RS - y * y)) * (1 + G() * 0.012);
      phi = R() * TAU;
      x = Math.cos(phi) * rb; z = Math.sin(phi) * rb;
      t = 0.5 - 0.5 * (x * D[0] + y * D[1] + z * D[2]) / RS;
      w.put(x, y, z, 10, 2, t * 0.97);
    }
    // inner swirling volume: rejection-sampled filaments, hot amber centre
    var target = nShell + nBelt + nInner, guard = 0;
    while (w.count() < target && guard++ < n * 60) {
      x = R() * 2 - 1; y = R() * 2 - 1; z = R() * 2 - 1;
      var d2 = x * x + y * y + z * z;
      if (d2 > 1) continue;
      var f = Math.sin(x * 4.1 + Math.sin(y * 3.3) * 1.6) * Math.sin(z * 3.7 + Math.sin(x * 2.9) * 1.7) * Math.sin(y * 4.4 + Math.sin(z * 3.1) * 1.4);
      var keep = Math.pow(1 - Math.abs(f), 5) * (1 - Math.sqrt(d2) * 0.45);
      if (R() > keep) continue;
      r = Math.sqrt(d2);
      w.put(x * 0.98, y * 0.98, z * 0.98, 1, r < 0.42 ? 2 : 1, 0.99 - r * 0.62);
    }
    while (w.count() < target) { // safety
      var rr2 = Math.pow(R(), 0.6) * 0.9;
      var dd = norm3(G(), G(), G());
      w.put(dd[0] * rr2, dd[1] * rr2, dd[2] * rr2, 1, 1, 0.99 - rr2 * 0.62);
    }
    function ring(count, nrm, radius, tBase, tSpan, role, sats) {
      var b = basis(nrm), u = b[0], v = b[1];
      var made = 0, g2 = 0;
      while (made < count && g2++ < count * 20) {
        var th, rr3, lvl = 1, h;
        if (R() < 0.03) { // bright comet-like satellites travelling with the ring
          th = sats[Math.floor(R() * sats.length)] - Math.abs(G()) * 0.09;
          rr3 = radius + G() * 0.012; h = G() * 0.012; lvl = R() < 0.4 ? 3 : 2;
        } else {
          th = R() * TAU;
          var s = Math.sin(th * 1.5 + 0.7);
          if (R() > 0.45 + 0.55 * s * s) continue; // clumpy density so rotation reads
          rr3 = radius + G() * 0.028; h = G() * 0.012;
          if (R() < 0.18) { rr3 = radius + G() * 0.11; h = G() * 0.04; lvl = 0; }
        }
        var c = Math.cos(th) * rr3, sn = Math.sin(th) * rr3;
        var tt = tBase + tSpan * (0.5 + 0.5 * Math.sin(th + 0.4));
        if (w.put(u[0] * c + v[0] * sn + nrm[0] * h, u[1] * c + v[1] * sn + nrm[1] * h, u[2] * c + v[2] * sn + nrm[2] * h, role, lvl, tt)) made++;
        else break;
      }
    }
    ring(nR1, N1, 1.86, 0.02, 0.36, 2, [0.4, 2.6, 4.4]);
    ring(n - w.count(), N2, 2.0, 0.74, 0.25, 3, [1.2, 3.9]);
    while (!w.full()) { phi = R() * TAU; w.put(Math.cos(phi) * 2.0, 0, Math.sin(phi) * 2.0, 3, 1, 0.85); }
    return w.a;
  }

  /* ---------------- helix: double helix with rungs ---------------- */
  function genHelix(n, R, G) {
    var w = writer(n);
    var H = 4.2, RAD = 0.74, TURNS = 2.1, RUNGS = 26;
    var nStrand = Math.floor(n * 0.33), nRung = Math.floor(n * 0.22);
    function strandPos(y, s) {
      var th = (y / H) * TURNS * TAU + s * Math.PI;
      return [Math.cos(th) * RAD, y, Math.sin(th) * RAD];
    }
    var i, y, p, u;
    for (var s = 0; s < 2; s++) {
      for (i = 0; i < nStrand; i++) {
        y = (R() - 0.5) * H;
        p = strandPos(y, s);
        var q = 0.055;
        var lvl = R() < 0.06 ? 3 : 1;
        var tt = s === 0 ? 0.03 + 0.3 * (y / H + 0.5) : 0.72 + 0.26 * (0.5 - y / H);
        w.put(p[0] + G() * q, y + G() * q * 0.6, p[2] + G() * q, 7, lvl, tt);
      }
    }
    for (i = 0; i < nRung; i++) {
      var k = Math.floor(R() * RUNGS);
      y = -H / 2 + (k + 0.5) * H / RUNGS;
      var a = strandPos(y, 0), b = strandPos(y, 1);
      u = R();
      w.put(a[0] + (b[0] - a[0]) * u + G() * 0.012, y + G() * 0.012, a[2] + (b[2] - a[2]) * u + G() * 0.012, 7, u < 0.06 || u > 0.94 ? 2 : 1, 0.06 + 0.88 * u);
    }
    while (!w.full()) { // sparse orbiting data motes
      var r = 1.05 + Math.pow(R(), 0.7) * 1.1;
      var th2 = R() * TAU;
      y = (R() - 0.5) * (H + 0.6);
      w.put(Math.cos(th2) * r, y, Math.sin(th2) * r, 7, 0, R() * 0.95);
    }
    return w.a;
  }

  /* ---------------- lattice: cube of nodes and edges ("architecture") ---------------- */
  function genLattice(n, R, G) {
    var w = writer(n);
    var GN = 4, SPAN = 2.4, STEP = SPAN / (GN - 1), H0 = SPAN / 2;
    var nodes = [], edges = [];
    var i, j, k;
    for (i = 0; i < GN; i++) for (j = 0; j < GN; j++) for (k = 0; k < GN; k++) nodes.push([-H0 + i * STEP, -H0 + j * STEP, -H0 + k * STEP, i, j, k]);
    function idx(a, b, c) { return (a * GN + b) * GN + c; }
    for (i = 0; i < GN; i++) for (j = 0; j < GN; j++) for (k = 0; k < GN; k++) {
      if (i < GN - 1) edges.push([idx(i, j, k), idx(i + 1, j, k)]);
      if (j < GN - 1) edges.push([idx(i, j, k), idx(i, j + 1, k)]);
      if (k < GN - 1) edges.push([idx(i, j, k), idx(i, j, k + 1)]);
    }
    function tcol(x, y, z) { return clamp((x - y * 0.6 + z * 0.4 + 2.4) / 4.8, 0, 1); }
    var hot = {};
    var HR = mulberry(77);
    for (i = 0; i < 9; i++) hot[Math.floor(HR() * nodes.length)] = 1;
    var nNode = Math.floor(n * 0.1), nEdge = Math.floor(n * 0.84);
    for (i = 0; i < nNode; i++) {
      var ni = Math.floor(R() * nodes.length), nd = nodes[ni];
      var sp = hot[ni] ? 0.03 : 0.018;
      var x = nd[0] + G() * sp, y = nd[1] + G() * sp, z = nd[2] + G() * sp;
      w.put(x, y, z, 6, 2, hot[ni] ? 0.95 : tcol(x, y, z));
    }
    for (i = 0; i < nEdge; i++) {
      var e = edges[Math.floor(R() * edges.length)], a = nodes[e[0]], b = nodes[e[1]];
      var u = R();
      var ex = a[0] + (b[0] - a[0]) * u + G() * 0.005, ey = a[1] + (b[1] - a[1]) * u + G() * 0.005, ez = a[2] + (b[2] - a[2]) * u + G() * 0.005;
      w.put(ex, ey, ez, 6, 1, tcol(ex, ey, ez));
    }
    // signal packets: short bright beads sitting on a few edges
    var packets = [];
    for (i = 0; i < 26; i++) packets.push([Math.floor(R() * edges.length), 0.15 + R() * 0.7, R() < 0.55 ? 0.97 : 0.03]);
    while (!w.full()) {
      var pk = packets[Math.floor(R() * packets.length)], e2 = edges[pk[0]], a2 = nodes[e2[0]], b2 = nodes[e2[1]];
      var u2 = clamp(pk[1] + G() * 0.05, 0, 1);
      w.put(a2[0] + (b2[0] - a2[0]) * u2 + G() * 0.006, a2[1] + (b2[1] - a2[1]) * u2 + G() * 0.006, a2[2] + (b2[2] - a2[2]) * u2 + G() * 0.006, 6, 2, pk[2]);
    }
    return w.a;
  }

  /* ---------------- knot: (2,3) torus knot tube ---------------- */
  function genKnot(n, R, G) {
    var w = writer(n);
    var P = 2, Q = 3, SC = 0.62, TUBE = 0.2;
    function curve(u) {
      var r = Math.cos(Q * u) + 2;
      return [r * Math.cos(P * u) * SC, r * Math.sin(P * u) * SC, -Math.sin(Q * u) * SC];
    }
    var eps = 0.002;
    while (!w.full()) {
      var u = R() * TAU;
      var c = curve(u), c1 = curve(u + eps), c0 = curve(u - eps);
      var T = norm3(c1[0] - c0[0], c1[1] - c0[1], c1[2] - c0[2]);
      var Nn = norm3(c1[0] + c0[0] - 2 * c[0], c1[1] + c0[1] - 2 * c[1], c1[2] + c0[2] - 2 * c[2]);
      var B = [T[1] * Nn[2] - T[2] * Nn[1], T[2] * Nn[0] - T[0] * Nn[2], T[0] * Nn[1] - T[1] * Nn[0]];
      var ph = R() * TAU;
      var inner = R() < 0.16;
      var rr = inner ? TUBE * 0.35 * Math.sqrt(R()) : TUBE * (0.82 + 0.18 * R());
      var cx = Math.cos(ph) * rr, sy = Math.sin(ph) * rr;
      var tt = 0.5 + 0.48 * Math.sin(u * 3.0 + 0.6);
      w.put(c[0] + Nn[0] * cx + B[0] * sy, c[1] + Nn[1] * cx + B[1] * sy, c[2] + Nn[2] * cx + B[2] * sy, 9, inner ? 2 : (R() < 0.04 ? 3 : 1), tt);
    }
    return w.a;
  }

  /* ---------------- galaxy: amber core, spiral arms fading to blue ---------------- */
  function genGalaxy(n, R, G) {
    var w = writer(n);
    var ARMS = 3, RMAX = 2.4;
    var nCore = Math.floor(n * 0.13), nArm = Math.floor(n * 0.69);
    var i;
    for (i = 0; i < nCore; i++) {
      var g = Math.abs(G());
      var d = norm3(G(), G() * 0.6, G());
      var r0 = g * 0.22;
      w.put(d[0] * r0, d[1] * r0, d[2] * r0, 6, r0 < 0.1 ? 2 : 1, 0.88 + R() * 0.11);
    }
    for (i = 0; i < nArm; i++) {
      var arm = Math.floor(R() * ARMS);
      var r = 0.16 + Math.pow(R(), 1.15) * (RMAX - 0.16);
      var th = arm * TAU / ARMS + r * 2.05 + G() * (0.16 + 0.06 * r);
      var rr = r + G() * 0.05 * r;
      var y = G() * (0.045 + 0.03 * r);
      var tt = 1 - clamp((r - 0.15) / 2.1, 0, 1);
      tt = tt * tt * 0.98 + G() * 0.03;
      w.put(Math.cos(th) * rr, y, Math.sin(th) * rr, 6, r < 0.55 ? 2 : (R() < 0.04 ? 3 : 1), tt);
    }
    while (!w.full()) { // faint disc dust between arms
      var r2 = Math.sqrt(R()) * (RMAX + 0.2);
      var th2 = R() * TAU;
      w.put(Math.cos(th2) * r2, G() * 0.06, Math.sin(th2) * r2, 6, 0, (1 - clamp(r2 / 2.2, 0, 1)) * 0.6);
    }
    return w.a;
  }

  /* ---------------- wave: dotted surface, undulated in the vertex shader ---------------- */
  function genWave(n, R) {
    var w = writer(n);
    var X0 = -5, X1 = 5, Z0 = -3.4, Z1 = 1.5;
    var cols = Math.ceil(Math.sqrt(n * (X1 - X0) / (Z1 - Z0)));
    var rows = Math.ceil(n / cols);
    for (var i = 0; i < n; i++) {
      var c = i % cols, r = Math.floor(i / cols);
      var x = X0 + (X1 - X0) * c / (cols - 1);
      var z = Z0 + (Z1 - Z0) * r / Math.max(1, rows - 1);
      var lvl = R() < 0.015 ? 3 : 1;
      w.put(x, 0, z, 4, lvl, (x - X0) / (X1 - X0));
    }
    return w.a;
  }

  /* ---------------- portal: rim + vortex tunnel flowing toward the viewer ---------------- */
  function genPortal(n, R, G) {
    var w = writer(n);
    var RIM = 1.55, ARMS = 7;
    var nRim = Math.floor(n * 0.24), nTun = Math.floor(n * 0.58), nInner = Math.floor(n * 0.06);
    var i, th, r, z;
    for (i = 0; i < nRim; i++) {
      th = R() * TAU;
      r = RIM + G() * 0.035 + (R() < 0.12 ? Math.abs(G()) * 0.12 : 0);
      var tt = 0.6 + 0.38 * Math.cos(th - 0.9);
      w.put(Math.cos(th) * r, Math.sin(th) * r, G() * 0.04, 8, R() < 0.05 ? 3 : 2, tt);
    }
    for (i = 0; i < nTun; i++) {
      z = 0.5 - 9.5 * Math.pow(R(), 1.5);
      var arm = Math.floor(R() * ARMS);
      th = arm * TAU / ARMS - z * 0.62 + G() * 0.1;
      r = RIM * Math.exp(z * K.tunR) * (1 + G() * 0.035);
      var t2 = clamp(0.92 + z * 0.1, 0.02, 0.98);
      w.put(Math.cos(th) * r, Math.sin(th) * r, z, 5, R() < 0.03 ? 3 : 1, t2);
    }
    for (i = 0; i < nInner; i++) {
      z = -1 - 8 * R();
      th = R() * TAU;
      r = RIM * Math.exp(z * K.tunR) * (0.2 + 0.6 * R());
      w.put(Math.cos(th) * r, Math.sin(th) * r, z, 5, 0, 0.3 + R() * 0.4);
    }
    while (!w.full()) { // soft outer halo
      th = R() * TAU;
      r = RIM + 0.25 + Math.pow(R(), 1.6) * 1.0;
      w.put(Math.cos(th) * r, Math.sin(th) * r, G() * 0.2, 8, 0, 0.08 + R() * 0.4);
    }
    return w.a;
  }

  /* ---------------- scatter: the pre-intro cloud ---------------- */
  function genScatter(n, R, G) {
    var w = writer(n);
    while (!w.full()) {
      var d = norm3(G(), G(), G());
      var r = 2.2 + Math.pow(R(), 0.7) * 6.5;
      var z = clamp(d[2] * r, -8, 2);
      w.put(d[0] * r, d[1] * r * 0.8, z, 0, 0, R());
    }
    return w.a;
  }

  /* ------------------------------------------------------------------ *
   * Shape table: tilt (Euler XYZ), extents (half-size in local units after
   * tilt), desktop layout d (x/y as a fraction of the visible half-width/height
   * at the shape plane, s = max scale, o = intensity, z = point size), and the
   * portrait/mobile layout m (always centred).
   * ------------------------------------------------------------------ */
  var SHAPES = {
    core:    { gen: genCore,    tilt: [0.16, 0, 0.06],  ext: [2.2, 2.05], fw: 1.9, d: { x: 0.54, y: 0.0, s: 1.16, o: 1.0, z: 1.0 },  m: { y: 0.04, s: 1.0, o: 0.38, z: 1.0 } },
    helix:   { gen: genHelix,   tilt: [0.25, 0, -0.52], ext: [1.75, 2.15], d: { x: 0.62, y: 0.0, s: 1.0, o: 0.55, z: 1.0 }, m: { s: 0.85, o: 0.22, z: 1.0 } },
    lattice: { gen: genLattice, tilt: [0.5, 0, 0.14],  ext: [2.0, 2.1],  d: { x: 0.56, y: 0.0, s: 0.9, o: 0.55, z: 0.9 },  m: { s: 0.9, o: 0.32, z: 0.9 } },
    knot:    { gen: genKnot,    tilt: [0.2, 0, 0],     ext: [2.0, 1.95], d: { x: 0.0, y: 0.0, s: 1.05, o: 0.17, z: 1.0 }, m: { s: 1.0, o: 0.15, z: 1.0 } },
    galaxy:  { gen: genGalaxy,  tilt: [1.08, 0, 0.38], ext: [2.5, 2.2], fw: 1.6, d: { x: -0.5, y: 0.02, s: 1.12, o: 0.7, z: 1.0 }, m: { s: 1.0, o: 0.3, z: 1.0 } },
    wave:    { gen: genWave,    tilt: [0.42, 0, 0],    ext: [5.0, 1.2], bleed: true, d: { x: 0.0, y: -0.42, s: 1.0, o: 0.85, z: 0.85 }, m: { y: -0.5, s: 0.62, o: 0.5, z: 0.75 } },
    portal:  { gen: genPortal,  tilt: [0.06, -0.08, 0], ext: [2.5, 2.5], d: { x: 0.0, y: 0.0, s: 1.05, o: 0.95, z: 1.0 }, m: { s: 1.0, o: 0.8, z: 1.0 } }
  };
  var SHAPE_NAMES = Object.keys(SHAPES);

  /* ------------------------------------------------------------------ *
   * Build data
   * ------------------------------------------------------------------ */
  var shapeData = {};
  SHAPE_NAMES.forEach(function (name, i) {
    var R = mulberry(1013 + i * 7919);
    shapeData[name] = shuffle4(SHAPES[name].gen(COUNT, R, gaussFrom(R)), R);
  });
  (function () { var R = mulberry(4242); shapeData.__scatter = genScatter(COUNT, R, gaussFrom(R)); })();

  var seedArr = new Float32Array(COUNT * 4);
  var dirArr = new Float32Array(COUNT * 3);
  (function () {
    var R = mulberry(99991), G = gaussFrom(R);
    for (var i = 0; i < COUNT; i++) {
      seedArr[i * 4] = R();
      seedArr[i * 4 + 1] = 0.55 + Math.pow(R(), 3.2) * 2.1;
      seedArr[i * 4 + 2] = R();
      seedArr[i * 4 + 3] = R();
      var d = norm3(G(), G(), G()), m = 0.5 + R() * 0.7;
      dirArr[i * 3] = d[0] * m; dirArr[i * 3 + 1] = d[1] * m; dirArr[i * 3 + 2] = d[2] * m;
    }
  })();

  var geo = new THREE.BufferGeometry();
  var attrA = new THREE.BufferAttribute(new Float32Array(shapeData.__scatter), 4);
  var attrB = new THREE.BufferAttribute(new Float32Array(shapeData.core), 4);
  attrA.setUsage(THREE.DynamicDrawUsage);
  attrB.setUsage(THREE.DynamicDrawUsage);
  // 'position' carries the per-particle swarm direction (three requires the attribute name)
  geo.setAttribute('position', new THREE.BufferAttribute(dirArr, 3));
  geo.setAttribute('aPosA', attrA);
  geo.setAttribute('aPosB', attrB);
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seedArr, 4));
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 50);

  /* ------------------------------------------------------------------ *
   * Shaders
   * ------------------------------------------------------------------ */
  function f(v) { var s = (+v).toFixed(6); return s.indexOf('.') < 0 ? s + '.0' : s; }
  function v3(a) { return 'vec3(' + f(a[0]) + ',' + f(a[1]) + ',' + f(a[2]) + ')'; }

  var GLSL_COMMON = [
    'const vec3 N1 = ' + v3(N1) + ';',
    'const vec3 N2 = ' + v3(N2) + ';',
    'vec3 rotY(vec3 p, float a){ float c = cos(a), s = sin(a); return vec3(c*p.x + s*p.z, p.y, -s*p.x + c*p.z); }',
    'vec3 rotZ(vec3 p, float a){ float c = cos(a), s = sin(a); return vec3(c*p.x - s*p.y, s*p.x + c*p.y, p.z); }',
    'vec3 rotAx(vec3 v, vec3 n, float a){ float c = cos(a), s = sin(a); return v*c + cross(n, v)*s + n*dot(n, v)*(1.0 - c); }',
    'float waveH(vec3 p, float t){ return sin(p.x*0.9 + t*0.9)*0.26 + sin(p.z*1.4 - t*0.7 + p.x*0.35)*0.2 + sin((p.x + p.z)*2.3 + t*1.4)*0.05; }',
    'vec3 anim(vec3 p, float role, float t, inout float fade){',
    '  if (role < 0.5) return p;',
    '  if (role < 1.5) { float r = length(p.xz); return rotY(p, t*' + f(K.swirl) + ' + sin(t*0.35 + r*3.2)*' + f(K.swirlAmp) + '); }',
    '  if (role < 2.5) return rotAx(p, N1, t*' + f(K.ring1) + ');',
    '  if (role < 3.5) return rotAx(p, N2, t*' + f(K.ring2) + ');',
    '  if (role < 4.5) { float h = waveH(p, t); p.y += h; fade *= 0.5 + 1.7 * clamp(h + 0.18, 0.0, 0.75); return p; }',
    '  if (role < 5.5) {',
    '    float z = mod(p.z - ' + f(K.tunMin) + ' + t*' + f(K.tunFlow) + ', ' + f(K.tunLen) + ') + ' + f(K.tunMin) + ';',
    '    vec2 xy = p.xy * exp((z - p.z)*' + f(K.tunR) + ');',
    '    fade *= smoothstep(' + f(K.tunMin) + ', ' + f(K.tunMin + 3.0) + ', z) * (1.0 - smoothstep(0.05, 0.5, z));',
    '    return rotZ(vec3(xy, z), t*' + f(K.tunSpin) + ' + z*' + f(K.tunTwist) + ');',
    '  }',
    '  if (role < 6.5) return rotY(p, t*' + f(K.spin) + ');',
    '  if (role < 7.5) return rotY(p, t*' + f(K.twist) + ' + p.y*0.16*sin(t*0.3));',
    '  if (role < 8.5) return rotZ(p, t*' + f(K.rim) + ');',
    '  if (role < 9.5) return rotY(rotZ(p, t*' + f(K.knotSpin) + '), sin(t*0.23)*' + f(K.knotWobble) + ');',
    '  return rotY(p, t*' + f(K.spin) + ');',
    '}'
  ].join('\n');

  var VERT = [
    'uniform float uTime;',
    'uniform float uProgress;',
    'uniform float uSwarm;',
    'uniform float uSize;',
    'uniform float uPx;',
    'uniform float uOpacity;',
    'uniform float uEnergy;',
    'uniform float uDrift;',
    'uniform float uMouseK;',
    'uniform vec3 uMouse;',
    'uniform mat4 uXA;',
    'uniform mat4 uXB;',
    'attribute vec4 aPosA;',
    'attribute vec4 aPosB;',
    'attribute vec4 aSeed;',
    'varying vec3 vColor;',
    'varying float vAlpha;',
    'varying float vCore;',
    GLSL_COMMON,
    // luminous limb for the hero shell (role 10): brighter where the surface turns away
    'float shellGlow(vec3 p, vec3 c){ vec3 n = normalize(p - c); vec3 v = normalize(cameraPosition - p); float fr = 1.0 - abs(dot(n, v)); return 0.4 + 1.45 * fr * fr * fr; }',
    'vec3 grad(float t){',
    '  vec3 c = mix(vec3(0.239, 0.420, 1.0), vec3(0.482, 0.361, 1.0), smoothstep(0.0, 0.4, t));',
    '  c = mix(c, vec3(1.0, 0.478, 0.122), smoothstep(0.42, 0.76, t));',
    '  return mix(c, vec3(1.0, 0.690, 0.180), smoothstep(0.8, 1.0, t));',
    '}',
    'void decode(float w, out float role, out float lvl, out float t){',
    '  role = floor(w * 0.125); float rem = w - role * 8.0; lvl = floor(rem * 0.5); t = rem - lvl * 2.0;',
    '}',
    'void main(){',
    '  float rA, lA, tA, rB, lB, tB;',
    '  decode(aPosA.w, rA, lA, tA);',
    '  decode(aPosB.w, rB, lB, tB);',
    '  float fA = 1.0; float fB = 1.0;',
    '  vec3 pA = (uXA * vec4(anim(aPosA.xyz, rA, uTime, fA), 1.0)).xyz;',
    '  vec3 pB = (uXB * vec4(anim(aPosB.xyz, rB, uTime, fB), 1.0)).xyz;',
    '  if (rA > 9.5) fA *= shellGlow(pA, uXA[3].xyz);',
    '  if (rB > 9.5) fB *= shellGlow(pB, uXB[3].xyz);',
    '  float delay = (0.6 * aSeed.x + 0.4 * clamp(length(aPosB.xyz) * 0.4, 0.0, 1.0)) * ' + f(STAG) + ';',
    '  float k = clamp((uProgress - delay) / ' + f(1 - STAG) + ', 0.0, 1.0);',
    '  float m = 2.0 - 2.0 * k;',
    '  float e = k < 0.5 ? 4.0 * k * k * k : 1.0 - m * m * m * 0.5;',
    '  vec3 p = mix(pA, pB, e);',
    '  vec3 ctr = mix(uXA[3].xyz, uXB[3].xyz, e);',
    '  float arc = sin(3.14159265 * k);',
    '  p += (position + (p - ctr) * 0.25) * arc * uSwarm;',
    // curl-ish drift: two octaves of crossed sines
    '  vec3 q = p * 0.85 + aSeed.x * 0.35;', // spatially coherent: structures warp, they do not blur
    '  vec3 dr = vec3(sin(q.y * 1.7 + uTime * 0.61) + 0.5 * sin(q.z * 2.9 - uTime * 0.43),',
    '                 sin(q.z * 1.5 + uTime * 0.53) + 0.5 * sin(q.x * 3.1 + uTime * 0.57),',
    '                 sin(q.x * 1.9 - uTime * 0.41) + 0.5 * sin(q.y * 2.7 + uTime * 0.67));',
    '  p += dr * (uDrift * (1.0 + arc * 2.5) + uEnergy * 0.1);',
    '  p += normalize(p - ctr + vec3(0.0001)) * uEnergy * 0.32 * (0.4 + aSeed.z);',
    '  vec4 world = modelMatrix * vec4(p, 1.0);',
    '  vec2 dm = world.xy - uMouse.xy;',
    '  float dl = length(dm);',
    '  float push = uMouseK * exp(-dl * dl * 2.4);',
    '  world.xy += dm / (dl + 0.04) * push * 0.42;',
    '  world.z += push * 0.3;',
    '  vec4 mv = viewMatrix * world;',
    '  gl_Position = projectionMatrix * mv;',
    '  float lvl = mix(lA, lB, e);',
    '  float sz = uSize * aSeed.y * (0.82 + lvl * 0.26) * (1.0 + uEnergy * 0.35) * uPx / max(0.3, -mv.z);',
    '  gl_PointSize = clamp(sz, 1.0, 64.0);',
    '  float lb = 0.42 + lvl * 0.22 + lvl * lvl * 0.1;',
    '  float tw = 0.74 + 0.26 * sin(uTime * (0.9 + aSeed.z * 2.6) + aSeed.w * 43.0);',
    '  float fade = mix(fA, fB, e);',
    '  vColor = grad(mix(tA, tB, e));',
    '  vCore = clamp(lvl - 1.0, 0.0, 2.0) * 0.5;',
    '  float sub = clamp(sz, 0.0, 1.0);', // keep sub-pixel points from popping
    '  vAlpha = uOpacity * lb * tw * fade * sub * (1.0 + uEnergy * 0.6 + push * 0.9);',
    '}'
  ].join('\n');

  var FRAG = [
    'varying vec3 vColor;',
    'varying float vAlpha;',
    'varying float vCore;',
    'void main(){',
    '  vec2 c = gl_PointCoord * 2.0 - 1.0;',
    '  float d = dot(c, c);',
    '  if (d > 1.0) discard;',
    '  float halo = 1.0 - d; halo *= halo;',
    '  float core = exp(-d * 14.0);',
    '  float a = halo * 0.32 + core * 0.8;',
    '  vec3 col = vColor * a + vec3(core * core * (0.22 + vCore * 0.5));',
    '  gl_FragColor = vec4(col * vAlpha, a * vAlpha);',
    '}'
  ].join('\n');

  /* ------------------------------------------------------------------ *
   * Scene objects
   * ------------------------------------------------------------------ */
  var scene = new THREE.Scene();
  var camera = new THREE.PerspectiveCamera(FOV, viewW() / viewH(), 0.1, 80);
  camera.position.set(0, 0, CAM_Z);
  var lookTarget = new THREE.Vector3(0, 0, 0);

  var U = {
    uTime: { value: 0 },
    uProgress: { value: 0 },
    uSwarm: { value: 0.9 },
    uSize: { value: 0.026 },
    uPx: { value: 1000 },
    uOpacity: { value: 0 },
    uEnergy: { value: 0 },
    uDrift: { value: reduced ? 0 : 0.02 },
    uMouseK: { value: 0 },
    uMouse: { value: new THREE.Vector3(99, 99, 0) },
    uXA: { value: new THREE.Matrix4() },
    uXB: { value: new THREE.Matrix4() }
  };
  var material = new THREE.ShaderMaterial({
    uniforms: U, vertexShader: VERT, fragmentShader: FRAG,
    transparent: true, depthTest: false, depthWrite: false,
    blending: THREE.AdditiveBlending, premultipliedAlpha: true
  });
  var points = new THREE.Points(geo, material);
  points.frustumCulled = false;
  points.renderOrder = 2;
  scene.add(points);

  // Background starfield: static, tiny, wraps vertically with scroll (depth parallax)
  var STAR_COUNT = MOBILE ? 700 : 1500;
  var starGeo = new THREE.BufferGeometry();
  var starPos = new Float32Array(STAR_COUNT * 3);
  var starAttr = new Float32Array(STAR_COUNT * 4);
  (function () {
    var R = mulberry(31337);
    for (var i = 0; i < STAR_COUNT; i++) {
      var z = -8 - R() * 24;
      var dist = CAM_Z - z;
      var hh = Math.tan(FOV * Math.PI / 360) * dist;
      starPos[i * 3] = (R() * 2 - 1) * hh * 2.2;
      starPos[i * 3 + 1] = (R() * 2 - 1) * 18;
      starPos[i * 3 + 2] = z;
      starAttr[i * 4] = 0.05 + Math.pow(R(), 4) * 0.12;
      starAttr[i * 4 + 1] = R();
      starAttr[i * 4 + 2] = R();
      starAttr[i * 4 + 3] = 0.25 + Math.pow(R(), 2) * 0.75;
    }
  })();
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
  starGeo.setAttribute('aStar', new THREE.BufferAttribute(starAttr, 4));
  starGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 60);
  var SU = {
    uTime: { value: 0 }, uScroll: { value: 0 }, uPx: { value: 1000 }, uOpacity: { value: 0 }
  };
  var starMat = new THREE.ShaderMaterial({
    uniforms: SU,
    vertexShader: [
      'uniform float uTime;', 'uniform float uScroll;', 'uniform float uPx;', 'uniform float uOpacity;',
      'attribute vec4 aStar;', 'varying vec3 vC;', 'varying float vA;',
      'void main(){',
      '  vec3 p = position;',
      '  float dist = ' + f(CAM_Z) + ' - p.z;',
      '  p.y = mod(p.y + uScroll * (9.0 / dist) + 18.0, 36.0) - 18.0;',
      '  vec4 mv = modelViewMatrix * vec4(p, 1.0);',
      '  gl_Position = projectionMatrix * mv;',
      '  float sz = aStar.x * uPx / max(0.5, -mv.z);',
      '  gl_PointSize = clamp(sz, 1.0, 6.0);',
      '  float tw = 0.62 + 0.38 * sin(uTime * (0.4 + aStar.y * 1.6) + aStar.y * 61.0);',
      '  vA = uOpacity * aStar.w * tw * clamp(sz, 0.35, 1.0);',
      '  vC = mix(vec3(0.78, 0.84, 1.0), vec3(1.0, 0.76, 0.48), step(0.88, aStar.z));',
      '  vC = mix(vC, vec3(0.55, 0.62, 1.0), step(aStar.z, 0.28));',
      '}'
    ].join('\n'),
    fragmentShader: [
      'varying vec3 vC;', 'varying float vA;',
      'void main(){',
      '  vec2 c = gl_PointCoord * 2.0 - 1.0;',
      '  float d = dot(c, c);',
      '  if (d > 1.0) discard;',
      '  float a = exp(-d * 5.0) * (1.0 - d);',
      '  gl_FragColor = vec4(vC * a * vA, a * vA);',
      '}'
    ].join('\n'),
    transparent: true, depthTest: false, depthWrite: false,
    blending: THREE.AdditiveBlending, premultipliedAlpha: true
  });
  var stars = new THREE.Points(starGeo, starMat);
  stars.frustumCulled = false;
  stars.renderOrder = 1;
  scene.add(stars);

  /* ------------------------------------------------------------------ *
   * Layout: per-shape transform (tilt, scale, screen-relative offset)
   * ------------------------------------------------------------------ */
  var W = viewW(), H = viewH(), dpr = Math.min(win.devicePixelRatio || 1, DPR_CAP);
  var _pos = new THREE.Vector3(), _quat = new THREE.Quaternion(), _scl = new THREE.Vector3(), _eul = new THREE.Euler();

  function isPortrait() { return W / H < 0.9; }

  function layoutOf(name) {
    var cfg = SHAPES[name];
    if (!isPortrait()) return cfg.d;
    var m = cfg.m;
    return { x: 0, y: m.y || 0, s: m.s, o: m.o, z: m.z };
  }

  function computeXform(name, out) {
    var cfg = SHAPES[name], L = layoutOf(name);
    var halfH = Math.tan(FOV * Math.PI / 360) * CAM_Z, halfW = halfH * (W / H);
    var portrait = isPortrait();
    var s = L.s;
    if (!cfg.bleed) {
      var fitW = (halfW * (1 - Math.abs(L.x)) * (portrait ? 0.96 : (cfg.fw || 1.1))) / cfg.ext[0];
      var fitH = (halfH * (1 - Math.abs(L.y)) * 1.0) / cfg.ext[1];
      s = Math.min(s, fitW, fitH);
    } else if (portrait) {
      s = Math.min(s, (halfW * 1.25) / cfg.ext[0] * 2.2);
    }
    _pos.set(L.x * halfW, L.y * halfH, 0);
    _quat.setFromEuler(_eul.set(cfg.tilt[0], cfg.tilt[1], cfg.tilt[2], 'XYZ'));
    _scl.set(s, s, s);
    return out.compose(_pos, _quat, _scl);
  }

  /* ------------------------------------------------------------------ *
   * JS mirror of the vertex-shader morph (used to snapshot an interrupted
   * morph so a new one can start from exactly where particles are)
   * ------------------------------------------------------------------ */
  var _o = [0, 0, 0];
  function animJS(x, y, z, role, t, out) {
    var a, c, s, tx;
    if (role === 0) { out[0] = x; out[1] = y; out[2] = z; return; }
    if (role === 1) {
      a = t * K.swirl + Math.sin(t * 0.35 + Math.sqrt(x * x + z * z) * 3.2) * K.swirlAmp;
      c = Math.cos(a); s = Math.sin(a);
      out[0] = c * x + s * z; out[1] = y; out[2] = -s * x + c * z; return;
    }
    if (role === 2 || role === 3) {
      var n = role === 2 ? N1 : N2;
      a = t * (role === 2 ? K.ring1 : K.ring2);
      c = Math.cos(a); s = Math.sin(a);
      var d = n[0] * x + n[1] * y + n[2] * z, ic = 1 - c;
      out[0] = x * c + (n[1] * z - n[2] * y) * s + n[0] * d * ic;
      out[1] = y * c + (n[2] * x - n[0] * z) * s + n[1] * d * ic;
      out[2] = z * c + (n[0] * y - n[1] * x) * s + n[2] * d * ic;
      return;
    }
    if (role === 4) {
      out[0] = x; out[2] = z;
      out[1] = y + Math.sin(x * 0.9 + t * 0.9) * 0.26 + Math.sin(z * 1.4 - t * 0.7 + x * 0.35) * 0.2 + Math.sin((x + z) * 2.3 + t * 1.4) * 0.05;
      return;
    }
    if (role === 5) {
      var zz = z - K.tunMin + t * K.tunFlow;
      zz = zz - K.tunLen * Math.floor(zz / K.tunLen) + K.tunMin;
      var sc = Math.exp((zz - z) * K.tunR);
      var px = x * sc, py = y * sc;
      a = t * K.tunSpin + zz * K.tunTwist;
      c = Math.cos(a); s = Math.sin(a);
      out[0] = c * px - s * py; out[1] = s * px + c * py; out[2] = zz; return;
    }
    if (role === 6 || role === 10) {
      a = t * K.spin; c = Math.cos(a); s = Math.sin(a);
      out[0] = c * x + s * z; out[1] = y; out[2] = -s * x + c * z; return;
    }
    if (role === 7) {
      a = t * K.twist + y * 0.16 * Math.sin(t * 0.3); c = Math.cos(a); s = Math.sin(a);
      out[0] = c * x + s * z; out[1] = y; out[2] = -s * x + c * z; return;
    }
    if (role === 8) {
      a = t * K.rim; c = Math.cos(a); s = Math.sin(a);
      out[0] = c * x - s * y; out[1] = s * x + c * y; out[2] = z; return;
    }
    a = t * K.knotSpin; c = Math.cos(a); s = Math.sin(a);
    tx = c * x - s * y;
    var ty = s * x + c * y;
    a = Math.sin(t * 0.23) * K.knotWobble; c = Math.cos(a); s = Math.sin(a);
    out[0] = c * tx + s * z; out[1] = ty; out[2] = -s * tx + c * z;
  }

  var snapBuf = new Float32Array(COUNT * 4);
  function snapshot() {
    var A = attrA.array, B = attrB.array, S = seedArr, D = dirArr, out = snapBuf;
    var t = U.uTime.value, P = U.uProgress.value, sw = U.uSwarm.value;
    var xa = U.uXA.value.elements, xb = U.uXB.value.elements;
    var inv = 1 / (1 - STAG);
    for (var i = 0; i < COUNT; i++) {
      var o = i * 4;
      var wA = A[o + 3], rA = Math.floor(wA * 0.125), remA = wA - rA * 8, lA = Math.floor(remA * 0.5), tA = remA - lA * 2;
      var wB = B[o + 3], rB = Math.floor(wB * 0.125), remB = wB - rB * 8, lB = Math.floor(remB * 0.5), tB = remB - lB * 2;
      animJS(A[o], A[o + 1], A[o + 2], rA, t, _o);
      var ax = xa[0] * _o[0] + xa[4] * _o[1] + xa[8] * _o[2] + xa[12];
      var ay = xa[1] * _o[0] + xa[5] * _o[1] + xa[9] * _o[2] + xa[13];
      var az = xa[2] * _o[0] + xa[6] * _o[1] + xa[10] * _o[2] + xa[14];
      animJS(B[o], B[o + 1], B[o + 2], rB, t, _o);
      var bx = xb[0] * _o[0] + xb[4] * _o[1] + xb[8] * _o[2] + xb[12];
      var by = xb[1] * _o[0] + xb[5] * _o[1] + xb[9] * _o[2] + xb[13];
      var bz = xb[2] * _o[0] + xb[6] * _o[1] + xb[10] * _o[2] + xb[14];
      var lenB = Math.sqrt(B[o] * B[o] + B[o + 1] * B[o + 1] + B[o + 2] * B[o + 2]);
      var delay = (0.6 * S[o] + 0.4 * clamp(lenB * 0.4, 0, 1)) * STAG;
      var k = clamp((P - delay) * inv, 0, 1);
      var mm2 = 2 - 2 * k;
      var e = k < 0.5 ? 4 * k * k * k : 1 - mm2 * mm2 * mm2 * 0.5;
      var px = ax + (bx - ax) * e, py = ay + (by - ay) * e, pz = az + (bz - az) * e;
      var cx = xa[12] + (xb[12] - xa[12]) * e, cy = xa[13] + (xb[13] - xa[13]) * e, cz = xa[14] + (xb[14] - xa[14]) * e;
      var arc = Math.sin(Math.PI * k) * sw;
      var j = i * 3;
      out[o] = px + (D[j] + (px - cx) * 0.25) * arc;
      out[o + 1] = py + (D[j + 1] + (py - cy) * 0.25) * arc;
      out[o + 2] = pz + (D[j + 2] + (pz - cz) * 0.25) * arc;
      out[o + 3] = enc(0, Math.round(lA + (lB - lA) * e), tA + (tB - tA) * e);
    }
    A.set(out);
  }

  /* ------------------------------------------------------------------ *
   * Morph state
   * ------------------------------------------------------------------ */
  var nameA = '__scatter';  // shape currently in slot A ('__snap' = snapshot, identity transform)
  var nameB = DEFAULT_SCENE;
  var targetName = DEFAULT_SCENE;
  var morph = { p: 0, dur: INTRO_DUR, own: false, tween: null };
  var introStarted = false;
  var globalIntensity = 1;
  var opTarget = 0.22;     // pre-intro: faint scattered cloud
  var sizeTarget = 1;
  var sizeMul = 1;

  function killTween() {
    if (morph.tween && morph.tween.kill) morph.tween.kill();
    morph.tween = null;
    morph.own = false;
  }

  function runTween(dur) {
    killTween();
    morph.p = 0;
    U.uProgress.value = 0;
    morph.dur = dur;
    if (win.gsap && typeof win.gsap.to === 'function') {
      morph.tween = win.gsap.to(morph, { p: 1, duration: dur, ease: 'none', overwrite: true });
    } else {
      morph.own = true;
    }
  }

  function loadB(name) {
    attrB.array.set(shapeData[name]);
    attrB.needsUpdate = true;
    nameB = name;
    computeXform(name, U.uXB.value);
  }

  function promoteBtoA() {
    attrA.array.set(attrB.array);
    attrA.needsUpdate = true;
    nameA = nameB;
    U.uXA.value.copy(U.uXB.value);
  }

  function applyLook(name, immediate) {
    var L = layoutOf(name);
    opTarget = L.o;
    sizeTarget = L.z;
    if (immediate) { U.uOpacity.value = opTarget * globalIntensity * densityComp(); sizeMul = sizeTarget; }
  }

  function densityComp() { return clamp(Math.sqrt(12000 / COUNT), 0.85, 1.35) * (MOBILE ? 1.05 : 1); }

  function startMorph(name, dur, swarm) {
    var p = U.uProgress.value;
    if (p >= 1) promoteBtoA();
    else if (p > 0) {
      snapshot();
      attrA.needsUpdate = true;
      nameA = '__snap';
      U.uXA.value.identity();
    }
    // p === 0: particles still sit at A; keep it
    loadB(name);
    U.uSwarm.value = swarm;
    applyLook(name, false);
    runTween(dur);
  }

  function setScene(name) {
    name = SHAPES[name] ? name : DEFAULT_SCENE;
    if (name === targetName && (introStarted || reduced)) return;
    targetName = name;
    if (destroyed) return;
    if (reduced) { snapTo(name); return; }
    if (!introStarted) { loadB(name); return; }
    if (name === nameB && U.uProgress.value < 1) {
      // already heading there
      applyLook(name, false);
      return;
    }
    startMorph(name, MORPH_DUR, 0.55);
    wake();
  }

  function snapTo(name) {
    killTween();
    loadB(name);
    promoteBtoA();
    U.uProgress.value = 1;
    morph.p = 1;
    applyLook(name, true);
    introStarted = true;
    renderStill();
  }

  /* ------------------------------------------------------------------ *
   * Intro
   * ------------------------------------------------------------------ */
  var introTimer = 0;
  function playIntro() {
    if (introStarted || destroyed) return;
    clearTimeout(introTimer);
    if (reduced) { snapTo(targetName); return; }
    introStarted = true;
    if (nameB !== targetName) loadB(targetName);
    U.uSwarm.value = 0.9;
    applyLook(targetName, false);
    runTween(INTRO_DUR);
    energy = Math.max(energy, 0.35);
    perf.reset(1.2);
    wake();
  }

  /* ------------------------------------------------------------------ *
   * Input: pointer, scroll velocity
   * ------------------------------------------------------------------ */
  var pointer = { x: 0, y: 0, sx: 0, sy: 0, has: false, k: 0 };
  var scrollY = win.pageYOffset || 0, lastScrollY = scrollY, energy = 0;
  var _ray = new THREE.Vector3();

  function onPointerMove(e) {
    if (e.pointerType === 'touch') return;
    pointer.x = (e.clientX / W) * 2 - 1;
    pointer.y = -((e.clientY / H) * 2 - 1);
    pointer.has = true;
  }
  function onPointerOut(e) { if (!e.relatedTarget) pointer.has = false; }
  function onBlur() { pointer.has = false; }

  /* ------------------------------------------------------------------ *
   * Sizing
   * ------------------------------------------------------------------ */
  function pxScale() { return (H * dpr) / (2 * Math.tan(FOV * Math.PI / 360)); }

  function applySize() {
    W = viewW(); H = viewH();
    renderer.setPixelRatio(dpr);
    renderer.setSize(W, H, false);
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    camera.aspect = W / H;
    camera.updateProjectionMatrix();
    U.uPx.value = pxScale();
    SU.uPx.value = pxScale();
    if (SHAPES[nameA]) computeXform(nameA, U.uXA.value);
    if (SHAPES[nameB]) computeXform(nameB, U.uXB.value);
    if (introStarted) applyLook(targetName, reduced);
  }

  var resizeRaf = 0, lastW = 0, lastH = 0;
  function onResize() {
    if (resizeRaf) return;
    resizeRaf = requestAnimationFrame(function () {
      resizeRaf = 0;
      var w = viewW(), h = viewH();
      // mobile URL-bar show/hide: ignore small height-only changes (CSS stretches the canvas)
      if (MOBILE && w === lastW && Math.abs(h - lastH) < lastH * 0.2) return;
      lastW = w; lastH = h;
      applySize();
      if (reduced || !running) renderStill();
    });
  }

  /* ------------------------------------------------------------------ *
   * Section tracking (IntersectionObserver on a band around mid-screen)
   * ------------------------------------------------------------------ */
  var sections = Array.prototype.slice.call(doc.querySelectorAll('section[data-scene]'));
  var io = null, pendTimer = 0, pendName = null;
  var inBand = [];

  function requestScene(name) {
    if (!name) return;
    if (name === pendName) return;
    clearTimeout(pendTimer);
    pendName = name;
    pendTimer = setTimeout(function () { pendName = null; setScene(name); }, introStarted ? 90 : 0);
  }

  function pickFromBand() {
    if (!inBand.length) return;
    var best = null, bestV = -1, mid = H * 0.5;
    for (var i = 0; i < inBand.length; i++) {
      var r = inBand[i].getBoundingClientRect();
      var v = Math.min(r.bottom, mid + H * 0.08) - Math.max(r.top, mid - H * 0.08);
      if (v > bestV) { bestV = v; best = inBand[i]; }
    }
    if (best) requestScene(best.getAttribute('data-scene'));
  }

  function initialScene() {
    var mid = viewH() * 0.5, name = null;
    for (var i = 0; i < sections.length; i++) {
      var r = sections[i].getBoundingClientRect();
      if (r.top <= mid && r.bottom > mid) { name = sections[i].getAttribute('data-scene'); break; }
    }
    return SHAPES[name] ? name : DEFAULT_SCENE;
  }

  var scrollFallbackRaf = 0;
  function onScrollFallback() {
    if (scrollFallbackRaf) return;
    scrollFallbackRaf = requestAnimationFrame(function () { scrollFallbackRaf = 0; requestScene(initialScene()); });
  }

  /* ------------------------------------------------------------------ *
   * Render loop
   * ------------------------------------------------------------------ */
  var running = false, rafId = 0, last = 0, clock = 0, paused = false, asleep = false, destroyed = false, lost = false;

  var perf = {
    acc: 0, frames: 0, delay: 0, steps: 0,
    reset: function (delay) { this.acc = 0; this.frames = 0; this.delay = delay || 0; },
    sample: function (dt, lowPower) {
      if (this.steps >= 2 || lowPower) return;
      if (this.delay > 0) { this.delay -= dt; return; }
      this.acc += dt; this.frames++;
      if (this.acc < 4) return;
      var avg = this.acc / this.frames;
      this.reset(1);
      if (avg > 1 / 22) {
        // one gentle step: drop the pixel ratio first (fill rate), else thin the cloud
        this.steps = 2;
        if (dpr > 1) { dpr = 1; applySize(); }
        else geo.setDrawRange(0, Math.floor(COUNT * 0.72));
      }
    }
  };

  function wantsLoop() { return !paused && !destroyed && !lost && !reduced && !doc.hidden && !asleep; }

  function start() {
    if (running || !wantsLoop()) return;
    running = true;
    last = performance.now();
    rafId = requestAnimationFrame(frame);
  }
  function stop() {
    running = false;
    if (rafId) cancelAnimationFrame(rafId);
    rafId = 0;
  }
  function wake() { asleep = false; start(); }

  function frame(now) {
    if (!running) return;
    rafId = requestAnimationFrame(frame);
    var raw = (now - last) / 1000;
    var lowPower = U.uOpacity.value < 0.24 && opTarget * globalIntensity < 0.24 && introStarted;
    if (lowPower && raw < 1 / 34) return; // ~30 fps while dim (e.g. while the video plays)
    last = now;
    var dt = Math.min(raw, 1 / 15);
    update(dt);
    renderer.render(scene, camera);
    perf.sample(raw, lowPower);
    var opGoal = opTarget * globalIntensity;
    if (opGoal < 0.002 && U.uOpacity.value < 0.006 && introStarted) { U.uOpacity.value = 0; SU.uOpacity.value = 0; renderer.render(scene, camera); asleep = true; stop(); }
  }

  function update(dt) {
    clock += dt;
    U.uTime.value = clock;
    SU.uTime.value = clock;

    if (morph.own) {
      morph.p = Math.min(1, morph.p + dt / morph.dur);
      if (morph.p >= 1) morph.own = false;
    }
    U.uProgress.value = morph.p;

    var dc = densityComp();
    var opGoalNow = opTarget * globalIntensity * dc;
    U.uOpacity.value = damp(U.uOpacity.value, opGoalNow, opGoalNow < 0.002 ? 4 : (introStarted ? 2.2 : 1.5), dt);
    SU.uOpacity.value = damp(SU.uOpacity.value, (introStarted ? 0.85 : 0.4) * Math.max(globalIntensity, 0) * (MOBILE ? 0.8 : 1), 1.2, dt);
    sizeMul = damp(sizeMul, sizeTarget, 2, dt);
    U.uSize.value = 0.026 * sizeMul;

    // scroll velocity -> energy
    scrollY = win.pageYOffset || root.scrollTop || 0;
    var v = Math.abs(scrollY - lastScrollY) / Math.max(dt, 1 / 120);
    lastScrollY = scrollY;
    var eT = clamp((v - 700) / 3200, 0, 1);
    energy = damp(energy, eT, eT > energy ? 7 : 1.6, dt);
    U.uEnergy.value = energy;
    SU.uScroll.value = scrollY * 0.0018;

    // pointer: smoothed, projected onto the z = 0 plane (the shapes' depth)
    pointer.sx = damp(pointer.sx, pointer.x, 4, dt);
    pointer.sy = damp(pointer.sy, pointer.y, 4, dt);
    pointer.k = damp(pointer.k, pointer.has ? 1 : 0, 2.5, dt);

    if (!MOBILE) {
      camera.position.x = damp(camera.position.x, pointer.sx * 0.34, 2.2, dt);
      camera.position.y = damp(camera.position.y, pointer.sy * 0.22, 2.2, dt);
    }
    camera.lookAt(lookTarget);
    camera.updateMatrixWorld();

    if (pointer.k > 0.001) {
      _ray.set(pointer.sx, pointer.sy, 0.5).unproject(camera).sub(camera.position).normalize();
      var tt = _ray.z !== 0 ? -camera.position.z / _ray.z : 0;
      U.uMouse.value.set(camera.position.x + _ray.x * tt, camera.position.y + _ray.y * tt, 0);
    }
    U.uMouseK.value = pointer.k * 0.85;
  }

  function renderStill() {
    if (destroyed || lost) return;
    // reduced motion / paused: one deterministic frame, no drift
    var keepDrift = U.uDrift.value;
    if (reduced) {
      U.uDrift.value = 0;
      U.uTime.value = 7.0;
      SU.uTime.value = 7.0;
      U.uEnergy.value = 0;
      U.uMouseK.value = 0;
      U.uProgress.value = morph.p;
      U.uOpacity.value = opTarget * globalIntensity * densityComp();
      SU.uOpacity.value = 0.85 * globalIntensity * (MOBILE ? 0.8 : 1);
      U.uSize.value = 0.026 * sizeTarget;
      camera.position.set(0, 0, CAM_Z);
      camera.lookAt(lookTarget);
    }
    renderer.render(scene, camera);
    U.uDrift.value = keepDrift;
  }

  /* ------------------------------------------------------------------ *
   * Event wiring (tracked for clean teardown)
   * ------------------------------------------------------------------ */
  var listeners = [];
  function on(target, type, fn, opts) {
    if (!target || !target.addEventListener) return;
    target.addEventListener(type, fn, opts || false);
    listeners.push([target, type, fn, opts || false]);
  }
  function onMq(mq, fn) {
    if (!mq) return;
    if (mq.addEventListener) { mq.addEventListener('change', fn); listeners.push([mq, 'change', fn, false]); }
    else if (mq.addListener) { mq.addListener(fn); listeners.push([mq, '__legacy', fn, false]); }
  }

  function onVisibility() {
    if (doc.hidden) stop();
    else { last = performance.now(); if (reduced) renderStill(); else start(); }
  }

  function onReduceChange() {
    var was = reduced;
    reduced = !!(mqReduce && mqReduce.matches);
    if (reduced === was) return;
    if (reduced) {
      stop();
      U.uDrift.value = 0;
      snapTo(targetName);
    } else {
      U.uDrift.value = 0.02;
      introStarted = true;
      applyLook(targetName, false);
      wake();
    }
  }

  function onContextLost(e) { if (e && e.preventDefault) e.preventDefault(); lost = true; stop(); }
  function onContextRestored() { lost = false; attrA.needsUpdate = true; attrB.needsUpdate = true; if (reduced) renderStill(); else start(); }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    stop();
    killTween();
    clearTimeout(pendTimer); clearTimeout(introTimer);
    if (io) io.disconnect();
    for (var i = 0; i < listeners.length; i++) {
      var l = listeners[i];
      if (l[1] === '__legacy') l[0].removeListener(l[2]);
      else l[0].removeEventListener(l[1], l[2], l[3]);
    }
    listeners.length = 0;
    geo.dispose(); material.dispose(); starGeo.dispose(); starMat.dispose();
    renderer.dispose();
    if (win.SiteScene === api) { try { delete win.SiteScene; } catch (e) { win.SiteScene = undefined; } }
  }

  /* ------------------------------------------------------------------ *
   * Boot
   * ------------------------------------------------------------------ */
  lastW = viewW(); lastH = viewH();
  applySize();
  targetName = sections.length ? initialScene() : DEFAULT_SCENE;
  loadB(targetName);
  computeXform(targetName, U.uXB.value);
  U.uXA.value.identity();

  if (sections.length && 'IntersectionObserver' in win) {
    io = new IntersectionObserver(function (entries) {
      for (var i = 0; i < entries.length; i++) {
        var en = entries[i], idx = inBand.indexOf(en.target);
        if (en.isIntersecting && idx < 0) inBand.push(en.target);
        else if (!en.isIntersecting && idx >= 0) inBand.splice(idx, 1);
      }
      pickFromBand();
    }, { rootMargin: '-42% 0px -42% 0px', threshold: 0 });
    sections.forEach(function (s) { io.observe(s); });
  } else if (sections.length) {
    on(win, 'scroll', onScrollFallback, { passive: true });
  }

  on(win, 'resize', onResize, { passive: true });
  on(win, 'pointermove', onPointerMove, { passive: true });
  on(doc, 'pointerout', onPointerOut, { passive: true });
  on(win, 'blur', onBlur);
  on(doc, 'visibilitychange', onVisibility);
  on(win, 'pagehide', function () { stop(); });
  on(win, 'pageshow', function () { if (!doc.hidden) { if (reduced) renderStill(); else start(); } });
  on(canvas, 'webglcontextlost', onContextLost);
  on(canvas, 'webglcontextrestored', onContextRestored);
  on(win, 'site:ready', playIntro);
  onMq(mqReduce, onReduceChange);

  var api = {
    setScene: function (name) { setScene(String(name)); },
    pause: function () { paused = true; stop(); },
    resume: function () { paused = false; if (reduced) renderStill(); else { last = performance.now(); start(); } },
    setIntensity: function (v) {
      var n = Number(v);
      globalIntensity = clamp(isFinite(n) ? n : 1, 0, 1);
      if (reduced) renderStill(); else wake();
    },
    destroy: destroy,
    info: function () {
      return { scene: targetName, count: COUNT, drawn: Math.min(COUNT, geo.drawRange.count), dpr: dpr, reduced: reduced, running: running };
    }
  };
  win.SiteScene = api;

  if (reduced) {
    snapTo(targetName);
  } else {
    // faint scattered cloud until the page says it is ready (preloader done)
    start();
    introTimer = setTimeout(playIntro, 4500); // safety net if 'site:ready' never fires
  }
})();
