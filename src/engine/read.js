import { prepare } from './image.js';
import { groupStaves, median, parts, vertical } from './staves.js';
import { heads, symbols, header } from './notes.js';
import { evidence, headSize } from './evidence.js';
import { blockGaps, explains } from './turns.js';

function strokeCoverage({ ink, w }, x, start, end, space) {
  const a = Math.round(start), b = Math.round(end);
  let count = 0, gap = 0;
  for (let y = a; y <= b; y++) {
    const p = y * w + x;
    if (ink[p] || ink[p - 1] || ink[p + 1]) {
      count++;
      gap = 0;
    } else if (++gap > space * 0.8 + 1) return 0;
  }
  return count / (b - a + 1);
}

function barLines(page, group, notes, bands) {
  const { ink, w } = page;
  const { left, space: s } = group[0];
  const right = Math.max(...group.map(st => st.right));
  const strokes = [];
  for (let x = Math.round(left + 2.5 * s); x <= right; x++) {
    const top = group[0].local[x], bottom = group.at(-1).local[x] + group.at(-1).space * 4;
    const coverage = strokeCoverage(page, x, top, bottom, s);
    if (group.length === 1 && coverage < 0.94) continue;
    if (vertical(page, x, top - 0.45 * s, top) > 0.9 ||
        vertical(page, x, bottom, bottom + 0.45 * s) > 0.9) continue;
    if (coverage < 0.68 && !group.every(st => {
      const a = st.local[x], b = a + 4 * st.space;
      return vertical(page, x, a, b) >= 0.91 &&
        vertical(page, x, a, a + s * 0.4) >= 0.8 && vertical(page, x, b - s * 0.4, b) >= 0.8 &&
        vertical(page, x, a - s * 0.45, a) < 0.9 && vertical(page, x, b, b + s * 0.45) < 0.9;
    })) continue;
    const last = strokes.at(-1);
    if (last && last.right + 1 === x) {
      last.right = x;
      last.coverage = Math.max(last.coverage, coverage);
    } else strokes.push({ left: x, right: x, coverage });
  }
  const candidates = strokes.filter(stroke => {
    const x = Math.round((stroke.left + stroke.right) / 2);
    // No stem runs unbroken through every staff and stops at the outer lines.
    if (group.length > 1 && stroke.coverage >= 0.95) return true;
    // The narrow gap inside a double bar can itself resemble an open head.
    const twin = strokes.find(other => other !== stroke && Math.abs(other.left - stroke.left) < 1.3 * s);
    const attached = notes.some(row => row.some(n => Math.abs(n.x - x) < 0.92 * s &&
      !(twin && n.held && n.x >= Math.min(twin.left, stroke.left) && n.x <= Math.max(twin.right, stroke.right))));
    if (attached) return false;
    if (twin || group.length > 1 && stroke.coverage >= 0.91) return true;
    // Stacked digits and stems have ink projecting sideways from the stroke.
    return !bands.every(row => row.some(b => b.left <= x && b.right >= x &&
      (b.right - stroke.right > s * 0.5 || stroke.left - b.left > s * 0.5)));
  });
  const continuous = candidates.filter(c => c.coverage >= 0.68).length > candidates.length / 2;
  const lines = [];
  for (const stroke of candidates) {
    if (continuous && stroke.coverage < 0.68) continue;
    let line = lines.at(-1);
    if (!line || stroke.left - line.x > s * 1.6) {
      line = { left: stroke.left, thick: false, count: 0 };
      lines.push(line);
    }
    line.count++;
    line.x = stroke.right;
    line.thick = stroke.right - stroke.left - 1 >= s * 0.3;
  }
  for (const line of lines) {
    // A repeat has a second or thick stroke. Dots beside a single line belong to a chord.
    line.dots = (line.thick || line.count > 1) && group.some(st => {
      for (const side of [-1, 1]) {
        for (let d = Math.round(0.32 * s); d <= 1.45 * s; d++) {
          const x = (side < 0 ? line.left : line.x) + side * d;
          if (x < left || x > right) continue;
          if (vertical(page, x, st.local[x], st.local[x] + 4 * s) > 0.9) continue;
          const dot = n => {
            let hits = 0;
            const y = Math.round(st.local[x] + n * st.space);
            for (let j = -Math.round(s * 0.2); j <= Math.round(s * 0.2); j++) hits += ink[(y + j) * w + x];
            return hits >= 0.2 * s;
          };
          if (dot(1.5) && dot(2.5)) return true;
        }
      }
      return false;
    });
  }
  return lines;
}

