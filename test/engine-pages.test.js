import test from 'node:test';
import assert from 'node:assert/strict';
import {
  furthestEnd, layoutPages, movedBars, movePageEnd, originalPages, planPages, wholePage, MOMENT, NEED,
} from '../src/engine/index.js';

function score(heights, free, spread = 1, offset = 0) {
  const systems = heights.map((height, i) => {
    const top = i % 2 ? 5 + heights[i - 1] : 3;
    return { page: Math.floor(i / 2), left: 8, right: 90, space: 2, headerEnd: 20, top, bottom: top + height };
  });
  const turns = free.flatMap((values, system) => values.map((value, bar) => ({
    system, bar, free: value, x: bar + 1 === values.length ? null : 35 + bar * 20,
  })));
  return { systems, turns, pageWidth: 100, pageHeight: 100, spread, offset };
}

// Pages kept whole get a source page of their own.
function keepWhole(input, indexes) {
  let page = 0;
  input.systems = input.systems.map((s, i) => {
    const whole = indexes.includes(i);
    if (whole && i || indexes.includes(i - 1)) page++;
    else if (i && s.page !== input.systems[i - 1].page) page++;
    return whole ? wholePage(page, 150, 90) : { ...s, page };
  });
  for (const i of indexes) input.turns = input.turns.filter(t => t.system !== i || t.x === null);
  return input;
}

function turnAfter(systems) {
  const music = systems.flatMap((s, i) => s.whole && !s.music ? [] : [i]);
  return i => i >= music[0] && i < music.at(-1);
}

function verify(input, pages, byHand = false) {
  const { systems, pageWidth, pageHeight, spread, offset } = input;
  const layouts = layoutPages(pages, input);
  const keys = new Set();
  let next = 0, from = null;
  pages.forEach(({ lines, turn }, i) => {
    const { pieces } = layouts[i];
    assert.deepEqual(layouts[i].turn, turn);
    const { system: end, toX } = lines.findLast(l => !l.cue);
    assert.equal(!!turn, (toX !== null || turnAfter(systems)(end)) && (i + 1 + offset) % spread === 0);
    if (lines.some(l => systems[l.system].whole)) assert.equal(lines.length, 1);
    if (turn) assert.equal(turn.rushed, turn.free < NEED);
    let k = 0;
    lines.forEach(({ system, fromX, toX, cue }, j) => {
      assert.equal(system, next);
      assert.equal(fromX, from);
      const piece = pieces[k++];
      if (cue) {
        assert.equal(j, lines.length - 1);
        assert.equal(piece.key, system + ':cue');
        assert.equal(pages[i + 1].lines[0].system, system);
        assert.equal(pages[i + 1].lines[0].toX, null);
        return;
      }
      if (toX !== null) {
        assert.equal(j, lines.length - 1);
        assert.ok(input.turns.some(t => t.system === system && t.x === toX && (byHand || t.free >= NEED)));
        const { sx, sw } = pieces.at(-1);
        assert.equal(sx + sw, toX);
      } else next++;
      if (fromX !== null) {
        const rest = pieces[k++];
        assert.match(piece.key, new RegExp(`^${system}(:\\d+)?:head$`));
        assert.equal(rest.key, piece.key.replace('head', 'rest'));
        assert.equal(piece.sx + piece.sw, systems[system].headerEnd);
        assert.equal(rest.sx, fromX);
        assert.equal(rest.dx, piece.dx + piece.sw * piece.scale);
      } else assert.equal(piece.key, String(system));
      from = toX;
    });
    assert.equal(k, pieces.length);
    for (const [j, a] of pieces.entries()) {
      assert.ok(!keys.has(a.key));
      keys.add(a.key);
      assert.equal(a.scale, pieces[0].scale);
      assert.ok(a.sw > 0 && a.sh > 0 && a.dx >= 0 && a.dy >= 0 && a.scale > 0);
      assert.ok(a.dx + a.sw * a.scale <= pageWidth + 1e-8);
      assert.ok(a.dy + a.sh * a.scale <= pageHeight + 1e-8);
      for (const b of pieces.slice(j + 1)) {
        assert.ok(a.dy + a.sh * a.scale <= b.dy + 1e-8 || a.dx + a.sw * a.scale <= b.dx + 1e-8);
      }
    }
  });
  assert.equal(next, systems.length);
  return layouts;
}

function cost(turns) {
  const rushed = turns.filter(t => t?.rushed);
  return [rushed.length, rushed.filter(t => t.free < MOMENT).length, turns.length,
    Math.round(1e8 * rushed.reduce((d, t) => d + (NEED - t.free) ** 2, 0))];
}

