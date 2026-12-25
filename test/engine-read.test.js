import test from 'node:test';
import assert from 'node:assert/strict';
import { findTurns, NEED, readPage, straighten, toGray } from '../src/engine/index.js';
import { synth } from './synth.js';

const busy = [0.08, 0.31, 0.54, 0.83], held = [-0.12];
const late = [0.72, 0.91], early = [0.14, 0.36];
const lines = [
  { staves: [[busy, early, held, busy], [late, 'whole', busy, held]], time: true },
  { staves: [[busy, late, busy], ['blank', busy, 'rest']], repeat: true },
  { staves: [[held, busy, early, late], [late, 'blank', held, busy]], courtesy: true, bracket: true },
  { staves: [[busy, held, 'rest', busy], [busy, busy, late, 'whole']], ending: 'repeat' },
  { staves: [[busy, late, early], [busy, 'whole', held]], ending: true },
];

function near(a, b, tolerance, what) {
  assert.ok(Math.abs(a - b) <= tolerance, what + ' expected ' + b + ', got ' + a);
}

function checkScore(score, options) {
  const { gray, truth } = synth(score, options);
  const { systems, kind, tilt, width, height } = readPage(gray);
  // These bars have no written rests. Keep the expected heads and add the
  // blocking events that limit unsupported leading or trailing time to 0.2.
  truth.forEach((system, i) => {
    score[i].staves.forEach((row, j) => {
      row.forEach((events, k) => {
        if (events !== early && events !== late && events !== 'sustain') return;
        const { x0, x1 } = systems[i].bars[k];
        const fraction = events === early ? 0.5 : 0.32;
        system.notes[j].push({ x: x0 + fraction * (x1 - x0), held: false });
      });
      system.notes[j].sort((a, b) => a.x - b.x);
    });
  });
  assert.equal(width, gray.width);
  assert.equal(height, gray.height);
  assert.equal(kind, options.paper || Math.abs(options.tilt) > 0.15 ? 'scan' : 'clean');
  near(tilt, options.tilt ?? 0, 0.15, 'tilt');
  assert.equal(systems.length, truth.length);
  const space = width / 132;
  systems.forEach((s, i) => {
    const t = truth[i];
    assert.equal(s.page, 0);
    assert.equal(s.staves.length, t.staves.length);
    near(s.space, space, 0.08 * space, 'staff spacing');
    near(s.headerEnd, t.headerEnd, space, 'header end on line ' + i);
    assert.equal(s.bars.length, t.bars.length, 'bar count on line ' + i);
    assert.equal(s.ending, t.ending, 'final bar on line ' + i);
    assert.deepEqual(s.blank, t.blank, 'blank bars on line ' + i);
    assert.ok(s.top >= (systems[i - 1]?.bottom ?? 0) && s.bottom <= height);
    s.staves.forEach((st, j) => {
      near(st.top, t.staves[j].top, space, 'staff top');
      near(st.bottom, t.staves[j].bottom, space, 'staff bottom');
      assert.ok(st.top > s.top && st.bottom < s.bottom);
      assert.deepEqual(s.notes[j].map(n => n.held), t.notes[j].map(n => n.held),
        'open and filled heads on line ' + i + ', staff ' + j);
      s.notes[j].forEach((n, k) => near(n.x, t.notes[j][k].x, space * 0.5, 'onset'));
    });
  });
  const actual = findTurns(systems), expected = findTurns(truth);
  if (score === lines) {
    const ends = actual.filter(t => t.x === null);
    [0, 0.2, 0, 1, 2].forEach((free, i) => near(ends[i].free, free, 0.25, 'line ' + i));
  }
  assert.equal(actual.length, expected.length);
  actual.forEach((t, i) => {
    near(t.free, expected[i].free, 0.25, 'free time at boundary ' + i);
    if (expected[i].free < NEED) assert.ok(t.free < NEED, 'unsafe turn at boundary ' + i);
  });
  return systems;
}

for (const options of [
  {}, { width: 1000 }, { width: 2400 }, { tilt: 0.7 }, { tilt: -0.7 },
  { tilt: 2 }, { tilt: -2 }, { tilt: 3 }, { tilt: -3 }, { bend: 5 },
  { width: 1000, tilt: 2 }, { width: 2400, bend: 6 },
  { paper: 224, noise: 9, shadow: true },
  { paper: 222, noise: 8, shadow: true, bend: 5, tilt: -2 },
  { width: 1000, paper: 226, noise: 8, shadow: true, bend: 4, tilt: 2 },
]) {
  test('read score ' + JSON.stringify(options), () => checkScore(lines, options));
}

