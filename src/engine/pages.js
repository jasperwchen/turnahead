import { MOMENT, NEED } from './turns.js';

function line(system, fromX = null, toX = null, cue = false) {
  return { system, fromX, toX, cue };
}

function turn(free) {
  return { free, rushed: free < NEED };
}

// A page kept exactly as it is. It is part of the music if it has some that could not be read.
export function wholePage(page, width, height, music = false) {
  return {
    page, whole: true, music, top: 0, bottom: height, left: 0, right: width, space: height / 100, headerEnd: 0,
    staves: [], bars: [{ x0: 0, x1: width }], notes: [], blank: [], hands: [], ending: false,
  };
}

// Leaving a cover, or going on to an advert after the music, is not a page turn.
function turnsAfter(systems) {
  const music = s => !s.whole || s.music;
  const first = systems.findIndex(music), last = systems.findLastIndex(music);
  return i => first >= 0 && i >= first && i < last;
}

// Fills in which page ends are turns. A page ends right after turns[end].
function markTurns(pages, { systems, turns, spread, offset = 0 }, count = 0) {
  const turnAfter = turnsAfter(systems);
  return pages.map((page, i) => {
    const { system, x } = turns[page.end];
    const turning = (count + i + 1 + offset) % spread === 0 && page.end < turns.length - 1 && (x !== null || turnAfter(system));
    return { ...page, turn: turning ? turn(page.free) : null };
  });
}

// The lines between two places to turn. from is -1 at the start of the score.
function linesBetween(turns, from, to) {
  const lines = [];
  const start = turns[from], end = turns[to];
  const first = !start ? 0 : start.system + Number(start.x === null);
  for (let i = first; i <= end.system; i++) {
    lines.push(line(i, i === start?.system ? start.x : null, i === end.system ? end.x : null));
  }
  return lines;
}

function makePages(ends, from, { turns }) {
  return ends.map(({ end, free = turns[end].free, cue = false }, i) => {
    const lines = linesBetween(turns, i ? ends[i - 1].end : from, end);
    if (cue) lines.push(line(turns[end].system + 1, null, null, true));
    return { lines, end, free };
  });
}

export function originalPages(input) {
  const { systems, turns } = input;
  const ends = [];
  turns.forEach(({ system, x }, end) => {
    if (x === null && systems[system].page !== systems[system + 1]?.page) ends.push({ end });
  });
  return markTurns(makePages(ends, -1, input), input);
}

function better(a, b) {
  if (!b) return true;
  for (let i = 0; i < a.length; i++) {
    if (Math.abs(a[i] - b[i]) > 1e-10) return a[i] < b[i];
  }
  return false;
}

