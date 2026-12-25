import test from 'node:test';
import assert from 'node:assert/strict';
import { readPage, findTurns, layoutPages, straighten, NEED } from '../src/engine/index.js';
import { synth } from './synth.js';

const row = Array(4).fill([0.16, 0.42, 0.83]);
const pair = { staves: [row, row] };

function groups(lines, options) {
  const { gray, truth } = synth(lines, { width: 1000, ...options });
  const { systems } = readPage(gray);
  assert.deepEqual(systems.map(s => s.staves.length), truth.map(s => s.staves.length),
    'Use the page-wide pattern and keep neighbouring systems separate');
}

for (const n of [5, 6]) {
  for (const [gap, outer, faint] of [[6, 9, false], [2, 6, true], [3, 6, true], [6, 9, true]]) {
    test(n + ' pairs, gaps ' + gap + ' and ' + outer + ', separate bars ' + faint, () => {
      const lines = Array(n).fill({ ...pair, gap, faint, brace: !faint });
      groups(lines, { outer, dirt: true, deepStems: true });
      if (faint) groups(lines, { outer });
    });
  }
}

test('a missing staff does not change the grouping below it', () => {
  for (const n of [2, 5, 6]) {
    const lines = Array.from({ length: n }, (_, i) => i === Math.floor(n / 2) ? { ...pair, missing: 1 } : pair);
    groups(lines, { outer: 9, dirt: true, deepStems: true });
  }
});

test('isolated staff lines stay separate around pairs even with stems in the gaps', () => {
  for (const sizes of [[1, 1, 1], [1, 2, 2, 1]]) {
    groups(sizes.map(n => ({ staves: Array(n).fill(row), gap: 6 })), { outer: 9, dirt: true, deepStems: true });
  }
});

test('uniform single, three and four staff music with aligned bars', () => {
  for (const size of [1, 3, 4]) {
    groups(Array(3).fill({ staves: Array(size).fill(row), brace: size > 1 }), { outer: 9, dirt: true });
  }
});

const meters = [null, '3/4', '4/4', '6/8', '2/2', 'C'];
const openings = ['up', 'down', 'halfNote', 'octave', 'chord', 'beam', 'open'];
for (let signature = -7; signature <= 7; signature++) {
  test('key signature ' + signature + ' with all meters and openings', () => {
    const lines = meters.flatMap((time, m) => openings.map((first, k) => ({
      signature, time, distance: [1.2, 2, 3][(k + m) % 3],
      staves: [[first, 'whole'], [first, 'whole']],
    })));
    const { gray, truth } = synth(lines, { width: 1000, space: 8 });
    const { systems } = readPage(gray);
    assert.equal(systems.length, lines.length);
    systems.forEach((s, i) => {
      const context = JSON.stringify([signature, lines[i].time, lines[i].staves[0][0], lines[i].distance]);
      const error = (s.headerEnd - truth[i].headerEnd) / 8;
      assert.ok(Math.abs(error) <= 0.8, context + ' header off by ' + error + ' spaces');
      assert.equal(s.bars.length, 2, context + ' time digits must not form a bar');
      assert.equal(s.notes.length, 2);
      s.notes.forEach((notes, j) => {
        const x = truth[i].notes[j][0].x;
        assert.ok(s.headerEnd <= x - 0.55 * 8, context + ' header covers a head');
        assert.ok(Math.abs(notes[0]?.x - x) <= 0.5 * 8, context + ' first note expected at ' + x + ', got ' + notes[0]?.x);
      });
    });
  });
}

test('stacked 6/8 digits stay in the header before a whole note at larger spacings', () => {
  const lines = [-4, 0, 4].map(signature => ({
    signature, time: '6/8', distance: 1.2, staves: [['open', 'whole'], ['open', 'whole']],
  }));
  const { gray, truth } = synth(lines, { width: 1200, space: 13.75 });
  const { systems } = readPage(gray);
  assert.equal(systems.length, lines.length);
  systems.forEach((s, i) => {
    assert.ok(Math.abs(s.headerEnd - truth[i].headerEnd) <= s.space * 0.8, 'Measure the full height of both digits');
    for (const notes of s.notes) assert.ok(notes[0].held && notes[0].x > truth[i].headerEnd);
  });
});

test('a thick quarter and closely spaced eighth rests are not notes', () => {
  const rests = ['thickRest', 'doubleQuarter', 1.5, 1.75, 2];
  for (const options of [{ space: 13.75 }, { width: 1000, paper: 216, noise: 6 }]) {
    const { gray } = synth([{ staves: [rests, rests] }], options);
    const [s] = readPage(gray).systems;
    for (const notes of s.notes) assert.deepEqual(notes, [], 'Check stem width before rejecting a rest');
    for (const blank of s.blank) assert.deepEqual(blank, [true, true, true, true, true], 'Rests in one spot do not fill a bar');
  }
});

test('a faded chord, an isolated sign and ink crossing the staff do not prove silence', () => {
  const bars = ['faded', 'rest', 'connected'];
  const { gray } = synth([{ staves: [bars, bars] }], { width: 1265, space: 10, paper: 225 });
  const { systems } = readPage(gray);
  assert.equal(systems[0].bars.length, 3);
  assert.ok(findTurns(systems).every(t => t.free < NEED), 'Require a central whole rest or multiple separate signs');
  for (const blank of systems[0].blank) assert.equal(blank[1], true);
});

