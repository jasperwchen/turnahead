import test from 'node:test';
import assert from 'node:assert/strict';
import { findTurns, readPage, NEED } from '../src/engine/index.js';
import { synth } from './synth.js';

const four = value => Array(4).fill(value);
const busy = [0.1, 0.32, 0.55, 0.81];
const pair = { staves: [four(busy), four(busy)] };

function read(lines, options) {
  const { gray, truth } = synth(lines, options);
  const { systems } = readPage(gray);
  assert.deepEqual(systems.map(s => s.staves.length), truth.map(s => s.staves.length));
  return { systems, truth };
}

for (const space of [8, 10, 13.75, 16, 18.5, 21]) {
  test('tied dotted half chords at all quarter-pixel offsets, spacing ' + space, () => {
    const { systems, truth } = read(four({ staves: [four(busy), four('chord')] }), { space });
    systems.forEach((s, i) => {
      assert.equal(s.bars.length, 4);
      for (const n of truth[i].notes[1]) {
        assert.ok(s.notes[1].some(h => h.held && Math.abs(h.x - n.x) < 0.4 * space),
          'missing open chord on system ' + i + ' at ' + n.x);
      }
    });
    assert.ok(findTurns(systems).every(t => t.free < NEED));
  });
}

test('five small beamed eighths with one-pixel stems block every boundary', () => {
  const row = four([0.1, 0.3, 0.5, 0.7, 0.9]);
  const { systems, truth } = read([{ staves: [row, four('blank')], thin: true }], { space: 13.75 });
  for (const n of truth[0].notes[0]) {
    assert.ok(systems[0].notes[0].some(h => Math.abs(n.x - h.x) < 0.85 * systems[0].space), 'thin print at ' + n.x);
  }
  assert.ok(findTurns(systems).every(t => t.free < NEED));
});

test('only a middle whole rest clears a bar with one sign', () => {
  const row = ['whole', 'half', 'rest', 'eighth', 'sixteenth', 'blank', 'smudge', 'stem'];
  for (const options of [{}, { width: 1000, paper: 220, tilt: 0.7, noise: 6 }]) {
    const { systems: [s] } = read([{ staves: [row, row] }], options);
    assert.equal(s.bars.length, row.length);
    for (const notes of s.notes) {
      for (const [i, { x0, x1 }] of s.bars.entries()) {
        assert.equal(notes.some(n => n.x >= x0 && n.x < x1), i >= 6, row[i]);
      }
    }
    assert.deepEqual(s.blank[0], [false, true, true, true, true, true, false, false]);
    assert.equal(findTurns([s]).at(-1).free <= 0.2 + 1e-8, true);
  }
});

for (const options of [{}, { width: 1000, tilt: 0.7 }]) {
  test('broken rests, compact heads, holes and beamed stems ' + JSON.stringify(options), () => {
    const row = ['broken', 'closed', 'ring', 'flag'];
    const { systems: [s] } = read([{ staves: [row, row] }], options);
    for (const notes of s.notes) {
      s.bars.forEach(({ x0, x1 }, i) => {
        assert.equal(notes.some(n => n.x >= x0 && n.x < x1), i !== 0, row[i]);
      });
    }
    assert.deepEqual(s.blank[0], [true, false, false, false]);
  });
}

test('unsupported gaps are capped on each side, positive rests extend them', () => {
  const row = [[0.1], [0.8], [0.1, { at: 0.5 }], [{ at: 0.15 }, 0.6]];
  const { systems } = read([{ staves: [row, row] }]);
  const turns = findTurns(structuredClone(systems));
  assert.ok(turns[0].free <= 0.4 + 1e-8, 'unsupported gap was ' + turns[0].free);
  assert.ok(turns[2].free > 1, 'rest-supported gap was ' + turns[2].free);
});

test('an accidental immediately before a late note does not buy free time', () => {
  const row = [[0.1], [{ at: 0.78, sharp: true }, 0.8]];
  const { systems } = read([{ staves: [row, row] }]);
  assert.ok(findTurns(systems)[0].free < NEED);
});