// Follow the instrument whose bar lines cross several staves. With solo staves only,
// a bar line has to line up in half of them.
function systemLines(page, group, notes, bands, split) {
  const pick = (rows, part) => part.map(i => rows[i]);
  const lead = split.filter(part => part.length > 1);
  const chosen = lead.length ? lead : split;
  const found = chosen.map(part => barLines(page, pick(group, part), pick(notes, part), pick(bands, part)));
  if (found.length === 1) return found[0];
  const near = 0.6 * group[0].space;
  const need = Math.max(2, Math.ceil(found.length / 2));
  const lines = [];
  for (const line of found.flat().sort((a, b) => a.x - b.x)) {
    if (lines.length && line.x - lines.at(-1).x <= near) continue;
    const same = found.map(row => row.find(other => Math.abs(other.x - line.x) <= near)).filter(Boolean);
    if (same.length < need) continue;
    lines.push({ left: Math.min(...same.map(l => l.left)), x: Math.max(...same.map(l => l.x)),
      thick: same.some(l => l.thick), count: Math.max(...same.map(l => l.count)), dots: same.some(l => l.dots) });
  }
  return lines;
}

function readSystem(page, group, all) {
  const left = Math.min(...group.map(st => st.left));
  const right = Math.max(...group.map(st => st.right));
  const space = median(group.map(st => st.space));
  const bands = group.map(st => symbols(page, st));
  const headers = group.map((st, i) => header(page, group, st, bands[i], all[i]));
  const first = Math.min(...headers.map(h => h.first));
  let headerEnd = Math.min(first, Math.max(...headers.map(h => h.end)));
  const split = parts(page, group);
  const lines = systemLines(page, group, all, bands, split);
  const edges = [];
  for (const line of lines) {
    if ((line.x < first || line.dots && line.count > 1) && (line.x <= headerEnd + 1.8 * space ||
        (!edges.length && line.dots && line.x < left + 12 * space &&
          !all.some(row => row.some(n => n.x > headerEnd && n.x < line.left))))) {
      headerEnd = Math.max(headerEnd, Math.round(line.x + space * (line.dots ? 1.4 : 0.3)));
    } else edges.push(line);
  }
  let last = edges.at(-1);
  const remaining = right - (last?.x ?? headerEnd);
  const widths = edges.map((e, i) => e.x - (edges[i - 1]?.x ?? headerEnd));
  function trailingNote() {
    return all.some((row, i) => row.some(n => n.x > last.x + space &&
      !bands[i].some(b => b.left <= n.x && b.right >= n.x && b.ink > space * space)));
  }
  if (!last || remaining > space * 2 && (remaining >= median(widths) * 0.75 || trailingNote())) {
    last = { x: right };
    edges.push(last);
  }
  const bars = edges.map((e, i) => ({ x0: edges[i - 1]?.x ?? headerEnd, x1: e.x }));
  const notes = all.map(row => row.filter(n => n.x >= headerEnd && n.x < last.x &&
    !edges.some(e => e.count > 1 && n.x >= e.left - space * 0.3 && n.x <= e.x + space * 0.3)));
  const rests = notes.map((row, i) => bars.map(({ x0, x1 }, k) => {
    const edge = edges[k];
    const start = x0 + (edges[k - 1]?.dots ? 1.4 : 0.3) * space;
    const end = (edge.left ?? x1) - (edge.dots ? 1.4 : 0.3) * space;
    return evidence(page, group[i], bands[i], row, start, end);
  }));
  const blank = notes.map((row, i) => bars.map(({ x0, x1 }, k) => {
    if (row.some(n => n.x >= x0 && n.x < x1)) return false;
    const signs = rests[i][k];
    const width = x1 - x0;
    return !signs.some(r => r.whole && Math.abs(r.x - (x0 + x1) / 2) <= width / 4) &&
      (signs.length < 2 || !explains(signs, x0, x1, width * 0.3, width * 0.6));
  }));
  const staves = group.map(({ top, bottom }) => ({ top, bottom }));
  const ending = last.count >= 2 && last.thick && !last.dots;
  const clef = bands.some(row => row.some(b => b.left < left + 3.5 * space &&
    b.right > left + space && b.ink > 0.5 * space * space));
  const bar = lines.some(l => l.x > headerEnd);
  const onset = notes.some(row => row.length);
  if (!clef || !bar && !onset) return null;
  // A decorative border with a flourish can look like a solitary staff and clef.
  if (staves.length === 1 && bars.length === 1 && !onset && !rests[0][0].length) return null;
  const lead = split.filter(part => part.length > 1);
  const hands = lead.length === 1 ? lead[0] : group.map((_, i) => i);
  const system = { page: 0, left, right, space, headerEnd, staves, bars, notes, blank, hands, ending };
  return { system, rests };
}

