import { median } from './staves.js';

export const NEED = 0.5;
// Below this, a rushed turn has no time at all.
export const MOMENT = 0.25;

function units(systems) {
  const pages = new Map();
  for (const { page, bars } of systems) {
    if (!pages.has(page)) pages.set(page, []);
    for (const b of bars) pages.get(page).push(b.x1 - b.x0);
  }
  for (const [page, widths] of pages) pages.set(page, median(widths));
  return (page, bar) => {
    const width = bar.x1 - bar.x0;
    const typical = pages.get(page);
    return width > 1.8 * typical ? typical : width;
  };
}

// Rest signs explain a silence only if one stands near its start and no long
// gap follows. Otherwise a note was missed, or a worn note was taken for a rest.
export function explains(signs, from, to, start, end) {
  let at = from, reach = start;
  for (const { x, whole } of signs) {
    if (x - at > reach) return false;
    at = x;
    reach = whole ? Infinity : end;
  }
  return signs.length > 0 && to - at <= reach;
}

// The public reading carries only notes and blanks. Insert blocking onsets
// where a long gap has no rest sign, so the evidence survives serialization.
export function blockGaps(systems, rests) {
  const unit = units(systems);
  systems.forEach(({ page, notes, bars }, i) => {
    notes.forEach((row, hand) => {
      const blocks = [];
      bars.forEach((bar, j) => {
        const { x0, x1 } = bar;
        const heads = row.filter(n => n.x >= x0 && n.x < x1);
        if (!heads.length) return;
        const width = unit(page, bar);
        const first = heads[0], last = heads.at(-1);
        const signs = rests[i][hand][j];
        const after = signs.filter(r => r.x > last.x);
        const silent = explains(after, last.x, x1, width * 0.5, width * 0.6);
        if (first.x > x0 + width * 0.32 &&
            !explains(signs.filter(r => r.x < first.x), x0, first.x, width * 0.24, width * 0.48)) {
          blocks.push({ x: x0 + width * 0.32, held: false });
        }
        if (last.held && silent) {
          // The rest ends the held note, so count from the rest.
          blocks.push({ x: Math.max(last.x + 1, after[0].x - width * 0.3), held: false });
        } else if (!last.held && last.x < x1 - width * 0.5 && !silent) {
          blocks.push({ x: x1 - width * 0.5, held: false });
        }
      });
      row.push(...blocks);
      row.sort((a, b) => a.x - b.x);
    });
  });
}

// One hand must rest. With three staves or more, two hands may be playing the others,
// so all but one must rest.
function freeHand(values) {
  return values.sort((a, b) => a - b)[Math.min(1, values.length - 1)];
}

export function findTurns(systems) {
  const unit = units(systems.filter(s => !s.whole));
  const bars = [];
  let ended = false;
  systems.forEach(({ page, bars: measures, notes, blank, hands: own, whole, ending }, system) => {
    // An unread page is only safe to leave when the piece before it had ended.
    if (whole) return bars.push({ system, bar: 0, x: null, hands: [], length: 1, free: ended ? 2 : 0 });
    ended = ending;
    const rows = own ?? notes.map((_, i) => i);
    const next = rows.map(() => 0);
    measures.forEach(({ x0, x1 }, bar) => {
      const width = unit(page, measures[bar]);
      const hands = rows.map((row, hand) => {
        const heads = notes[row];
        while (heads[next[hand]]?.x < x0) next[hand]++;
        const start = next[hand];
        while (heads[next[hand]]?.x < x1) next[hand]++;
        if (start === next[hand]) return blank[row][bar] ? { before: 0, after: 0 } : null;
        const last = heads[next[hand] - 1];
        return {
          before: Math.max(0, (heads[start].x - x0) / width - 0.12),
          after: last.held ? 0 : Math.max(0, (x1 - last.x) / width - 0.3),
        };
      });
      const x = bar === measures.length - 1 ? null : x1;
      bars.push({ system, bar, x, hands, length: (x1 - x0) / width, free: x === null && ending ? 2 : 0 });
    });
  });

  // Carry uninterrupted rests in both directions, stopping when the staves change.
  let rest = [];
  for (const bar of bars) {
    const carried = rest.length === bar.hands.length ? rest : [];
    rest = bar.hands.map((hand, i) => hand ? hand.after : bar.length + (carried[i] ?? 0));
    bar.after = rest;
  }
  rest = [];
  const turns = [];
  for (let j = bars.length - 1; j >= 0; j--) {
    const { system, bar, x, hands, after, length, free } = bars[j];
    const changed = rest.length > 0 && rest.length !== hands.length;
    const carried = changed ? [] : rest;
    const values = after.map((value, i) => value + (carried[i] ?? 0));
    // When the number of staves changes, it is unclear whose hand is whose.
    const own = !values.length ? 0 : changed ? Math.min(...values) : freeHand(values);
    turns[j] = { system, bar, x, free: Math.max(free, own) };
    rest = hands.map((hand, i) => hand ? hand.before : length + (carried[i] ?? 0));
  }
  return turns;
}
