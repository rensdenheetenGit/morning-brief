import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// During local dev, forward /api to the node server on :3000
export default defineConfig({
  plugins: [react()],
  server: { proxy: { '/api': 'http://localhost:3000' } },
});
