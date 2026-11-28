import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';

// "@" alias + dev rejimida /api so'rovlari backendga (3001) yo'naltiriladi
export default defineConfig({
  plugins: [react()],
  resolve: { alias: { '@': path.resolve(__dirname, './src') } },
  server: { port: 5173, proxy: { '/api': 'http://localhost:3001' } },
});