function crop({ ink, w, h }, systems) {
  const rows = new Int32Array(h);
  const left = Math.max(0, Math.floor(Math.min(...systems.map(s => s.left - s.space * 3))));
  const right = Math.min(w, Math.ceil(Math.max(...systems.map(s => s.right + s.space * 2))));
  for (let y = 0; y < h; y++) {
    for (let p = y * w + left; p < y * w + right; p++) rows[y] += ink[p];
  }

  function quiet(a, b) {
    const center = (a + b) / 2;
    let best = Math.round(center);
    for (let y = Math.ceil(a); y < b; y++) {
      if (rows[y] < rows[best] || rows[y] === rows[best] && Math.abs(y - center) < Math.abs(best - center)) best = y;
    }
    return best;
  }

  // Walk out from the music. Small isolated bands at the paper edge are running text.
  function extent(start, step, limit, space, outer) {
    let end = start;
    for (let y = Math.round(start); (limit - y) * step > 0; y += step) {
      if (rows[y] < 0.25 * space) continue;
      const first = y;
      while ((limit - y) * step > 0 && rows[y] >= 0.25 * space) y += step;
      const small = Math.abs(y - first) < space * 2;
      const edge = step < 0 ? first < h * 0.12 : first > h * 0.9;
      if (!(outer && small && edge && Math.abs(first - end) > space * 2)) end = y;
    }
    return Math.round(end + step * space);
  }
  let split = 0;
  systems.forEach((s, i) => {
    const top = s.staves[0].top, bottom = s.staves.at(-1).bottom;
    const next = systems[i + 1];
    s.top = Math.max(split, extent(top, -1, split, s.space, !i));
    split = next ? quiet(bottom + s.space, next.staves[0].top - next.space) : h;
    s.bottom = Math.min(split, extent(bottom, 1, split, s.space, !next));
  });
}

// Five-line strips outside every crop, or like a staff but not part of its line, mean
// that some music was not understood.
function missesMusic({ strips, w }, systems) {
  const seen = ({ top, space, x }) => systems.some(s => top >= s.top - space && top + 4 * space <= s.bottom + space &&
    x >= s.left - 2 * s.space - w / 24 && x <= s.right + 2 * s.space + w / 24 &&
    (Math.abs(space / s.space - 1) > 0.15 || s.staves.some(st => Math.abs(st.top - top) < 4.6 * space)));
  return strips.some(points => {
    const lost = points.filter(point => !seen(point));
    return points.length > 5 && lost.length > 1 || lost.some((point, i) => lost[i + 2]?.x - point.x < w / 9);
  });
}

export function readPage(gray) {
  let page = prepare(gray);
  let groups = groupStaves(page);
  // A bowed staff can have a long sloping middle but level ends.
  if (groups.length) {
    const slope = median(groups.flat().map(({ local, left, right }) => (local[right] - local[left]) / (right - left)));
    const correction = Math.atan(slope) * 180 / Math.PI;
    if (Math.abs(correction) > 0.1) {
      page = prepare(gray, page.tilt + correction);
      groups = groupStaves(page);
    }
  }
  const notes = groups.map(group => group.map((st, i) => heads(page, st, group[i - 1], group[i + 1])));
  page.head = headSize(page, groups, notes);
  const readings = groups.map((group, i) => readSystem(page, group, notes[i])).filter(Boolean);
  const systems = readings.map(r => r.system);
  blockGaps(systems, readings.map(r => r.rests));
  if (systems.length) crop(page, systems);
  const result = { kind: page.kind, tilt: page.tilt, width: page.w, height: page.h };
  // Ornaments and hatching pass for staves now and then, but rarely for music.
  const picture = groups.length > 1 && systems.length <= groups.length / 2;
  if (picture) return { ...result, systems: [] };
  if (missesMusic(page, systems)) return { ...result, systems: [], ...systems.length && { partial: true } };
  return { ...result, systems };
}
