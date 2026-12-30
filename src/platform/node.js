import { fileURLToPath } from 'node:url';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { readPixels } from '../read-pixels.js';

const base = new URL('.', import.meta.resolve('pdfjs-dist/package.json'));
const folder = name => fileURLToPath(new URL(name, base)).replaceAll('\\', '/');

const modules = {
  verovio: ['verovio/wasm', 'verovio/esm'],
  'libheif-js': ['libheif-js/libheif-wasm/libheif-bundle.mjs'],
};

export { createCanvas };

export function importModules(name) {
  return Promise.all(modules[name].map(path => import(path)));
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
      return readPixels(job());
    },
    close() {},
  };
}
