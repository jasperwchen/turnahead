import { createCanvas, createReader, freeCanvas, openImage, openPdf, toJpeg } from '#platform';
import {
  findTurns, furthestEnd, layoutPages, MOMENT, movedBars, movePageEnd, originalPages, planPages, wholePage,
} from './engine/index.js';
import { ScoreError } from './errors.js';
import { startModule } from './modules.js';
import { notation, notationPages } from './notation.js';
import { writePdf } from './pdf-out.js';

const READ_WIDTH = 1600;
const PRINT_WIDTHS = [2400, 1600, 1000];
// Safari on an iPhone or iPad refuses larger canvases.
const MAX_SIDE = 8192, MAX_PIXELS = 16e6;
const PREVIEW_PIXELS = 60e6;
const A4_HEIGHT = 842;
const LAYOUTS = {
  'one-page': { spread: 1 },
  'two-pages': { spread: 2 },
  // The first page is on the right.
  booklet: { spread: 2, offset: 1 },
};

async function toBytes(file) {
  if (ArrayBuffer.isView(file)) return new Uint8Array(file.buffer, file.byteOffset, file.byteLength);
  if (file instanceof ArrayBuffer) return new Uint8Array(file);
  if (!(file instanceof Blob)) throw new ScoreError('unsupported');
  try {
    return new Uint8Array(await file.arrayBuffer());
  } catch (cause) {
    throw new ScoreError('unreadable', cause);
  }
}

function startsWith(bytes, text, offset = 0) {
  return [...text].every((char, i) => bytes[offset + i] === char.charCodeAt(0));
}

function isPdf(bytes) {
  for (let i = 0; i < Math.min(bytes.length, 1024); i++) if (startsWith(bytes, '%PDF-', i)) return true;
  return false;
}

function isHeic(bytes) {
  return startsWith(bytes, 'ftyp', 4) && ['heic', 'heix', 'heim', 'heis', 'mif1', 'msf1'].some(brand => startsWith(bytes, brand, 8));
}

function isImage(bytes) {
  return ['\x89PNG', '\xff\xd8\xff', 'GIF8', 'BM'].some(start => startsWith(bytes, start)) ||
    startsWith(bytes, 'RIFF') && startsWith(bytes, 'WEBP', 8) || startsWith(bytes, 'ftyp', 4);
}

function fit(size, width) {
  const scale = Math.min(width / size.width, MAX_SIDE / size.height, Math.sqrt(MAX_PIXELS / (size.width * size.height)));
  return { width: Math.max(1, Math.floor(size.width * scale)), height: Math.max(1, Math.floor(size.height * scale)), scale };
}

function blankCanvas(size) {
  const canvas = createCanvas(size.width, size.height);
  const context = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
  context.fillStyle = '#fff';
  context.fillRect(0, 0, size.width, size.height);
  return { canvas, context };
}

async function pdfPages(bytes, assets) {
  // pdf.js takes the buffer it is given.
  const task = openPdf(bytes.slice(), assets);
  try {
    const pdf = await task.promise;
    const pages = Array.from({ length: pdf.numPages }, (_, i) => ({
      async size() {
        const { width, height } = (await pdf.getPage(i + 1)).getViewport({ scale: 1 });
        return { width, height };
      },
      async render(target) {
        const page = await pdf.getPage(i + 1);
        const size = fit(page.getViewport({ scale: 1 }), target);
        const { canvas, context } = blankCanvas(size);
        try {
          // The print intent keeps drawing when the tab is in the background.
          await page.render({ canvas, canvasContext: context, viewport: page.getViewport(size), intent: 'print' }).promise;
          return canvas;
        } catch (error) {
          freeCanvas(canvas);
          throw error;
        } finally {
          page.cleanup();
        }
      },
    }));
    return { bytes, pages, close: () => task.destroy() };
  } catch (cause) {
    await task.destroy().catch(() => {});
    throw new ScoreError(cause?.name === 'PasswordException' ? 'password' : 'damaged', cause);
  }
}

