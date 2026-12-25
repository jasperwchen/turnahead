import { vertical } from './staves.js';

function template(rx, ry, slope, inner = 0) {
  const points = [];
  for (let j = -4; j <= 4; j++) {
    for (let i = -4; i <= 4; i++) {
      const r = (i * i + j * j) / 16;
      if (r <= 1 && r >= inner) points.push([i * rx / 4, (j * ry - i * slope) / 4]);
    }
  }
  return points;
}

const solid = template(0.53, 0.36, 0.14);
const hole = template(0.32, 0.16, 0.10);
const ring = template(0.61, 0.42, 0.13, 0.58);
const whole = Array.from({ length: 20 }, (_, i) => {
  const angle = i * Math.PI / 10;
  return [0.66 * Math.cos(angle), 0.37 * Math.sin(angle)];
});

function offsets(points, w, space) {
  return points.map(([dx, dy]) => Math.round(dy * space) * w + Math.round(dx * space));
}

function density(ink, p, mask) {
  let hits = 0;
  for (const offset of mask) hits += ink[p + offset] || 0;
  return hits / mask.length;
}

function stem(page, x, y, s) {
  for (let d = Math.round(0.42 * s); d <= 0.8 * s; d++) {
    if (vertical(page, x + d, y - s * 2.55, y) >= 0.93 ||
        vertical(page, x - d, y, y + s * 2.55) >= 0.93) return true;
  }
  return false;
}

function onBeam(ink, w, x, y, top, s) {
  for (let j = -0.5; j <= 0.5; j += 0.125) {
    const row = Math.round(y + j * s);
    const pitch = (row - top) / s;
    if (pitch > -0.2 && pitch < 4.2 && Math.abs(pitch - Math.round(pitch)) < 0.2) continue;
    for (const sign of [-1, 1]) {
      let hits = 0;
      for (let k = 8; k <= 14; k++) hits += ink[row * w + x + sign * Math.round(k * s / 9)];
      if (hits === 7) return true;
    }
  }
  return false;
}

// Measure white runs inside the rim. A ruled line may split one hole in two.
function enclosed(page, x, y, s) {
  const { ink, w } = page;
  const rows = Math.round(s * 0.35);
  let widest = 0, count = 0;
  for (let j = -rows; j <= rows; j++) {
    const p = (y + j) * w + x;
    if (ink[p]) continue;
    let a = 1, b = 1;
    while (a <= s * 0.65 && !ink[p - a]) a++;
    while (b <= s * 0.65 && !ink[p + b]) b++;
    if (a > s * 0.65 || b > s * 0.65) return false;
    const width = (a + b - 1) / s;
    if (width > 1 || !ink[p - a - 1] || !ink[p + b + 1]) continue;
    widest = Math.max(widest, width);
    count++;
  }
  if (widest < 0.38 || count < s * 0.15 || count > s * 0.68) return false;
  const cap = Math.round(s * 0.4) * w;
  return ink[y * w + x - cap] && ink[y * w + x + cap];
}

export function heads(page, staff, above, below) {
  const { w, ink } = page;
  const { left, right, space: s, local } = staff;
  const inside = offsets(solid, w, s);
  const center = offsets(hole, w, s);
  const rim = offsets(ring, w, s);
  const wide = offsets(whole, w, s);
  const results = [];
  const side = Math.round(0.47 * s), rise = Math.round(0.12 * s) * w;
  const edge = Math.round(0.35 * s) * w;
  function open(p) {
    if (!ink[p - edge] || !ink[p + edge]) return false;
    let light = 0;
    for (const d of center) if (page.data[p + d] > 95) light++;
    if (light < center.length * 0.11) return false;
    if (ink[p + side - rise] && ink[p - side + rise] && density(ink, p, rim) >= 0.78) return true;
    return density(ink, p, wide) >= 0.9;
  }
  const step = Math.max(1, Math.floor(s * 0.12));
  const radius = Math.round(s * 0.14);
  for (let x = Math.round(left + s * 3); x < right - s * 0.5; x += step) {
    const top = local[x];
    const lo = above ? (above.local[x] + 4 * above.space + top) / 2 : top - 4.5 * s;
    const hi = below ? (below.local[x] + top + 4 * s) / 2 : top + 8.5 * s;
    for (let n = -9; n <= 17; n++) {
      const pitch = Math.round(top + n * s / 2);
      if (pitch < lo || pitch >= hi) continue;
      for (let delta = 0; delta <= 2 * radius; delta++) {
        const y = pitch + (delta % 2 ? (delta + 1) / 2 : -delta / 2);
        const p = y * w + x;
        if (!ink[p] && !ink[p - edge]) continue;
        const held = open(p) || delta === 0 && stem(page, x, y, s) && enclosed(page, x, y, s);
        if (!held) {
          if (!ink[p] || density(ink, p, inside) <= 0.94 || !stem(page, x, y, s)) continue;
          // A beam meeting a stem also has a solid center, but continues sideways.
          const d = Math.round(s * 0.96);
          const row = Math.round(0.24 * s) * w;
          if ([p - d, p + d].some(q => ink[q] && ink[q - row] && ink[q + row])) continue;
        } else if (!stem(page, x, y, s) && (n < -2 || n > 10 || density(ink, p, wide) < 0.9)) continue;
        if (onBeam(ink, w, x, y, top, s)) continue;
        const last = results.at(-1);
        if (last && x - last.start <= s * 1.05) {
          last.end = x;
          last.open += Number(held);
          last.count++;
        } else {
          results.push({ start: x, end: x, open: Number(held), count: 1 });
        }
        break;
      }
    }
  }
  return results.map(r => ({ x: (r.start + r.end) / 2, held: r.open * 2 >= r.count }));
}