// Enumerate the actual page sequences, including every possible bar cut.
function brute({ systems, turns, pageHeight, spread, offset }) {
  let best;
  const heights = systems.map(s => s.whole ? Infinity : s.bottom - s.top);
  const turnsHere = turnAfter(systems);
  const bars = systems.map((_, i) => turns.filter(t => t.system === i));
  function visit(start, continued, path) {
    if (start === systems.length) {
      const c = cost(path);
      const i = best ? c.findIndex((v, k) => v !== best[k]) : 0;
      if (!best || i >= 0 && c[i] < best[i]) best = c;
      return;
    }
    const turning = (path.length + 1 + offset) % spread === 0;
    function add(next, cut, free, inside = false) {
      const turn = turning && (inside || turnsHere(next - 1)) ? { free, rushed: free < NEED } : null;
      visit(next, cut, [...path, turn]);
    }
    let h = 0;
    for (let i = start; i < systems.length; i++) {
      h += heights[i];
      if (0.9 * h > pageHeight * 0.95 && i > start) break;
      const end = bars[i].at(-1).free;
      add(i + 1, false, end);
      if (0.9 * h > pageHeight * 0.95) continue;
      if (!continued || i > start) {
        for (const t of bars[i].slice(0, -1)) if (t.free >= NEED) add(i, true, t.free, true);
      }
      if (turning && turnsHere(i) && end < NEED && 0.9 * (h + heights[i + 1]) <= pageHeight * 0.95) {
        const free = Math.max(...bars[i + 1].map(t => t.free));
        if (free > end) add(i + 1, true, free);
      }
    }
  }
  visit(0, false, []);
  return best;
}

test('the planner matches exhaustive search for rush count, pages and severity', () => {
  let seed = 91;
  function pick(n) {
    seed = Math.imul(seed, 48271) >>> 0;
    return Math.floor(seed / 2 ** 32 * n);
  }
  for (let trial = 0; trial < 180; trial++) {
    const heights = Array.from({ length: 2 + pick(5) }, () => 27 + pick(50));
    const free = heights.map(() => Array.from({ length: 1 + pick(3) }, () => pick(9) / 10));
    const input = score(heights, free, ...[[1], [2], [2, 1]][pick(3)]);
    if (trial % 3 === 0) keepWhole(input, [pick(heights.length)]);
    const pages = planPages(input);
    assert.deepEqual(cost(pages.map(p => p.turn)), brute(input), JSON.stringify({ heights, free, spread: input.spread }));
    verify(input, pages);
  }
});

test('a cue repeats the next line only if it improves a rushed turn', () => {
  const input = score([45, 45, 45], [[0], [0.4, 0.1], [0]]);
  const pages = planPages(input);
  assert.equal(pages[0].lines.at(-1).cue, true);
  assert.deepEqual(pages[0].turn, { free: 0.4, rushed: true });
  verify(input, pages);
  for (const free of [[[0.3], [0.2, 0.1], [0]], [[0.6], [0.9, 0.6], [0]]]) {
    const pages = planPages(score([45, 45, 45], free));
    assert.ok(pages.every(p => p.lines.every(l => !l.cue)));
  }
});

test('a slightly less rushed turn is not worth another page', () => {
  const input = score(Array(6).fill(45), [[0], [0], [0.2], [0], [0], [0]], 2);
  const pages = planPages(input);
  assert.equal(pages.length, 3);
  verify(input, pages);
});

test('a safe cut continues with the header and uses the best internal turn', () => {
  const input = score([45, 45, 45], [[0], [0.5, 0.8, 0], [0]]);
  const pages = planPages(input);
  assert.equal(pages.length, 2);
  assert.equal(pages[0].lines.at(-1).toX, 55);
  assert.equal(pages[0].turn.free, 0.8);
  verify(input, pages);
});

test('spread, source pagination and original coordinates', () => {
  const input = score(Array(9).fill(43), Array(9).fill([0.7]), 2);
  const pages = originalPages(input);
  assert.deepEqual(pages.map(p => p.turn?.free), [undefined, 0.7, undefined, 0.7, undefined]);
  const layout = verify(input, pages);
  for (const p of layout.flatMap(l => l.pieces)) {
    assert.equal(p.dy, p.sy);
    assert.equal(p.dx, p.sx);
    assert.equal(p.scale, 1);
  }
  verify(input, planPages(input));
});

test('empty score, single and oversized lines, shrinking, and different source widths', () => {
  for (const heights of [[], [20], [130], [130, 20], [52, 53], [53, 53]]) {
    const input = score(heights, heights.map(() => [1]));
    const pages = planPages(input);
    assert.equal(pages.length, heights.length === 0 ? 0 : heights.length === 1 || heights[0] === 52 ? 1 : 2);
    const layout = verify(input, pages);
    if (heights[0] === 52) assert.ok(layout[0].pieces[0].scale >= 0.9 && layout[0].pieces[0].scale < 1);
  }
  const wide = score([20, 22], [[1], [1]]);
  wide.systems[1].right = 154;
  const [a, b] = verify(wide, planPages(wide))[0].pieces;
  assert.ok(b.sw >= 154);
  assert.ok(b.dy - a.dy - a.sh * a.scale <= 5 * wide.systems[0].space);
});

test('plan and lay out a long score', () => {
  const input = score(Array(400).fill(18), Array.from({ length: 400 }, (_, i) => [i % 2, i % 3 / 3]), 2);
  verify(input, planPages(input));
});

