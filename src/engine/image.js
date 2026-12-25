export function toGray(rgba, width, height) {
  const data = new Uint8ClampedArray(width * height);
  for (let i = 0, p = 0; i < data.length; i++, p += 4) {
    const value = 0.3 * rgba[p] + 0.59 * rgba[p + 1] + 0.11 * rgba[p + 2];
    data[i] = 255 - (255 - value) * rgba[p + 3] / 255;
  }
  return { data, width, height };
}

function rotate({ data, width, height }, tilt) {
  const angle = tilt * Math.PI / 180;
  const c = Math.cos(angle), s = Math.sin(angle);
  const cx = (width - 1) / 2, cy = (height - 1) / 2;
  const out = new Uint8ClampedArray(data.length).fill(255);
  for (let y = 0; y < height; y++) {
    let u = cx - c * cx - s * (y - cy);
    let v = cy - s * cx + c * (y - cy);
    for (let x = 0; x < width; x++, u += c, v += s) {
      if (u < 0 || v < 0 || u > width - 1 || v > height - 1) continue;
      const a = Math.floor(u), b = Math.floor(v);
      const p = b * width + a, q = b + 1 < height ? p + width : p;
      const dx = u - a, dy = v - b, step = a + 1 < width ? 1 : 0;
      out[y * width + x] = (data[p] * (1 - dx) + data[p + step] * dx) * (1 - dy)
        + (data[q] * (1 - dx) + data[q + step] * dx) * dy;
    }
  }
  return { data: out, width, height };
}

// Estimate paper from the light part of each tile so dense music stays dark.
function normalizePaper({ data, width, height }, forReading) {
  const size = Math.max(1, Math.round(width / 40));
  const nx = Math.ceil(width / size), ny = Math.ceil(height / size);
  const paper = new Uint8Array(nx * ny), bins = new Uint32Array(256);
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      bins.fill(0);
      const end = Math.min(width, (i + 1) * size);
      const bottom = Math.min(height, (j + 1) * size);
      for (let y = j * size; y < bottom; y++) {
        for (let x = i * size; x < end; x++) bins[data[y * width + x]]++;
      }
      let count = (end - i * size) * (bottom - j * size) * 0.8;
      let tone = 0;
      while (count > bins[tone]) count -= bins[tone++];
      paper[j * nx + i] = Math.max(40, tone);
    }
  }
  const out = new Uint8ClampedArray(data.length);
  const dark = new Uint8Array(width);
  const run = new Uint32Array(width);
  const row = new Float32Array(nx);
  for (let y = 0; y < height; y++) {
    const v = Math.max(0, (y + 0.5) / size - 0.5);
    const a = Math.floor(v), b = Math.min(a + 1, ny - 1);
    for (let i = 0; i < nx; i++) {
      row[i] = paper[a * nx + i] * (1 - v + a) + paper[b * nx + i] * (v - a);
    }
    let count = 0;
    for (let x = 0; x < width; x++) {
      const u = Math.max(0, (x + 0.5) / size - 0.5), i = Math.floor(u);
      const tone = row[i] * (1 - u + i) + row[Math.min(i + 1, nx - 1)] * (u - i);
      const p = y * width + x;
      // Keep antialiasing for recognition. The displayed scan can discard paper texture.
      const level = data[p] / tone;
      out[p] = forReading ? level * 262 : 255 * (level / 0.78) ** 2;
      if (level < 0.78) count++;
      if (x < width * 0.12 || x > width * 0.88) {
        const border = x < size || x >= width - size;
        run[x] = level < 0.9 || data[p] < 150 ? run[x] + 1 : 0;
        if (run[x] > height * (border ? 0.2 : 0.65)) dark[x] = 1;
      }
    }
    if ((y < 2 * size || y >= height - 2 * size) && count > width * 0.6) {
      out.fill(255, y * width, (y + 1) * width);
    }
  }
  for (let x = 0; x < width; x++) {
    if (dark[x]) {
      for (let p = x; p < out.length; p += width) out[p] = 255;
    }
  }
  return { data: out, width, height };
}

export function straighten(gray, tilt, options = {}) {
  const page = tilt ? rotate(gray, tilt) : gray;
  return options.whiten ? normalizePaper(page, false) : page;
}

// Staff lines concentrate the most ink into the fewest rows at the true slope.
function estimateTilt({ data, width, height }) {
  const columns = [];
  for (let x = Math.floor(width * 0.14); x < width * 0.86; x += Math.max(1, Math.round(width / 300))) {
    const ys = [];
    for (let y = 0; y < height; y++) {
      const p = y * width + x;
      if (data[p] < 185 && data[p - 1] < 200 && data[p + 1] < 200) ys.push(y);
    }
    columns.push({ x, ys });
  }
  const rows = new Uint32Array(height + width);
  let tilt = 0, best = 0;
  function search(center, range, step) {
    for (let k = -range; k <= range; k++) {
      const degrees = center + k * step;
      const slope = Math.tan(degrees * Math.PI / 180);
      rows.fill(0);
      let score = 0;
      for (const { x, ys } of columns) {
        const offset = Math.round((width / 2 - x) * slope) + (width >> 1);
        for (const y of ys) score += rows[y + offset]++;
      }
      if (score > best) {
        best = score;
        tilt = degrees;
      }
    }
  }
  search(0, 32, 0.1);
  search(tilt, 10, 0.01);
  return Math.round(tilt * 100) / 100;
}

function darkEdge({ width, height, data }) {
  const edge = Math.floor(width * 0.12);
  for (let i = 0; i < edge * 2; i++) {
    const x = i < edge ? i : width - 1 - (i - edge);
    let run = 0;
    for (let y = 0; y < height; y += 4) {
      run = data[y * width + x] < 200 ? run + 4 : 0;
      if (run > height * 0.65) return true;
    }
  }
  return false;
}

export function prepare(gray, degrees) {
  const { data: pixels, width, height } = gray;
  let shaded = 0, samples = 0;
  for (let y = 2; y < height - 2; y += 7) {
    for (let x = 2; x < width - 2; x += 7) {
      const p = y * width + x;
      if (pixels[p] < 248 && pixels[p - 2 * width] < 248 && pixels[p + 2 * width] < 248 &&
          pixels[p - 2] < 248 && pixels[p + 2] < 248 && pixels[p] > 100) shaded++;
      samples++;
    }
  }
  const stained = shaded > samples * 0.025 || darkEdge(gray);
  const page = stained ? normalizePaper(gray, true) : gray;
  const tilt = degrees ?? estimateTilt(page);
  const kind = stained || Math.abs(tilt) > 0.15 ? 'scan' : 'clean';
  const { data, width: w, height: h } = straighten(page, tilt);
  const ink = new Uint8Array(data.length);
  for (let p = 0; p < data.length; p++) ink[p] = Number(data[p] < 188);
  return { ink, data, w, h, tilt, kind };
}
