import test from 'node:test';
import assert from 'node:assert/strict';
import { findTurns, NEED, readPage, wholePage } from '../src/engine/index.js';
import { synth } from './synth.js';

const busy = [0.08, 0.31, 0.54, 0.83], long = [0.12, 0.6];
const song = { staves: [[long, busy, long, busy], [busy, busy, busy, busy], [long, long, long, long]], voices: 1 };
const piano = { staves: [[busy, long, busy, busy], [long, busy, long, long]] };
const solo = { staves: [[busy, long, busy, long, busy]], brace: false };
const quartet = { staves: Array(4).fill(song.staves[0]), voices: 4, brace: false };

function read(lines, options) {
  const { systems } = readPage(synth(lines, options).gray);
  return systems;
}

function shape(systems) {
  return systems.map(s => `${s.staves.length}:${s.bars.length}:${s.hands.join('')}`);
}

test('a singer or soloist stays with the piano, in print and in worn scans', () => {
  for (const options of [{}, { width: 2000 }, { tilt: 1.2, paper: 236, noise: 12, shadow: true }]) {
    assert.deepEqual(shape(read([song, song, song], options)), Array(3).fill('3:4:12'));
  }
  const duet = { staves: [song.staves[0], ...song.staves], voices: 2 };
  assert.deepEqual(shape(read([song, duet, duet])), ['3:4:12', '4:4:23', '4:4:23']);
  assert.deepEqual(shape(read([piano, piano, song, song])), ['2:4:01', '2:4:01', '3:4:12', '3:4:12']);
  assert.deepEqual(shape(read([quartet, quartet])), Array(2).fill('4:4:0123'));
});

test('solo parts stay separate lines', () => {
  assert.deepEqual(shape(read(Array(10).fill({ ...solo, edge: false }), { outer: 9 })), Array(10).fill('1:5:0'));
  assert.deepEqual(shape(read(Array(9).fill(solo), { outer: 9 })), Array(9).fill('1:5:0'));
});

test('only the hands of the person turning count', () => {
  const free = staves => findTurns(read([{ ...song, staves }, song])).map(t => t.free >= NEED);
  const rest = ['whole', 'whole', 'whole', 'whole'];
  const [voice, right, left] = song.staves;
  assert.ok(free([rest, right, left]).every(f => !f), 'a resting singer cannot turn');
  assert.ok(free([voice, right, rest]).slice(0, 4).every(Boolean), 'a resting left hand can turn');

  const system = (...rows) => ({
    page: 0, hands: rows.map((_, i) => i), bars: [{ x0: 0, x1: 100 }], notes: rows.map(x => x ? [{ x: 5 }, { x: 90 }] : []),
    blank: rows.map(() => [false]), ending: false,
  });
  const three = rows => findTurns([system(...rows), system(1, 1, 1)])[0].free;
  assert.ok(three([0, 1, 1]) < NEED, 'two busy staves may take both hands');
  assert.ok(three([0, 0, 1]) >= NEED);
});

test('a page with music that was not understood is not cut up', () => {
  const { gray } = synth([piano, piano, piano]);
  assert.equal(readPage(gray).partial, undefined);
  const { systems } = readPage(gray);
  // Wipe the clef and most of the left half of the middle line.
  const { top, bottom } = { top: systems[1].staves[0].top, bottom: systems[1].staves[1].bottom };
  for (let y = Math.round(top - 40); y < bottom + 40; y++) {
    gray.data.fill(255, y * gray.width + 60, y * gray.width + 1250);
  }
  const damaged = readPage(gray);
  assert.deepEqual([damaged.systems.length, damaged.partial], [0, true]);
});

test('no picture can break the reader', () => {
  let seed = 7;
  const random = () => (seed = Math.imul(seed, 48271) >>> 0) / 2 ** 32;
  const fills = [() => 0, () => 255, () => random() * 256, (x, y) => y % 9 < 2 ? 0 : 255, (x, y) => (x ^ y) & 16 ? 0 : 255];
  for (const [width, height] of [[1, 1], [1, 900], [40, 1600], [1600, 40], [24, 24], [700, 500]]) {
    for (const fill of fills) {
      const data = new Uint8ClampedArray(width * height);
      for (let i = 0; i < data.length; i++) data[i] = fill(i % width, Math.floor(i / width));
      const { systems, tilt } = readPage({ data, width, height });
      assert.ok(Array.isArray(systems) && Number.isFinite(tilt));
    }
  }
  // Music running off every side of the paper.
  const { gray } = synth([piano, piano]);
  for (const [x, y, width, height] of [[200, 260, 900, 500], [120, 0, 1300, 300], [0, 250, 1600, 90]]) {
    const data = new Uint8ClampedArray(width * height);
    for (let j = 0; j < height; j++) data.set(gray.data.subarray((y + j) * gray.width + x, (y + j) * gray.width + x + width), j * width);
    assert.ok(Array.isArray(readPage({ data, width, height }).systems));
  }
});

test('turns around pages that are kept whole', () => {
  const line = (ending = false, x = 90) => ({
    page: 0, hands: [0], bars: [{ x0: 0, x1: 100 }], notes: [[{ x }]], blank: [[false]], ending,
  });
  const page = wholePage(1, 1600, 2000);
  assert.deepEqual(findTurns([line(false, 10), page, line()]).slice(0, 2).map(t => t.free >= NEED), [true, false]);
  assert.deepEqual(findTurns([line(true), page, line()]).slice(0, 2).map(t => t.free), [2, 2]);
});

test('several bars of rest in one free a solo player, a beam does not', () => {
  const line = bar => ({ staves: [[busy, busy, bar, busy, busy]], brace: false });
  for (const options of [{}, { width: 2000 }, { tilt: 1.2, paper: 236 }]) {
    const free = bar => findTurns(read([line(bar), line(bar)], options)).map(t => t.free >= NEED);
    assert.deepEqual(free('multi'), Array(2).fill([false, true, true, false, false]).flat());
    assert.ok(!free('beam').includes(true));
  }
});
