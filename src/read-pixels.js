import { readPage, straighten, toGray } from './engine/index.js';

function paint(rgba, gray) {
  for (let i = 0, p = 0; i < gray.length; i++, p += 4) {
    rgba[p] = rgba[p + 1] = rgba[p + 2] = gray[i];
    rgba[p + 3] = 255;
  }
}

// Without a tilt, reads the page and cleans it if it is a scan. With one, only cleans it.
export function readPixels({ rgba, width, height, tilt }) {
  const gray = toGray(rgba, width, height);
  const reading = tilt === undefined ? readPage(gray) : null;
  if (reading && (reading.kind === 'clean' || !reading.systems.length)) return { reading };
  paint(rgba, straighten(gray, reading?.tilt ?? tilt, { whiten: true }).data);
  return { reading, rgba };
}
