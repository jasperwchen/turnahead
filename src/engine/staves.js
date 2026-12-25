export function median(values) {
  return values.sort((a, b) => a - b)[values.length >> 1];
}

function strip({ ink, w, h }, left, right) {
  const profile = new Int32Array(h);
  for (let y = 0; y < h; y++) {
    let count = 0;
    for (let p = y * w + left; p < y * w + right; p++) count += ink[p];
    profile[y] = count;
  }
  const peaks = [];
  for (let y = 0; y < h; y++) {
    if (profile[y] < (right - left) * 0.42) continue;
    let sum = 0, weight = 0;
    while (y < h && profile[y] >= (right - left) * 0.42) {
      sum += profile[y] * y;
      weight += profile[y++];
    }
    peaks.push(sum / weight);
  }
  const groups = [];
  for (let i = 0; i + 4 < peaks.length; i++) {
    const top = peaks[i];
    for (let j = i + 4; j < peaks.length; j++) {
      const space = (peaks[j] - top) / 4;
      if (space > w / 44) break;
      if (space < w / 245) continue;
      let k = i + 1;
      for (let n = 1; n < 4; n++) {
        const target = top + space * n;
        while (peaks[k] < target - space * 0.24) k++;
        if (peaks[k] > target + space * 0.24) break;
        if (n === 3) groups.push({ top, space, x: (left + right) / 2 });
      }
    }
  }
  return groups;
}

function trace({ ink, w }, points) {
  const top = median(points.map(p => p.top));
  const space = median(points.map(p => p.space));
  const bottom = top + 4 * space;
  const local = new Float32Array(w);
  const hits = new Uint8Array(w);
  const radius = Math.max(1, Math.round(space * 0.19));
  let j = 0;
  for (let x = 0; x < w; x++) {
    while (j + 1 < points.length && points[j + 1].x < x) j++;
    const a = points[Math.min(j, points.length - 2)], b = points[Math.min(j + 1, points.length - 1)];
    const t = Math.max(-1, Math.min(2, (x - a.x) / (b.x - a.x)));
    local[x] = a.top + t * (b.top - a.top);
    let count = 0;
    for (let n = 0; n < 5; n++) {
      const y = Math.round(local[x] + n * space);
      for (let d = -radius; d <= radius; d++) {
        if (ink[(y + d) * w + x]) {
          count++;
          break;
        }
      }
    }
    hits[x] = Number(count >= 4);
  }
  const window = Math.round(space * 6);
  let count = 0, left = w, right = 0;
  for (let x = 0; x < w; x++) {
    count += hits[x] - (x >= window ? hits[x - window] : 0);
    if (count > window * 0.78) {
      left = Math.min(left, Math.max(0, x - window + 1));
      right = x;
    }
  }
  const run = Math.ceil(space);
  while (left < w && hits.subarray(left, left + run).includes(0)) left++;
  while (right && hits.subarray(right - run + 1, right + 1).includes(0)) right--;
  return { top, bottom, space, local, left, right };
}

function findStaves(page) {
  const tracks = [];
  page.strips = tracks;
  const step = Math.max(1, Math.round(page.w / 24));
  for (let left = 0; left + step <= page.w; left += step) {
    for (const point of strip(page, left, left + step)) {
      const track = tracks.find(points => {
        const last = points.at(-1);
        return last.x < point.x && Math.abs(last.space - point.space) < point.space * 0.15
          && Math.abs(last.top - point.top) < point.space * 0.65;
      });
      if (track) track.push(point);
      else tracks.push([point]);
    }
  }
  const staves = [];
  for (const points of tracks.sort((a, b) => b.length - a.length)) {
    if (points.length < 6) break;
    const staff = trace(page, points);
    if (staff.right - staff.left < page.w * 0.28) continue;
    if (staves.some(s => s.top <= staff.bottom && staff.top <= s.bottom)) continue;
    staves.push(staff);
  }
  // Music often ends with a short line, below the others and in line with them.
  const full = [...staves];
  for (const points of tracks) {
    if (points.length < 3) break;
    const staff = trace(page, points);
    if (staff.right - staff.left < page.w * 0.09) continue;
    if (staves.some(s => s.top <= staff.bottom && staff.top <= s.bottom) || full.some(s => s.top > staff.top)) continue;
    if (!full.some(s => Math.abs(s.left - staff.left) < 1.5 * s.space && Math.abs(s.space - staff.space) < 0.1 * s.space)) continue;
    staves.push(staff);
  }
  for (const staff of staves) {
    const { right, local, space } = staff;
    const limit = Math.min(page.w - 1, right + 3.6 * space);
    for (let x = right + 1; x <= limit; x++) {
      const top = local[x];
      if (vertical(page, x, top, top + 4 * space) > 0.86 &&
          vertical(page, x, top - 2 * space, top - 0.5 * space) < 0.6) staff.right = x;
    }
  }
  return staves.sort((a, b) => a.top - b.top);
}

