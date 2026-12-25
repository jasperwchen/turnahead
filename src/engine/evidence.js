function enclosesHole(mask, width, space) {
  for (let p = 0; p < mask.length; p++) {
    if (mask[p]) continue;
    const queue = [p];
    mask[p] = 1;
    let outside = false;
    for (let i = 0; i < queue.length; i++) {
      const q = queue[i];
      if (q % width === 0 || q % width === width - 1 || q < width || q >= mask.length - width) outside = true;
      for (const n of [q - 1, q + 1, q - width, q + width]) {
        if (mask[n] === 0) {
          queue.push(n);
          mask[n] = 1;
        }
      }
    }
    if (!outside && queue.length > space * space * 0.035) return true;
  }
  return false;
}

// Inspect ink away from the five ruled lines. Keep nearby fragments together
// so a break where a line was removed doesn't split a rest into several signs.
// Height, in spaces, of the tallest solid block 0.75 spaces wide in a band.
function block({ ink, w }, { space: s, local }, left, right) {
  const width = Math.round(0.75 * s);
  const heights = new Uint16Array(right - left + 1);
  let best = 0;
  for (let j = -Math.round(s); j <= 5 * s; j++) {
    for (let x = left; x + width - 1 <= right; x++) {
      const p = (Math.round(local[x]) + j) * w + x;
      let k = 0;
      while (k < width && ink[p + k]) k++;
      heights[x - left] = k === width ? heights[x - left] + 1 : 0;
      best = Math.max(best, heights[x - left]);
    }
  }
  return best / s;
}

// Print weight differs between scans, so the page's own note heads set the scale.
export function headSize(page, groups, notes) {
  const sizes = groups.flatMap((group, i) => group.flatMap((staff, k) => notes[i][k].filter(n => !n.held)
    .map(n => block(page, staff, Math.round(n.x - 0.8 * staff.space), Math.round(n.x + 0.8 * staff.space)))));
  return sizes.sort((a, b) => a - b)[Math.floor(sizes.length / 4)] ?? 0.8;
}

function shape(page, staff, band) {
  const { ink, w } = page;
  const { space: s, local } = staff;
  const { left, right } = band;
  const width = right - left + 1;
  const rows = [];
  let top = 4, bottom = 0, area = 0;
  const mask = new Uint8Array(width * Math.ceil(4 * s + 1));
  for (let j = 0; j <= 4 * s; j++) {
    const h = j / s;
    const line = Math.abs(h - Math.round(h));
    const base = (Math.round(local[left]) + j) * w;
    if (line < 0.17 || line < 0.28 && (ink[base + left - 2] || ink[base + right + 2])) continue;
    let lo = width, hi = -1, count = 0;
    for (let k = 0; k < width; k++) {
      const x = left + k;
      if (!ink[(Math.round(local[x]) + j) * w + x]) continue;
      mask[j * width + k] = 1;
      lo = Math.min(lo, k);
      hi = k;
      count++;
    }
    if (!count || count < 0.16 * width) continue;
    top = Math.min(top, h);
    bottom = h;
    area += count;
    rows.push({ h, center: (lo + hi) / (2 * s), width: count / s });
  }
  const height = bottom - top + 1 / s;
  const wide = width / s;
  const solid = area >= 0.65 * width * rows.length;
  // A rest touches one line and leaves paper visible toward the other.
  const center = (left + right) >> 1;
  const light = h => page.data[Math.round(local[center] + h * s) * w + center] > 145;
  const bar = wide >= 0.85 && wide <= 1.8 && height >= 0.16 && height <= 0.68 && solid &&
    (top >= 1 && top <= 1.34 && bottom <= 1.72 && light(1.73) ||
      bottom >= 1.66 && bottom < 2 && top >= 1.28 && light(1.27));
  const compact = wide >= 0.55 && wide <= 1.8 && area >= 0.17 * s * s;
  if (!compact || enclosesHole(mask, width, s)) return { compact, rest: false };
  if (bar) return { compact, rest: true, whole: light(1.73) };
  if (height < 1.25 || height > 3.65) return { compact, rest: false };

  const upper = rows.filter(row => row.h < top + height * 0.55);
  const lower = rows.filter(row => row.h > bottom - height * 0.25);
  const bulb = upper.some(row => row.width > 0.35 && row.center < wide * 0.65);
  const tail = lower.some(row => row.width < 0.36 && row.center < wide * 0.58) &&
    upper.some(row => row.center > wide * 0.55);
  const middle = rows.filter(row => row.h > top + height * 0.25 && row.h < bottom - height * 0.22);
  const centers = middle.map(row => row.center);
  const zigzag = height >= 1.82 && wide <= 1.52 &&
    Math.max(...centers) - Math.min(...centers) > 0.22 &&
    lower.some(row => row.width > 0.27);
  // A note whose stem has faded has a similar outline, but a solid head.
  return { compact, rest: (zigzag || bulb && tail) && block(page, staff, left, right) < 0.68 * page.head };
}

