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
  var cache = {};       // id -> decoded variant
  var cards = [];       // { el, canvas, id, name, family, drawn }

  function variant(id) {
    return cache[id] || (cache[id] = pack.variant(id));
  }

  function draw(card) {
    if (card.canvas.width !== R.W) {
      card.canvas.width = R.W;
      card.canvas.height = R.H;
    }
    var px = R.renderFace(variant(card.id), vga, f8, { hh: state.hh, mm: state.mm, spacing: state.spacing, stats: stats });
    var ctx = card.canvas.getContext('2d');
    ctx.putImageData(new ImageData(px, R.W, R.H), 0, 0);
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
        if (card.drawn !== key()) draw(card);
      } else {
        // Free the canvas memory of cards far off screen; there are over a thousand of them.
        visible.delete(card);
        card.canvas.width = card.canvas.height = 0;
        card.drawn = null;
      }
    });
  }, { rootMargin: '400px 0px' }) : null;

  function redraw() {
    if (!io) { cards.forEach(draw); return; }
    visible.forEach(function (card) { if (card.drawn !== key()) draw(card); });
  }

  // ------------------------------------------------------------ build the page

  var main = document.getElementById('families');
  var total = 0;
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
      total++;
      var el = document.createElement('button');
      el.type = 'button';
      el.className = 'card';
      el.title = 'Copy "' + v.name + '"';
      var canvas = document.createElement('canvas');
      canvas.width = R.W;
      canvas.height = R.H;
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

      var card = { el: el, canvas: canvas, id: v.id, name: v.name, family: fam.family, drawn: null, tag: tag, section: section };
      el._card = card;
      cards.push(card);
      section._cards.push(card);
      if (io) io.observe(el);

      el.addEventListener('click', function () {
        if (!navigator.clipboard) return;
        navigator.clipboard.writeText(v.name).then(function () {
          el.classList.add('copied');
          tag.textContent = 'copied';
          setTimeout(function () {
            el.classList.remove('copied');
            tag.textContent = v.id === fonts.defaultId ? 'default' : '';
          }, 1200);
        });
      });
    });
    main.appendChild(section);
  });
  document.getElementById('count').textContent =
    fonts.families.length + ' fonts · ' + total + ' colour variants · click a preview to copy its name';
  if (!io) cards.forEach(draw);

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

  queryInput.addEventListener('input', function () {
    var q = queryInput.value.trim().toLowerCase();
    var any = false;
    Array.prototype.forEach.call(main.children, function (section) {
      var shown = 0;
      section._cards.forEach(function (c) {
        var hit = !q || c.name.toLowerCase().indexOf(q) !== -1 || c.family.toLowerCase().indexOf(q) !== -1;
        c.el.hidden = !hit;
        if (hit) shown++;
      });
      section.hidden = shown === 0;
      if (shown) any = true;
    });
    document.getElementById('empty').hidden = any;
  });
})();