export function vertical({ ink, w }, x, from, to) {
  let hits = 0;
  const start = Math.round(from), end = Math.round(to);
  for (let y = start; y <= end; y++) {
    const p = y * w + x;
    hits += ink[p] | ink[p - 1] | ink[p + 1];
  }
  return hits / (end - start + 1);
}

// Track connected ink only in the brace margin. Reject straight edges and
// strokes continuing past either end of the proposed system.
function brace({ ink, w, h }, a, b) {
  const s = a.space;
  const right = Math.min(a.left, b.left) - Math.ceil(0.2 * s);
  const left = Math.max(0, Math.round(right - 3 * s));
  if (right <= left) return false;
  const top = a.local[right], bottom = b.local[right] + 4 * b.space;
  const start = Math.max(0, Math.round(top - s)), end = Math.min(h, Math.round(bottom + s));
  const seen = new Uint8Array((end - start) * (right - left));
  for (let y = start; y < top + s; y++) {
    for (let x = left; x < right; x++) {
      if (!ink[y * w + x] || seen[(y - start) * (right - left) + x - left]) continue;
      const queue = [y * w + x];
      seen[(y - start) * (right - left) + x - left] = 1;
      let last = y;
      const centers = new Float32Array(end - start);
      const counts = new Uint16Array(end - start);
      for (let i = 0; i < queue.length; i++) {
        const p = queue[i], u = p % w, v = Math.floor(p / w);
        last = Math.max(last, v);
        centers[v - start] += u;
        counts[v - start]++;
        for (let j = Math.max(start, v - 1); j <= Math.min(end - 1, v + 1); j++) {
          for (let k = Math.max(left, u - 1); k <= Math.min(right - 1, u + 1); k++) {
            const q = (j - start) * (right - left) + k - left;
            if (seen[q] || !ink[j * w + k]) continue;
            seen[q] = 1;
            queue.push(j * w + k);
          }
        }
      }
      if (Math.abs(y - top) > 0.8 * s || Math.abs(last - bottom) > 0.8 * s ||
          queue.length > (last - y) * s * 0.65) continue;
      const at = row => centers[row - start] / counts[row - start];
      const slope = (at(last) - at(y)) / (last - y);
      for (let row = y + 1; row < last; row++) {
        if (Math.abs(at(row) - at(y) - slope * (row - y)) > 0.35 * s) return true;
      }
    }
  }
  return false;
}

function barStrokes(page, staff) {
  const { left, right, space: s, local } = staff;
  const strokes = [];
  for (let x = left; x <= right; x++) {
    const top = local[x], bottom = top + 4 * s;
    if (vertical(page, x, top, bottom) < 0.93) continue;
    const start = x;
    while (x < right && vertical(page, x + 1, top, bottom) >= 0.93) x++;
    const center = Math.round((start + x) / 2);
    // A short overhang is a stem. A bar may run all the way into another staff.
    if (vertical(page, center, top - 0.45 * s, top) > 0.9 &&
        vertical(page, center, top - 1.6 * s, top) < 0.9) continue;
    if (center > left + s && center < right - s) {
      if (center < left + 3 * s) continue;
      let head = false;
      for (const side of [-1, 1]) {
        const u = center + Math.round(side * s * 0.55);
        let length = 0;
        for (let y = Math.round(top - s); y <= bottom + s; y++) {
          length = page.ink[y * page.w + u] ? length + 1 : 0;
          if (length > 0.55 * s) head = true;
        }
      }
      if (head) continue;
    }
    strokes.push(center);
  }
  return strokes;
}

// Share of rows with a thin stroke near x. Text and shadows are wider or broken.
function edgeInk({ ink, w, h }, x0, x1, from, to, space) {
  const left = Math.max(1, Math.round(x0)), right = Math.min(w - 2, Math.round(x1));
  let hits = 0, rows = 0;
  for (let y = Math.round(from); y <= to; y++, rows++) {
    if (y < 0 || y >= h) continue;
    for (let x = left; x <= right; x++) {
      if (!ink[y * w + x]) continue;
      let end = x;
      while (end + 1 < w && ink[y * w + end + 1]) end++;
      let start = x;
      while (start > 0 && ink[y * w + start - 1]) start--;
      if (end - start < 0.6 * space) {
        hits++;
        break;
      }
      x = end;
    }
  }
  return rows ? hits / rows : 0;
}

// A thin line down the left edge joins the staves that sound together.
function joinedAtEdge(page, a, b) {
  const s = Math.min(a.space, b.space);
  if (b.space / a.space < 0.6 || b.space / a.space > 1.67 || Math.abs(a.left - b.left) > 1.2 * s) return false;
  const x0 = Math.min(a.left, b.left) - 0.5 * s, x1 = Math.max(a.left, b.left) + 0.5 * s;
  return edgeInk(page, x0, x1, a.local[a.left] + 4 * a.space, b.local[b.left], s) >= 0.82;
}

