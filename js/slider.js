/* Product slider: native scroll-snap track with previous/next buttons and a counter. */
(function () {
  var root = document.querySelector('[data-slider]');
  if (!root) return;
  var track = root.querySelector('.slider__track'), slides = track.children;
  var count = root.querySelector('[data-slider-count]'), buttons = root.querySelectorAll('[data-slide]');
  function step() { return slides[1].offsetLeft - slides[0].offsetLeft; }
  function atEnd() { return track.scrollLeft + track.clientWidth >= track.scrollWidth - 4; }
  function index() { return atEnd() ? slides.length - 1 : Math.round(track.scrollLeft / step()); }
  function update() {
    var i = index();
    count.textContent = (i + 1) + ' / ' + slides.length;
    buttons[0].disabled = i === 0;
    buttons[1].disabled = i === slides.length - 1;
  }
  buttons.forEach(function (b) {
    b.addEventListener('click', function () { track.scrollBy({ left: step() * Number(b.dataset.slide) }); });
  });
  track.addEventListener('scroll', update, { passive: true });
  window.addEventListener('resize', update);
  update();
})();
