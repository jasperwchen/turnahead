import { defineConfig } from 'vite';

// The browser version of the package: one file, with the page reader's worker inside.
export default defineConfig({
  build: {
    outDir: 'lib',
    target: ['es2022', 'chrome109', 'safari16', 'firefox115'],
    minify: false,
    lib: { entry: 'src/index.js', formats: ['es'], fileName: 'index' },
    rollupOptions: { external: [/^pdfjs-dist/, 'pdf-lib', 'fflate'] },
  },
});