// A page border or binding edge runs on past the staves. The line of a system stops.
function dropBorders(page, staves, gaps) {
  for (let i = 0; i < gaps.length; i++) {
    if (!gaps[i].edge) continue;
    let end = i;
    while (gaps[end + 1]?.edge) end++;
    const a = staves[i], b = staves[end + 1], s = a.space;
    const past = (staff, from, to) => edgeInk(page, staff.left - 0.5 * s, staff.left + 0.5 * s, from, to, s) > 0.8;
    const top = a.local[a.left], bottom = b.local[b.left] + 4 * b.space;
    if (past(a, top - 1.8 * s, top - 0.7 * s) && past(b, bottom + 0.7 * s, bottom + 1.8 * s)) {
      for (let k = i; k <= end; k++) gaps[k].edge = false;
    }
    i = end;
  }
}

function gapEvidence(page, a, b) {
  const g = (b.top - a.bottom) / a.space;
  const overlap = Math.min(a.right, b.right) - Math.max(a.left, b.left);
  if (Math.abs(a.space - b.space) > a.space * 0.2 ||
      overlap < 0.75 * Math.max(a.right - a.left, b.right - b.left)) return { g, c: 0, b: 0, incompatible: true };
  const bars = barStrokes(page, a);
  const connected = bars.filter(x => x >= b.left - 1 && x <= b.right + 1 &&
    vertical(page, x, a.local[x] + 4 * a.space, b.local[x]) >= 0.9 &&
    vertical(page, x, b.local[x], b.local[x] + 4 * b.space) >= 0.9);
  return { g, c: connected.length / Math.max(1, bars.length), b: Number(brace(page, a, b)) };
}

function mean(gaps, key) {
  return gaps.reduce((sum, gap) => sum + gap[key], 0) / Math.max(1, gaps.length);
}

function uniformSize(gaps) {
  let size = 1, score = 0.2;
  for (const k of [2, 3, 4]) {
    if ((gaps.length + 1) % k) continue;
    const inner = gaps.filter((_, i) => (i + 1) % k);
    const outer = gaps.filter((_, i) => (i + 1) % k === 0);
    // A torn or faded pair follows the page's pattern when most pairs are certain.
    const certain = inner.filter(gap => gap.c >= 0.6).length / inner.length;
    if (certain < 0.6 && inner.some(gap => gap.incompatible)) continue;
    const outside = mean(outer, 'g');
    if (certain > 0 && certain < 0.6 &&
        inner.some(gap => gap.c < 0.3 && !gap.b && gap.g + 1.5 >= outside)) continue;
    const spacing = outer.length ? (outside - mean(inner, 'g')) / 9 : 0;
    const value = mean(inner, 'c') - mean(outer, 'c') + Math.max(-0.45, Math.min(0.45, spacing))
      + 0.22 * (mean(inner, 'b') - mean(outer, 'b'));
    if (value > score + (size === 2 ? 0.05 : 0)) {
      score = value;
      size = k;
    }
  }
  // Strong connections across a proposed break indicate mixed instrumentation
  // or a missing staff. Don't propagate the resulting offset down the page.
  if (gaps.some((gap, i) => (i + 1) % size === 0 && gap.c >= 0.6)) return 0;
  if (size === 1 && gaps.some(gap => gap.c >= 0.3)) return 0;
  return size;
}

function split(staves, joined) {
  const groups = [];
  staves.forEach((staff, i) => {
    if (i && joined(i - 1)) groups.at(-1).push(staff);
    else groups.push([staff]);
  });
  return groups;
}

export function groupStaves(page) {
  const staves = findStaves(page);
  const gaps = staves.slice(1).map((b, i) => ({ ...gapEvidence(page, staves[i], b), edge: joinedAtEdge(page, staves[i], b) }));
  dropBorders(page, staves, gaps);
  const direct = split(staves, i => gaps[i].edge || gaps[i].c >= 0.6);
  // A lone staff among larger groups may only have lost its edge to wear.
  if (gaps.some(gap => gap.edge) && direct.every(group => group.length > 1)) return direct;

  for (const gap of gaps) if (gap.edge) Object.assign(gap, { c: 1, incompatible: false });
  const size = uniformSize(gaps);
  return split(staves, i => {
    const gap = gaps[i];
    const smaller = gap.g + 1.5 < Math.min(gaps[i - 1]?.g ?? Infinity, gaps[i + 1]?.g ?? Infinity);
    return size ? (i + 1) % size !== 0 : gap.c >= 0.6 || gap.c >= 0.3 && smaller;
  });
}

// Count the lines that run unbroken from the top of one staff to the bottom of the next.
function sharedLines(page, a, b) {
  let count = 0, last = -Infinity;
  for (let x = Math.round(a.left + 3 * a.space); x < Math.min(a.right, b.right) - a.space; x++) {
    if (vertical(page, x, a.local[x], b.local[x] + 4 * b.space) < 0.95) continue;
    if (x - last > 1.6 * a.space) count++;
    last = x;
  }
  return count;
}

// Bar lines run through the staves of one instrument and stop between instruments.
export function parts(page, group) {
  if (group.length < 3) return [group.map((_, i) => i)];
  const shared = group.slice(1).map((b, i) => sharedLines(page, group[i], b));
  const most = Math.max(...shared);
  return split(group.map((_, i) => i), i => shared[i] > 0 && shared[i] >= 0.3 * most);
}
