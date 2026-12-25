import { getDocument, GlobalWorkerOptions, version } from 'pdfjs-dist/legacy/build/pdf.min.mjs';
import PageWorker from '../page-worker.js?worker&inline';
import { readPixels } from '../read-pixels.js';

const versions = { 'pdfjs-dist': version, verovio: '6.5.0', 'libheif-js': '1.23.7' };
const modules = {
  verovio: ['dist/verovio-module.mjs', 'dist/verovio.mjs'],
  'libheif-js': ['libheif-wasm/libheif-bundle.mjs'],
};

function address(assets, name, path) {
  if (!assets) return `https://cdn.jsdelivr.net/npm/${name}@${versions[name]}/${path}`;
  return new URL(`${String(assets).replace(/\/?$/, '/')}${name}/${path}`, document.baseURI).href;
}

// Large libraries for the rarer kinds of file are fetched when one is opened.
export function importModules(name, assets) {
  return Promise.all(modules[name].map(path => import(/* @vite-ignore */ address(assets, name, path))));
}

export function openPdf(data, assets) {
  const url = path => address(assets, 'pdfjs-dist', path);
  GlobalWorkerOptions.workerSrc ||= url('legacy/build/pdf.worker.min.mjs');
  return getDocument({
    data,
    cMapUrl: url('cmaps/'),
    iccUrl: url('iccs/'),
    standardFontDataUrl: url('standard_fonts/'),
    wasmUrl: url('wasm/'),
    verbosity: 0,
  });
}

export function createCanvas(width, height) {
  return Object.assign(document.createElement('canvas'), { width, height });
}

export function freeCanvas(canvas) {
  canvas.width = canvas.height = 0;
}

export function openImage(bytes) {
  return createImageBitmap(new Blob([bytes]));
}

export async function openSvg(svg) {
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    return image;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function toJpeg(canvas) {
  const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.85));
  return new Uint8Array(await blob.arrayBuffer());
}

function ask(worker, job) {
  return new Promise((resolve, reject) => {
    worker.onmessage = ({ data }) => data.error ? reject(new Error(data.error)) : resolve(data);
    worker.onerror = event => {
      event.preventDefault();
      reject(new Error(event.message || 'The worker stopped'));
    };
    worker.postMessage(job, [job.rgba.buffer]);
  });
}

// Reads pages in a worker. A page that forbids workers, or a worker that crashes, falls
// back to this thread.
export function createReader() {
  let worker;
  return {
    async read(job) {
      if (worker !== null) {
        try {
          worker ??= new PageWorker();
          return await ask(worker, job());
        } catch {
          worker?.terminate();
          worker = null;
        }
      }
      await new Promise(resolve => setTimeout(resolve));
      return readPixels(job());
    },
    close() {
      worker?.terminate();
      worker = null;
    },
  };
}
