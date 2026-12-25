import { PDFDocument, rgb } from 'pdf-lib';

const INK = rgb(0, 0, 0);

// Draws a page of piano music as vectors: eighth notes, or a whole rest where a bar is null.
export function drawMusic(page, { lines = 4, bars = 4, rest = () => false } = {}) {
  const { width, height } = page.getSize();
  const s = width / 132, left = 9 * s, right = width - 9 * s;
  const line = (x0, y0, x1, y1, thickness = 0.14) =>
    page.drawLine({ start: { x: x0, y: height - y0 }, end: { x: x1, y: height - y1 }, thickness: thickness * s, color: INK });
  const oval = (x, y, rx, ry) => page.drawEllipse({ x, y: height - y, xScale: rx * s, yScale: ry * s, color: INK });
  for (let i = 0; i < lines; i++) {
    const top = (19 + i * 28) * s;
    line(left, top, left, top + 15 * s, 0.17);
    const start = left + 7 * s, step = (right - start) / bars;
    for (let k = 1; k <= bars; k++) line(start + k * step, top, start + k * step, top + 15 * s, 0.17);
    for (let hand = 0; hand < 2; hand++) {
      const y = top + hand * 11 * s;
      for (let n = 0; n < 5; n++) line(left, y + n * s, right, y + n * s);
      line(left + 1.7 * s, y - s, left + 2.2 * s, y + 5 * s, 0.4);
      oval(left + 1.8 * s, y + 2.5 * s, 1.1, 1.2);
      for (let k = 0; k < bars; k++) {
        const x0 = start + k * step;
        if (rest(i, k, hand)) {
          page.drawRectangle({ x: x0 + step / 2 - 0.7 * s, y: height - y - 1.5 * s, width: 1.4 * s, height: 0.5 * s, color: INK });
          continue;
        }
        for (let n = 0; n < 6; n++) {
          const x = x0 + (0.08 + n * 0.15) * step, pitch = y + (1.5 + n % 3 / 2) * s;
          oval(x, pitch, 0.64, 0.46);
          line(x + 0.58 * s, pitch, x + 0.58 * s, pitch - 3.4 * s);
        }
      }
    }
  }
}

// Every third line of the first page has a bar where the left hand rests.
export async function scorePdf(pages = 3, options) {
  const pdf = await PDFDocument.create();
  pdf.setTitle('Study');
  for (let p = 0; p < pages; p++) {
    drawMusic(pdf.addPage([612, 792]), { rest: (i, k, hand) => hand === 1 && i === 2 && k >= 2, ...options });
  }
  return pdf.save();
}
