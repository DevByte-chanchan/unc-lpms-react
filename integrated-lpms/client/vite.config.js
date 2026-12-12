import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    // In Docker the source is a Windows bind mount, which sends no file events: poll instead. Polling every 300ms
    // kept Vite busy enough to add ~0.5s to every proxied /api request, so poll once a second and skip build output.
    watch: process.env.VITE_USE_POLLING
      ? { usePolling: true, interval: 1000, binaryInterval: 3000, ignored: ["**/dist/**", "**/node_modules/**"] }
      : undefined,
    proxy: {
      '/api': {
        target: process.env.VITE_API_PROXY || 'http://localhost:5000',
        changeOrigin: true,
      },
    },
  },
});
