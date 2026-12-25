import { fileURLToPath } from 'node:url';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { readPixels } from '../read-pixels.js';

const { createCanvas, loadImage } = await import('@napi-rs/canvas').catch(cause => {
  throw new Error('Turn Ahead needs @napi-rs/canvas to run in Node. Install it with: npm install @napi-rs/canvas', { cause });
});

const base = new URL('.', import.meta.resolve('pdfjs-dist/package.json'));
const folder = name => fileURLToPath(new URL(name, base)).replaceAll('\\', '/');

const modules = {
  verovio: ['verovio/wasm', 'verovio/esm'],
  'libheif-js': ['libheif-js/libheif-wasm/libheif-bundle.mjs'],
};

export { createCanvas };

export async function importModules(name) {
  try {
    return await Promise.all(modules[name].map(path => import(path)));
  } catch (cause) {
    throw new Error(`Turn Ahead needs ${name} to open this file in Node. Install it with: npm install ${name}`, { cause });
  }
}

export function openPdf(data) {
  return getDocument({
    data,
    cMapUrl: folder('cmaps/'),
    iccUrl: folder('iccs/'),
    standardFontDataUrl: folder('standard_fonts/'),
    wasmUrl: folder('wasm/'),
    verbosity: 0,
  });
}

export function freeCanvas() {}

export function openImage(bytes) {
  return loadImage(Buffer.from(bytes));
}

export function openSvg(svg) {
  return loadImage(Buffer.from(svg));
}

export async function toJpeg(canvas) {
  return new Uint8Array(await canvas.encode('jpeg', 85));
}

export function createReader() {
  return {
    async read(job) {
      // Let a server answer other requests between pages.
      await new Promise(resolve => setImmediate(resolve));
      return readPixels(job());
    },
    close() {},
  };
}