// Profile only the ink between the ruled lines.
export function symbols({ ink, w }, staff) {
  const { left, right, space: s, local } = staff;
  const bands = [];
  for (let x = left; x <= right; x++) {
    let hits = 0;
    for (let n = 0; n < 4; n++) {
      const end = local[x] + (n + 0.8) * s;
      for (let y = Math.ceil(local[x] + (n + 0.2) * s); y <= end; y++) hits += ink[y * w + x];
    }
    if (hits < 0.17 * s) continue;
    const last = bands.at(-1);
    if (last && x - last.right <= s * 0.26 + 1) {
      last.right = x;
      last.ink += hits;
    } else bands.push({ left: x, right: x, ink: hits });
  }
  return bands;
}

function longestRun({ ink, w }, staff, band) {
  const { space: s, local } = staff;
  let best = { length: 0 };
  let first = Infinity, last = -Infinity;
  for (let x = band.left; x <= band.right; x++) {
    const top = local[x];
    let start = Math.round(top - 2 * s);
    for (let y = start; y <= top + 6 * s; y++) {
      if (!ink[y * w + x]) {
        start = y + 1;
        continue;
      }
      const pitch = (y - top) / s;
      if (pitch > 0 && pitch < 4 && Math.abs(pitch - Math.round(pitch)) > 0.2) {
        first = Math.min(first, pitch);
        last = Math.max(last, pitch);
      }
      if (y - start <= best.length * s) continue;
      best = { x, length: (y - start) / s, top: (start - top) / s, bottom: (y - top) / s };
    }
  }
  return { ...best, height: last - first };
}

function stacked(page, group, run) {
  if (Math.abs(run.top) > 0.25 || Math.abs(run.bottom - 4) > 0.25) return false;
  return group.every(st => {
    const y = st.local[run.x];
    return vertical(page, run.x, y, y + 4 * st.space) >= 0.93 &&
      vertical(page, run.x, y - 0.5 * st.space, y) < 0.85 &&
      vertical(page, run.x, y + 4 * st.space, y + 4.5 * st.space) < 0.85;
  });
}

export function header(page, group, staff, bands, notes) {
  const { space: s, left } = staff;
  let end = left, first = Infinity;
  let beforeLast = left;
  for (const b of bands) {
    if (b.left > left + s * 18 || b.left > end + 1.55 * s) break;
    if (b.left > left + 3 * s) {
      const run = longestRun(page, staff, b);
      const width = (b.right - b.left + 1) / s;
      const head = notes.find(n => n.x >= b.left && n.x <= b.right);
      const whole = head?.held && run.height < 1.3 && run.length < 1.25 && width >= 1.05 && width <= 1.8;
      // Ink at the tips can lengthen both verticals of a sharp by a pixel.
      const sharp = run.length > 3.05 && run.length < 3.4 && [-1, 1].some(side => {
        const x = run.x + side * Math.round(0.5 * s);
        return vertical(page, x, staff.local[x] + run.top * s, staff.local[x] + run.bottom * s) > 0.92;
      });
      if (whole || run.length > 3.05 && !sharp && !stacked(page, group, run)) {
        first = Math.floor(head ? head.x - 0.7 * s : b.left);
        if (head && head.x - end < 1.35 * s && end - beforeLast > 1.7 * s &&
            bands.some(prev => prev.right === end && prev.right - prev.left < 0.8 * s)) end = beforeLast;
        break;
      }
    }
    beforeLast = end;
    end = b.right;
  }
  return { end: Math.round(Math.max(left + 3 * s, end + 0.65 * s)), first };
}
