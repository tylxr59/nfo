'use strict';
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const R = require('../site/render');
const fonts = require('../src/pkjs/fonts');
const read = name => fs.readFileSync('resources/fonts/' + name + '.bin');
const pack = new R.Pack(read('fontpack'));
const vga = read('cp437_8x16'), f8 = read('cp437_8x8');
const ids = fonts.families.flatMap(f => f.variants.map(v => v.id)).sort((a,b) => a-b);
assert.deepEqual(ids, Array.from({length:pack.count}, (_,i) => i));
const cases = [];
for (const id of ids) {
  for (const spacing of [0, 1, 2]) {
    cases.push([id, spacing, 8, 32, 0, 1], [id, spacing, id % 10, 59, 1, 0],
      [id, spacing, 23, 8, 0, 1]);
    if (id === fonts.defaultId) {
      for (let m = 0; m < 60; ++m) cases.push([id, spacing, m % 10, m, 0, 0]);
    }
  }
}

async function compare() {
  const watch = spawn(process.argv[2], ['render'], {stdio:['pipe', 'pipe', 'inherit']});
  const status = new Promise(resolve => watch.on('close', resolve));
  watch.stdin.end(cases.map(c => c.join(' ')).join('\n') + '\n');
  const frame = Buffer.alloc(R.W * R.H);
  const stats = ['87%', '100%+'].map((b, i) =>
    R.statsFor(new Date(2026, 10, 28), b, i ? '-100\xf8C' : '7\xf8C'));
  let used = 0, index = 0, font, last;
  for await (const chunk of watch.stdout) {
    for (let off = 0; off < chunk.length;) {
      const n = chunk.copy(frame, used, off);
      off += n;
      used += n;
      if (used !== frame.length) continue;
      used = 0;
      const [id, spacing, h, m, wide, zero] = cases[index++];
      if (id !== last) font = pack.variant(last = id);
      const px = R.renderFace(font, vga, f8, {
        hh: String(h).padStart(zero ? 2 : 1, '0'), mm: String(m).padStart(2, '0'),
        spacing, stats: stats[wide]
      });
      for (let i = 0; i < frame.length; i++) {
        const c = frame[i], j = 4 * i;
        if (px[j] !== ((c >> 4) & 3) * 85 || px[j+1] !== ((c >> 2) & 3) * 85 ||
            px[j+2] !== (c & 3) * 85 || px[j+3] !== (c >> 6) * 85) {
          throw Error('Pixel ' + i + ' differs for ' + cases[index-1]);
        }
      }
    }
  }
  assert.equal(await status, 0);
  assert.equal(index, cases.length);
  assert.equal(used, 0);
  console.log(index + ' full frames matched across ' + ids.length + ' variants');
}
compare().catch(e => { console.error(e); process.exit(1); });