for (const faint of [false, true]) {
  test('aligned stems are not bars with ' + (faint ? 'separate' : 'continuous') + ' bar lines', () => {
    for (const row of [four('aligned'), four('flush')]) {
      const { systems } = read([{ staves: [row, row], gap: 6, faint }]);
      assert.equal(systems[0].bars.length, 4);
      assert.ok(systems[0].notes.every(notes => notes.length >= 4));
    }
  });
}

test('six brace pairs with separate bar lines, including a missing brace', () => {
  const lines = Array.from({ length: 6 }, (_, i) => ({ ...pair, faint: ![2, 3, 4].includes(i), brace: i !== 1 }));
  read(lines, { paper: 220, noise: 5, tilt: 0.7 });
  read(lines.map(line => ({ ...line, faint: true, brace: false })));
  read([{ staves: [[busy], [busy]], faint: true }]);
});

for (const options of [{ space: 13.75 }, { width: 1000, tilt: 0.7 }]) {
  test('four flats stop before tied quarters and half note octaves ' + JSON.stringify(options), () => {
    const lines = ['tied', 'octave', busy].map(first => ({ flats: true, staves: Array(2).fill([first, busy, busy]) }));
    const { systems, truth } = read(lines, options);
    systems.forEach((s, i) => {
      assert.ok(Math.abs(s.headerEnd - truth[i].headerEnd) < 0.7 * s.space, 'header ' + i + ' ends at ' + s.headerEnd);
      s.notes.forEach((notes, j) => {
        const expected = truth[i].notes[j][0];
        assert.ok(Math.abs(notes[0].x - expected.x) < s.space * 0.5);
        assert.equal(notes[0].held, expected.held);
      });
    });
  });
}

test('an accidental outside the flat sequence stays with its note', () => {
  const row = ['localFlat', busy, busy];
  const { systems: [s], truth } = read([{ staves: [row, row], flats: true }], { space: 13.75 });
  assert.ok(s.headerEnd < truth[0].headerEnd);
  assert.ok(s.headerEnd > truth[0].headerEnd - s.space);
  assert.ok(s.notes.every((notes, i) => Math.abs(notes[0].x - truth[0].notes[i][0].x) < 0.5 * s.space));
});

test('closing bars beyond faded staff ends are included', () => {
  const { systems, truth } = read([pair, ...[0.5, 1, 1.5].map(short => ({ ...pair, short }))]);
  systems.forEach((s, i) => {
    const close = truth[i].bars.at(-1).x1;
    assert.ok(s.right >= close, 'crop stops short by ' + (close - s.right));
    assert.ok(Math.abs(s.bars.at(-1).x1 - close) < 0.35 * s.space);
  });
});

test('worn bar lines with repeated 0.8 space breaks', () => {
  const { systems } = read([pair, { ...pair, worn: true }]);
  assert.equal(systems[1].bars.length, 4);
});

test('a double-width measure uses the page median as its unit of time', () => {
  const s = { page: 0, bars: [0, 100, 200].map(x0 => ({ x0, x1: x0 + 100 })),
    notes: [[{ x: 90, held: true }, { x: 110, held: false }, { x: 250, held: true }]], blank: [[false, false, false]] };
  const wide = { ...s, bars: [{ x0: 0, x1: 200 }], notes: [[]], blank: [[false]] };
  assert.equal(findTurns([s, wide]).at(-1).free, 2);
});

test('decorative rules and a border do not make music', () => {
  read([], { rules: true, title: true, paper: 213, tilt: 2.9 });
});

test('isolated running text and handwriting above the music are trimmed', () => {
  const { systems } = read([pair, pair, pair, pair], { handwriting: true, paper: 210, noise: 5 });
  const s = systems[0];
  assert.ok(s.top > s.space * 10 && s.top < s.space * 15, 'top at ' + s.top / s.space);
});