// Plans the pages that follow turns[from], or the whole score. count is the number of pages before them.
export function planPages(input, from = -1, count = 0) {
  const { systems, turns, pageHeight, spread, offset = 0 } = input;
  const n = systems.length;
  const cap = pageHeight * 0.95;
  const turnAfter = turnsAfter(systems);
  const ends = [], cuts = [], best = [];
  const last = [];
  for (const [index, t] of turns.entries()) {
    const i = t.system;
    best[i] = Math.max(best[i] ?? 0, t.free);
    if (t.x === null) {
      ends[i] = t.free;
      last[i] = index;
    }
    // All cuts of a line cost the same height on both pages.
    else if (t.free >= NEED && t.free > (cuts[i]?.free ?? 0)) cuts[i] = { ...t, index };
  }

  // A state starts at a whole line or its continuation, on either side of a spread.
  const states = Array.from({ length: n + 1 }, () => new Map());
  const { system = -1, x = null } = turns[from] ?? {};
  const begin = system + Number(x === null);
  states[begin].set(x === null ? 0 : spread, { from: x, cost: [0, 0, count, 0, 0, 0] });
  for (let start = begin; start < n; start++) {
    // Process whole lines first. A cut can continue on the same system.
    for (let key = 0; key < 2 * spread; key++) {
      const prev = states[start].get(key);
      if (!prev) continue;
      const [rushed, hopeless, pages, shortfall, edits, waste] = prev.cost;
      const side = (pages + 1 + offset) % spread;
      let height = 0;
      for (let end = start; end < n; end++) {
        if (systems[end].whole && end > start) break;
        height += systems[end].bottom - systems[end].top;
        if (height * 0.9 > cap && end > start) break;

        function offer(next, cut, cue, free, used) {
          const to = cut?.x ?? null;
          const boundary = !side && (to !== null || turnAfter(end)) ? turn(free) : null;
          const shortage = boundary?.rushed ? NEED - free : 0;
          const cost = [
            rushed + Number(shortage > 0), hopeless + Number(shortage > NEED - MOMENT),
            pages + 1, shortfall + shortage ** 2, edits + Number(cue || to !== null),
            waste + ((cap - used) / cap) ** 2 + Math.max(0, used / cap - 1),
          ];
          const key = side + (to === null ? 0 : spread);
          if (better(cost, states[next].get(key)?.cost)) {
            states[next].set(key, { from: to, cost, prev, end: cut?.index ?? last[end], cue, free });
          }
        }

        if (systems[end].whole) {
          offer(end + 1, null, false, ends[end], cap);
          break;
        }
        offer(end + 1, null, false, ends[end], height);
        if (height * 0.9 > cap) continue;
        if (cuts[end] && (end > start || prev.from === null && !prev.cue)) {
          offer(end, cuts[end], false, cuts[end].free, height);
        }
        // A safe cut in the next line gives the same turn without repeating it.
        if (!side && turnAfter(end) && !systems[end + 1].whole && !cuts[end + 1] && ends[end] < NEED && best[end + 1] > ends[end]) {
          const used = height + systems[end + 1].bottom - systems[end + 1].top;
          if (used * 0.9 <= cap) offer(end + 1, null, true, best[end + 1], used);
        }
      }
    }
  }
  let result;
  for (const state of states[n].values()) {
    if (better(state.cost, result?.cost)) result = state;
  }
  const planned = [];
  for (let p = result; p.prev; p = p.prev) planned.unshift(p);
  return markTurns(makePages(planned, from, input), input, count);
}

// A person may fill a page a little more than the planner would.
const TIGHTEST = 0.8;

function fits(from, to, { systems, turns, pageHeight }) {
  const rows = linesBetween(turns, from, to).map(l => systems[l.system]);
  if (rows.length < 2) return true;
  const height = rows.reduce((sum, s) => sum + s.bottom - s.top, 0);
  return !rows.some(s => s.whole) && height * TIGHTEST <= pageHeight * 0.95;
}

// The last place where page i can end.
export function furthestEnd(pages, i, input) {
  const from = pages[i - 1]?.end ?? -1;
  let to = pages[i].end;
  while (to + 1 < input.turns.length && fits(from, to + 1, input)) to++;
  return to;
}

// Ends page i at another place. The pages after it stay as they are if they still can,
// and are planned again if not. Ending a page where it starts removes it.
export function movePageEnd(pages, i, to, input) {
  const from = pages[i - 1]?.end ?? -1;
  if (to < from || to > furthestEnd(pages, i, input)) return null;
  const kept = pages.slice(0, i);
  if (to > from) kept.push({ end: to });
  let rest = pages.slice(i + 1).filter(page => page.end > to);
  const shifted = kept.length + rest.length !== pages.length && input.spread > 1;
  if (rest.length ? shifted || !fits(to, rest[0].end, input) : to < input.turns.length - 1) {
    rest = planPages(input, to, kept.length);
  }
  const ends = [...kept, ...rest].map(({ end, free, lines }, i, all) => {
    // A cue repeats the next page's first line, so that page must have all of it.
    const next = input.turns[all[i + 1]?.end];
    const cue = lines?.at(-1).cue && (next.x === null || next.system > lines.at(-1).system);
    return cue ? { end, free, cue } : { end };
  });
  return markTurns(makePages(ends, -1, input), input);
}

// Pairs up the pages of two plans so that as many bars as possible stay on their page.
function matchPages(old, now, same) {
  const shared = ([a, b], [c, d]) => Math.max(0, Math.min(b, d) - Math.max(a, c));
  const best = Array.from({ length: old.length + 1 }, () => new Int32Array(now.length + 1));
  for (let i = old.length - 1; i >= same; i--) {
    for (let j = now.length - 1; j >= same; j--) {
      best[i][j] = Math.max(best[i + 1][j], best[i][j + 1], shared(old[i], now[j]) + best[i + 1][j + 1]);
    }
  }
  const matches = now.slice(0, same).map((_, j) => old[j]);
  for (let i = same, j = same; i < old.length && j < now.length;) {
    if (best[i][j] === best[i + 1][j]) i++;
    else if (best[i][j] === best[i][j + 1]) j++;
    else matches[j++] = old[i++];
  }
  return matches;
}

