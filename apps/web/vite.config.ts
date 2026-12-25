import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { contentSecurityPolicy, toolAssets, wholeParts, withoutNodeModules } from './vite-plugins.ts';

// Several checkouts can run side by side: whoever starts the server hands it a free port.
const port = Number(process.env.PORT) || undefined;

export default defineConfig({
  plugins: [react(), toolAssets(), contentSecurityPolicy(), wholeParts()],
  worker: { plugins: () => [withoutNodeModules('libheif-js')] },
  build: {
    target: 'es2023',
    // pdf.js and pdf-lib are large, and only the PDF tools load them.
    chunkSizeWarningLimit: 700,
  },
  server: { port, strictPort: port !== undefined },
  preview: { port, strictPort: port !== undefined },
});
