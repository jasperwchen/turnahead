// Each row describes one staff. A bar is an array of fractional onsets
// (negative for open heads), or "rest", "whole" (rest), "multi" (several bars of rest),
// "beam" (two stems and a flat beam, heads worn off), "sustain" (note), or "blank".
export function synth(lines, { width = 1600, tilt = 0, bend = 0, paper = 255,
  noise = 0, shadow = false, title = false, space = width / 132, rules = false, handwriting = false,
  margin = 9, dirt = false, outer = 13, deepStems = false } = {}) {
  const height = Math.round(space * Math.max(65, 24 + lines.reduce((h, line) => h + line.staves.length * 11 + 6, 0)));
  const source = new Uint8ClampedArray(width * height).fill(255);
  const left = margin, right = width / space - margin;
  const warp = x => bend * Math.sin((x - left) * Math.PI * 2 / (right - left));
  function shape(x0, y0, x1, y1, distance, shade = 12) {
    for (let x = Math.max(0, Math.floor(x0 * space)); x <= Math.min(width - 1, Math.ceil(x1 * space)); x++) {
      const dy = warp(x / space);
      for (let y = Math.floor(y0 * space + dy); y <= Math.ceil(y1 * space + dy); y++) {
        const d = distance(x / space, (y - dy) / space);
        const p = y * width + x;
        source[p] = Math.min(source[p], shade + (255 - shade) * Math.max(0, d * space + 0.5));
      }
    }
  }
  function stroke(a, b, c, d, weight = 0.14, shade) {
    const r = weight / 2, dx = c - a, dy = d - b;
    shape(Math.min(a, c) - r, Math.min(b, d) - r, Math.max(a, c) + r, Math.max(b, d) + r, (x, y) => {
      const t = Math.min(1, Math.max(0, ((x - a) * dx + (y - b) * dy) / (dx * dx + dy * dy)));
      return Math.hypot(x - a - t * dx, y - b - t * dy) - r;
    }, shade);
  }
  function oval(a, b, rx, ry, open = false, slope = 0, hole = ry - 0.28) {
    shape(a - rx, b - ry - 0.3, a + rx, b + ry + 0.3, (x, y) => {
      const dx = x - a, dy = y - b + slope * dx;
      const outer = (Math.hypot(dx / rx, dy / ry) - 1) * ry;
      return open ? Math.max(outer, (1 - Math.hypot(dx / (rx - 0.19), dy / hole)) * hole) : outer;
    });
  }
  function text(x, y, count, size) {
    for (let i = 0; i < count; i++, x += size * 0.85) {
      stroke(x, y, x, y + size, size * 0.14);
      stroke(x, y, x + size * 0.5, y + size * 0.4, size * 0.12);
      stroke(x + size * 0.5, y + size * 0.4, x, y + size * 0.55, size * 0.1);
    }
  }
  text(110, 2, 4, 1);
  text(63, height / space - 3, 4, 1);
  if (title) {
    text(44, 6, 14, 3.6);
    text(93, 11, 16, 1.2);
  }
  text(1, 35, 3, 1.5);
  oval(4, 27, 2, 2, true);
  if (rules) {
    for (const y of [14, 44]) {
      for (let n = 0; n < 5; n++) stroke(left, y + n, right, y + n);
      stroke(left, y, left, y + 4);
      oval(left + 2, y + 2, 1.3, 1.67, true);
      stroke(right, y, right, y + 4);
    }
    for (const x of [4, right + 5]) stroke(x, 4, x, 60);
    for (let y = 21; y < 42; y += 3) text(31, y, 40, 1.3);
  }
  if (handwriting) {
    for (let n = 0; n < 6; n++) stroke(18 + n, 0.2 + n % 2, 19 + n, 1.2 - n % 2, 0.23);
    text(52, 6, 13, 1);
  }
  if (dirt) {
    for (let y = 0; y < height; y++) {
      source.fill(31, y * width, y * width + 12);
      source.fill(164, (y + 1) * width - 14, (y + 1) * width);
    }
    for (let i = 0; i < height / space - 1; i++) {
      stroke(left - 2.2, i, left - 2.2, i + 1, 0.12);
      stroke(left - 2.6, i, left - 1.5, i + 0.5);
      stroke(left - 1.5, i + 0.5, left - 2.6, i + 1);
    }
  }
  if (title === 'wide') text(5, 6, Math.floor((width / space - 10) / 2.55), 3);
  const truth = [];
  let top = 19;
  for (const { staves, ending, courtesy, repeat, faint, bracket, time, flats, worn,
    voices = 0, edge = true, gap = 7, short = 0, brace = true, thin, signature, distance, missing } of lines) {
    const stride = gap + 4;
    const bottom = top + (staves.length - 1) * stride + 4;
    const count = staves[0].length;
    const keyEnd = left + 2.85 + Math.abs(signature ?? 0) * 1.18;
    const start = signature === undefined
      ? left + (flats ? 9 : 6.5) + (time ? 2.5 : 0) + (repeat ? 3 : 0)
      : keyEnd + (time ? 2.35 : 0);
    const end = right - (courtesy ? 5 : 0);
    const barWidth = (end - start) / count;
    const bars = Array.from({ length: count }, (_, i) => ({
      x0: (start + i * barWidth) * space, x1: (start + (i + 1) * barWidth) * space,
    }));
    function bar(x, weight = 0.17) {
      if (worn && x !== left) {
        for (let d = 0; d < bottom - top; d += 2.5) {
          stroke(x, top + d, x, Math.min(bottom, top + d + 1.7), 1 / space);
        }
      } else if (faint) {
        for (let j = 0; j < staves.length; j++) stroke(x, top + j * stride, x, top + j * stride + 4, weight);
      } else if (voices && x !== left) {
        for (let j = 0; j < voices; j++) stroke(x, top + j * stride, x, top + j * stride + 4, weight);
        if (voices < staves.length) stroke(x, top + voices * stride, x, bottom, weight);
      } else stroke(x, top, x, bottom, weight);
    }
    if (deepStems && truth.length) {
      const x = start + barWidth * 0.64;
      stroke(x, top - outer - 4.5, x, top + 4.5, 0.13);
      oval(x - 0.56, top + 4.5, 0.61, 0.47);
    }
    if (edge) bar(left);
    for (let j = 0; j < voices; j++) text(start + 2, top + j * stride + 6.2, 12, 1.1);
    if (brace) {
      const top = bottom - 4 - stride;
      const bx = t => left - 0.55 - 0.85 * Math.abs(Math.sin(2 * Math.PI * t));
      for (let i = 0; i < 32; i++) {
        stroke(bx(i / 32), top + i * (bottom - top) / 32,
          bx((i + 1) / 32), top + (i + 1) * (bottom - top) / 32, 0.33);
      }
    }
    if (bracket) {
      stroke(start, top - 4, right, top - 4);
      stroke(start, top - 4, start, top - 2);
      text(start + 1, top - 3.5, 2, 1.1);
    }
    if (repeat) {
      bar(start - 2.5, 0.47);
      bar(start - 1.6);
      bar(start + barWidth - 0.9, 0.48);
    }
    for (let k = 1; k <= count; k++) bar(start + k * barWidth);
    if (ending) bar(end + 0.85, 0.52);
    function key(x, y) {
      for (const d of [0, 0.48]) stroke(x + d, y + 0.4, x + d, y + 3.5);
      for (const d of [1.6, 2.5]) stroke(x - 0.26, y + d, x + 0.75, y + d - 0.33, 0.25);
    }
    const notes = staves.map((row, j) => {
      const y = top + j * stride, events = [];
      for (let k = 0; k <= 4; k++) stroke(left, y + k, right + (ending ? 1 : 0) - short, y + k, 0.14);
      if (signature !== undefined && j === 1) {
        oval(left + 1.1, y + 1, 0.42, 0.42);
        for (let i = -4; i < 20; i++) {
          const t = i * Math.PI / 20, u = (i + 1) * Math.PI / 20;
          stroke(left + 1.25 + Math.sin(t), y + 1.9 - 1.7 * Math.cos(t),
            left + 1.25 + Math.sin(u), y + 1.9 - 1.7 * Math.cos(u), 0.28);
        }
        for (const d of [0.5, 1.5]) oval(left + 2.68, y + d, 0.16, 0.16);
      } else {
        stroke(left + 1.6, y - 1, left + 2.2, y + 5, 0.24);
        oval(left + 1.8, y + 2.5, 1.04, 1.18, true);
      }
      if (signature !== undefined) {
        const pitches = signature < 0 ? [2, 0.5, 2.5, 1, 3, 1.5, 3.5] : [0, 1.5, -0.5, 1, 2.5, 0.5, 2];
        for (let n = 0; n < Math.abs(signature); n++) {
          const x = left + 3.25 + n * 1.18;
          const h = y + pitches[n] + (j ? 1 : 0);
          if (signature < 0) {
            stroke(x, h - 1.95, x, h + 0.45, 0.14);
            oval(x + 0.38, h, 0.42, 0.46, true, 0.32);
          } else {
            for (const d of [0, 0.46]) stroke(x + d, h - 1.37, x + d, h + 1.37, 0.14);
            for (const d of [-0.35, 0.5]) stroke(x - 0.2, h + d, x + 0.69, h + d - 0.28, 0.24);
          }
        }
        if (time === 'C') {
          for (let i = -12; i < 12; i++) {
            const u = i * 0.2;
            stroke(keyEnd + 1.55 - 0.8 * Math.cos(u), y + 2 + 1.68 * Math.sin(u),
              keyEnd + 1.55 - 0.8 * Math.cos(u + 0.2), y + 2 + 1.68 * Math.sin(u + 0.2), 0.3);
          }
        } else if (time) {
          time.split('/').forEach((digit, index) => {
            const x = keyEnd + 0.8, h = y + index * 2;
            if (digit === '4') {
              stroke(x + 1, h + 0.12, x + 1, h + 1.88, 0.26);
              stroke(x + 0.85, h + 0.12, x, h + 1.2, 0.2);
              stroke(x, h + 1.2, x + 1.4, h + 1.2, 0.24);
            } else if (digit === '6' || digit === '8') {
              oval(x + 0.62, h + 1.39, 0.65, 0.52, true);
              if (digit === '8') oval(x + 0.62, h + 0.54, 0.6, 0.5, true);
              else stroke(x + 0.04, h + 1.4, x + 0.65, h + 0.13, 0.26);
            } else {
              for (const d of [0.15, 0.99, 1.83]) stroke(x, h + d, x + 1.17, h + d, 0.23);
              stroke(x + 1.17, h + 0.15, x + 1.17, h + 0.99, 0.23);
              const dx = digit === '3' ? 1.17 : 0;
              stroke(x + dx, h + 0.99, x + dx, h + 1.83, 0.23);
            }
          });
        }
      } else if (flats) {
        [2, 0.5, 2.5, 1].forEach((d, index) => {
          const x = left + 3.6 + 1.2 * index;
          const h = y + d + (j ? 1 : 0);
          stroke(x, h - 1.9, x, h + 0.45);
          oval(x + 0.31, h, 0.34, 0.46, true, 0.4);
        });
      } else {
        key(left + 3.9, y);
        key(left + 5.3, y - 0.5);
      }
      if (time && signature === undefined) for (const d of [0.1, 2.1]) text(left + 7, y + d, 1, 1.7);
      if (courtesy === 'time') {
        for (const d of [0.1, 2.1]) text(end + 2, y + d, 1, 1.7);
      } else if (courtesy) key(end + 2, y);
      if (repeat) {
        for (const x of [start - 0.7, start + barWidth - 1.85]) {
          for (const d of [1.5, 2.5]) oval(x, y + d, 0.21, 0.21);
        }
      }
      if (ending === 'repeat') for (const d of [1.5, 2.5]) oval(end - 0.85, y + d, 0.22, 0.22);
      row.forEach((bar, k) => {
        const a = start + k * barWidth;
        const mid = a + barWidth / 2;
        if (bar === 'blank') return;
        if (distance && k === 0) {
          const x = a + distance, pitch = y + 2.5;
          const open = bar === 'halfNote' || bar === 'open';
          const up = bar !== 'down';
          const side = up ? 1 : -1;
          oval(x, pitch, bar === 'open' ? 0.77 : 0.64, 0.49, open, 0.18);
          events.push({ x: x * space, held: open });
          if (bar === 'open') return;
          const extra = bar === 'octave' ? 3.5 : bar === 'chord' ? 1 : 0;
          if (extra) oval(x, pitch - extra, 0.64, 0.46, false, 0.18);
          const stem = x + side * 0.58, tip = pitch - side * 3.35 - extra;
          stroke(stem, pitch, stem, tip, 0.13);
          if (bar === 'beam') {
            oval(x + 2.5, pitch, 0.64, 0.46, false, 0.18);
            stroke(stem + 2.5, pitch, stem + 2.5, tip, 0.13);
            stroke(stem, tip, stem + 2.5, tip, 0.4);
            events.push({ x: (x + 2.5) * space, held: false });
          }
          return;
        }
        if (bar === 'thickRest' || bar === 'doubleQuarter') {
          for (const x of bar === 'thickRest' ? [mid] : [mid - 1.5, mid + 1.5]) {
            stroke(x - 0.42, y + 0.85, x + 0.35, y + 1.55, 0.33);
            stroke(x + 0.35, y + 1.55, x - 0.32, y + 2.39, 0.55);
            stroke(x - 0.32, y + 2.39, x + 0.43, y + 2.95, 0.3);
            stroke(x + 0.43, y + 2.95, x - 0.24, y + 3.15, 0.3);
            stroke(x, y + 1, x, y + 2.9, 0.15);
          }
          return;
        }
        if (bar === 'faded') {
          const x = a + 2;
          stroke(x - 0.46, y + 1.25, x + 0.43, y + 1.25, 0.5, 97);
          stroke(x - 0.55, y + 1.3, x - 0.55, y + 5.55, 0.12, 209);
          stroke(x - 0.45, y + 3.5, x + 0.4, y + 3.5, 0.32, 212);
          oval(x + 1.3, y + 1.5, 0.12, 0.12);
          return;
        }
        if (bar === 'connected') {
          for (const x of [mid - 2, mid + 2]) {
            stroke(x - 0.45, y + 1.25, x + 0.45, y + 1.25, 0.5);
            stroke(x, y + 1.25, x - 0.36, y - 0.55, 0.13);
          }
          return;
        }
        if (bar === 'localFlat') {
          const x = a + 1.91, pitch = y + 0.5;
          stroke(a, pitch - 1.9, a, pitch + 0.45);
          oval(a + 0.31, pitch, 0.34, 0.46, true, 0.4);
          oval(x, pitch, 0.64, 0.46, false, 0.25);
          stroke(x - 0.58, pitch, x - 0.58, pitch + 3.3);
          events.push({ x: x * space, held: false });
          return;
        }
        if (bar === 'chord' || bar === 'octave' || bar === 'tied') {
          const shift = (truth.length * count + k) % 16;
          const x = bar === 'chord' ? (Math.round((a + 2) * space) + shift % 4 / 4) / space : a + 0.86;
          const h = (Math.round((y + 0.5) * space) + Math.floor(shift / 4) / 4) / space;
          const distance = bar === 'octave' ? 3.5 : 2;
          const held = bar !== 'tied';
          for (const side of [-1, 1]) {
            const pitch = side === 1 ? h + distance : h;
            if (held || side === 1) {
              oval(x, pitch, 0.65, 0.5, held, 0.26, 0.29);
              if (bar === 'chord') oval(x + 1.3, pitch, 0.17, 0.17);
            }
            const len = bar === 'chord' ? barWidth - 3 : -2;
            const tie = t => pitch + side * (0.6 + 0.45 * Math.sin(Math.PI * t));
            for (let n = 0; n < 12; n++) {
              stroke(x + len * n / 12, tie(n / 12), x + len * (n + 1) / 12, tie((n + 1) / 12), 0.09);
            }
          }
          stroke(x - 0.67, h + (held ? 0.1 : distance), x - 0.67, h + distance + 3.3, 0.13);
          events.push({ x: x * space, held });
          return;
        }
        if (bar === 'aligned' || bar === 'flush') {
          const x = mid + 0.6;
          const flush = bar === 'flush';
          stroke(x, y - (flush ? 0 : 0.65), x, y + (flush ? 4 : 4.6));
          oval(mid, y + (flush ? 3.5 : 4.6), 0.64, 0.46, false, 0.25);
          events.push({ x: mid * space, held: false });
          return;
        }
        if (bar === 'closed') return oval(mid, y + 1.5, 0.63, 0.41);
        if (bar === 'ring') return oval(mid, y + 1.5, 0.65, 0.47, true);
        if (bar === 'broken') {
          stroke(mid - 0.32, y + 0.65, mid + 0.3, y + 1.54, 0.24);
          stroke(mid + 0.22, y + 1.64, mid - 0.23, y + 2.3, 0.3);
          stroke(mid - 0.21, y + 2.46, mid + 0.31, y + 2.88, 0.19);
          stroke(mid + 0.31, y + 2.88, mid - 0.22, y + 3.16, 0.3);
          return;
        }
        if (bar === 'flag') {
          stroke(mid - 0.48, y + 1.25, mid + 0.48, y + 1.25, 0.5);
          stroke(mid - 0.53, y + 1, mid - 0.53, y - 1.6, 1 / space);
          stroke(mid - 0.53, y - 1.6, mid + 3, y - 1.4, 0.4);
          return;
        }
        if (bar === 'tornStem') {
          oval(mid, y + 1.5, 0.56, 0.44, false, 0.3);
          for (const at of [2.1, 2.6]) stroke(mid - 0.45, y + at, mid - 0.45, y + at + 0.25, 0.1);
          stroke(mid - 0.45, y + 3.5, mid + 0.1, y + 2.9, 0.3);
          return;
        }
        if (bar === 'stem') return stroke(mid, y + 0.5, mid, y + 3.25, 1 / space);
        if (bar === 'smudge') return oval(mid, y + 2.55, 0.52, 0.38);
        if (bar === 'half') return stroke(mid - 0.46, y + 1.74, mid + 0.46, y + 1.74, 0.52);
        if (bar === 'eighth' || bar === 'sixteenth' || bar === 'ledger' || typeof bar === 'number') {
          const spacing = bar === 'ledger' ? 4 : bar;
          const centers = typeof spacing === 'number' ? [mid - spacing / 2, mid + spacing / 2] : [mid];
          for (const center of centers) {
            stroke(center + 0.5, y + 0.9, center - 0.2, y + 3.1, 0.15);
            if (bar === 'ledger') {
              stroke(center + 0.5, y + 0.9, center + 0.5, y + 0.35, 0.15);
              stroke(center + 0.5, y + 0.35, center + 1.45, y - 0.7, 0.15);
              stroke(center + 1, y - 0.7, center + 2, y - 0.7, 0.15);
            }
            for (const d of bar === 'sixteenth' ? [0, 0.9] : [0]) {
              oval(center - 0.15 - d * 0.32, y + 1.15 + d, 0.26, 0.28);
              stroke(center - 0.15 - d * 0.32, y + 1.33 + d, center + 0.45 - d * 0.32, y + 1 + d);
            }
          }
          return;
        }
        if (bar === 'sustain') {
          oval(mid, y + (k % 2 ? 2.5 : 2), 0.77, 0.49, true);
          events.push({ x: mid * space, held: true });
          return;
        }
        if (bar === 'multi' || bar === 'beam') {
          stroke(mid - 5, y + 2, mid + 5, y + 2, 0.7);
          for (const x of [mid - 5, mid + 5]) stroke(x, y + (bar === 'beam' ? -1.5 : 1), x, y + (bar === 'beam' ? 2 : 3));
          if (bar === 'multi') oval(mid, y - 1.5, 0.77, 0.49, true);
          return;
        }
        if (bar === 'whole') return stroke(mid - 0.47, y + 1.25, mid + 0.47, y + 1.25, 0.5);
        if (bar === 'rest') {
          stroke(mid - 0.32, y + 0.65, mid + 0.3, y + 1.54, 0.24);
          stroke(mid + 0.3, y + 1.54, mid - 0.23, y + 2.3, 0.37);
          stroke(mid - 0.23, y + 2.3, mid + 0.31, y + 2.88, 0.19);
          stroke(mid + 0.31, y + 2.88, mid - 0.22, y + 3.16, 0.3);
          return;
        }
        let prev;
        bar.forEach((event, i) => {
          if (typeof event === 'object') {
            const x = a + event.at * barWidth;
            if (event.sharp) key(x, y);
            else stroke(x - 0.48, y + 1.25, x + 0.48, y + 1.25, 0.5);
            return;
          }
          const held = event < 0, x = a + Math.abs(event) * barWidth;
          const pitch = y + 1 + ((i + j + k) % 5) * 0.5;
          const up = (k + j) % 2 === 0;
          const tx = x + (up ? 0.58 : -0.58), ty = pitch + (up ? -3.35 : 3.35);
          oval(x, pitch, thin ? 0.49 : 0.64, thin ? 0.31 : 0.46, held, 0.25);
          stroke(tx, pitch, tx, ty, thin ? 1 / space : 0.14);
          if (prev && (thin || i % 2) && !held && !prev.held) stroke(prev.tx, prev.ty, tx, ty, thin ? 0.4 : 0.44);
          prev = { tx, ty, held };
          events.push({ x: x * space, held });
        });
      });
      return events;
    });
    text(left + 15, top - 3, 4, 1.02);
    for (let i = 0; i < 24; i++) {
      const curve = k => top - 2.8 - Math.sin(Math.PI * k / 24);
      stroke(39 + i, curve(i), 40 + i, curve(i + 1), 0.11);
    }
    text(45, top + 5.6, 5, 1.26);
    truth.push({ bars, notes, staves: staves.map((_, i) => ({ top: (top + i * stride) * space,
      bottom: (top + i * stride + 4) * space })), blank: staves.map(row => row.map(b => ['blank', 'half', 'rest', 'broken', 'eighth', 'sixteenth'].includes(b))),
      ending: ending === true, headerEnd: start * space });
    if (missing !== undefined) {
      const y = top + missing * stride;
      source.fill(255, Math.floor((y - 1) * space) * width, Math.ceil((y + 5) * space) * width);
      truth.at(-1).staves.splice(missing, 1);
    }
    top = bottom + outer;
  }

  const data = new Uint8ClampedArray(width * height);
  const angle = tilt * Math.PI / 180;
  let seed = 17;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const cx = (width - 1) / 2, cy = (height - 1) / 2;
      const u = cx + Math.cos(angle) * (x - cx) + Math.sin(angle) * (y - cy);
      const v = cy - Math.sin(angle) * (x - cx) + Math.cos(angle) * (y - cy);
      const i = Math.floor(u), j = Math.floor(v), p = j * width + i;
      const dx = u - i, dy = v - j;
      const value = i < 0 || j < 0 || i + 1 >= width || j + 1 >= height ? 255 :
        (source[p] * (1 - dx) + source[p + 1] * dx) * (1 - dy)
        + (source[p + width] * (1 - dx) + source[p + width + 1] * dx) * dy;
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const light = paper === 255 ? paper : paper - 22 * (1 + Math.sin(x / 150 + y / 270));
      const edge = shadow ? 0.9 * Math.max(0, 1 - Math.min(x, width - x) / (space * 7)) : 0;
      data[y * width + x] = value * light / 255 * (1 - edge) + noise * (seed / 2 ** 31 - 1);
    }
  }
  return { gray: { data, width, height }, truth };
}