test('follow slanted strokes to ledger lines before counting separate rests', () => {
  const bars = Array(3).fill('ledger');
  const { gray } = synth([{ staves: [bars, bars] }], { width: 1265, space: 10, paper: 225 });
  const { systems } = readPage(gray);
  assert.equal(systems[0].bars.length, 3);
  assert.ok(findTurns(systems).every(t => t.free < NEED), 'Reject signs connected to ink outside the staff');
});

test('keep only a centered whole rest or multiple signs as silent', () => {
  const bars = ['whole', [{ at: 0.1 }], 'half', 'eighth', [{ at: 0.15 }, { at: 0.7 }]];
  const { gray } = synth([{ staves: [bars, bars] }]);
  const [s] = readPage(gray).systems;
  for (const blank of s.blank) assert.deepEqual(blank, [false, true, true, true, false]);
});

test('music crops keep source positions and center reduced pages including cuts and cues', () => {
  const { gray } = synth([pair, pair], { margin: 16 });
  const { systems, width, height } = readPage(gray);
  const line = { system: 0, fromX: null, toX: null, cue: false };
  const x = systems[0].bars[1].x1;
  const pages = [{ lines: [{ ...line, toX: x }, { ...line, system: 1, cue: true }], turn: null },
    { lines: [{ ...line, fromX: x }], turn: null }];
  const options = { systems, pageWidth: width, pageHeight: height, original: true };
  const [source] = layoutPages([{ lines: [line], turn: null }], options);
  assert.equal(source.pieces[0].dx, source.pieces[0].sx);
  const h = systems.reduce((total, s) => total + s.bottom - s.top, 0);
  const [a, b] = layoutPages(pages, { ...options, original: false, pageHeight: h });
  for (const piece of [source.pieces[0], ...a.pieces, b.pieces[0]]) {
    const s = systems[Number(piece.key.split(':')[0])];
    assert.ok(Math.abs(piece.sx - (s.left - 9 * s.space)) <= 1);
    const dx = (width - width * piece.scale) / 2 + piece.sx * piece.scale;
    assert.ok(Math.abs(piece.dx - dx) < 1e-6);
  }
  for (const piece of [source.pieces[0], a.pieces[1], b.pieces[1]]) {
    const s = systems[Number(piece.key.split(':')[0])];
    assert.ok(Math.abs(piece.sx + piece.sw - (s.right + 3 * s.space)) <= 1);
  }
  assert.equal(b.pieces[1].dx, b.pieces[0].dx + b.pieces[0].sw * b.pieces[0].scale);
});

test('a title can extend beyond the music crop', () => {
  const { gray } = synth([pair, pair], { title: 'wide', margin: 19 });
  const { systems, width, height } = readPage(gray);
  const lines = systems.map((_, system) => ({ system, fromX: null, toX: null, cue: false }));
  const second = systems[1];
  second.top = Math.floor(second.staves[0].top - 7 * second.space);
  const [{ pieces: [p, q] }] = layoutPages([{ lines, turn: null }], { systems, pageWidth: width, pageHeight: height });
  assert.ok(p.sx <= 5 * systems[0].space && p.sx + p.sw >= width - 8 * systems[0].space);
  assert.equal(q.sx, Math.floor(second.left - 9 * second.space), 'Only the first line of a source page can carry its title');
});

test('deskewed border strips that end partway down the page disappear too', () => {
  const { gray } = synth(Array(6).fill(pair), { width: 1200, margin: 16, paper: 210, dirt: true, tilt: 2 });
  const { data, width, height } = straighten(gray, 2, { whiten: true });
  for (let y = 0; y < height; y++) {
    assert.equal(data[y * width + 5], 255, 'Remove the dark strip after rotation');
    assert.equal(data[y * width + width - 5], 255, 'Remove the gray strip after rotation');
  }
});

test('whitening removes paper texture and border strips while retaining faint lines', () => {
  const { gray } = synth([pair], { paper: 225, noise: 12, dirt: true, margin: 16 });
  const { width, height } = gray;
  const white = straighten(gray, 0, { whiten: true });
  for (let y = 0; y < height; y++) {
    assert.equal(white.data[y * width + 5], 255);
    assert.equal(white.data[y * width + width - 5], 255);
  }
  const strip = white.data.slice(width * 60, width * 61);
  assert.ok(strip.slice(250, 1100).every(v => v === 255));
  const patch = { width: 1000, height: 150, data: new Uint8ClampedArray(150000).fill(200) };
  patch.data.set([10, 60, 100, 130, 157, 180], 75500);
  const values = straighten(patch, 0, { whiten: true }).data.slice(75500, 75506);
  assert.ok(values[0] < values[1] && values[1] < values[2] && values[2] < values[3] && values[3] < 245);
  assert.deepEqual([...values.slice(4)], [255, 255]);
});

test('a note with a faded stem is not a rest', () => {
  for (const options of [{}, { space: 13.75 }, { width: 1000, paper: 216, noise: 6 }]) {
    const { gray } = synth([{ staves: [[[0.16, 0.42], 'tornStem', 'tornStem', [0.42, 0.83]], row] }], options);
    const [s] = readPage(gray).systems;
    for (const { x0, x1 } of s.bars.slice(1, 3)) {
      assert.ok(s.notes[0].some(n => n.x >= x0 && n.x < x1), 'Compare the solid part with the page\'s note heads');
    }
    assert.ok(findTurns([s]).every(t => t.free < NEED || t.bar === s.bars.length - 1));
  }
});
