(function () {
  'use strict';

  var data = window.NFO_DATA;
  var R = window.NfoRender;

  function bytes(b64) {
    var s = atob(b64), out = new Uint8Array(s.length);
    for (var i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  }

  var pack = new R.Pack(bytes(data.pack));
  var vga = bytes(data.vga);
  var f8 = bytes(data.f8);
  var fonts = data.fonts;

  var state = { hh: '08', mm: '32', spacing: 0 };
  var stats = R.statsFor(new Date(), '87%', '7\xf8C');
  var cache = {};
  var cards = [];
  // putImageData copies synchronously, so all previews can share one buffer.
  var image = new ImageData(R.W, R.H);

  function variant(id) {
    return cache[id] || (cache[id] = pack.variant(id));
  }

  function draw(card) {
    if (card.canvas.width !== R.W) {
      card.canvas.width = R.W;
      card.canvas.height = R.H;
    }
    R.renderFace(variant(card.id), vga, f8, {
      hh: state.hh, mm: state.mm, spacing: state.spacing, stats: stats
    }, image.data);
    card.canvas.getContext('2d').putImageData(image, 0, 0);
    card.drawn = key();
  }

  function key() { return state.hh + ':' + state.mm + '/' + state.spacing; }

  // Only draw cards near the viewport; redraw them when the time or digit spacing changes.
  var visible = new Set();
  var io = 'IntersectionObserver' in window ? new IntersectionObserver(function (entries) {
    entries.forEach(function (e) {
      var card = e.target._card;
      if (e.isIntersecting) {
        visible.add(card);
        redraw();
      } else {
        // Free the canvas memory of cards far off screen; there are over a thousand of them.
        visible.delete(card);
        if (card.canvas.width) card.canvas.width = card.canvas.height = 0;
        card.drawn = null;
      }
    });
  }, { rootMargin: '400px 0px' }) : null;

  // Coalesce control changes and split large batches across animation frames.
  var pending = false;
  function redraw() {
    if (pending) return;
    pending = true;
    requestAnimationFrame(function () {
      pending = false;
      var stop = performance.now() + 8, current = key();
      (io ? visible : cards).forEach(function (card) {
        if (pending || card.el.hidden || card.drawn === current) return;
        draw(card);
        if (performance.now() >= stop) redraw();
      });
    });
  }

  // ------------------------------------------------------------ build the page

  var main = document.getElementById('families');
  var fragment = document.createDocumentFragment();
  fonts.families.forEach(function (fam) {
    var section = document.createElement('section');
    section.className = 'family';
    var h2 = document.createElement('h2');
    h2.textContent = fam.family;
    var small = document.createElement('small');
    small.textContent = fam.variants.length === 1 ? '1 variant' : fam.variants.length + ' variants';
    h2.appendChild(small);
    var grid = document.createElement('div');
    grid.className = 'grid';
    section.appendChild(h2);
    section.appendChild(grid);
    section._cards = [];

    fam.variants.forEach(function (v) {
      var el = document.createElement('button');
      el.type = 'button';
      el.className = 'card';
      el.title = 'Copy "' + v.name + '"';
      var canvas = document.createElement('canvas');
      canvas.width = canvas.height = 0;
      canvas.setAttribute('role', 'img');
      canvas.setAttribute('aria-label', v.name + ' preview');
      var name = document.createElement('span');
      name.className = 'name';
      var label = document.createElement('span');
      label.textContent = v.name;
      var tag = document.createElement('span');
      tag.className = 'tag';
      tag.textContent = v.id === fonts.defaultId ? 'default' : '';
      name.appendChild(label);
      name.appendChild(tag);
      el.appendChild(canvas);
      el.appendChild(name);
      grid.appendChild(el);

      var card = {
        el: el, canvas: canvas, id: v.id, name: v.name, drawn: null, tag: tag,
        search: (v.name + '\n' + fam.family).toLowerCase()
      };
      el._card = card;
      cards.push(card);
      section._cards.push(card);
      if (io) io.observe(el);
    });
    fragment.appendChild(section);
  });
  main.appendChild(fragment);
  main.addEventListener('click', function (event) {
    var button = event.target.closest('.card');
    if (!button || !navigator.clipboard) return;
    var card = button._card;
    navigator.clipboard.writeText(card.name).then(function () {
      button.classList.add('copied');
      card.tag.textContent = 'copied';
      clearTimeout(card.timer);
      card.timer = setTimeout(function () {
        button.classList.remove('copied');
        card.tag.textContent = card.id === fonts.defaultId ? 'default' : '';
      }, 1200);
    }).catch(function () { /* Browser may disallow clipboard writes. */ });
  });
  document.getElementById('count').textContent =
    fonts.families.length + ' fonts · ' + cards.length + ' colour variants · click a preview to copy its name';
  if (!io) redraw();

  // ------------------------------------------------------------ controls

  var timeInput = document.getElementById('time');
  var spacingInput = document.getElementById('spacing');
  var queryInput = document.getElementById('query');

  function parseTime(s) {
    var m = /^\s*(\d{1,2})\s*:?\s*(\d{2})\s*$/.exec(s);
    if (!m || +m[1] > 23 || +m[2] > 59) return null;
    return { hh: m[1], mm: m[2] };
  }

  timeInput.addEventListener('input', function () {
    var t = parseTime(timeInput.value);
    timeInput.setAttribute('aria-invalid', t ? 'false' : 'true');
    if (!t) return;
    state.hh = t.hh;
    state.mm = t.mm;
    redraw();
  });

  document.getElementById('now').addEventListener('click', function () {
    var d = new Date();
    var hh = ('0' + d.getHours()).slice(-2), mm = ('0' + d.getMinutes()).slice(-2);
    timeInput.value = hh + ':' + mm;
    timeInput.setAttribute('aria-invalid', 'false');
    state.hh = hh;
    state.mm = mm;
    redraw();
  });

  spacingInput.addEventListener('change', function () {
    state.spacing = +spacingInput.value;
    redraw();
  });

  var filtering = false;
  queryInput.addEventListener('input', function () {
    if (!filtering) requestAnimationFrame(filter);
    filtering = true;
  });

  function filter() {
    filtering = false;
    var q = queryInput.value.trim().toLowerCase();
    var any = false;
    Array.prototype.forEach.call(main.children, function (section) {
      var shown = 0;
      section._cards.forEach(function (c) {
        var hit = c.search.indexOf(q) !== -1;
        if (c.el.hidden === hit) c.el.hidden = !hit;
        if (hit) shown++;
      });
      if (section.hidden !== (shown === 0)) section.hidden = shown === 0;
      if (shown) any = true;
    });
    document.getElementById('empty').hidden = any;
    redraw();
  }
})();
