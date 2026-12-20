/*!
 * components.js: interactive components for the portfolio.
 *   A. Hesab-o-Ketab video player    .hok-player[data-player]
 *   B. Brochure 3D coverflow          .brochure[data-brochure]
 *   C. Lightbox (created lazily)      [data-lightbox], SiteComponents.openLightbox()
 *   D. Copy to clipboard + toast      [data-copy],     SiteComponents.toast()
 *
 * Classic script (no modules), no dependencies. GSAP/Lenis are optional and only
 * touched through window.__lenis when present. Every component is defensive: if its
 * markup is missing it is silently skipped, and nothing here should ever throw.
 */
(function () {
  'use strict';

  if (window.SiteComponents && window.SiteComponents.__ready) return; // double include guard

  var doc = document;
  var html = doc.documentElement;
  var win = window;
  var mqReduce = win.matchMedia ? win.matchMedia('(prefers-reduced-motion: reduce)') : null;
  var mqCoarse = win.matchMedia ? win.matchMedia('(hover: none), (pointer: coarse)') : null;

  /* ------------------------------------------------------------------ utils */
  function reduced() { return !!(mqReduce && mqReduce.matches) || html.classList.contains('reduced-motion'); }
  function coarse() { return !!(mqCoarse && mqCoarse.matches); }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function $(sel, ctx) { return (ctx || doc).querySelector(sel); }
  function $$(sel, ctx) { return Array.prototype.slice.call((ctx || doc).querySelectorAll(sel)); }
  function now() { return win.performance && performance.now ? performance.now() : Date.now(); }
  function noop() {}
  function on(el, type, fn, opts) { if (el) el.addEventListener(type, fn, opts || false); }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function fmt(t) {
    t = Math.max(0, Math.floor(t || 0));
    var m = Math.floor(t / 60), s = t % 60;
    return m + ':' + (s < 10 ? '0' : '') + s;
  }
  function safePlay(v) {
    try { var p = v.play(); return p && typeof p.then === 'function' ? p : Promise.resolve(); }
    catch (e) { return Promise.reject(e); }
  }
  function onMQ(mq, fn) {
    if (!mq) return;
    if (mq.addEventListener) mq.addEventListener('change', fn); else if (mq.addListener) mq.addListener(fn);
  }
  function focusVisible(el) {
    if (!el || !el.matches) return false;
    try { return el.matches(':focus-visible'); } catch (e) { return true; }
  }
  function focusEl(el) {
    if (!el || typeof el.focus !== 'function') return;
    try { el.focus({ preventScroll: true }); } catch (e) { try { el.focus(); } catch (e2) { /* ignore */ } }
  }
  function animate(el, frames, opts) {
    // Web Animations helper that always resolves (instantly when unsupported / reduced motion).
    return new Promise(function (resolve) {
      if (!el || !el.animate || (reduced() && !opts.force)) { resolve(); return; }
      var a;
      try { a = el.animate(frames, opts); } catch (e) { resolve(); return; }
      var done = false;
      var fin = function () { if (!done) { done = true; resolve(); } };
      a.onfinish = fin; a.oncancel = fin;
      setTimeout(fin, (opts.duration || 300) + (opts.delay || 0) + 120);
    });
  }
  function cancelAnims(el) {
    if (el && el.getAnimations) { try { el.getAnimations().forEach(function (a) { a.cancel(); }); } catch (e) { /* ignore */ } }
  }
  var EASE_OUT = 'cubic-bezier(.16,1,.3,1)';
  var hasIO = 'IntersectionObserver' in win;

  /* ------------------------------------------------------------------ icons */
  // 24px grid, 1.5px stroke, round caps/joins (matches the site's icon language).
  var PATHS = {
    play: '<path d="M8 5.6v12.8a1 1 0 0 0 1.53.85l10.2-6.4a1 1 0 0 0 0-1.7L9.53 4.75A1 1 0 0 0 8 5.6Z" fill="currentColor"/>',
    pause: '<rect x="6.25" y="5" width="3.75" height="14" rx="1.1" fill="currentColor"/><rect x="14" y="5" width="3.75" height="14" rx="1.1" fill="currentColor"/>',
    replay: '<path d="M4.75 12a7.25 7.25 0 1 0 2.13-5.13"/><path d="M4.5 4.25V8h3.75"/><path d="M10.5 9.4v5.2a.5.5 0 0 0 .77.42l3.9-2.6a.5.5 0 0 0 0-.84l-3.9-2.6a.5.5 0 0 0-.77.42Z" fill="currentColor" stroke-width="1"/>',
    volume: '<path d="M4.5 9.75v4.5c0 .41.34.75.75.75H8l4 3.5v-13L8 9H5.25a.75.75 0 0 0-.75.75Z"/><path d="M15.75 9.25a3.9 3.9 0 0 1 0 5.5"/><path d="M18.25 6.75a7.4 7.4 0 0 1 0 10.5"/>',
    mute: '<path d="M4.5 9.75v4.5c0 .41.34.75.75.75H8l4 3.5v-13L8 9H5.25a.75.75 0 0 0-.75.75Z"/><path d="m16 9.5 5 5"/><path d="m21 9.5-5 5"/>',
    expand: '<path d="M4 9V5.75C4 4.78 4.78 4 5.75 4H9"/><path d="M15 4h3.25c.97 0 1.75.78 1.75 1.75V9"/><path d="M20 15v3.25c0 .97-.78 1.75-1.75 1.75H15"/><path d="M9 20H5.75C4.78 20 4 19.22 4 18.25V15"/>',
    shrink: '<path d="M9 4v3.25C9 8.22 8.22 9 7.25 9H4"/><path d="M20 9h-3.25C15.78 9 15 8.22 15 7.25V4"/><path d="M15 20v-3.25c0-.97.78-1.75 1.75-1.75H20"/><path d="M4 15h3.25c.97 0 1.75.78 1.75 1.75V20"/>',
    prev: '<path d="M14.5 5.5 8 12l6.5 6.5"/>',
    next: '<path d="M9.5 5.5 16 12l-6.5 6.5"/>',
    close: '<path d="M6 6l12 12"/><path d="M18 6 6 18"/>',
    zoomIn: '<circle cx="10.5" cy="10.5" r="6.25"/><path d="M10.5 8v5"/><path d="M8 10.5h5"/><path d="m15.25 15.25 4.75 4.75"/>',
    zoomOut: '<circle cx="10.5" cy="10.5" r="6.25"/><path d="M8 10.5h5"/><path d="m15.25 15.25 4.75 4.75"/>',
    check: '<path d="m5 12.5 4.25 4.25L19 7"/>',
    alert: '<circle cx="12" cy="12" r="8.25"/><path d="M12 7.75v5"/><path d="M12 16.25v.01"/>',
    grid: '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M4 12h16"/><path d="M9.33 4v16"/><path d="M14.67 4v16"/>'
  };
  function icon(name, cls) {
    return '<svg class="c-ico' + (cls ? ' ' + cls : '') + '" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + (PATHS[name] || '') + '</svg>';
  }

  /* ========================================================================
   * D. Toast + copy to clipboard
   * ====================================================================== */
  var Toast = (function () {
    var el, textEl, iconEl, hideT = 0, setT = 0;
    function build() {
      if (el || !doc.body) return;
      el = doc.createElement('div');
      el.className = 'site-toast';
      el.setAttribute('role', 'status');
      el.setAttribute('aria-live', 'polite');
      el.setAttribute('aria-atomic', 'true');
      el.innerHTML = '<span class="site-toast__icon" aria-hidden="true"></span><span class="site-toast__text"></span>';
      iconEl = el.firstChild;
      textEl = el.lastChild;
      doc.body.appendChild(el);
    }
    function show(msg, type) {
      build();
      if (!el) return;
      var isError = type === 'error';
      clearTimeout(hideT); clearTimeout(setT);
      el.classList.toggle('is-error', isError);
      iconEl.innerHTML = icon(isError ? 'alert' : 'check');
      // clear first so screen readers re-announce identical messages
      textEl.textContent = '';
      el.classList.remove('is-visible');
      void el.offsetWidth; // restart the entrance transition
      el.classList.add('is-visible');
      setT = setTimeout(function () { textEl.textContent = String(msg == null ? '' : msg); }, 40);
      hideT = setTimeout(function () { el.classList.remove('is-visible'); }, isError ? 4200 : 2600);
    }
    return { show: show, build: build, el: function () { return el; } };
  })();

  function legacyCopy(text) {
    var ta = doc.createElement('textarea');
    var active = doc.activeElement;
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.setAttribute('aria-hidden', 'true');
    ta.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;pointer-events:none;';
    doc.body.appendChild(ta);
    var ok = false;
    try { ta.select(); ta.setSelectionRange(0, text.length); ok = doc.execCommand('copy'); } catch (e) { ok = false; }
    doc.body.removeChild(ta);
    if (active && active !== doc.body) focusEl(active);
    return ok;
  }
  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText && win.isSecureContext !== false) {
      return navigator.clipboard.writeText(text).then(null, function () {
        return legacyCopy(text) ? undefined : Promise.reject(new Error('copy failed'));
      });
    }
    return legacyCopy(text) ? Promise.resolve() : Promise.reject(new Error('copy failed'));
  }
  function initCopy() {
    on(doc, 'click', function (e) {
      var t = e.target;
      var btn = t && t.closest ? t.closest('[data-copy]') : null;
      if (!btn) return;
      var text = btn.getAttribute('data-copy');
      if (!text) text = (btn.textContent || '').trim();
      if (!text) return;
      if (btn.tagName === 'A' && (btn.getAttribute('href') || '#') === '#') e.preventDefault();
      copyText(text).then(function () {
        Toast.show('Copied: ' + text);
        btn.classList.add('is-copied');
        btn.setAttribute('data-copied', '');
        clearTimeout(btn.__copyT);
        btn.__copyT = setTimeout(function () { btn.classList.remove('is-copied'); btn.removeAttribute('data-copied'); }, 1800);
      }, function () {
        Toast.show('Could not copy. Please copy it manually: ' + text, 'error');
      });
    });
  }

  /* ========================================================================
   * C. Lightbox
   * ====================================================================== */
  var Lightbox = (function () {
    var el, stage, img, titleEl, countEl, statusEl, hintEl, btnClose, btnZoom, btnPrev, btnNext, spinner;
    var S = {
      open: false, items: [], index: 0, opener: null, opts: {},
      s: 1, x: 0, y: 0, oy: 0, fitW: 0, fitH: 0, nw: 0, nh: 0,
      token: 0, inerted: [], lenisStopped: false, lifted: null, hintT: 0, settleT: 0, closeT: 0, padRight: null
    };
    var pointers = new Map();
    var gesture = null;
    var lastTap = null;
    var MAX = 4;

    function build() {
      if (el) return true;
      if (!doc.body) return false;
      el = doc.createElement('div');
      el.className = 'lightbox';
      el.setAttribute('role', 'dialog');
      el.setAttribute('aria-modal', 'true');
      el.setAttribute('aria-labelledby', 'lightbox-title');
      el.setAttribute('data-lenis-prevent', '');
      el.hidden = true;
      el.innerHTML =
        '<div class="lightbox__backdrop"></div>' +
        '<div class="lightbox__stage">' +
          '<img class="lightbox__img" alt="" draggable="false" decoding="async">' +
          '<span class="lightbox__spinner" aria-hidden="true"></span>' +
          '<p class="lightbox__error" hidden>This image could not be loaded.</p>' +
        '</div>' +
        '<div class="lightbox__top">' +
          '<p class="lightbox__title" id="lightbox-title">Image viewer</p>' +
          '<span class="lightbox__count" aria-hidden="true"></span>' +
          '<button type="button" class="lightbox__btn" data-lb="zoom" aria-label="Zoom in">' + icon('zoomIn', 'is-in') + icon('zoomOut', 'is-out') + '</button>' +
          '<button type="button" class="lightbox__btn" data-lb="close" aria-label="Close image viewer">' + icon('close') + '</button>' +
        '</div>' +
        '<button type="button" class="lightbox__nav lightbox__nav--prev" data-lb="prev" aria-label="Previous image">' + icon('prev') + '</button>' +
        '<button type="button" class="lightbox__nav lightbox__nav--next" data-lb="next" aria-label="Next image">' + icon('next') + '</button>' +
        '<p class="lightbox__hint" aria-hidden="true"></p>' +
        '<p class="c-sr-only" aria-live="polite" data-lb-status></p>';
      doc.body.appendChild(el);
      stage = $('.lightbox__stage', el);
      img = $('.lightbox__img', el);
      titleEl = $('.lightbox__title', el);
      countEl = $('.lightbox__count', el);
      statusEl = $('[data-lb-status]', el);
      hintEl = $('.lightbox__hint', el);
      spinner = $('.lightbox__spinner', el);
      btnClose = $('[data-lb="close"]', el);
      btnZoom = $('[data-lb="zoom"]', el);
      btnPrev = $('[data-lb="prev"]', el);
      btnNext = $('[data-lb="next"]', el);

      on(btnClose, 'click', function () { close(); });
      on(btnPrev, 'click', function () { go(-1); });
      on(btnNext, 'click', function () { go(1); });
      on(btnZoom, 'click', function () {
        var v = vp();
        if (S.s > 1.01) settleTo(1, 0, S.oy); else zoomAt(2.5, v.w / 2, v.h / 2, true);
      });
      on(stage, 'pointerdown', onDown);
      on(stage, 'pointermove', onMove);
      on(stage, 'pointerup', onUp);
      on(stage, 'pointercancel', onUp);
      on(stage, 'wheel', onWheel, { passive: false });
      on(stage, 'dblclick', function (e) { e.preventDefault(); });
      // Safari trackpad pinch
      var g0 = 1;
      on(stage, 'gesturestart', function (e) { e.preventDefault(); g0 = S.s; });
      on(stage, 'gesturechange', function (e) {
        e.preventDefault();
        zoomAt(clamp(g0 * e.scale, 1, MAX), e.clientX || vp().w / 2, e.clientY || vp().h / 2, false);
      });
      on(stage, 'gestureend', function (e) { e.preventDefault(); settle(); });
      on(el, 'touchmove', function (e) { if (S.open) e.preventDefault(); }, { passive: false });
      return true;
    }

    /* ---- geometry ---- */
    function vp() { return { w: win.innerWidth || html.clientWidth, h: win.innerHeight || html.clientHeight }; }
    function insets() {
      var v = vp(), small = v.w < 640, gallery = S.items.length > 1;
      return { top: small ? 68 : 84, bottom: small ? (gallery ? 126 : 64) : 72, side: small ? 12 : (gallery ? 108 : 56) };
    }
    function fit() {
      if (!S.nw || !S.nh) return;
      var v = vp(), ins = insets();
      var aw = Math.max(60, v.w - ins.side * 2);
      var ah = Math.max(60, v.h - ins.top - ins.bottom);
      var k = Math.min(aw / S.nw, ah / S.nh, 2);
      S.fitW = Math.max(1, Math.round(S.nw * k));
      S.fitH = Math.max(1, Math.round(S.nh * k));
      S.oy = (ins.top - ins.bottom) / 2;
      img.style.width = S.fitW + 'px';
      img.style.height = S.fitH + 'px';
      img.style.left = Math.round((v.w - S.fitW) / 2) + 'px';
      img.style.top = Math.round((v.h - S.fitH) / 2) + 'px';
    }
    function T(x, y, s) { return 'translate3d(' + x.toFixed(2) + 'px,' + y.toFixed(2) + 'px,0) scale(' + s.toFixed(4) + ')'; }
    function apply() {
      img.style.transform = T(S.x, S.y, S.s);
      var z = S.s > 1.01;
      el.classList.toggle('is-zoomed', z);
      if (btnZoom) btnZoom.setAttribute('aria-label', z ? 'Zoom out' : 'Zoom in');
    }
    function bounds(s) {
      var v = vp(), hw = S.fitW * s / 2, hh = S.fitH * s / 2;
      var bx = hw * 2 > v.w ? hw - v.w / 2 : 0;
      var by = hh * 2 > v.h ? hh - v.h / 2 : 0;
      return { bx: bx, by: by, big: hh * 2 > v.h };
    }
    function clampPan(x, y, s) {
      var b = bounds(s);
      if (s <= 1.001) return { x: 0, y: S.oy };
      return { x: clamp(x, -b.bx, b.bx), y: b.big ? clamp(y, -b.by, b.by) : clamp(y, Math.min(S.oy, 0), Math.max(S.oy, 0)) };
    }
    function zoomAt(ns, px, py, animated) {
      var v = vp();
      ns = clamp(ns, 1, MAX);
      var k = ns / S.s;
      var nx = px - v.w / 2 - (px - v.w / 2 - S.x) * k;
      var ny = py - v.h / 2 - (py - v.h / 2 - S.y) * k;
      var c = clampPan(nx, ny, ns);
      if (animated) settleTo(ns, c.x, c.y);
      else { S.s = ns; S.x = c.x; S.y = c.y; apply(); }
    }
    function settleTo(s, x, y) {
      el.classList.add('is-settling');
      S.s = s; S.x = x; S.y = y; apply();
      clearTimeout(S.settleT);
      S.settleT = setTimeout(function () { if (el) el.classList.remove('is-settling'); }, 420);
    }
    function settle() {
      var s = clamp(S.s, 1, MAX);
      if (s <= 1.01) { settleTo(1, 0, S.oy); return; }
      var c = clampPan(S.x, S.y, s);
      settleTo(s, c.x, c.y);
    }
    function rubber(v, b) { return v > b ? b + (v - b) * 0.35 : v < -b ? -b + (v + b) * 0.35 : v; }

    /* ---- gestures ---- */
    function pts() { var a = []; pointers.forEach(function (p) { a.push(p); }); return a; }
    function dist(a) { return Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y) || 1; }
    function mid(a) { return { x: (a[0].x + a[1].x) / 2, y: (a[0].y + a[1].y) / 2 }; }
    function setBg(o) { el.style.setProperty('--lb-bg', o.toFixed(3)); }

    function onDown(e) {
      if (!S.open) return;
      if (e.target.closest && e.target.closest('button')) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      try { stage.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      el.classList.remove('is-settling');
      cancelAnims(img);
      if (pointers.size === 1) {
        gesture = { type: 'pan', x0: e.clientX, y0: e.clientY, tx: S.x, ty: S.y, moved: false, axis: null, hist: [[now(), e.clientX, e.clientY]] };
      } else if (pointers.size === 2) {
        var p = pts();
        gesture = { type: 'pinch', d0: dist(p), m0: mid(p), s0: S.s, tx: S.x, ty: S.y, moved: true };
        el.classList.add('is-gesture');
      }
    }
    function onMove(e) {
      if (!pointers.has(e.pointerId)) return;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (!gesture) return;
      var v = vp();
      if (gesture.type === 'pinch') {
        if (pointers.size < 2) return;
        var p = pts(), m = mid(p);
        var ns = clamp(gesture.s0 * dist(p) / gesture.d0, 0.85, MAX * 1.2);
        S.s = ns;
        S.x = m.x - v.w / 2 - (gesture.m0.x - v.w / 2 - gesture.tx) * ns / gesture.s0;
        S.y = m.y - v.h / 2 - (gesture.m0.y - v.h / 2 - gesture.ty) * ns / gesture.s0;
        apply();
        return;
      }
      var dx = e.clientX - gesture.x0, dy = e.clientY - gesture.y0;
      if (!gesture.moved) {
        if (Math.abs(dx) + Math.abs(dy) < 7) return;
        gesture.moved = true;
        el.classList.add('is-gesture');
      }
      gesture.hist.push([now(), e.clientX, e.clientY]);
      if (gesture.hist.length > 8) gesture.hist.shift();
      if (S.s > 1.01 || gesture.axis === 'free') {
        var b = bounds(S.s);
        S.x = rubber(gesture.tx + dx, b.bx);
        S.y = rubber(gesture.ty + dy, Math.max(b.by, Math.abs(S.oy)));
        apply();
        return;
      }
      if (!gesture.axis) gesture.axis = Math.abs(dx) > Math.abs(dy) && S.items.length > 1 ? 'x' : 'y';
      if (gesture.axis === 'x') { S.x = dx; S.y = S.oy; }
      else { S.x = dx * 0.15; S.y = S.oy + dy; setBg(1 - Math.min(Math.abs(dy) / 360, 0.7)); }
      apply();
    }
    function velocity(g) {
      var h = g.hist, n = h.length;
      if (n < 2) return { x: 0, y: 0 };
      var a = h[0], b = h[n - 1];
      for (var i = n - 2; i >= 0; i--) { if (b[0] - h[i][0] > 100) break; a = h[i]; }
      var dt = Math.max(16, b[0] - a[0]);
      if (now() - b[0] > 120) return { x: 0, y: 0 };
      return { x: (b[1] - a[1]) / dt, y: (b[2] - a[2]) / dt };
    }
    function onUp(e) {
      if (!pointers.has(e.pointerId)) return;
      pointers.delete(e.pointerId);
      if (!gesture) return;
      if (gesture.type === 'pinch') {
        if (pointers.size === 1) {
          var p = pts()[0];
          gesture = { type: 'pan', x0: p.x, y0: p.y, tx: S.x, ty: S.y, moved: true, axis: 'free', hist: [[now(), p.x, p.y]] };
          return;
        }
        gesture = null; el.classList.remove('is-gesture'); settle();
        return;
      }
      if (pointers.size) return;
      var g = gesture; gesture = null;
      el.classList.remove('is-gesture');
      if (!g.moved) { if (e.type === 'pointerup') onTap(e); return; }
      if (S.s > 1.01 || g.axis === 'free') { settle(); return; }
      var dx = e.clientX - g.x0, dy = e.clientY - g.y0, vel = velocity(g);
      if (g.axis === 'x') {
        if (Math.abs(dx) > 70 || Math.abs(vel.x) > 0.45) { go(dx < 0 ? 1 : -1); return; }
        settle();
      } else if (g.axis === 'y') {
        if (Math.abs(dy) > 120 || Math.abs(vel.y) > 0.6) { close(); return; }
        setBg(1); settle();
      } else settle();
    }
    function onTap(e) {
      var r = img.getBoundingClientRect();
      var inside = img.getAttribute('src') && e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
      if (!inside) { lastTap = null; close(); return; }
      var t = now();
      if (lastTap && t - lastTap.t < 340 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 32) {
        lastTap = null;
        if (S.s > 1.01) settleTo(1, 0, S.oy); else zoomAt(2.5, e.clientX, e.clientY, true);
      } else {
        lastTap = { t: t, x: e.clientX, y: e.clientY };
      }
    }
    function onWheel(e) {
      if (!S.open) return;
      e.preventDefault();
      if (!S.fitW) return;
      var dy = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1);
      var f = Math.exp(-dy * (e.ctrlKey ? 0.01 : 0.0018));
      el.classList.remove('is-settling');
      zoomAt(S.s * f, e.clientX, e.clientY, false);
      clearTimeout(S.wheelT);
      S.wheelT = setTimeout(settle, 160);
    }

    /* ---- keyboard / focus trap ---- */
    function focusables() {
      return $$('button', el).filter(function (b) { return !b.hidden && !b.disabled && b.offsetParent !== null; });
    }
    function onKey(e) {
      if (!S.open) return;
      var k = e.key;
      if (k === 'Escape' || k === 'Esc') { e.preventDefault(); e.stopPropagation(); close(); return; }
      if (k === 'Tab') {
        var f = focusables();
        if (!f.length) { e.preventDefault(); return; }
        var i = f.indexOf(doc.activeElement);
        e.preventDefault();
        if (i < 0) focusEl(f[0]);
        else focusEl(f[(i + (e.shiftKey ? -1 : 1) + f.length) % f.length]);
        return;
      }
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      var v = vp();
      if (k === 'ArrowRight') { e.preventDefault(); if (S.s > 1.01) panBy(-80, 0); else go(1); }
      else if (k === 'ArrowLeft') { e.preventDefault(); if (S.s > 1.01) panBy(80, 0); else go(-1); }
      else if (k === 'ArrowUp' && S.s > 1.01) { e.preventDefault(); panBy(0, 80); }
      else if (k === 'ArrowDown' && S.s > 1.01) { e.preventDefault(); panBy(0, -80); }
      else if (k === '+' || k === '=') { e.preventDefault(); zoomAt(S.s * 1.5, v.w / 2, v.h / 2, true); }
      else if (k === '-' || k === '_') { e.preventDefault(); zoomAt(S.s / 1.5, v.w / 2, v.h / 2, true); }
      else if (k === '0') { e.preventDefault(); settleTo(1, 0, S.oy); }
    }
    function panBy(dx, dy) { var c = clampPan(S.x + dx, S.y + dy, S.s); settleTo(S.s, c.x, c.y); }
    function onFocusIn(e) { if (S.open && el && !el.contains(e.target)) focusEl(btnClose); }
    function onResize() { if (!S.open) return; fit(); var c = clampPan(S.x, S.y, S.s); S.x = c.x; S.y = c.y; apply(); }

    /* ---- page state: scroll lock, inert, lenis ---- */
    function lock() {
      var sbw = Math.max(0, win.innerWidth - html.clientWidth);
      html.style.setProperty('--c-scrollbar', sbw + 'px');
      S.padRight = doc.body.style.paddingRight;
      if (sbw) doc.body.style.paddingRight = sbw + 'px';
      html.classList.add('c-scroll-lock');
      S.lenisStopped = false;
      var L = win.__lenis;
      if (L && typeof L.stop === 'function' && !L.isStopped) { try { L.stop(); S.lenisStopped = true; } catch (e) { /* ignore */ } }
      S.inerted = [];
      var toast = Toast.el();
      Array.prototype.forEach.call(doc.body.children, function (c) {
        if (c === el || c === toast || c.tagName === 'SCRIPT' || c.hasAttribute('inert')) return;
        c.setAttribute('inert', '');
        S.inerted.push(c);
      });
    }
    function unlock() {
      S.inerted.forEach(function (c) { c.removeAttribute('inert'); });
      S.inerted = [];
      html.classList.remove('c-scroll-lock');
      doc.body.style.paddingRight = S.padRight || '';
      var L = win.__lenis;
      if (S.lenisStopped && L && typeof L.start === 'function') { try { L.start(); } catch (e) { /* ignore */ } }
      S.lenisStopped = false;
    }

    /* ---- origin (FLIP) helpers ---- */
    function originFor(i) {
      var o = S.opts.originFor ? S.opts.originFor(i) : (i === S.startIndex ? S.opts.origin : null);
      return o && o.isConnected ? o : null;
    }
    function visibleRect(o) {
      if (!o) return null;
      var r = o.getBoundingClientRect(), v = vp();
      if (r.width < 8 || r.height < 8 || r.bottom < 0 || r.top > v.h || r.right < 0 || r.left > v.w) return null;
      return r;
    }
    function flipFor(r) {
      // transform that puts the fitted image exactly over rect r (same aspect only)
      if (!r || !S.fitW) return null;
      var ar1 = r.width / r.height, ar2 = S.fitW / S.fitH;
      if (Math.abs(ar1 - ar2) / ar2 > 0.06) return null;
      var v = vp();
      return T(r.left + r.width / 2 - v.w / 2, r.top + r.height / 2 - v.h / 2, r.width / S.fitW);
    }
    function lift(o) {
      if (S.lifted && S.lifted !== o) S.lifted.classList.remove('is-lifted');
      S.lifted = o || null;
      if (o) o.classList.add('is-lifted');
    }

    /* ---- loading & showing ---- */
    function setMeta(i) {
      var it = S.items[i] || {}, n = S.items.length;
      var label = it.alt || it.title || 'Image';
      titleEl.textContent = label;
      countEl.textContent = n > 1 ? pad2(i + 1) + ' / ' + pad2(n) : '';
      statusEl.textContent = n > 1 ? 'Image ' + (i + 1) + ' of ' + n + ': ' + label : '';
    }
    function decode(src) {
      return new Promise(function (resolve) {
        var pre = new Image();
        pre.decoding = 'async';
        var done = false;
        var fin = function (ok) { if (done) return; done = true; resolve(ok && pre.naturalWidth ? pre : null); };
        pre.onload = function () { if (pre.decode) pre.decode().then(function () { fin(true); }, function () { fin(true); }); else fin(true); };
        pre.onerror = function () { fin(false); };
        pre.src = src;
        if (pre.complete && pre.naturalWidth) pre.onload();
      });
    }
    function load(i, mode, after) {
      var token = ++S.token;
      var it = S.items[i];
      setMeta(i);
      el.classList.add('is-loading');
      $('.lightbox__error', el).hidden = true;
      Promise.all([decode(it.src), after || Promise.resolve()]).then(function (res) {
        if (token !== S.token || !S.open) return;
        var pre = res[0];
        el.classList.remove('is-loading');
        if (!pre) { img.removeAttribute('src'); img.style.opacity = '0'; $('.lightbox__error', el).hidden = false; return; }
        S.nw = pre.naturalWidth; S.nh = pre.naturalHeight;
        cancelAnims(img);
        img.src = it.src;
        img.alt = it.alt || '';
        S.s = 1; S.x = 0;
        fit();
        S.y = S.oy;
        apply();
        img.style.opacity = '1';
        var rest = T(0, S.oy, 1);
        if (mode === 'origin') {
          var o = originFor(i), from = flipFor(visibleRect(o));
          if (from && !reduced()) {
            lift(o);
            animate(img, [{ transform: from, borderRadius: '14px' }, { transform: rest, borderRadius: '10px' }], { duration: 560, easing: EASE_OUT });
            return;
          }
          animate(img, [{ transform: T(0, S.oy + 18, 0.94), opacity: 0 }, { transform: rest, opacity: 1 }], { duration: 420, easing: EASE_OUT });
        } else if (mode === 1 || mode === -1) {
          lift(originFor(i));
          animate(img, [{ transform: T(mode * 90, S.oy, 0.98), opacity: 0 }, { transform: rest, opacity: 1 }], { duration: 360, easing: EASE_OUT });
        } else {
          animate(img, [{ opacity: 0 }, { opacity: 1 }], { duration: 260, easing: 'ease-out' });
        }
      });
    }
    function go(delta) {
      var n = S.items.length;
      if (!S.open || n < 2) return;
      var ni = ((S.index + delta) % n + n) % n;
      S.index = ni;
      if (typeof S.opts.onChange === 'function') { try { S.opts.onChange(ni); } catch (e) { /* ignore */ } }
      var from = img.style.transform || T(S.x, S.y, S.s);
      var out = Promise.resolve();
      if (img.getAttribute('src')) {
        cancelAnims(img);
        img.style.opacity = '0';
        out = animate(img, [{ transform: from, opacity: 1 }, { transform: T(S.x - delta * 90, S.y, S.s * 0.98), opacity: 0 }], { duration: 180, easing: 'cubic-bezier(.4,0,1,1)' });
      }
      setBg(1);
      load(ni, delta, out);
    }

    /* ---- open / close ---- */
    function open(items, index, opts) {
      if (!items || !items.length || !build()) return;
      items = items.filter(function (it) { return it && it.src; });
      if (!items.length) return;
      opts = opts || {};
      if (S.open) { // already open: swap content in place
        S.items = items; S.opts = opts; S.index = clamp(index || 0, 0, items.length - 1); S.startIndex = S.index;
        el.classList.toggle('is-gallery', items.length > 1);
        load(S.index, 0);
        return;
      }
      clearTimeout(S.closeT);
      S.items = items;
      S.opts = opts;
      S.index = clamp(index || 0, 0, items.length - 1);
      S.startIndex = S.index;
      S.opener = opts.opener || doc.activeElement;
      S.open = true;
      pointers.clear(); gesture = null; lastTap = null;
      el.classList.toggle('is-gallery', items.length > 1);
      el.classList.remove('is-closing', 'is-zoomed', 'is-settling', 'is-gesture');
      setBg(1);
      img.removeAttribute('src');
      img.style.opacity = '0';
      img.style.transform = '';
      el.hidden = false;
      lock();
      void el.offsetWidth;
      el.classList.add('is-open');
      hintEl.textContent = coarse()
        ? (items.length > 1 ? 'Pinch to zoom · swipe to browse' : 'Pinch to zoom · swipe down to close')
        : (items.length > 1 ? 'Scroll to zoom · double-click to toggle · arrow keys to browse' : 'Scroll to zoom · double-click to toggle · drag to pan');
      el.classList.add('show-hint');
      clearTimeout(S.hintT);
      S.hintT = setTimeout(function () { if (el) el.classList.remove('show-hint'); }, 3600);
      doc.addEventListener('keydown', onKey, true);
      doc.addEventListener('focusin', onFocusIn, true);
      win.addEventListener('resize', onResize);
      load(S.index, 'origin');
      focusEl(btnClose);
      if (typeof opts.onOpen === 'function') { try { opts.onOpen(); } catch (e) { /* ignore */ } }
    }
    function close() {
      if (!S.open) return;
      S.open = false;
      S.token++;
      clearTimeout(S.hintT); clearTimeout(S.settleT);
      pointers.clear(); gesture = null;
      doc.removeEventListener('keydown', onKey, true);
      doc.removeEventListener('focusin', onFocusIn, true);
      win.removeEventListener('resize', onResize);

      var o = originFor(S.index);
      var r = img.getAttribute('src') && S.s <= 1.05 ? visibleRect(o) : null;
      var to = flipFor(r);
      el.classList.remove('is-open', 'is-gesture', 'is-settling', 'show-hint');
      el.classList.add('is-closing');
      var from = img.style.transform || T(S.x, S.y, S.s);
      cancelAnims(img);
      var p;
      if (to && !reduced()) {
        if (o !== S.lifted) lift(o);
        img.style.transform = to;
        p = animate(img, [{ transform: from, borderRadius: '10px' }, { transform: to, borderRadius: '14px' }], { duration: 480, easing: EASE_OUT });
      } else {
        lift(null);
        img.style.opacity = '0';
        p = animate(img, [{ transform: from, opacity: 1 }, { transform: from + ' scale(.94)', opacity: 0 }], { duration: 240, easing: 'ease-in' });
      }
      var opener = S.opener;
      unlock();
      if (opener && opener.isConnected) focusEl(opener);
      var onClose = S.opts.onClose;
      var finish = function () {
        if (S.open) return; // reopened meanwhile
        el.hidden = true;
        el.classList.remove('is-closing', 'is-zoomed', 'is-loading');
        cancelAnims(img);
        img.style.opacity = '0';
        lift(null);
        setBg(1);
      };
      p.then(finish);
      S.closeT = setTimeout(finish, 900);
      if (typeof onClose === 'function') { try { onClose(S.index); } catch (e) { /* ignore */ } }
    }

    return {
      open: open,
      close: close,
      isOpen: function () { return S.open; },
      element: function () { return el; }
    };
  })();

  function initLightboxTriggers() {
    // make non-interactive triggers keyboard reachable
    $$('[data-lightbox]').forEach(function (t) {
      var tag = t.tagName;
      if (tag !== 'A' && tag !== 'BUTTON' && !t.hasAttribute('tabindex')) {
        t.setAttribute('tabindex', '0');
        if (!t.hasAttribute('role')) t.setAttribute('role', 'button');
      }
      if (!t.hasAttribute('aria-haspopup')) t.setAttribute('aria-haspopup', 'dialog');
    });
    function itemFor(t) {
      var im = t.tagName === 'IMG' ? t : $('img', t);
      var src = t.getAttribute('data-lightbox') || (t.tagName === 'A' ? t.getAttribute('href') : '') || (im ? im.currentSrc || im.src : '');
      var alt = t.getAttribute('data-lightbox-alt') || (im ? im.getAttribute('alt') : '') || t.getAttribute('aria-label') || '';
      return { src: src, alt: alt, origin: im || t };
    }
    function trigger(t) {
      var group = t.getAttribute('data-lightbox-group');
      var list = group ? $$('[data-lightbox]').filter(function (x) { return x.getAttribute('data-lightbox-group') === group; }) : [t];
      var items = list.map(itemFor);
      var idx = Math.max(0, list.indexOf(t));
      Lightbox.open(items, idx, {
        opener: t,
        originFor: function (i) { return items[i] ? items[i].origin : null; }
      });
    }
    on(doc, 'click', function (e) {
      var t = e.target && e.target.closest ? e.target.closest('[data-lightbox]') : null;
      if (!t || e.button > 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
      e.preventDefault();
      trigger(t);
    });
    on(doc, 'keydown', function (e) {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      var t = e.target;
      if (!t || !t.hasAttribute || !t.hasAttribute('data-lightbox') || t.tagName === 'A' || t.tagName === 'BUTTON') return;
      e.preventDefault();
      trigger(t);
    });
  }

  /* ========================================================================
   * A. Hesab-o-Ketab video player
   * ====================================================================== */
  function initPlayer(root) {
    var frame = $('.hok-player__frame', root);
    var video = $('.hok-player__video', root);
    if (!frame || !video || root.__hokInit) return;
    root.__hokInit = true;

    var bigplay = $('.hok-player__bigplay', root);
    var bigLabel = bigplay ? $('.hok-player__bigplay-label', bigplay) : null;
    var bigLabelText = bigLabel ? bigLabel.textContent : '';
    var controls = $('.hok-player__controls', root);
    var btnToggle = $('[data-action="toggle"]', root);
    var btnMute = $('[data-action="mute"]', root);
    var btnFs = $('[data-action="fullscreen"]', root);
    var timeEl = $('[data-time]', root);
    var progress = $('[data-progress]', root);
    var marksEl = $('[data-marks]', root);
    var strip = $('[data-chapters]', root);
    var fallbackDur = progress ? parseFloat(progress.getAttribute('aria-valuemax')) || 60 : 60;

    var chapters = $$('.hok-chapter[data-t]', root).map(function (btn, i) {
      var lab = $('.hok-chapter__label', btn);
      return { t: parseFloat(btn.getAttribute('data-t')) || 0, label: lab ? lab.textContent.trim() : 'Chapter ' + (i + 1), btn: btn, li: btn.closest('li') || btn };
    }).sort(function (a, b) { return a.t - b.t; });

    var S = {
      started: false, previewMode: false, inView: false, ratio: 0, near: false, playRequested: false,
      scrubbing: false, scrubT: 0, wasPlaying: false, raf: 0, seekRaf: 0, idleT: 0,
      lastSec: -1, active: -1, stripTouched: 0, lastPointer: 'mouse', durShown: -1
    };

    /* ---- enhance markup ---- */
    root.classList.add('is-ready');
    if (!frame.hasAttribute('tabindex')) frame.setAttribute('tabindex', '-1');
    video.controls = false;
    video.removeAttribute('controls');
    video.setAttribute('playsinline', '');
    video.setAttribute('webkit-playsinline', '');

    if (bigplay) {
      $$('svg', bigplay).forEach(function (s) { if (s.parentNode === bigplay) bigplay.removeChild(s); });
      var bic = doc.createElement('span');
      bic.className = 'hok-player__bigplay-icon';
      bic.setAttribute('aria-hidden', 'true');
      bic.innerHTML = '<span class="hok-player__bigplay-ring"></span>' + icon('play', 'hok-ico-play') + icon('replay', 'hok-ico-replay');
      bigplay.insertBefore(bic, bigplay.firstChild);
    }
    var hint = doc.createElement('span');
    hint.className = 'hok-player__hint';
    hint.setAttribute('aria-hidden', 'true');
    hint.innerHTML = icon('mute') + '<span>Tap for sound</span>';
    frame.appendChild(hint);
    var spin = doc.createElement('span');
    spin.className = 'hok-player__spinner';
    spin.setAttribute('aria-hidden', 'true');
    frame.appendChild(spin);

    if (btnToggle) btnToggle.innerHTML = icon('play', 'is-play') + icon('pause', 'is-pause');
    if (btnMute) btnMute.innerHTML = icon('volume', 'is-on') + icon('mute', 'is-off');
    if (btnFs) btnFs.innerHTML = icon('expand', 'is-enter') + icon('shrink', 'is-exit');

    var curEl = null, durEl = null;
    if (timeEl) {
      timeEl.textContent = '';
      curEl = doc.createElement('span'); curEl.className = 'hok-player__cur'; curEl.textContent = '0:00';
      durEl = doc.createElement('span'); durEl.className = 'hok-player__dur'; durEl.textContent = ' / ' + fmt(fallbackDur);
      timeEl.appendChild(curEl); timeEl.appendChild(durEl);
    }

    var knob = null, tip = null, tipTime = null, tipLabel = null;
    if (progress) {
      knob = doc.createElement('span'); knob.className = 'hok-player__knob'; knob.setAttribute('aria-hidden', 'true');
      tip = doc.createElement('span'); tip.className = 'hok-player__tip'; tip.setAttribute('aria-hidden', 'true');
      tip.innerHTML = '<span class="hok-player__tip-time"></span><span class="hok-player__tip-label"></span>';
      tipTime = tip.firstChild; tipLabel = tip.lastChild;
      progress.appendChild(knob);
      progress.appendChild(tip);
    }

    chapters.forEach(function (c, i) {
      var b = c.btn;
      if (!$('.hok-chapter__num', b)) {
        var num = doc.createElement('span'); num.className = 'hok-chapter__num'; num.setAttribute('aria-hidden', 'true'); num.textContent = pad2(i + 1);
        b.appendChild(num);
      }
      if (!$('.hok-chapter__progress', b)) {
        var pr = doc.createElement('span'); pr.className = 'hok-chapter__progress'; pr.setAttribute('aria-hidden', 'true');
        b.appendChild(pr);
      }
      if (!b.hasAttribute('aria-label')) b.setAttribute('aria-label', 'Play chapter ' + (i + 1) + ': ' + c.label + ' (' + fmt(c.t) + ')');
      var im = $('img', b);
      if (im) im.setAttribute('draggable', 'false');
    });

    var fsSupported = !!(frame.requestFullscreen || frame.webkitRequestFullscreen || video.webkitEnterFullscreen);
    if (btnFs && !fsSupported) btnFs.hidden = true;

    /* ---- helpers ---- */
    function dur() { var d = video.duration; return isFinite(d) && d > 0 ? d : fallbackDur; }
    function chapterAt(t) {
      var idx = -1;
      for (var i = 0; i < chapters.length; i++) { if (t + 0.05 >= chapters[i].t) idx = i; else break; }
      return idx;
    }
    function saveData() { var c = navigator.connection; return !!(c && c.saveData); }
    function ensurePreload() {
      if (S.near) return;
      S.near = true;
      if ((video.getAttribute('preload') || 'none') === 'none') {
        video.setAttribute('preload', 'metadata');
        if (!S.playRequested && video.readyState === 0 && video.networkState !== 2) { try { video.load(); } catch (e) { /* ignore */ } }
      }
    }
    function renderMarks() {
      if (!marksEl) return;
      var d = dur();
      marksEl.setAttribute('aria-hidden', 'true');
      marksEl.innerHTML = chapters.filter(function (c) { return c.t > 0.05 && c.t < d; }).map(function (c) {
        return '<span class="hok-player__mark" style="left:' + (c.t / d * 100).toFixed(3) + '%"></span>';
      }).join('');
    }
    function renderBuffer() {
      if (!progress) return;
      var b = video.buffered, t = video.currentTime || 0, end = 0;
      try {
        for (var i = 0; i < b.length; i++) {
          if (b.start(i) <= t + 0.3 && b.end(i) >= t) { end = b.end(i); break; }
        }
      } catch (e) { end = 0; }
      progress.style.setProperty('--b', clamp(end / dur(), 0, 1).toFixed(4));
    }
    function setActive(i) {
      if (i === S.active) return;
      var prev = chapters[S.active];
      if (prev) { prev.btn.classList.remove('is-active'); prev.btn.removeAttribute('aria-current'); prev.btn.style.removeProperty('--cp'); }
      S.active = i;
      var c = chapters[i];
      if (c) { c.btn.classList.add('is-active'); c.btn.setAttribute('aria-current', 'true'); scrollStripTo(c.li); }
    }
    function scrollStripTo(li) {
      if (!strip || !li || strip.scrollWidth <= strip.clientWidth + 2) return;
      if (now() - S.stripTouched < 4000) return;
      var l = li.offsetLeft, w = li.offsetWidth, sl = strip.scrollLeft, cw = strip.clientWidth;
      if (l >= sl - 1 && l + w <= sl + cw + 1) return;
      try { strip.scrollTo({ left: l, behavior: reduced() ? 'auto' : 'smooth' }); } catch (e) { strip.scrollLeft = l; }
    }
    function render(tOverride) {
      var d = dur();
      var t = typeof tOverride === 'number' ? tOverride : S.scrubbing ? S.scrubT : video.currentTime || 0;
      var p = clamp(t / d, 0, 1);
      if (progress) progress.style.setProperty('--p', p.toFixed(5));
      var sec = Math.floor(t);
      var ci = chapterAt(t);
      if (sec !== S.lastSec || S.durShown !== Math.round(d)) {
        S.lastSec = sec;
        if (curEl) curEl.textContent = fmt(t);
        if (durEl && S.durShown !== Math.round(d)) { durEl.textContent = ' / ' + fmt(d); S.durShown = Math.round(d); }
        if (progress) {
          progress.setAttribute('aria-valuenow', String(sec));
          progress.setAttribute('aria-valuemax', String(Math.round(d)));
          progress.setAttribute('aria-valuetext', fmt(t) + ' of ' + fmt(d) + (chapters[ci] ? ', ' + chapters[ci].label : ''));
        }
      }
      if (S.started) {
        setActive(ci);
        var c = chapters[ci];
        if (c) {
          var end = chapters[ci + 1] ? chapters[ci + 1].t : d;
          c.btn.style.setProperty('--cp', clamp((t - c.t) / Math.max(0.1, end - c.t), 0, 1).toFixed(4));
        }
      }
    }
    function loop() {
      S.raf = 0;
      render();
      if (!video.paused && !video.ended) S.raf = requestAnimationFrame(loop);
    }

    /* ---- idle controls ---- */
    function wake() {
      root.classList.remove('is-idle');
      clearTimeout(S.idleT);
      if (S.started && !video.paused) S.idleT = setTimeout(goIdle, 2500);
    }
    function goIdle() {
      if (!S.started || video.paused || S.scrubbing) return;
      var a = doc.activeElement;
      var hovering = false;
      try { hovering = !!(controls && controls.matches(':hover')) && !coarse(); } catch (e) { hovering = false; }
      if ((controls && a && controls.contains(a) && focusVisible(a)) || hovering) { S.idleT = setTimeout(goIdle, 2500); return; }
      root.classList.add('is-idle');
    }

    /* ---- playback ---- */
    function setBigLabel(txt) { if (bigLabel && bigLabel.textContent !== txt) bigLabel.textContent = txt; }
    function startPreview() {
      if (S.previewMode || S.started || reduced() || saveData() || doc.hidden || !S.inView) return;
      S.previewMode = true;
      root.classList.add('is-preview');
      video.muted = true;
      video.defaultMuted = true;
      video.setAttribute('muted', '');
      video.loop = true;
      ensurePreload();
      S.playRequested = true;
      safePlay(video).catch(function () {
        if (!S.started) { S.previewMode = false; root.classList.remove('is-preview'); }
      });
    }
    function resumePreview() {
      if (!S.previewMode || S.started || doc.hidden || !S.inView) return;
      safePlay(video).catch(noop);
    }
    function endPreview() {
      if (!S.previewMode) return;
      S.previewMode = false;
      root.classList.remove('is-preview');
      if (!S.started) { try { video.pause(); } catch (e) { /* ignore */ } }
    }
    function startReal(t) {
      var wasPreview = S.previewMode;
      S.previewMode = false;
      root.classList.remove('is-preview');
      S.started = true;
      root.classList.add('is-started');
      video.loop = false;
      video.removeAttribute('muted');
      video.defaultMuted = false;
      video.muted = false;
      ensurePreload();
      S.playRequested = true;
      t = clamp(t || 0, 0, dur() - 0.1);
      try { video.currentTime = t; } catch (e) { /* ignore */ }
      S.lastSec = -1;
      render(t);
      setBigLabel(bigLabelText);
      safePlay(video).catch(function (err) {
        // unmuted play refused (rare: gesture lost) -> keep going muted rather than failing
        if (err && err.name === 'NotAllowedError') { video.muted = true; safePlay(video).catch(noop); }
      });
      if (doc.activeElement === bigplay && btnToggle) focusEl(btnToggle);
      wake();
      return wasPreview;
    }
    function toggle() {
      if (!S.started) { startReal(0); return; }
      if (video.ended) { seek(0); safePlay(video).catch(noop); return; }
      if (video.paused) safePlay(video).catch(noop); else video.pause();
    }
    function syncMute() {
      var m = video.muted || video.volume === 0;
      root.classList.toggle('is-muted', m);
      if (btnMute) btnMute.setAttribute('aria-label', m ? 'Unmute' : 'Mute');
    }
    function toggleMute() {
      video.muted = !video.muted;
      if (!video.muted && video.volume === 0) video.volume = 1;
      syncMute();
    }
    function seek(t) {
      t = clamp(t, 0, Math.max(0, dur() - 0.05));
      try { video.currentTime = t; } catch (e) { /* ignore */ }
      S.lastSec = -1;
      render(t);
    }
    function seekBy(d) { seek((video.currentTime || 0) + d); }
    function playFrom(t) {
      if (!S.started) startReal(t);
      else { seek(t); if (video.paused) safePlay(video).catch(noop); }
      bringIntoView();
      wake();
    }
    function bringIntoView() {
      if (S.ratio >= 0.5 || !hasIO) return;
      var r = frame.getBoundingClientRect();
      var top = r.top + (win.pageYOffset || html.scrollTop) - Math.max(72, (win.innerHeight - r.height) / 2);
      var L = win.__lenis;
      if (L && typeof L.scrollTo === 'function' && !L.isStopped) { try { L.scrollTo(top); return; } catch (e) { /* fall through */ } }
      try { win.scrollTo({ top: top, behavior: reduced() ? 'auto' : 'smooth' }); } catch (e) { win.scrollTo(0, top); }
    }

    /* ---- fullscreen ---- */
    function fsEl() { return doc.fullscreenElement || doc.webkitFullscreenElement || null; }
    function nativeVideoFs() { if (video.webkitEnterFullscreen) { try { video.webkitEnterFullscreen(); } catch (e) { /* ignore */ } } }
    function toggleFs() {
      if (fsEl()) {
        var ex = doc.exitFullscreen || doc.webkitExitFullscreen;
        if (ex) { try { var r0 = ex.call(doc); if (r0 && r0.catch) r0.catch(noop); } catch (e) { /* ignore */ } }
        return;
      }
      var req = frame.requestFullscreen || frame.webkitRequestFullscreen;
      if (req) {
        try { var r = req.call(frame); if (r && r.catch) r.catch(nativeVideoFs); } catch (e) { nativeVideoFs(); }
      } else nativeVideoFs();
    }
    function onFsChange() {
      var isOn = fsEl() === frame;
      frame.classList.toggle('is-fullscreen', isOn);
      root.classList.toggle('is-fullscreen', isOn);
      if (btnFs) btnFs.setAttribute('aria-label', isOn ? 'Exit fullscreen' : 'Fullscreen');
      wake();
    }
    on(doc, 'fullscreenchange', onFsChange);
    on(doc, 'webkitfullscreenchange', onFsChange);

    /* ---- video events ---- */
    on(video, 'play', function () {
      root.classList.add('is-playing');
      root.classList.remove('is-ended');
      if (btnToggle) btnToggle.setAttribute('aria-label', 'Pause');
      if (!S.raf) S.raf = requestAnimationFrame(loop);
      wake();
    });
    on(video, 'pause', function () {
      if (!(S.scrubbing && S.wasPlaying)) {
        root.classList.remove('is-playing');
        if (btnToggle) btnToggle.setAttribute('aria-label', 'Play');
      }
      root.classList.remove('is-waiting');
      wake();
      render();
    });
    on(video, 'ended', function () {
      root.classList.add('is-ended');
      root.classList.remove('is-playing', 'is-waiting');
      if (btnToggle) btnToggle.setAttribute('aria-label', 'Replay');
      setBigLabel('Watch again · ' + fmt(dur()));
      wake();
    });
    on(video, 'waiting', function () { if (S.started) root.classList.add('is-waiting'); });
    ['playing', 'canplay', 'seeked', 'loadeddata'].forEach(function (ev) {
      on(video, ev, function () { root.classList.remove('is-waiting'); if (ev === 'seeked') render(); });
    });
    on(video, 'timeupdate', function () { if (!S.raf) render(); });
    on(video, 'progress', renderBuffer);
    on(video, 'loadedmetadata', function () { renderMarks(); render(); renderBuffer(); });
    on(video, 'durationchange', function () { renderMarks(); render(); });
    on(video, 'volumechange', syncMute);

    /* ---- UI events ---- */
    on(bigplay, 'click', function () {
      if (!S.started) { startReal(0); return; }
      if (video.ended) { seek(0); }
      safePlay(video).catch(noop);
      wake();
    });
    on(btnToggle, 'click', function () { toggle(); wake(); });
    on(btnMute, 'click', function () { if (!S.started) startReal(0); else toggleMute(); wake(); });
    on(btnFs, 'click', function () { toggleFs(); });
    on(frame, 'pointerdown', function (e) { S.lastPointer = e.pointerType || 'mouse'; }, true);
    on(frame, 'pointermove', function (e) { if (e.pointerType === 'mouse') wake(); });
    on(frame, 'pointerleave', function (e) {
      if (e.pointerType === 'mouse' && S.started && !video.paused && !S.scrubbing) {
        clearTimeout(S.idleT); S.idleT = setTimeout(goIdle, 700);
      }
    });
    on(video, 'click', function () {
      if (!S.started) { startReal(0); return; }
      if (S.lastPointer !== 'mouse' && root.classList.contains('is-idle')) { wake(); return; }
      toggle();
    });
    on(video, 'dblclick', function () { if (S.started) toggleFs(); });
    on(controls, 'focusin', wake);

    chapters.forEach(function (c) { on(c.btn, 'click', function () { playFrom(c.t); }); });
    if (strip) {
      var touched = function () { S.stripTouched = now(); };
      on(strip, 'pointerdown', touched);
      on(strip, 'wheel', touched, { passive: true });
      on(strip, 'touchstart', touched, { passive: true });
    }

    /* ---- scrubbing ---- */
    function ratioAt(x) { var r = progress.getBoundingClientRect(); return r.width ? clamp((x - r.left) / r.width, 0, 1) : 0; }
    function showTip(x) {
      if (!tip) return;
      var r = progress.getBoundingClientRect(), d = dur();
      var t = ratioAt(x) * d, ci = chapterAt(t);
      tipTime.textContent = fmt(t);
      tipLabel.textContent = chapters[ci] ? chapters[ci].label : '';
      var w = tip.offsetWidth || 120;
      var left = clamp(x - r.left, w / 2 - 6, r.width - w / 2 + 6);
      progress.style.setProperty('--tip-x', left.toFixed(1) + 'px');
      progress.classList.add('is-hover');
    }
    function hideTip() { if (progress) progress.classList.remove('is-hover'); }
    function scrubTo(t) {
      S.scrubT = clamp(t, 0, Math.max(0, dur() - 0.05));
      render();
      if (!S.seekRaf) {
        S.seekRaf = requestAnimationFrame(function () {
          S.seekRaf = 0;
          try { if (video.fastSeek && S.scrubbing) video.fastSeek(S.scrubT); else video.currentTime = S.scrubT; } catch (e) { /* ignore */ }
        });
      }
    }
    if (progress) {
      progress.style.touchAction = 'none';
      on(progress, 'pointerdown', function (e) {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        if (!S.started) return;
        e.preventDefault();
        try { progress.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
        S.scrubbing = true;
        S.wasPlaying = !video.paused;
        root.classList.add('is-scrubbing');
        if (S.wasPlaying) video.pause();
        scrubTo(ratioAt(e.clientX) * dur());
        showTip(e.clientX);
        focusEl(progress);
        wake();
      });
      on(progress, 'pointermove', function (e) {
        if (S.scrubbing) { scrubTo(ratioAt(e.clientX) * dur()); showTip(e.clientX); wake(); }
        else if (e.pointerType === 'mouse') showTip(e.clientX);
      });
      var endScrub = function (e) {
        if (!S.scrubbing) return;
        S.scrubbing = false;
        root.classList.remove('is-scrubbing');
        seek(S.scrubT);
        if (S.wasPlaying) safePlay(video).catch(noop);
        S.wasPlaying = false;
        if (e.pointerType !== 'mouse') hideTip();
        wake();
      };
      on(progress, 'pointerup', endScrub);
      on(progress, 'pointercancel', endScrub);
      on(progress, 'pointerleave', function () { if (!S.scrubbing) hideTip(); });
      on(progress, 'blur', hideTip);
    }

    /* ---- keyboard ---- */
    on(root, 'keydown', function (e) {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
      var t = e.target;
      if (!t || (strip && strip.contains(t))) return;
      if (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return;
      var k = e.key, isBtn = t.tagName === 'BUTTON', isSlider = t === progress, handled = true;
      if ((k === ' ' || k === 'Spacebar' || k === 'Enter') && isBtn) return; // native button activation
      switch (k) {
        case ' ': case 'Spacebar': case 'k': case 'K': toggle(); break;
        case 'Enter': if (t === frame) toggle(); else handled = false; break;
        case 'm': case 'M': if (!S.started) startReal(0); else toggleMute(); break;
        case 'f': case 'F': toggleFs(); break;
        case 'ArrowLeft': if (S.started) seekBy(-5); else handled = false; break;
        case 'ArrowRight': if (S.started) seekBy(5); else handled = false; break;
        case 'j': case 'J': if (S.started) seekBy(-10); else handled = false; break;
        case 'l': case 'L': if (S.started) seekBy(10); else handled = false; break;
        case 'ArrowUp': if (isSlider) seekBy(5); else handled = false; break;
        case 'ArrowDown': if (isSlider) seekBy(-5); else handled = false; break;
        case 'PageUp': if (isSlider) seekBy(10); else handled = false; break;
        case 'PageDown': if (isSlider) seekBy(-10); else handled = false; break;
        case 'Home': if (isSlider) seek(0); else handled = false; break;
        case 'End': if (isSlider) seek(dur()); else handled = false; break;
        default: handled = false;
      }
      if (handled) { e.preventDefault(); wake(); }
    });

    /* ---- visibility ---- */
    if (hasIO) {
      var nearIO = new IntersectionObserver(function (entries) {
        entries.forEach(function (en) { if (en.isIntersecting) { ensurePreload(); nearIO.disconnect(); } });
      }, { rootMargin: '100% 0px 100% 0px' });
      nearIO.observe(root);
      var viewIO = new IntersectionObserver(function (entries) {
        var en = entries[entries.length - 1];
        S.ratio = en.isIntersecting ? en.intersectionRatio : 0;
        S.inView = S.ratio >= 0.55;
        if (S.inView) {
          if (S.previewMode) resumePreview(); else startPreview();
        } else if (S.previewMode && !video.paused) {
          video.pause();
        }
        if (S.started && !video.paused && S.ratio < 0.2 && !fsEl()) video.pause();
      }, { threshold: [0, 0.2, 0.55, 0.8, 1] });
      viewIO.observe(frame);
    } else {
      ensurePreload();
    }
    on(doc, 'visibilitychange', function () {
      if (!S.previewMode) return;
      if (doc.hidden) { if (!video.paused) video.pause(); } else resumePreview();
    });
    onMQ(mqReduce, function () { if (reduced()) endPreview(); });

    /* ---- initial paint ---- */
    syncMute();
    renderMarks();
    render(0);
  }

  /* ========================================================================
   * B. Brochure 3D coverflow
   * ====================================================================== */
  function initBrochure(el) {
    var stage = $('[data-stage]', el);
    if (!stage || el.__brInit) return;
    var slides = $$('.brochure__slide', stage);
    var n = slides.length;
    if (!n) return;
    el.__brInit = true;

    var dotsEl = $('[data-dots]', el);
    var cap = $('[data-caption]', el);
    var openBtn = $('[data-open-full]', el);
    var navBtns = $$('.brochure__nav[data-dir]', el);
    var DELAY = 4500;

    var labels = slides.map(function (s, i) {
      var l = s.getAttribute('aria-label') || '';
      var m = l.match(/^\s*\d+\s*(?:of|\/)\s*\d+\s*[:\-–—]\s*(.+)$/i);
      if (m) return m[1].trim();
      var im = $('img', s);
      return l || (im && im.alt) || 'Panel ' + (i + 1);
    });

    var pos = 0, target = 0, index = -1, W = 0, unit = 200, g1 = 160, g2 = 60;
    var raf = 0, last = 0, drag = null, suppressClick = false, wheelT = 0, lbOpen = false;
    var auto = { inView: false, hover: false, focus: false, elapsed: 0, raf: 0, last: 0, running: false };

    /* ---- enhance markup ---- */
    slides.forEach(function (s, i) {
      s.setAttribute('data-index', String(i));
      var im = $('img', s);
      if (im) { im.setAttribute('draggable', 'false'); }
      if (!$('.brochure__hint', s)) {
        var h = doc.createElement('span');
        h.className = 'brochure__hint';
        h.setAttribute('aria-hidden', 'true');
        h.innerHTML = icon('zoomIn') + '<span>' + (coarse() ? 'Tap' : 'Click') + ' to enlarge</span>';
        s.appendChild(h);
      }
    });
    navBtns.forEach(function (b) {
      var dir = parseInt(b.getAttribute('data-dir'), 10) || 1;
      if (!$('svg', b)) b.insertAdjacentHTML('afterbegin', icon(dir < 0 ? 'prev' : 'next'));
      on(b, 'click', function () { go(index + dir); });
    });
    var dots = [];
    if (dotsEl) {
      dotsEl.innerHTML = '';
      dotsEl.setAttribute('role', 'group');
      if (!dotsEl.hasAttribute('aria-label')) dotsEl.setAttribute('aria-label', 'Choose a brochure panel');
      slides.forEach(function (s, i) {
        var b = doc.createElement('button');
        b.type = 'button';
        b.className = 'brochure__dot';
        b.setAttribute('aria-label', 'Show panel ' + (i + 1) + ': ' + labels[i]);
        b.innerHTML = '<span class="brochure__dot-bar"><span class="brochure__dot-fill"></span></span>';
        on(b, 'click', function () { go(i); });
        dotsEl.appendChild(b);
        dots.push(b);
      });
    }
    var capCount = null, capLabel = null, capSr = null;
    if (cap) {
      cap.textContent = '';
      capCount = doc.createElement('span'); capCount.className = 'brochure__caption-count'; capCount.setAttribute('aria-hidden', 'true');
      var sep = doc.createElement('span'); sep.className = 'brochure__caption-sep'; sep.setAttribute('aria-hidden', 'true');
      capSr = doc.createElement('span'); capSr.className = 'c-sr-only';
      capLabel = doc.createElement('span'); capLabel.className = 'brochure__caption-label';
      cap.appendChild(capCount); cap.appendChild(sep); cap.appendChild(capSr); cap.appendChild(capLabel);
    }
    if (openBtn && !$('svg', openBtn)) openBtn.insertAdjacentHTML('afterbegin', icon('grid'));
    if (openBtn) openBtn.setAttribute('aria-haspopup', 'dialog');

    /* ---- geometry ---- */
    function measure() {
      W = slides[0].offsetWidth || 260;
      var sw = stage.clientWidth || 800;
      var ratio = sw / W;
      // first neighbour offset grows with the free room; the rest fan out to fill the stage
      g1 = W * (ratio > 3.6 ? 0.98 : ratio > 2.4 ? 0.62 + (ratio - 2.4) * 0.3 : 0.62);
      var room = sw / 2 - g1 * 0.86 - W * 0.5;
      g2 = clamp(room / 2.2, W * 0.14, W * 0.5);
      unit = g1;
      stage.style.perspective = Math.round(W * 4.2) + 'px';
      render();
    }
    function render() {
      for (var i = 0; i < n; i++) {
        var s = slides[i];
        var d = i - pos, a = Math.abs(d), sg = d < 0 ? -1 : 1;
        var a1 = Math.min(a, 1), a2 = Math.max(a - 1, 0);
        var x = sg * (a1 * g1 + a2 * g2);
        var z = -(a1 * W * 0.6 + a2 * W * 0.16);
        var ry = sg * a1 * 42; // outer edge toward the viewer: neighbours face the centre
        var op = a > 3.3 ? 0 : a > 2.4 ? 1 - (a - 2.4) / 0.9 : 1;
        s.style.transform = 'translate3d(' + x.toFixed(2) + 'px,0,' + z.toFixed(2) + 'px) rotateY(' + ry.toFixed(2) + 'deg)';
        s.style.zIndex = String(100 - Math.round(a * 10));
        s.style.opacity = op.toFixed(3);
        s.style.visibility = op <= 0.001 ? 'hidden' : '';
        s.style.setProperty('--shade', Math.min(0.8, a1 * 0.56 + a2 * 0.12).toFixed(3));
        s.style.setProperty('--lit', (1 - a1).toFixed(3));
        s.style.setProperty('--d', clamp(d, -1, 1).toFixed(3));
        if ((d < -0.001) !== s.__left) { s.__left = d < -0.001; s.classList.toggle('is-left', s.__left); }
      }
    }
    function setIndex(i) {
      i = clamp(i, 0, n - 1);
      if (i === index) return;
      index = i;
      slides.forEach(function (s, k) { s.classList.toggle('is-current', k === i); });
      dots.forEach(function (b, k) {
        b.classList.toggle('is-active', k === i);
        if (k === i) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current');
        var f = b.firstChild && b.firstChild.firstChild;
        if (f) f.style.transform = '';
      });
      if (capCount) {
        capCount.textContent = pad2(i + 1) + ' / ' + pad2(n);
        capSr.textContent = 'Panel ' + (i + 1) + ' of ' + n + ': ';
        capLabel.textContent = labels[i];
      }
      auto.elapsed = 0;
      setFill(0);
    }

    /* ---- motion ---- */
    function step() {
      var t = now(), dt = Math.min(0.05, (t - last) / 1000);
      last = t;
      pos += (target - pos) * (1 - Math.exp(-dt * 9.5));
      if (Math.abs(target - pos) < 0.0015) { pos = target; raf = 0; render(); return; }
      render();
      raf = requestAnimationFrame(step);
    }
    function animateTo(t) {
      target = clamp(t, 0, n - 1);
      setIndex(Math.round(target));
      if (reduced()) { pos = target; if (raf) { cancelAnimationFrame(raf); raf = 0; } render(); return; }
      if (!raf) { last = now(); raf = requestAnimationFrame(step); }
    }
    function go(i) { animateTo(((i % n) + n) % n); auto.elapsed = 0; setFill(0); }
    function snapTarget(projected, from) {
      var delta = projected - from, t;
      if (Math.abs(delta) < 0.18) t = from;
      else if (delta > 0) t = Math.max(Math.round(projected), from + 1);
      else t = Math.min(Math.round(projected), from - 1);
      return clamp(t, 0, n - 1);
    }
    function rubber(raw) {
      if (raw < 0) return -Math.min(0.45, -raw * 0.35);
      if (raw > n - 1) return n - 1 + Math.min(0.45, (raw - n + 1) * 0.35);
      return raw;
    }

    /* ---- lightbox ---- */
    function itemFor(s, i) {
      var im = $('img', s);
      return { src: im ? im.currentSrc || im.src : '', alt: (im && im.alt) || labels[i], origin: s };
    }
    function openAt(i) {
      lbOpen = true;
      updateAuto();
      Lightbox.open(slides.map(itemFor), i, {
        opener: stage,
        originFor: function (j) { return j === index ? slides[j] : null; },
        onChange: function (j) { animateTo(j); },
        onClose: function () { lbOpen = false; updateAuto(); }
      });
    }
    function fullSrc() {
      var v = openBtn && openBtn.getAttribute('data-open-full');
      if (v) return v;
      var im = $('img', slides[0]), src = im && im.getAttribute('src');
      if (src && /brochure-panel-\d+\.(\w+)/.test(src)) return src.replace(/brochure-panel-\d+\.(\w+)/, 'brochure.$1');
      return 'assets/img/brochure.webp';
    }
    on(openBtn, 'click', function () {
      lbOpen = true;
      updateAuto();
      Lightbox.open([{ src: fullSrc(), alt: 'Ghalib Software Services Company brochure, all six panels' }], 0, {
        opener: openBtn,
        onClose: function () { lbOpen = false; updateAuto(); }
      });
    });

    /* ---- pointer: drag / swipe with momentum ---- */
    on(stage, 'pointerdown', function (e) {
      if ((e.pointerType === 'mouse' && e.button !== 0) || drag) return;
      if (raf) { cancelAnimationFrame(raf); raf = 0; }
      drag = { id: e.pointerId, x0: e.clientX, y0: e.clientY, pos0: pos, from: Math.round(clamp(pos, 0, n - 1)), axis: null, hist: [[now(), e.clientX]], type: e.pointerType };
    });
    on(stage, 'pointermove', function (e) {
      if (!drag || e.pointerId !== drag.id) return;
      var dx = e.clientX - drag.x0, dy = e.clientY - drag.y0;
      if (!drag.axis) {
        if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return;
        if (Math.abs(dy) > Math.abs(dx) && drag.type !== 'mouse') { // vertical: let the page scroll
          var p0 = drag.pos0; drag = null;
          if (Math.abs(p0 - Math.round(p0)) > 0.01) animateTo(Math.round(p0));
          return;
        }
        drag.axis = 'x';
        try { stage.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
        el.classList.add('is-dragging');
        updateAuto();
      }
      e.preventDefault();
      pos = rubber(drag.pos0 - dx / unit);
      render();
      setIndex(Math.round(clamp(pos, 0, n - 1)));
      drag.hist.push([now(), e.clientX]);
      if (drag.hist.length > 8) drag.hist.shift();
    });
    function endDrag(e) {
      if (!drag || e.pointerId !== drag.id) return;
      var d = drag; drag = null;
      if (!d.axis) { // a tap: the click handler takes it from here
        if (Math.abs(pos - Math.round(pos)) > 0.01) animateTo(Math.round(clamp(pos, 0, n - 1)));
        return;
      }
      el.classList.remove('is-dragging');
      suppressClick = true;
      setTimeout(function () { suppressClick = false; }, 60);
      var h = d.hist, b = h[h.length - 1], a = b;
      for (var i = h.length - 2; i >= 0; i--) { if (b[0] - h[i][0] > 110) break; a = h[i]; }
      var v = (b[1] - a[1]) / Math.max(16, b[0] - a[0]); // px per ms
      if (now() - b[0] > 120 || e.type === 'pointercancel') v = 0;
      var projected = pos - (v * 240) / unit;
      animateTo(snapTarget(projected, d.from));
      auto.elapsed = 0;
      updateAuto();
    }
    on(stage, 'pointerup', endDrag);
    on(stage, 'pointercancel', endDrag);
    on(stage, 'dragstart', function (e) { e.preventDefault(); });

    on(stage, 'click', function (e) {
      if (suppressClick) { suppressClick = false; return; }
      var s = e.target && e.target.closest ? e.target.closest('.brochure__slide') : null;
      if (!s) return;
      var i = slides.indexOf(s);
      if (i < 0) return;
      if (i === index && Math.abs(pos - index) < 0.25) openAt(i);
      else go(i);
    });

    /* ---- wheel (horizontal only; vertical scroll passes through) ---- */
    on(stage, 'wheel', function (e) {
      var dx = e.deltaX, dy = e.deltaY;
      if (e.shiftKey && !dx) { dx = dy; dy = 0; }
      if (Math.abs(dx) <= Math.abs(dy) || Math.abs(dx) < 1) return;
      e.preventDefault();
      if (e.deltaMode === 1) dx *= 16;
      if (raf) { cancelAnimationFrame(raf); raf = 0; }
      if (!wheelT) el.__wheelFrom = Math.round(clamp(pos, 0, n - 1));
      pos = clamp(pos + dx / unit, -0.3, n - 1 + 0.3);
      render();
      setIndex(Math.round(clamp(pos, 0, n - 1)));
      clearTimeout(wheelT);
      wheelT = setTimeout(function () { wheelT = 0; animateTo(snapTarget(pos, el.__wheelFrom)); }, 130);
      auto.elapsed = 0;
    }, { passive: false });

    /* ---- keyboard ---- */
    on(stage, 'keydown', function (e) {
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      var k = e.key, handled = true;
      if (k === 'ArrowLeft' || k === 'Left') go(index - 1);
      else if (k === 'ArrowRight' || k === 'Right') go(index + 1);
      else if (k === 'Home') go(0);
      else if (k === 'End') go(n - 1);
      else if (k === 'Enter' || k === ' ' || k === 'Spacebar') openAt(index);
      else handled = false;
      if (handled) e.preventDefault();
    });

    /* ---- auto-advance ---- */
    function setFill(f) {
      var b = dots[index];
      var fill = b && b.firstChild && b.firstChild.firstChild;
      if (fill) fill.style.transform = 'scaleX(' + clamp(f, 0, 1).toFixed(4) + ')';
    }
    function canAuto() {
      return n > 1 && auto.inView && !auto.hover && !auto.focus && !reduced() && !drag && !lbOpen && !doc.hidden;
    }
    function autoStep() {
      var t = now(), dt = Math.min(100, t - auto.last);
      auto.last = t;
      if (!raf && !wheelT) auto.elapsed += dt; // count only while settled
      setFill(auto.elapsed / DELAY);
      if (auto.elapsed >= DELAY) { auto.elapsed = 0; go(index + 1); }
      auto.raf = requestAnimationFrame(autoStep);
    }
    function updateAuto() {
      var run = canAuto();
      el.classList.toggle('is-autoplaying', run);
      el.classList.toggle('is-static', reduced());
      if (cap) cap.setAttribute('aria-live', run ? 'off' : 'polite');
      if (run && !auto.raf) { auto.last = now(); auto.raf = requestAnimationFrame(autoStep); }
      else if (!run && auto.raf) { cancelAnimationFrame(auto.raf); auto.raf = 0; }
      auto.running = run;
    }
    on(el, 'pointerenter', function (e) { if (e.pointerType === 'mouse') { auto.hover = true; updateAuto(); } });
    on(el, 'pointerleave', function (e) { if (e.pointerType === 'mouse') { auto.hover = false; updateAuto(); } });
    on(el, 'focusin', function (e) {
      auto.focus = focusVisible(e.target);
      el.classList.toggle('has-focus-ring', e.target === stage && focusVisible(stage));
      updateAuto();
    });
    on(el, 'focusout', function (e) {
      if (!e.relatedTarget || !el.contains(e.relatedTarget)) auto.focus = false;
      if (e.target === stage) el.classList.remove('has-focus-ring');
      updateAuto();
    });
    on(doc, 'visibilitychange', updateAuto);
    onMQ(mqReduce, function () { updateAuto(); render(); });
    if (hasIO) {
      new IntersectionObserver(function (entries) {
        var en = entries[entries.length - 1];
        auto.inView = en.isIntersecting && en.intersectionRatio >= 0.35;
        updateAuto();
      }, { threshold: [0, 0.35, 0.6] }).observe(stage);
    }

    /* ---- sizing ---- */
    if ('ResizeObserver' in win) {
      var rw = 0;
      new ResizeObserver(function () {
        var w = stage.clientWidth + 'x' + slides[0].offsetHeight;
        if (w !== rw) { rw = w; measure(); }
      }).observe(stage);
    } else {
      on(win, 'resize', measure);
    }

    measure();
    setIndex(0);
    el.classList.add('is-ready');
    updateAuto();
  }

  /* ------------------------------------------------------------------ boot */
  function safe(fn, arg) { try { fn(arg); } catch (e) { if (win.console && console.debug) console.debug('[components]', e); } }
  function init() {
    Toast.build();
    $$('[data-player]').forEach(function (p) { safe(initPlayer, p); });
    $$('[data-brochure]').forEach(function (b) { safe(initBrochure, b); });
    safe(initLightboxTriggers);
    safe(initCopy);
  }

  win.SiteComponents = {
    __ready: true,
    openLightbox: function (src, alt, opts) {
      if (!src) return;
      opts = opts || {};
      Lightbox.open([{ src: src, alt: alt || '' }], 0, { opener: opts.opener || doc.activeElement, origin: opts.origin || null });
    },
    openGallery: function (items, index, opts) { Lightbox.open(items || [], index || 0, opts || {}); },
    closeLightbox: function () { Lightbox.close(); },
    toast: function (msg, type) { Toast.show(msg, type); },
    copy: function (text) { return copyText(String(text)).then(function () { Toast.show('Copied: ' + text); }); }
  };

  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', init); else init();
})();