test('clean three staff music keeps its left edge and stays clean', () => {
  checkScore([{ staves: Array(3).fill([busy, held, 'whole']) }], {});
});

test('single and three staff systems, including a change of staff count', () => {
  checkScore([
    { staves: [lines[0].staves[0]], time: true },
    { staves: [...lines[1].staves, [busy, late, held]], repeat: true },
    { staves: [lines[2].staves[0]], courtesy: true, bracket: true },
    { staves: [lines[4].staves[0]], ending: true },
  ], { tilt: -0.7 });
});

test('courtesy time signatures do not add bars or repeat dots', () => {
  checkScore(lines.map(line => ({ ...line, courtesy: 'time' })), { width: 1000, tilt: 2 });
});

test('stemless open heads on and between lines block the rest of the bar', () => {
  const score = [{ staves: [['sustain', 'sustain', 'whole'], ['whole', 'sustain', 'sustain']] }];
  for (const options of [{}, { width: 1000, tilt: 2 }, { width: 2400 }]) checkScore(score, options);
});

test('a dark page edge beside the brace cannot join systems', () => {
  const { gray } = synth(lines);
  for (let p = 0; p < gray.data.length; p += gray.width) gray.data.fill(5, p + 85, p + 102);
  const { kind, systems } = readPage(gray);
  assert.equal(kind, 'scan');
  assert.deepEqual(systems.map(s => s.staves.length), lines.map(l => l.staves.length));
  assert.ok(systems.every(s => s.left > 102));
});

test('spacing repairs a faded join', () => {
  checkScore(lines.map((line, i) => ({ ...line, faint: i === 2 })), { bend: 3 });
});

test('keep the title, omit isolated running text, and ignore an ornamented cover', () => {
  const withTitle = synth(lines, { title: true });
  const reading = readPage(withTitle.gray);
  const space = reading.width / 132;
  assert.ok(reading.systems[0].top > 3 * space && reading.systems[0].top < 6 * space);
  assert.ok(reading.systems.at(-1).bottom < reading.height - 4 * space);
  assert.ok(readPage(synth(lines).gray).systems[0].top > space * 10);
  const cover = synth([], { title: true, tilt: 2, paper: 210, shadow: true, noise: 7 });
  assert.deepEqual(readPage(cover.gray).systems, []);
});

test('grayscale, clockwise tilt correction, bilinear sampling and whitening', () => {
  const gray = toGray([255, 0, 0, 255, 0, 0, 0, 0], 2, 1);
  assert.deepEqual([...gray.data], [76, 255]);
  const image = { width: 5, height: 5, data: new Uint8ClampedArray(25).fill(200) };
  image.data[13] = 0;
  const rotated = straighten(image, 45, { whiten: false });
  assert.equal(rotated.data[0], 255);
  near(rotated.data[8], 200 * (Math.SQRT2 - 1), 1, 'interpolated pixel');
  assert.equal(rotated.data[12], 200);
  const { gray: scan } = synth(lines, { paper: 211, shadow: true });
  const white = straighten(scan, 0, { whiten: true });
  assert.equal(white.data[scan.width * 20 + 1], 255);
  assert.ok(white.data[scan.width * 20 + 500] >= 250);
  assert.ok(white.data[scan.width * 230 + 500] < 70);
});

test('time spans empty bars, stops at blanks, held notes and disappearing hands', () => {
  const system = (...rows) => ({
    bars: [{ x0: 0, x1: 100 }],
    notes: rows.map(x => typeof x === 'number' ? [{ x: Math.abs(x), held: x < 0 }] : []),
    blank: rows.map(x => [x === 'blank']),
  });
  const systems = [system(20, -10), system('rest', 'blank'), system('rest', 10),
    system(42, 'rest'), system(-12), system('blank'), { ...system(90), ending: true }];
  const turns = findTurns(systems);
  assert.equal(NEED, 0.5);
  turns.forEach((t, i) => {
    assert.deepEqual([t.system, t.bar, t.x], [i, 0, null]);
    near(t.free, [2.8, 2.8, 2.8, 0.28, 0, 0.78, 2][i], 1e-8, 'free');
  });
  const split = system(15);
  split.bars.push({ x0: 100, x1: 200 });
  split.notes[0].push({ x: 155, held: false });
  assert.deepEqual(findTurns([split]).map(t => t.x), [100, null]);
});
