import { readFileSync, readdirSync } from 'node:fs';
import { defineConfig } from 'vite';

// Files that are only fetched when a score needs them.
const packages = new URL('node_modules/', import.meta.url);
const pdfjs = ['cmaps', 'iccs', 'standard_fonts', 'wasm'].flatMap(directory =>
  readdirSync(new URL(`pdfjs-dist/${directory}/`, packages)).map(name => `pdfjs-dist/${directory}/${name}`));
const assets = new Map([
  ...pdfjs,
  'pdfjs-dist/legacy/build/pdf.worker.min.mjs',
  'verovio/dist/verovio.mjs',
  'verovio/dist/verovio-module.mjs',
  'libheif-js/libheif-wasm/libheif-bundle.mjs',
].map(path => [`vendor/${path}`, new URL(path, packages)]));

const contentTypes = {
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.wasm': 'application/wasm',
};

export default defineConfig({
  base: './',
  server: { port: 5174 },
  build: { target: ['es2022', 'chrome109', 'safari16', 'firefox115'] },
  plugins: [{
    name: 'vendor-assets',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = req.url?.slice(1).split('?')[0];
        const file = assets.get(path);
        if (!file) return next();

        const type = contentTypes[path.slice(path.lastIndexOf('.'))];
        res.setHeader('Content-Type', type ?? 'application/octet-stream');
        res.end(readFileSync(file));
      });
    },
    generateBundle() {
      for (const [fileName, file] of assets) {
        this.emitFile({ type: 'asset', fileName, source: readFileSync(file) });
      }
    },
  }],
});