function stems({ data, w }, { local, space: s }, start, end) {
  const out = [];
  const limit = Math.round(s * (s < 10 ? 0.35 : 0.3));
  for (let x = start; x < end; x++) {
    const top = local[x];
    let run = 0, thin = 0;
    for (let y = Math.round(top - 1.9 * s); y <= top + 5.9 * s; y++) {
      const p = y * w + x;
      if (data[p] >= 145) {
        run = thin = 0;
        continue;
      }
      let a = p, b = p;
      while (p - a < limit && data[a - 1] < 145) a--;
      while (b - a < limit && data[b + 1] < 145) b++;
      if (b - a + 1 <= limit) thin++;
      if (++run >= s * 2 && thin > run * 0.55) {
        if (!out.length || x - out.at(-1) > 0.4 * s) out.push(x);
        break;
      }
    }
  }
  return out;
}

function reachesOutside({ ink, w }, { local, space: s }, band) {
  // Advance one row at a time so a slanted stroke can cross the outer
  // rule without following the rule sideways to unrelated ink.
  for (const side of [-1, 1]) {
    const edge = local[(band.left + band.right) >> 1] + (side > 0 ? 4 * s : 0);
    const start = Math.round(edge - side * 0.2 * s);
    let pixels = [];
    for (let x = band.left; x <= band.right; x++) {
      const p = start * w + x;
      if (ink[p]) pixels.push(p);
    }
    for (let y = start; pixels.length && (y - edge) * side < 0.35 * s; y += side) {
      const next = [];
      for (const p of pixels) {
        const q = p + side * w;
        for (let i = q - 1; i <= q + 1; i++) {
          if (ink[i] && (!next.length || i > next.at(-1))) next.push(i);
        }
      }
      pixels = next;
    }
    if (pixels.length) return true;
  }
  return false;
}

// Several bars of rest in one: a flat bar on the middle line with short end strokes.
// A beam looks similar, but its stems leave the middle of the staff.
function longRest({ ink, w }, { space: s, local }, { left, right }) {
  const inset = Math.round(0.5 * s);
  if (right - left < 3 * s) return false;
  const row = (h, shade, from, to) => {
    for (let x = from; x <= to; x++) if (ink[Math.round(local[x] + h * s) * w + x] !== shade) return false;
    return true;
  };
  return [1.8, 2.2].every(h => row(h, 1, left + inset, right - inset)) &&
    [1.3, 2.7].every(h => row(h, 0, left + inset, right - inset)) &&
    [0.5, 3.5].every(h => row(h, 0, left, right));
}

export function evidence(page, staff, bands, notes, start, end) {
  const s = staff.space;
  const rest = [], known = [];
  const verticals = stems(page, staff, Math.ceil(start), Math.floor(end));
  const nearNote = x => notes.some(n => Math.abs(n.x - x) <= 1.1 * s);
  for (const b of bands) {
    if (b.left <= start || b.right >= end) continue;
    const x = (b.left + b.right) / 2;
    if (longRest(page, staff, b)) {
      // The number above it can look like an open note.
      const number = notes.findIndex(n => Math.abs(n.x - x) < s);
      if (number >= 0) notes.splice(number, 1);
      rest.push({ x, whole: true });
      known.push(b);
      continue;
    }
    if (b.right - b.left > 1.9 * s) continue;
    if (nearNote(x)) continue;
    if (notes.some(n => n.x > b.right && n.x - b.right < 1.35 * s)) {
      known.push(b);
      continue;
    }
    const mark = shape(page, staff, b);
    if (mark.rest && !verticals.some(v => Math.abs(x - v) < 1.1 * s) && !reachesOutside(page, staff, b)) {
      rest.push({ x, whole: mark.whole });
    } else if (mark.compact) notes.push({ x, held: false });
  }
  for (const x of verticals) {
    if (known.some(b => b.left <= x && x <= b.right)) continue;
    if (!nearNote(x)) notes.push({ x, held: false });
  }
  notes.sort((a, b) => a.x - b.x);
  return rest;
}
