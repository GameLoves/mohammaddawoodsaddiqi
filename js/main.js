/* ==========================================================================
   main.js: page orchestration (classic script, no modules).
   Lenis + GSAP ScrollTrigger when available; IntersectionObserver and native
   scroll otherwise. Never depends on scene.js / components.js.
   ========================================================================== */
(function () {
  'use strict';

  var doc = document.documentElement;
  window.__siteBooted = true;

  var RM = doc.classList.contains('reduced-motion');
  try { RM = RM || window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) {}
  var FINE = false;
  try { FINE = window.matchMedia('(hover: hover) and (pointer: fine)').matches; } catch (e) {}
  var gsap = window.gsap;
  var ST = window.ScrollTrigger;
  var HAS_GSAP = !!(gsap && ST);
  var HAS_IO = 'IntersectionObserver' in window;
  var lenis = null;

  /* ---------- helpers ---------- */
  function $(s, c) { return (c || document).querySelector(s); }
  function $$(s, c) { return Array.prototype.slice.call((c || document).querySelectorAll(s)); }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function safe(name, fn) {
    try { fn(); } catch (err) { if (window.console && console.warn) console.warn('[main] ' + name + ':', err); }
  }
  function debounce(fn, ms) {
    var t; return function () { clearTimeout(t); t = setTimeout(fn, ms); };
  }
  function onVisible(el, cb, opts) {
    if (!el) return;
    if (!HAS_IO) { cb(true); return; }
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) { cb(e.isIntersecting, e); });
    }, opts || { rootMargin: '100px 0px' });
    io.observe(el);
    return io;
  }
  function easeOutExpo(t) { return t === 1 ? 1 : 1 - Math.pow(2, -10 * t); }
  function navOffset() {
    var n = $('.site-nav__inner');
    return n ? n.getBoundingClientRect().height + 28 : 88;
  }

  /* ---------- 1. Smooth scroll (Lenis) + ScrollTrigger ---------- */
  function initLenis() {
    if (HAS_GSAP) gsap.registerPlugin(ST);
    if (RM || typeof window.Lenis !== 'function') return;
    lenis = new window.Lenis({
      lerp: 0.1,
      smoothWheel: true,
      prevent: function (node) {
        return !!(node.classList && (node.classList.contains('brochure__stage') ||
          node.classList.contains('hok-chapters') || node.classList.contains('menu') ||
          node.classList.contains('lightbox')));
      }
    });
    window.__lenis = lenis;
    if (HAS_GSAP) {
      lenis.on('scroll', ST.update);
      gsap.ticker.add(function (time) { lenis.raf(time * 1000); });
      gsap.ticker.lagSmoothing(0);
    } else {
      var raf = function (t) { lenis.raf(t); requestAnimationFrame(raf); };
      requestAnimationFrame(raf);
    }
  }

  function scrollToTarget(target, immediate) {
    var y;
    if (target === 0 || target === document.body) y = 0;
    else {
      var isSection = target.tagName === 'SECTION' || target.id === 'hero';
      var offset = isSection ? 0 : navOffset();
      y = target.getBoundingClientRect().top + window.pageYOffset - offset;
      if (target.id === 'hero') y = 0;
    }
    if (lenis) {
      lenis.scrollTo(y, { immediate: !!immediate, duration: 1.5, easing: function (t) { return t === 1 ? 1 : 1 - Math.pow(2, -10 * t); } });
    } else {
      window.scrollTo({ top: y, behavior: (RM || immediate) ? 'auto' : 'smooth' });
    }
  }

  /* ---------- 2. Split text (hand written, no plugin) ---------- */
  function splitNode(src, dest, mode, counter) {
    Array.prototype.forEach.call(src.childNodes, function (n) {
      if (n.nodeType === 3) {
        n.nodeValue.split(/(\s+)/).forEach(function (part) {
          if (!part) return;
          if (/^\s+$/.test(part)) { dest.appendChild(document.createTextNode(' ')); return; }
          var w = document.createElement('span');
          w.className = 'w';
          if (mode === 'chars') {
            Array.from(part).forEach(function (ch) {
              var c = document.createElement('span');
              c.className = 'c';
              c.textContent = ch;
              c.style.setProperty('--i', counter.i++);
              w.appendChild(c);
            });
          } else {
            var wi = document.createElement('span');
            wi.className = 'wi';
            wi.textContent = part;
            wi.style.setProperty('--i', counter.i++);
            w.appendChild(wi);
          }
          dest.appendChild(w);
        });
      } else if (n.nodeType === 1) {
        var clone = n.cloneNode(false);
        if (clone.classList && clone.classList.contains('grad-text')) clone.classList.add('is-split');
        dest.appendChild(clone);
        splitNode(n, clone, mode, counter);
      }
    });
  }
  function splitText(root) {
    if (root.__split) return;
    root.__split = true;
    var mode = root.getAttribute('data-split') === 'chars' ? 'chars' : 'words';
    var text = root.textContent.replace(/\s+/g, ' ').trim();
    var holder = document.createElement('span');
    holder.className = 'split-line';
    holder.setAttribute('aria-hidden', 'true');
    splitNode(root, holder, mode, { i: 0 });
    var sr = document.createElement('span');
    sr.className = 'sr-only';
    sr.textContent = text;
    root.textContent = '';
    root.appendChild(sr);
    root.appendChild(holder);
  }
  function initSplits() {
    if (RM) return; // keep the DOM untouched under reduced motion
    $$('[data-split]').forEach(splitText);
    paintGradients();
  }
  /* Each transformed leaf inside .grad-text paints its own slice of one continuous gradient. */
  function paintGradients() {
    $$('.grad-text.is-split').forEach(function (g) {
      var leaves = $$('.c, .wi', g);
      if (!leaves.length) return;
      var left = Infinity, right = -Infinity;
      var rects = leaves.map(function (l) { var r = l.getBoundingClientRect(); left = Math.min(left, r.left); right = Math.max(right, r.right); return r; });
      var w = Math.max(1, right - left);
      leaves.forEach(function (l, i) {
        l.style.backgroundSize = w.toFixed(1) + 'px 100%';
        l.style.backgroundPosition = (left - rects[i].left).toFixed(1) + 'px 0';
      });
    });
  }

  /* ---------- 3. Preloader + intro ---------- */
  var introStarted = false;
  function startIntro() {
    if (introStarted) return;
    introStarted = true;
    var lines = $$('.hero [data-split]');
    lines.forEach(function (l, i) { l.style.setProperty('--sd', (120 + i * 260) + 'ms'); l.classList.add('is-in'); });
    doc.classList.add('is-loaded');
    window.__siteReady = true;
    try { window.dispatchEvent(new CustomEvent('site:ready')); } catch (e) {}
    setTimeout(startRotator, RM ? 0 : 2600);
  }

  function initPreloader() {
    var pre = $('.preloader');
    var show = pre && !doc.classList.contains('no-preloader') && window.getComputedStyle(pre).display !== 'none';
    if (!show) {
      if (pre && pre.parentNode) pre.parentNode.removeChild(pre);
      requestAnimationFrame(function () { requestAnimationFrame(startIntro); });
      return;
    }
    if (lenis) lenis.stop();
    var pctEl = $('[data-preloader-pct]', pre);
    var bar = $('[data-preloader-bar]', pre);
    var words = $$('.preloader__word', pre);
    var t0 = performance.now(), MIN = 1250, MAX = 3500;
    var total = 0, done = 0, shown = 0, wordIdx = 0, finished = false;

    function track(p) {
      total++;
      Promise.resolve(p).then(function () { done++; }, function () { done++; });
    }
    if (document.fonts && document.fonts.ready) track(document.fonts.ready);
    var img = $('.hero-portrait__img');
    if (img) {
      track(new Promise(function (res) {
        if (img.complete && img.naturalWidth) return res();
        img.addEventListener('load', res, { once: true });
        img.addEventListener('error', res, { once: true });
      }).then(function () { return img.decode ? img.decode().catch(function () {}) : null; }));
    }
    track(new Promise(function (res) {
      if (document.readyState === 'complete') res(); else window.addEventListener('load', res, { once: true });
    }));

    var wordTimer = setInterval(function () {
      if (wordIdx >= words.length - 1) { clearInterval(wordTimer); return; }
      words[wordIdx].classList.remove('is-active');
      words[wordIdx].classList.add('is-out');
      wordIdx++;
      words[wordIdx].classList.add('is-active');
    }, 420);

    function frame(now) {
      var elapsed = now - t0;
      var real = total ? done / total : 1;
      var target = Math.min(real, elapsed / MIN) * 100;
      if (elapsed > MAX) target = 100;
      shown = lerp(shown, target, 0.12);
      if (target - shown < 0.6) shown = target;
      var v = Math.round(shown);
      if (pctEl) pctEl.textContent = (v < 10 ? '00' : v < 100 ? '0' : '') + v;
      if (bar) bar.style.transform = 'scaleX(' + (shown / 100).toFixed(3) + ')';
      if (shown >= 100 && !finished) { finished = true; setTimeout(finish, 160); return; }
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);

    function finish() {
      clearInterval(wordTimer);
      pre.classList.add('is-done');
      try { sessionStorage.setItem('ds:intro', '1'); } catch (e) {}
      setTimeout(startIntro, 250);
      setTimeout(function () {
        if (pre.parentNode) pre.parentNode.removeChild(pre);
        if (lenis) lenis.start();
      }, 1150);
    }
    /* hard stop: never block content */
    setTimeout(function () { if (!finished) { finished = true; finish(); } }, MAX + 400);
  }

  /* ---------- 4. Scroll engine (read phase, then write phase, once per frame) ---------- */
  var jobs = [];
  var ticking = false;
  function addJob(read, write) { jobs.push({ read: read, write: write }); }
  function runJobs() {
    ticking = false;
    var y = window.pageYOffset, vh = window.innerHeight, i;
    var data = new Array(jobs.length);
    for (i = 0; i < jobs.length; i++) data[i] = jobs[i].read ? jobs[i].read(y, vh) : null;
    for (i = 0; i < jobs.length; i++) if (jobs[i].write) jobs[i].write(data[i], y, vh);
  }
  function requestTick() { if (!ticking) { ticking = true; requestAnimationFrame(runJobs); } }
  function initScrollEngine() {
    window.addEventListener('scroll', requestTick, { passive: true });
    window.addEventListener('resize', requestTick);
    requestTick();
  }

  /* ---------- 5. Nav: progress, hide on scroll, active section, mobile menu ---------- */
  var menuOpen = false;
  var closeMenu = function () {};
  function initNav() {
    var nav = $('[data-nav]');
    var bar = $('.progress__bar');
    var links = $$('[data-nav-link]');
    var indicator = $('.site-nav__indicator');
    var sections = $$('main section[id]');
    var lastY = window.pageYOffset, hidden = false, scrolled = false, active = null;
    var linkBoxes = {};

    function measureLinks() {
      links.forEach(function (a) { linkBoxes[a.getAttribute('data-nav-link')] = { x: a.offsetLeft, w: a.offsetWidth }; });
      paintIndicator();
    }
    function paintIndicator() {
      if (!indicator) return;
      var b = active && linkBoxes[active];
      if (!b || !b.w) { indicator.style.opacity = '0'; return; }
      var inset = 14;
      indicator.style.opacity = '1';
      indicator.style.width = Math.max(10, b.w - inset * 2) + 'px';
      indicator.style.transform = 'translateX(' + (b.x + inset) + 'px)';
    }
    measureLinks();
    window.addEventListener('resize', debounce(measureLinks, 150));
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(measureLinks);

    addJob(function (y, vh) {
      var max = Math.max(1, doc.scrollHeight - vh);
      var cur = null;
      for (var i = 0; i < sections.length; i++) {
        if (sections[i].getBoundingClientRect().top <= vh * 0.42) cur = sections[i].id;
      }
      return { p: clamp(y / max, 0, 1), cur: cur };
    }, function (d, y) {
      if (bar) bar.style.transform = 'scaleX(' + d.p.toFixed(4) + ')';
      var dy = y - lastY;
      if (nav && !menuOpen) {
        var s = y > 24;
        if (s !== scrolled) { scrolled = s; nav.classList.toggle('is-scrolled', s); }
        var h = y > 240 && dy > 3 ? true : (dy < -3 || y < 240 ? false : hidden);
        if (nav.contains(document.activeElement)) h = false;
        if (h !== hidden) { hidden = h; nav.classList.toggle('is-hidden', h); }
      }
      lastY = y;
      var cur = d.cur === 'hero' ? null : d.cur;
      if (cur !== active) {
        active = cur;
        links.forEach(function (a) {
          var on = a.getAttribute('data-nav-link') === active;
          a.classList.toggle('is-active', on);
          if (on) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current');
        });
        paintIndicator();
      }
    });
    if (nav) nav.addEventListener('focusin', function () { if (hidden) { hidden = false; nav.classList.remove('is-hidden'); } });
  }

  function initMenu() {
    var burger = $('[data-burger]');
    var menu = $('[data-menu]');
    var nav = $('[data-nav]');
    if (!burger || !menu) return;
    $$('.menu__links a', menu).forEach(function (a, i) { a.style.setProperty('--i', i); });
    function focusables() {
      return [burger].concat($$('a[href], button:not([disabled])', menu));
    }
    function set(open, restore) {
      menuOpen = open;
      menu.classList.toggle('is-open', open);
      burger.setAttribute('aria-expanded', open ? 'true' : 'false');
      burger.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
      doc.classList.toggle('menu-open', open);
      if (open) {
        menu.removeAttribute('inert');
        if (nav) nav.classList.remove('is-hidden');
        if (lenis) lenis.stop();
        setTimeout(function () { var f = $('.menu__links a', menu); if (f) f.focus({ preventScroll: true }); }, 80);
      } else {
        menu.setAttribute('inert', '');
        if (lenis) lenis.start();
        if (restore) burger.focus({ preventScroll: true });
      }
    }
    closeMenu = function (restore) { if (menuOpen) set(false, restore); };
    burger.addEventListener('click', function () { set(!menuOpen, true); });
    document.addEventListener('keydown', function (e) {
      if (!menuOpen) return;
      if (e.key === 'Escape') { e.preventDefault(); set(false, true); return; }
      if (e.key === 'Tab') {
        var f = focusables(), first = f[0], last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
        else if (f.indexOf(document.activeElement) === -1) { e.preventDefault(); first.focus(); }
      }
    });
    try {
      var mq = window.matchMedia('(min-width: 1100px)');
      var onChange = function () { if (mq.matches) closeMenu(false); };
      if (mq.addEventListener) mq.addEventListener('change', onChange); else if (mq.addListener) mq.addListener(onChange);
    } catch (e) {}
  }

  /* ---------- 6. Anchors ---------- */
  function initAnchors() {
    document.addEventListener('click', function (e) {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      var a = e.target.closest && e.target.closest('a[href^="#"]');
      if (!a) return;
      var hash = a.getAttribute('href');
      if (hash === '#' || hash.length < 2) return;
      var target = null;
      try { target = document.querySelector(hash); } catch (err) { return; }
      if (!target) return;
      e.preventDefault();
      var wasOpen = menuOpen;
      closeMenu(false);
      var tab = a.getAttribute('data-tab-link');
      if (tab && window.SiteTabs) window.SiteTabs.select(tab);
      setTimeout(function () {
        scrollToTarget(target);
        if (hash === '#main') return;
        var focusEl = target;
        if (!/^(A|BUTTON|INPUT|TEXTAREA|SELECT)$/.test(focusEl.tagName) && !focusEl.hasAttribute('tabindex')) focusEl.setAttribute('tabindex', '-1');
        try { focusEl.focus({ preventScroll: true }); } catch (err) {}
      }, wasOpen ? 380 : 0);
      try { history.pushState(null, '', hash); } catch (err) {}
    });
    var top = $('[data-to-top]');
    if (top) top.addEventListener('click', function () {
      scrollToTarget(0);
      var logo = $('.site-nav__logo');
      setTimeout(function () { if (logo) logo.focus({ preventScroll: true }); }, RM ? 0 : 900);
    });
  }

  /* ---------- 7. Reveals ---------- */
  function initReveals() {
    $$('[data-stagger]').forEach(function (p) {
      Array.prototype.forEach.call(p.children, function (c, i) { c.style.setProperty('--si', i); });
    });
    $$('.spines .spine').forEach(function (s, i) { s.style.setProperty('--si', i); });
    $$('[data-reveal="mask"]').forEach(function (el) {
      var inner = document.createElement('span');
      inner.className = 'rv-inner';
      while (el.firstChild) inner.appendChild(el.firstChild);
      el.appendChild(inner);
    });
    var targets = $$('[data-reveal], [data-stagger], [data-split], [data-spines]').filter(function (el) {
      return !el.closest('.hero');
    });
    if (RM || !HAS_IO) { targets.forEach(function (t) { t.classList.add('is-in'); }); return; }
    var io = new IntersectionObserver(function (entries) {
      var n = 0;
      entries.forEach(function (e) {
        if (!e.isIntersecting) return;
        var el = e.target;
        var d = Math.min(n, 6) * 90;
        if (el.hasAttribute('data-split')) el.style.setProperty('--sd', d + 'ms');
        else el.style.setProperty('--rd', d);
        el.classList.add('is-in');
        io.unobserve(el);
        n++;
      });
    }, { rootMargin: '0px 0px -10% 0px', threshold: 0.12 });
    targets.forEach(function (t) { io.observe(t); });
  }

  /* hero intro elements: hero [data-hero-in] are driven by html.is-loaded (CSS) */

  /* ---------- 8. Hero: clock, rotator, portrait ---------- */
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function initClock() {
    var els = $$('[data-clock]');
    if (!els.length) return;
    var fmt = null;
    try { fmt = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kabul', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }); } catch (e) {}
    function tick() {
      var d = new Date(), s;
      if (fmt) s = fmt.format(d);
      else {
        var k = new Date(d.getTime() + (d.getTimezoneOffset() + 270) * 60000);
        s = pad(k.getHours()) + ':' + pad(k.getMinutes()) + ':' + pad(k.getSeconds());
      }
      for (var i = 0; i < els.length; i++) {
        if (els[i].textContent !== s) els[i].textContent = s;
      }
    }
    tick();
    setInterval(tick, 1000);
    els.forEach(function (el) { el.setAttribute('title', 'Local time in Herat (UTC+4:30)'); });
  }

  var rotatorStarted = false;
  function startRotator() {
    if (rotatorStarted) return;
    rotatorStarted = true;
    var el = $('[data-rotator]');
    if (!el || RM) return;
    var items = el.getAttribute('data-rotator').split('|');
    if (items.length < 2) return;
    var idx = 0, visible = true;
    onVisible($('#hero'), function (v) { visible = v; });
    function wait(ms, fn) { setTimeout(fn, ms); }
    function erase() {
      if (!visible || document.hidden) return wait(800, erase);
      var s = el.textContent;
      if (s.length) { el.textContent = s.slice(0, -1); return wait(22, erase); }
      idx = (idx + 1) % items.length;
      wait(220, type);
    }
    function type() {
      var target = items[idx], s = el.textContent;
      if (s.length < target.length) { el.textContent = target.slice(0, s.length + 1); return wait(38 + Math.random() * 40, type); }
      wait(2600, erase);
    }
    wait(1200, erase);
  }

  function initPortrait() {
    var p = $('[data-portrait]');
    var hero = $('#hero');
    if (!p || !hero || RM || !FINE) return;
    var tilt = $('.hero-portrait__tilt', p);
    var tx = 0, ty = 0, cx = 0, cy = 0, raf = null;
    function frame() {
      cx = lerp(cx, tx, 0.07); cy = lerp(cy, ty, 0.07);
      tilt.style.transform = 'rotateY(' + (cx * 9).toFixed(3) + 'deg) rotateX(' + (-cy * 7).toFixed(3) + 'deg)';
      p.style.setProperty('--px', (cx * 16).toFixed(2));
      p.style.setProperty('--py', (cy * 12).toFixed(2));
      if (Math.abs(cx - tx) > 0.001 || Math.abs(cy - ty) > 0.001) raf = requestAnimationFrame(frame);
      else raf = null;
    }
    function kick() { if (!raf) raf = requestAnimationFrame(frame); }
    hero.addEventListener('pointermove', function (e) {
      if (e.pointerType !== 'mouse') return;
      var r = p.getBoundingClientRect();
      tx = clamp((e.clientX - (r.left + r.width / 2)) / (window.innerWidth * 0.5), -1, 1);
      ty = clamp((e.clientY - (r.top + r.height / 2)) / (window.innerHeight * 0.5), -1, 1);
      kick();
    });
    hero.addEventListener('pointerleave', function () { tx = 0; ty = 0; kick(); });
  }

  /* ---------- 9. Marquee ---------- */
  function initMarquee() {
    var mq = $('[data-marquee]');
    if (!mq) return;
    var track = $('[data-marquee-track]', mq);
    var list = $('.marquee__list', track);
    if (!track || !list || RM) return;
    var listW = 0;
    function fill() {
      listW = list.getBoundingClientRect().width;
      if (!listW) return;
      var need = Math.ceil(window.innerWidth / listW) + 1;
      var have = track.children.length;
      for (var i = have; i < need + 1; i++) {
        var c = list.cloneNode(true);
        c.setAttribute('aria-hidden', 'true');
        c.removeAttribute('aria-label');
        track.appendChild(c);
      }
    }
    fill();
    window.addEventListener('resize', debounce(fill, 200));
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(fill);

    var x = 0, speed = 1, target = 1, skew = 0, dir = 1, hover = false, visible = true, last = 0, lastY = window.pageYOffset, raf = null;
    var BASE = 42; // px per second
    mq.addEventListener('pointerenter', function () { hover = true; });
    mq.addEventListener('pointerleave', function () { hover = false; });
    function loop(t) {
      raf = null;
      if (!visible) return;
      var dt = last ? Math.min(0.05, (t - last) / 1000) : 0.016;
      last = t;
      var y = window.pageYOffset, vy = (y - lastY) / Math.max(dt, 0.001);
      lastY = y;
      if (Math.abs(vy) > 30) dir = vy > 0 ? 1 : -1;
      target = hover ? 0 : 1 + Math.min(Math.abs(vy) / 260, 7);
      speed = lerp(speed, target, hover ? 0.08 : 0.06);
      x -= BASE * speed * dir * dt;
      if (listW) { while (x <= -listW) x += listW; while (x > 0) x -= listW; }
      skew = lerp(skew, clamp(-vy / 220, -7, 7), 0.08);
      track.style.transform = 'translate3d(' + x.toFixed(2) + 'px,0,0) skewX(' + skew.toFixed(2) + 'deg)';
      raf = requestAnimationFrame(loop);
    }
    onVisible(mq, function (v) {
      visible = v;
      if (v && !raf) { last = 0; lastY = window.pageYOffset; raf = requestAnimationFrame(loop); }
    });
  }

  /* ---------- 10. About: word lighting, typed code, counters ---------- */
  function wrapWords(node) {
    Array.prototype.slice.call(node.childNodes).forEach(function (n) {
      if (n.nodeType === 3) {
        var frag = document.createDocumentFragment();
        n.nodeValue.split(/(\s+)/).forEach(function (part) {
          if (!part) return;
          if (/^\s+$/.test(part)) { frag.appendChild(document.createTextNode(part)); return; }
          var s = document.createElement('span');
          s.className = 'lw';
          s.textContent = part;
          frag.appendChild(s);
        });
        node.replaceChild(frag, n);
      } else if (n.nodeType === 1) wrapWords(n);
    });
  }
  function initLight() {
    var el = $('[data-light]');
    if (!el) return;
    wrapWords(el);
    var words = $$('.lw', el);
    var n = words.length, lit = -1;
    if (RM) { words.forEach(function (w) { w.classList.add('on'); }); return; }
    addJob(function (y, vh) {
      var r = el.getBoundingClientRect();
      if (r.bottom < -200 || r.top > vh + 200) return null;
      var start = vh * 0.82, end = vh * 0.38;
      return clamp((start - r.top) / (start - end + r.height), 0, 1);
    }, function (p) {
      if (p === null) return;
      var k = Math.round(p * n * 1.08);
      if (k === lit) return;
      var lo = Math.min(k, lit < 0 ? 0 : lit), hi = Math.max(k, lit < 0 ? n : lit);
      for (var i = Math.max(0, lo); i < Math.min(n, hi); i++) words[i].classList.toggle('on', i < k);
      lit = k;
    });
  }

  function initTyped() {
    var card = $('[data-typed]');
    if (!card || RM || !HAS_IO) return;
    var code = $('.code-card__code', card);
    if (!code) return;
    var chars = [];
    (function walk(node) {
      Array.prototype.slice.call(node.childNodes).forEach(function (n) {
        if (n.nodeType === 3) {
          var frag = document.createDocumentFragment();
          Array.from(n.nodeValue).forEach(function (ch) {
            var s = document.createElement('span');
            s.className = 'tch';
            s.textContent = ch;
            frag.appendChild(s);
            chars.push(s);
          });
          node.replaceChild(frag, n);
        } else if (n.nodeType === 1) walk(n);
      });
    })(code);
    card.classList.add('is-typing');
    var caret = document.createElement('span');
    caret.className = 'code-caret';
    caret.setAttribute('aria-hidden', 'true');
    var firstLine = $('.ln', code);
    if (firstLine) firstLine.insertBefore(caret, firstLine.firstChild);
    var started = false;
    var io = new IntersectionObserver(function (entries) {
      if (started || !entries[0].isIntersecting) return;
      started = true;
      io.disconnect();
      var i = 0, t0 = 0, DUR = 2600;
      function step(t) {
        if (!t0) t0 = t;
        var k = Math.min(chars.length, Math.floor(((t - t0) / DUR) * chars.length));
        for (; i < k; i++) chars[i].classList.add('on');
        if (i > 0) chars[i - 1].parentNode.insertBefore(caret, chars[i - 1].nextSibling);
        if (i < chars.length) requestAnimationFrame(step);
        else card.classList.add('is-typed');
      }
      setTimeout(function () { requestAnimationFrame(step); }, 350);
    }, { threshold: 0.35 });
    io.observe(card);
  }

  function initCounters() {
    $$('[data-count]').forEach(function (el) {
      var to = parseFloat(el.getAttribute('data-count')) || 0;
      var from = el.hasAttribute('data-count-from') ? parseFloat(el.getAttribute('data-count-from')) : 0;
      if (RM || !HAS_IO) { el.textContent = to; return; }
      el.textContent = from;
      var io = new IntersectionObserver(function (entries) {
        if (!entries[0].isIntersecting) return;
        io.disconnect();
        var t0 = 0, D = 1800;
        function step(t) {
          if (!t0) t0 = t;
          var p = Math.min(1, (t - t0) / D);
          el.textContent = Math.round(from + (to - from) * easeOutExpo(p));
          if (p < 1) requestAnimationFrame(step);
        }
        setTimeout(function () { requestAnimationFrame(step); }, 200);
      }, { threshold: 0.6 });
      io.observe(el);
    });
  }

  /* ---------- 11. Pointer helpers: spotlight, tilt, magnetic ---------- */
  function initSpotlight() {
    if (!FINE) return;
    $$('[data-spotlight]').forEach(function (el) {
      el.addEventListener('pointermove', function (e) {
        var r = el.getBoundingClientRect();
        el.style.setProperty('--mx', (e.clientX - r.left).toFixed(1) + 'px');
        el.style.setProperty('--my', (e.clientY - r.top).toFixed(1) + 'px');
      });
    });
  }

  function initTilt() {
    if (RM || !FINE) return;
    $$('[data-tilt]').forEach(function (el) {
      var max = parseFloat(el.getAttribute('data-tilt')) || (el.classList.contains('project-card') ? 6 : 4);
      var lift = el.classList.contains('project-card') ? 8 : 0;
      var r = null, tx = 0, ty = 0, tl = 0, cx = 0, cy = 0, cl = 0, raf = null;
      function frame() {
        cx = lerp(cx, tx, 0.1); cy = lerp(cy, ty, 0.1); cl = lerp(cl, tl, 0.1);
        var settled = Math.abs(cx - tx) < 0.002 && Math.abs(cy - ty) < 0.002 && Math.abs(cl - tl) < 0.002;
        if (settled && tl === 0) { el.style.transform = ''; raf = null; return; }
        el.style.transform = 'perspective(1200px) rotateX(' + (-cy * max).toFixed(3) + 'deg) rotateY(' + (cx * max).toFixed(3) + 'deg) translate3d(0,' + (-cl * lift).toFixed(2) + 'px,0)';
        raf = settled ? null : requestAnimationFrame(frame);
      }
      function kick() { if (!raf) raf = requestAnimationFrame(frame); }
      el.addEventListener('pointerenter', function (e) { if (e.pointerType !== 'mouse') return; r = el.getBoundingClientRect(); tl = 1; kick(); });
      el.addEventListener('pointermove', function (e) {
        if (e.pointerType !== 'mouse') return;
        if (!r) r = el.getBoundingClientRect();
        tx = clamp(((e.clientX - r.left) / r.width - 0.5) * 2, -1, 1);
        ty = clamp(((e.clientY - r.top) / r.height - 0.5) * 2, -1, 1);
        kick();
      });
      el.addEventListener('pointerleave', function () { tx = 0; ty = 0; tl = 0; r = null; kick(); });
      window.addEventListener('scroll', function () { r = null; }, { passive: true });
    });
  }

  function initMagnetic() {
    if (RM || !FINE) return;
    $$('[data-magnetic]').forEach(function (el) {
      var strength = parseFloat(el.getAttribute('data-magnetic-strength')) || 0.28;
      var inner = el.querySelector('.hello__inner, .btn__label, .i');
      var tx = 0, ty = 0, cx = 0, cy = 0, raf = null;
      function frame() {
        cx = lerp(cx, tx, 0.16); cy = lerp(cy, ty, 0.16);
        var done = Math.abs(cx - tx) < 0.05 && Math.abs(cy - ty) < 0.05;
        if (done && tx === 0 && ty === 0) {
          el.style.transform = ''; if (inner) inner.style.transform = ''; raf = null; return;
        }
        el.style.transform = 'translate3d(' + cx.toFixed(2) + 'px,' + cy.toFixed(2) + 'px,0)';
        if (inner) inner.style.transform = 'translate3d(' + (cx * 0.35).toFixed(2) + 'px,' + (cy * 0.35).toFixed(2) + 'px,0)';
        raf = done ? null : requestAnimationFrame(frame);
      }
      function kick() { if (!raf) raf = requestAnimationFrame(frame); }
      el.addEventListener('pointermove', function (e) {
        if (e.pointerType !== 'mouse') return;
        var r = el.getBoundingClientRect();
        tx = (e.clientX - (r.left + r.width / 2)) * strength;
        ty = (e.clientY - (r.top + r.height / 2)) * strength;
        kick();
      });
      el.addEventListener('pointerleave', function () { tx = 0; ty = 0; kick(); });
    });
  }

  /* ---------- 12. Parallax (section heads, [data-parallax]) ---------- */
  function initParallax() {
    if (RM) return;
    var items = $$('[data-parallax], .parallax').map(function (el) {
      return { el: el, s: parseFloat(el.getAttribute('data-parallax')) || 0.08, off: 0 };
    });
    if (!items.length) return;
    addJob(function (y, vh) {
      return items.map(function (it) {
        var r = it.el.getBoundingClientRect();
        if (r.bottom < -vh * 0.5 || r.top > vh * 1.5) return null;
        var center = r.top - it.off + r.height / 2;
        return -(center - vh / 2) * it.s;
      });
    }, function (vals) {
      vals.forEach(function (v, i) {
        if (v === null) return;
        var it = items[i];
        v = clamp(v, -80, 80);
        if (Math.abs(v - it.off) < 0.1) return;
        it.off = v;
        it.el.style.transform = 'translate3d(0,' + v.toFixed(2) + 'px,0)';
      });
    });
  }

  /* ---------- 13. Expertise: tech sphere ---------- */
  function initSphere() {
    var el = $('[data-sphere]');
    if (!el) return;
    var items = $$('.sphere__labels li', el);
    var n = items.length;
    if (!n) return;
    el.classList.add('is-live');
    var pts = items.map(function (li, i) {
      var y = 1 - (i / (n - 1)) * 2;
      var r = Math.sqrt(1 - y * y);
      var th = i * 2.399963229728653;
      return { x: Math.cos(th) * r, y: y, z: Math.sin(th) * r, el: li };
    });
    var R = 200;
    function size() { R = el.clientWidth * 0.39; }
    size();
    window.addEventListener('resize', debounce(function () { size(); render(); }, 150));

    var rotX = -0.32, rotY = 0, vx = 0, vy = RM ? 0 : 0.0032, auto = RM ? 0 : 0.0032, hx = 0, hy = 0;
    var dragging = false, px = 0, py = 0, visible = true, raf = null;
    function render() {
      var cX = Math.cos(rotX), sX = Math.sin(rotX), cY = Math.cos(rotY), sY = Math.sin(rotY);
      for (var i = 0; i < n; i++) {
        var p = pts[i];
        var x1 = p.x * cY - p.z * sY;
        var z1 = p.x * sY + p.z * cY;
        var y1 = p.y * cX - z1 * sX;
        var z2 = p.y * sX + z1 * cX;
        var depth = (z2 + 1) / 2;
        var s = 0.62 + depth * 0.5;
        p.el.style.transform = 'translate(-50%,-50%) translate3d(' + (x1 * R).toFixed(1) + 'px,' + (y1 * R).toFixed(1) + 'px,0) scale(' + s.toFixed(3) + ')';
        p.el.style.opacity = (0.16 + depth * 0.84).toFixed(3);
        p.el.style.zIndex = String(Math.round(depth * 100));
      }
    }
    function loop() {
      raf = null;
      if (!visible) return;
      if (!dragging) {
        vy = lerp(vy, auto + hx * 0.006, 0.04);
        vx = lerp(vx, hy * 0.004, 0.04);
      }
      rotY += vy; rotX += vx;
      rotX = clamp(rotX, -1.1, 1.1);
      render();
      if (!RM || dragging || Math.abs(vx) + Math.abs(vy) > 0.0002) raf = requestAnimationFrame(loop);
    }
    function kick() { if (!raf) raf = requestAnimationFrame(loop); }
    render();
    el.addEventListener('pointerdown', function (e) {
      dragging = true; px = e.clientX; py = e.clientY;
      el.classList.add('is-dragging');
      try { el.setPointerCapture(e.pointerId); } catch (err) {}
      kick();
    });
    el.addEventListener('pointermove', function (e) {
      var r = el.getBoundingClientRect();
      if (dragging) {
        var dx = e.clientX - px, dy = e.clientY - py;
        px = e.clientX; py = e.clientY;
        vy = dx * 0.006; vx = -dy * 0.006;
        rotY += vy; rotX += vx;
        kick();
      } else if (e.pointerType === 'mouse' && !RM) {
        hx = clamp((e.clientX - (r.left + r.width / 2)) / (r.width / 2), -1, 1);
        hy = clamp(-(e.clientY - (r.top + r.height / 2)) / (r.height / 2), -1, 1);
      }
    });
    function end(e) {
      if (!dragging) return;
      dragging = false;
      el.classList.remove('is-dragging');
      try { el.releasePointerCapture(e.pointerId); } catch (err) {}
      kick();
    }
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    el.addEventListener('pointerleave', function () { hx = 0; hy = 0; });
    onVisible(el, function (v) { visible = v; if (v) kick(); });
  }

  /* ---------- 14. Company: tabs, sticker ---------- */
  function initTabs() {
    var list = $('[data-tabs]');
    if (!list) return;
    var tabs = $$('[role="tab"]', list);
    var ink = $('.tabs__ink', list);
    var panels = tabs.map(function (t) { return document.getElementById(t.getAttribute('aria-controls')); });
    var current = 0;
    panels.forEach(function (p) {
      $$('.offer, .course', p).forEach(function (o, i) { o.style.setProperty('--si', i); });
    });
    function moveInk() {
      var t = tabs[current];
      if (!ink || !t) return;
      ink.style.width = t.offsetWidth + 'px';
      ink.style.transform = 'translateX(' + t.offsetLeft + 'px)';
    }
    function select(i, focus, animate) {
      current = i;
      tabs.forEach(function (t, k) {
        var on = k === i;
        t.setAttribute('aria-selected', on ? 'true' : 'false');
        t.tabIndex = on ? 0 : -1;
        if (panels[k]) {
          panels[k].hidden = !on;
          panels[k].classList.remove('is-entering');
          if (on && animate && !RM) { void panels[k].offsetWidth; panels[k].classList.add('is-entering'); }
        }
      });
      if (focus) tabs[i].focus();
      moveInk();
      requestLayoutRefresh();
    }
    tabs.forEach(function (t, i) {
      t.addEventListener('click', function () { select(i, false, true); });
      t.addEventListener('keydown', function (e) {
        var k = null;
        if (e.key === 'ArrowRight') k = (i + 1) % tabs.length;
        else if (e.key === 'ArrowLeft') k = (i - 1 + tabs.length) % tabs.length;
        else if (e.key === 'Home') k = 0;
        else if (e.key === 'End') k = tabs.length - 1;
        if (k !== null) { e.preventDefault(); select(k, true, true); }
      });
    });
    select(0, false, false);
    window.addEventListener('resize', debounce(moveInk, 120));
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(moveInk);
    window.SiteTabs = {
      select: function (name) {
        var i = tabs.findIndex(function (t) { return t.getAttribute('data-tab') === name; });
        if (i > -1) select(i, false, true);
      }
    };
  }

  function initSticker() {
    var s = $('[data-sticker]');
    if (!s || RM || !FINE) return;
    var pic = $('.sticker__tilt picture', s);
    var area = $('#company');
    if (!pic || !area) return;
    pic.style.transition = 'none';
    var tx = 0, ty = 0, cx = 0, cy = 0, raf = null;
    function frame() {
      cx = lerp(cx, tx, 0.07); cy = lerp(cy, ty, 0.07);
      pic.style.transform = 'rotateX(' + (cy * -14).toFixed(2) + 'deg) rotateY(' + (cx * 18).toFixed(2) + 'deg)';
      if (Math.abs(cx - tx) > 0.001 || Math.abs(cy - ty) > 0.001) raf = requestAnimationFrame(frame); else raf = null;
    }
    function kick() { if (!raf) raf = requestAnimationFrame(frame); }
    area.addEventListener('pointermove', function (e) {
      if (e.pointerType !== 'mouse') return;
      var r = s.getBoundingClientRect();
      tx = clamp((e.clientX - (r.left + r.width / 2)) / (r.width * 1.2), -1, 1);
      ty = clamp((e.clientY - (r.top + r.height / 2)) / (r.height * 1.2), -1, 1);
      kick();
    });
    area.addEventListener('pointerleave', function () { tx = 0; ty = 0; kick(); });
  }

  /* ---------- 15. Process: pinned horizontal track (desktop + GSAP) or drawn vertical line ---------- */
  function initProcess() {
    var sec = $('#process');
    if (!sec) return;
    var pin = $('[data-process-pin]', sec);
    var track = $('[data-process-track]', sec);
    var bar = $('[data-process-bar]', sec);
    var steps = $('.process__steps', sec);

    addJob(function (y, vh) {
      if (sec.classList.contains('is-horizontal') || !steps) return null;
      var r = steps.getBoundingClientRect();
      if (r.bottom < -100 || r.top > vh + 100) return null;
      return clamp((vh * 0.62 - r.top) / r.height, 0, 1);
    }, function (p) {
      if (p !== null) steps.style.setProperty('--draw', p.toFixed(4));
    });

    if (!HAS_GSAP || RM || !pin || !track) return;
    var mm = gsap.matchMedia();
    mm.add('(min-width: 1024px)', function () {
      sec.classList.add('is-horizontal');
      var dist = function () { return Math.max(0, track.scrollWidth - window.innerWidth); };
      var tween = gsap.to(track, {
        x: function () { return -dist(); },
        ease: 'none',
        scrollTrigger: {
          trigger: pin,
          start: 'top top',
          end: function () { return '+=' + dist(); },
          pin: true,
          scrub: 0.8,
          anticipatePin: 1,
          invalidateOnRefresh: true,
          onUpdate: function (self) { if (bar) bar.style.transform = 'scaleX(' + self.progress.toFixed(4) + ')'; }
        }
      });
      return function () {
        tween.kill();
        sec.classList.remove('is-horizontal');
        gsap.set(track, { clearProps: 'transform' });
        if (bar) bar.style.transform = '';
      };
    });
  }

  /* ---------- 16. Contact form ---------- */
  function initForm() {
    var f = $('[data-contact-form]');
    if (!f) return;
    var status = $('[data-form-status]', f);
    var fields = [f.elements.name, f.elements.email, f.elements.message].filter(Boolean);
    var EMAIL = 'ghalib.software.service.company@gmail.com';
    function check(field) {
      var v = field.value.trim(), msg = '';
      if (field.name === 'name') msg = !v ? 'Please tell me your name.' : v.length < 2 ? 'Please use at least 2 characters.' : '';
      if (field.name === 'email') msg = !v ? 'I need an email address to reply to.' : !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v) ? 'That email address doesn’t look right.' : '';
      if (field.name === 'message') msg = !v ? 'What would you like to build?' : v.length < 10 ? 'A little more detail, please (10+ characters).' : '';
      var err = document.getElementById(field.getAttribute('aria-describedby'));
      if (err) err.textContent = msg;
      if (msg) field.setAttribute('aria-invalid', 'true'); else field.removeAttribute('aria-invalid');
      return !msg;
    }
    fields.forEach(function (field) {
      field.addEventListener('blur', function () { if (field.value.trim() || field.hasAttribute('aria-invalid')) check(field); });
      field.addEventListener('input', function () { if (field.hasAttribute('aria-invalid')) check(field); });
    });
    f.addEventListener('submit', function (e) {
      e.preventDefault();
      var firstBad = null;
      fields.forEach(function (field) { if (!check(field) && !firstBad) firstBad = field; });
      if (firstBad) { firstBad.focus(); if (status) status.textContent = ''; return; }
      var name = f.elements.name.value.trim();
      var body = f.elements.message.value.trim() + '\n\n— ' + name + '\n' + f.elements.email.value.trim();
      var url = 'mailto:' + EMAIL + '?subject=' + encodeURIComponent('Project inquiry from ' + name) + '&body=' + encodeURIComponent(body);
      if (status) status.textContent = 'Opening your email app… If nothing happens, write to ' + EMAIL + '.';
      window.location.href = url;
    });
  }

  /* ---------- 17. Footer: fitted wordmark, fill on scroll / hover ---------- */
  function initFooter() {
    var mark = $('[data-footer-mark]');
    if (!mark) return;
    var outline = $('.footer__mark-outline', mark);
    function fit() {
      if (!outline) return;
      mark.style.fontSize = '';
      outline.style.display = 'inline-block';
      var cs = window.getComputedStyle(mark);
      var avail = mark.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
      var w = outline.getBoundingClientRect().width;
      outline.style.display = '';
      if (w > 0 && avail > 0) mark.style.fontSize = (parseFloat(cs.fontSize) * (avail / w) * 0.985).toFixed(2) + 'px';
    }
    fit();
    window.addEventListener('resize', debounce(fit, 150));
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(fit);
    if (FINE) {
      mark.addEventListener('pointerenter', function () { mark.classList.add('is-hover'); });
      mark.addEventListener('pointerleave', function () { mark.classList.remove('is-hover'); });
    }
    if (RM) { mark.style.setProperty('--fill', '1'); return; }
    addJob(function (y, vh) {
      var r = mark.getBoundingClientRect();
      if (r.top > vh) return 0;
      var max = doc.scrollHeight - vh;
      var start = r.top + y - vh;
      return clamp((y - start) / Math.max(1, max - start), 0, 1);
    }, function (p) { mark.style.setProperty('--fill', p.toFixed(4)); });
  }

  /* ---------- 18. Custom cursor ---------- */
  function initCursor() {
    var cur = $('.cursor');
    if (!cur || RM || !FINE) return;
    var ring = $('.cursor__ring', cur), dot = $('.cursor__dot', cur), label = $('.cursor__label', cur);
    var mx = -100, my = -100, rx = -100, ry = -100, on = false, raf = null;
    function loop() {
      rx = lerp(rx, mx, 0.2); ry = lerp(ry, my, 0.2);
      ring.style.transform = 'translate3d(' + rx.toFixed(1) + 'px,' + ry.toFixed(1) + 'px,0)';
      raf = (Math.abs(rx - mx) > 0.1 || Math.abs(ry - my) > 0.1) ? requestAnimationFrame(loop) : null;
    }
    document.addEventListener('pointermove', function (e) {
      if (e.pointerType !== 'mouse') return;
      mx = e.clientX; my = e.clientY;
      if (!on) { on = true; rx = mx; ry = my; doc.classList.add('has-cursor'); }
      cur.classList.remove('is-hidden');
      dot.style.transform = 'translate3d(' + mx + 'px,' + my + 'px,0)';
      if (!raf) raf = requestAnimationFrame(loop);
    }, { passive: true });
    document.addEventListener('pointerover', function (e) {
      var t = e.target;
      if (!t || !t.closest) return;
      var text = '';
      var labelled = t.closest('[data-cursor]');
      if (labelled) text = labelled.getAttribute('data-cursor') || '';
      if (t.closest('.brochure__stage')) text = 'Drag';
      if (text === 'Play') {
        var v = labelled.querySelector('video');
        if (t.closest('.hok-player__controls, .hok-chapters') || (v && !v.paused)) text = '';
      }
      var field = t.closest('input, textarea, select, [contenteditable="true"]');
      cur.classList.toggle('is-text', !!field);
      label.textContent = text;
      cur.classList.toggle('has-label', !!text);
      var interactive = !text && !field && t.closest('a, button, [role="tab"], [role="slider"], label');
      cur.classList.toggle('is-hover', !!interactive);
    });
    doc.addEventListener('mouseleave', function () { cur.classList.add('is-hidden'); });
    window.addEventListener('blur', function () { cur.classList.add('is-hidden'); });
    document.addEventListener('pointerdown', function () { cur.classList.add('is-down'); });
    document.addEventListener('pointerup', function () { cur.classList.remove('is-down'); });
  }

  /* ---------- 19. Pause decorative CSS loops off-screen ---------- */
  function initPausers() {
    if (!HAS_IO) return;
    $$('.hero-portrait, .sticker, .hello, .step__glyph, .marquee').forEach(function (el) {
      onVisible(el, function (v) { el.classList.toggle('is-paused', !v); }, { rootMargin: '80px 0px' });
    });
  }

  /* ---------- 20. Fallbacks when components.js is absent ---------- */
  function initFallbacks() {
    document.addEventListener('click', function (e) {
      if (window.SiteComponents) return;
      var b = e.target.closest && e.target.closest('[data-copy]');
      if (!b) return;
      var text = b.getAttribute('data-copy');
      try { if (navigator.clipboard) navigator.clipboard.writeText(text).catch(function () {}); } catch (err) {}
    });
  }

  /* ---------- 21. Layout refresh (ScrollTrigger, measurements) ---------- */
  var refreshTimer = null;
  function requestLayoutRefresh() {
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(function () {
      if (HAS_GSAP) { try { ST.refresh(); } catch (e) {} }
      paintGradients();
      requestTick();
    }, 160);
  }
  function initRefresh() {
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(requestLayoutRefresh);
    window.addEventListener('load', function () {
      requestLayoutRefresh();
      if (!window.SiteScene) doc.classList.add('no-webgl');
    });
    window.addEventListener('resize', debounce(paintGradients, 200));
    if ('ResizeObserver' in window) {
      var main = $('main'), lastH = 0;
      var ro = new ResizeObserver(function () {
        var h = main.offsetHeight;
        if (Math.abs(h - lastH) > 4) { lastH = h; requestLayoutRefresh(); }
      });
      if (main) ro.observe(main);
    }
  }

  /* ---------- boot ---------- */
  safe('lenis', initLenis);
  safe('splits', initSplits);
  safe('scroll engine', initScrollEngine);
  safe('nav', initNav);
  safe('menu', initMenu);
  safe('anchors', initAnchors);
  safe('light', initLight);
  safe('reveals', initReveals);
  safe('clock', initClock);
  safe('portrait', initPortrait);
  safe('marquee', initMarquee);
  safe('typed', initTyped);
  safe('counters', initCounters);
  safe('spotlight', initSpotlight);
  safe('tilt', initTilt);
  safe('magnetic', initMagnetic);
  safe('parallax', initParallax);
  safe('sphere', initSphere);
  safe('tabs', initTabs);
  safe('sticker', initSticker);
  safe('process', initProcess);
  safe('form', initForm);
  safe('footer', initFooter);
  safe('cursor', initCursor);
  safe('pausers', initPausers);
  safe('fallbacks', initFallbacks);
  safe('refresh', initRefresh);
  safe('preloader', initPreloader);
  setTimeout(function () { if (!introStarted) startIntro(); }, 5000);
  requestTick();
})();