// Photos from an iPhone, which only some browsers can open themselves.
async function openHeic(bytes, assets) {
  const [{ HeifDecoder }] = await startModule('libheif-js', assets);
  const [photo] = new HeifDecoder().decode(bytes);
  const { canvas, context } = blankCanvas({ width: photo.get_width(), height: photo.get_height() });
  const image = context.createImageData(canvas.width, canvas.height);
  await new Promise((resolve, reject) => {
    photo.display(image, done => done ? resolve() : reject(new Error('The photo could not be decoded')));
  });
  context.putImageData(image, 0, 0);
  return canvas;
}

async function engraved(text, assets) {
  const pages = await notationPages(text, assets).catch(cause => {
    throw cause instanceof ScoreError ? cause : new ScoreError('damaged', cause);
  });
  return {
    pages: pages.map(({ size, draw }) => ({
      size,
      async render(target) {
        const { canvas, context } = blankCanvas(fit(await size(), target));
        context.drawImage(await draw(canvas.width, canvas.height), 0, 0, canvas.width, canvas.height);
        return canvas;
      },
    })),
    close: async () => {},
  };
}

async function imagePage(bytes, assets) {
  const image = await openImage(bytes).catch(error => {
    if (isHeic(bytes)) return openHeic(bytes, assets);
    throw error;
  }).catch(cause => {
    throw cause instanceof ScoreError ? cause : new ScoreError(isImage(bytes) ? 'damaged' : 'unsupported', cause);
  });
  const { width, height } = image;
  const page = {
    size: async () => ({ width: width * A4_HEIGHT / height, height: A4_HEIGHT }),
    async render(target) {
      const { canvas, context } = blankCanvas(fit(image, target > READ_WIDTH ? Math.min(target, Math.max(width, READ_WIDTH)) : target));
      context.imageSmoothingQuality = 'high';
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      return canvas;
    },
  };
  return { pages: [page], close: async () => image.close?.() };
}

async function openFile(bytes, assets) {
  if (isPdf(bytes)) return pdfPages(bytes, assets);
  const text = notation(bytes);
  return text ? engraved(text, assets) : imagePage(bytes, assets);
}

function pixels(canvas, tilt) {
  const { width, height } = canvas;
  return { rgba: canvas.getContext('2d').getImageData(0, 0, width, height).data, width, height, tilt };
}

function putPixels(canvas, rgba) {
  const context = canvas.getContext('2d');
  const image = context.createImageData(canvas.width, canvas.height);
  image.data.set(rgba);
  context.putImageData(image, 0, 0);
}

function smaller(canvas, width) {
  const { canvas: copy, context } = blankCanvas(fit(canvas, width));
  context.imageSmoothingQuality = 'high';
  context.drawImage(canvas, 0, 0, copy.width, copy.height);
  return copy;
}

function count(pages) {
  const turns = pages.flatMap(({ turn }) => turn ?? []);
  return { turns: turns.length, rushed: turns.filter(t => t.rushed).length, hopeless: turns.filter(t => t.free < MOMENT).length };
}

function describe(list, input) {
  const { turns, rushed } = count(list);
  return { list, layouts: layoutPages(list, input), pages: list.length, turns, rushed };
}

// Lays out the score as it was and with better turns. If nothing gets better, it stays as it was.
export function compare(music, layout = 'one-page') {
  if (!LAYOUTS[layout]) throw new TypeError(`layout must be one of: ${Object.keys(LAYOUTS).join(', ')}`);
  const input = { ...music, ...LAYOUTS[layout] };
  const old = originalPages(input), planned = planPages(input);
  const a = count(old), b = count(planned);
  const before = describe(old, input);
  const better = b.rushed < a.rushed ||
    b.rushed === a.rushed && b.hopeless < a.hopeless && planned.length <= old.length;
  return { before, after: better ? describe(planned, input) : before };
}

/**
 * Opens and reads a score. Used by fixPageTurns and by the app.
 * A page that cannot be read is kept whole; its index is listed in `failed`.
 */