// The bars that are on another page than before, as pairs [from, to] of turns.
// The first pages, as many as same says, count as the same pages whatever is on them.
export function movedBars(before, after, same = 0) {
  const range = (pages, i) => [pages[i - 1]?.end ?? -1, pages[i].end];
  const now = after.map((_, i) => range(after, i));
  const matches = matchPages(before.map((_, i) => range(before, i)), now, Math.min(same, before.length, after.length));
  return now.flatMap(([from, to], i) => {
    if (!matches[i]) return [[from, to]];
    const [a, b] = matches[i];
    return [[from, Math.min(to, a)], [Math.max(from, b), to]].filter(([x, y]) => x < y);
  });
}

// A page with the same lines as in the source keeps its look.
function sameAsSource(lines, systems) {
  const { page } = systems[lines[0].system];
  return lines.every(l => l.fromX === null && l.toX === null && !l.cue && systems[l.system].page === page) &&
    systems[lines[0].system - 1]?.page !== page && systems[lines.at(-1).system + 1]?.page !== page;
}

export function layoutPages(pages, { systems, pageWidth, pageHeight }) {
  // A line can be cut more than once, so its later parts are numbered from the second on.
  const parts = [];
  return pages.map(({ lines, turn }) => {
    const original = sameAsSource(lines, systems);
    const rows = lines.map(l => systems[l.system]);
    if (rows[0].whole) {
      const { page, right: sw, bottom: sh } = rows[0];
      const scale = Math.min(pageWidth / sw, pageHeight / sh);
      const dx = (pageWidth - sw * scale) / 2, dy = (pageHeight - sh * scale) / 2;
      return { turn, pieces: [{ key: String(lines[0].system), system: lines[0].system, page, sx: 0, sy: 0, sw, sh, dx, dy, scale, cue: false }] };
    }
    const height = rows.reduce((sum, s) => sum + s.bottom - s.top, 0);
    const sourceWidth = s => s.right <= pageWidth ? pageWidth : s.right + 3 * s.space;
    const width = Math.max(...rows.map(sourceWidth));
    const usable = pageHeight * 0.95;
    const scale = Math.min(1, pageWidth / width,
      original ? pageHeight / rows.at(-1).bottom : usable / height);
    const gap = Math.min(rows[0].space * 5 * scale, Math.max(0, usable - height * scale) / rows.length);
    let y = (pageHeight - usable + gap) / 2;
    const pieces = [];
    lines.forEach(({ system, fromX, toX, cue }, i) => {
      const s = rows[i];
      const sh = s.bottom - s.top;
      const width = sourceWidth(s);
      const title = systems[system - 1]?.page !== s.page && s.staves?.[0]?.top - s.top > 6 * s.space;
      let left = s.left - 9 * s.space, right = s.right + 3 * s.space;
      if (title) {
        left = Math.min(left, 2 * s.space);
        right = Math.max(right, width - 2 * s.space);
      }
      left = Math.max(0, Math.floor(left));
      right = toX ?? Math.min(width, Math.ceil(right));
      const dx = (pageWidth - width * scale) / 2 + left * scale;
      const dy = original ? s.top * scale : y;
      function add(key, sx, end, dx) {
        pieces.push({ key, system, page: s.page, sx, sy: s.top, sw: end - sx, sh, dx, dy, scale, cue });
      }
      if (fromX === null) {
        add(cue ? system + ':cue' : String(system), left, right, dx);
      } else {
        const part = parts[system] = (parts[system] ?? 0) + 1;
        const key = system + (part > 1 ? `:${part}` : '');
        add(key + ':head', left, s.headerEnd, dx);
        add(key + ':rest', fromX, right, dx + (s.headerEnd - left) * scale);
      }
      y += sh * scale + gap;
    });
    return { turn, pieces };
  });
}
