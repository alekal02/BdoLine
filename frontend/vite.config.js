import { defineConfig } from 'vite';

export default defineConfig({
  server: {
    host: true,
    port: 5174,
    strictPort: true,
    proxy: {
      '/api': { target: 'http://localhost:3010', changeOrigin: true },
      '/uploads': { target: 'http://localhost:3010', changeOrigin: true },
    },
  },
});
