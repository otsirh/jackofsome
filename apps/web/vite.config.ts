import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { licenses } from './licenses.ts';
import { pages } from './pages.ts';
import { headers, pausesOfPdfLib, serviceWorker, toolAssets, wholeParts, withoutNodeModules } from './vite-plugins.ts';

// Several checkouts can run side by side: whoever starts the server hands it a free port.
const port = Number(process.env.PORT) || undefined;

// Browsers, and not a year. For styles `es2023` means a Firefox of 2025, and then the build puts a rule for everybody together
// with one that an older Firefox cannot read. That one leaves out both.
const OLDEST = ['chrome109', 'edge109', 'firefox115', 'safari16.4', 'ios16.4'];

export default defineConfig({
  plugins: [react(), toolAssets(), headers(), pages(), licenses(), wholeParts(), pausesOfPdfLib(), serviceWorker()],
  worker: { plugins: () => [withoutNodeModules('libheif-js'), licenses()] },
  build: {
    target: OLDEST,
    // pdf.js and pdf-lib are large, and only the PDF tools load them.
    chunkSizeWarningLimit: 700,
  },
  server: { port, strictPort: port !== undefined },
  preview: { port, strictPort: port !== undefined },
});
