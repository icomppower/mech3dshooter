import { defineConfig } from 'vite';

export default defineConfig({
  build: { target: 'esnext' },
  optimizeDeps: { exclude: ['@dimforge/rapier3d-compat'] },
});