test('covers, unread pages and adverts stay whole, and only turns within the music count', () => {
  for (const spread of [1, 2]) {
    const input = keepWhole(score(Array(7).fill(45), Array(7).fill([0]), spread), [0, 3, 6]);
    for (const pages of [planPages(input), originalPages(input)]) {
      const layouts = verify(input, pages);
      assert.equal(pages[0].turn, null);
      assert.equal(pages.at(-1).turn, null);
      if (spread === 1) assert.equal(pages.filter(p => p.turn).length, pages.length - 3);
      const { sx, sy, sw, sh, dx, dy, scale } = layouts[0].pieces[0];
      assert.deepEqual([sx, sy, sw, sh, dx, dy], [0, 0, 150, 90, 0, 20]);
      assert.ok(Math.abs(scale - 2 / 3) < 1e-9);
    }
  }
  const torn = keepWhole(score([45, 45, 45], [[0], [0], [0]]), [0]);
  torn.systems[0].music = true;
  assert.ok(originalPages(torn)[0].turn.rushed, 'leaving a page of unread music is a turn');
  const covers = keepWhole(score([45, 45], [[0], [0]]), [0, 1]);
  assert.deepEqual(planPages(covers).map(p => p.turn), [null, null]);
});

test('in a booklet the first page is on the right, so its end is a turn', () => {
  const input = score(Array(9).fill(43), Array(9).fill([0.7]), 2, 1);
  const pages = originalPages(input);
  assert.deepEqual(pages.map(p => p.turn?.free), [0.7, undefined, 0.7, undefined, undefined]);
  verify(input, planPages(input));
});

test('a page end can be moved by hand, and only what no longer fits is planned again', () => {
  const input = score(Array(8).fill(29), Array(8).fill([0.7, 0]));
  const pages = originalPages(input);
  assert.deepEqual(pages.map(p => p.end), [3, 7, 11, 15]);
  const ends = (i, to, from = pages) => movePageEnd(from, i, to, input)?.map(p => p.end);
  assert.deepEqual(ends(0, 5), [5, 7, 11, 15], 'a line joins the page before');
  assert.deepEqual(ends(0, 4), [4, 7, 11, 15], 'the page ends inside a line');
  assert.deepEqual(ends(1, 5), [3, 5, 11, 15], 'a line joins the page after');
  assert.deepEqual(ends(2, 15, movePageEnd(pages, 2, 13, input)), [3, 7, 15], 'an emptied page goes');
  assert.deepEqual(ends(1, 3), [3, 11, 15], 'a page that gives away all its lines goes');
  assert.equal(furthestEnd(pages, 0, input), 7);
  assert.equal(ends(0, 8), undefined, 'a full page takes no more');
});

test('any series of moves keeps every bar once and in order', () => {
  let seed = 7;
  const pick = n => Math.floor((seed = Math.imul(seed, 48271) >>> 0) / 2 ** 32 * n);
  for (let trial = 0; trial < 60; trial++) {
    const heights = Array.from({ length: 4 + pick(9) }, () => 20 + pick(40));
    const input = score(heights, heights.map(() => Array.from({ length: 1 + pick(4) }, () => pick(9) / 10)), ...[[1], [2], [2, 1]][pick(3)]);
    if (trial % 4 === 0) keepWhole(input, [pick(heights.length)]);
    let pages = pick(2) ? planPages(input) : originalPages(input);
    for (let move = 0; move < 12; move++) {
      const i = pick(pages.length), from = pages[i - 1]?.end ?? -1;
      const next = movePageEnd(pages, i, from + pick(furthestEnd(pages, i, input) - from + 2), input);
      if (!next) continue;
      assert.equal(next.at(-1).end, input.turns.length - 1);
      verify(input, next, true);
      const moved = movedBars(pages, next, pick(i + 2));
      assert.ok(moved.every(([a, b]) => a < b));
      assert.equal(moved.length === 0, next.length === pages.length && next.every((p, k) => p.end === pages[k].end));
      pages = next;
    }
  }
});

test('the bars that moved are found when pages shift, split and merge', () => {
  const at = (...ends) => ends.map(end => ({ end }));
  assert.deepEqual(movedBars(at(4, 9, 14), at(4, 9, 14)), []);
  assert.deepEqual(movedBars(at(4, 9, 14), at(6, 9, 14)), [[4, 6]]);
  assert.deepEqual(movedBars(at(4, 9, 14), at(2, 9, 14)), [[2, 4]]);
  assert.deepEqual(movedBars(at(4, 6, 14, 20), at(6, 14, 20)), [[4, 6]]);
  assert.deepEqual(movedBars(at(9, 14), at(5, 9, 14)), [[5, 9]]);
  assert.deepEqual(movedBars(at(9, 14), at(2, 14)), [[2, 9]], 'most of a page can move');
  assert.deepEqual(movedBars(at(9, 14), at(2, 9, 14)), [[-1, 2]]);
  assert.deepEqual(movedBars(at(9, 14), at(2, 9, 14), 1), [[2, 9]], 'unless the page is known to stay');
});
