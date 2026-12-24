import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { contentSecurityPolicy, toolAssets } from './vite-plugins.ts';

export default defineConfig({
  plugins: [react(), toolAssets(), contentSecurityPolicy()],
  build: { target: 'es2023' },
});
