import { defineConfig } from 'vite';

export default defineConfig({
  root: 'client',
  envDir: '..', // .env อยู่ที่ root
  base: './', // แพลตฟอร์มมักเสิร์ฟเกมจาก subfolder (/<gameId>/)
  build: { outDir: '../dist', emptyOutDir: true },
  server: { host: true, port: 5173, proxy: { '/ws': { target: 'ws://localhost:2567', ws: true } } },
});