export async function openScore(source, { onProgress, signal, assets, preview } = {}) {
  const files = [], readings = [], systems = [], previews = [], failed = [], plans = {};
  const reader = createReader();
  let closing;

  function close() {
    return closing ??= (async () => {
      reader.close();
      for (const canvas of previews) if (canvas) freeCanvas(canvas);
      await Promise.all(files.map(file => file.close().catch(() => {})));
    })();
  }

  async function read(page, index, previewWidth) {
    let canvas, reading;
    try {
      canvas = await page.render(READ_WIDTH);
      const result = await reader.read(() => pixels(canvas));
      reading = result.reading;
      if (result.rgba) putPixels(canvas, result.rgba);
    } catch (error) {
      failed.push({ index, error });
    }
    const { width, height } = canvas ?? { width: READ_WIDTH, height: Math.round(READ_WIDTH * Math.SQRT2) };
    const whole = !reading?.systems.length;
    readings[index] = { kind: reading?.kind ?? 'scan', tilt: whole ? 0 : reading.tilt, width, height, whole };
    const found = whole ? [wholePage(index, width, height, !reading || reading.partial)] : reading.systems;
    for (const system of found) systems.push(Object.assign(system, { page: index }));
    try {
      previews[index] = canvas && preview ? smaller(canvas, previewWidth) : null;
    } finally {
      if (canvas) freeCanvas(canvas);
    }
  }

  try {
    signal?.throwIfAborted();
    for (const file of [source].flat()) {
      const bytes = await toBytes(file);
      files.push(await openFile(bytes, assets));
      signal?.throwIfAborted();
    }
    const pages = files.flatMap(file => file.pages);
    const previewWidth = Math.min(preview ?? 0, Math.max(240, Math.floor(Math.sqrt(PREVIEW_PIXELS / (pages.length * Math.SQRT2)))));
    for (const [index, page] of pages.entries()) {
      onProgress?.(index + 1, pages.length);
      await read(page, index, previewWidth);
      signal?.throwIfAborted();
    }
    if (failed.length === pages.length) throw new ScoreError('damaged', failed[0]?.error);
    const first = readings.findIndex(r => !r.whole);
    if (first < 0) throw new ScoreError('no-music');

    const { width: pageWidth, height: pageHeight } = readings[first];
    const sizeInPoints = await pages[first].size();
    const turns = findTurns(systems);
    const music = { systems, turns, pageWidth, pageHeight };

    async function raster(index) {
      for (const width of PRINT_WIDTHS) {
        let canvas;
        try {
          canvas = await pages[index].render(width);
          const { tilt, whole } = readings[index];
          if (!whole) putPixels(canvas, (await reader.read(() => pixels(canvas, tilt))).rgba);
          return { bytes: await toJpeg(canvas), type: 'jpg', width: canvas.width, height: canvas.height };
        } catch (error) {
          // Try again with less memory. A page that never draws stays empty, as in any viewer.
          if (width === PRINT_WIDTHS.at(-1) && !failed.some(page => page.index === index)) throw error;
        } finally {
          if (canvas) freeCanvas(canvas);
        }
      }
      return null;
    }

    function plan(layout = 'one-page') {
      return plans[layout] ??= compare(music, layout);
    }

    // Moves the end of one page by hand. Null means that page would be too full.
    function move({ list }, page, end, layout) {
      const input = { ...music, ...LAYOUTS[layout] };
      const moved = movePageEnd(list, page, end, input);
      return moved && describe(moved, input);
    }

    const furthest = ({ list }, page) => furthestEnd(list, page, music);

    async function writeNow(layouts) {
      const unchanged = Object.values(plans).some(({ before }) => before.layouts === layouts);
      if (unchanged && files.length === 1 && files[0].bytes) return files[0].bytes.slice();
      let start = 0;
      const documents = files.map(({ bytes, pages }) => {
        const first = start;
        start += pages.length;
        return { bytes, first };
      }).filter(({ bytes }) => bytes);
      return writePdf({ documents, readings, layouts, pageWidth, pageHeight, raster, sizeInPoints });
    }

    // One at a time, because they share the page reader.
    let writing = Promise.resolve();
    function write(layouts) {
      const written = writing.then(() => writeNow(layouts));
      writing = written.catch(() => {});
      return written;
    }

    // Draws finished pages, one at a time.
    async function* pictures(layouts, width) {
      const pdf = await pdfPages(await write(layouts), assets);
      try {
        for (const page of pdf.pages) yield await page.render(width);
      } finally {
        await pdf.close();
      }
    }

    return {
      ...music, pageCount: pages.length, readings, previews, failed: failed.map(({ index }) => index),
      plan, move, furthest, moved: (a, b, same) => movedBars(a.list, b.list, same), write, pictures, close,
    };
  } catch (error) {
    await close();
    throw error;
  }
}
