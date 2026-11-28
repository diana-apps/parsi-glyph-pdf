import { defineConfig } from 'vite';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  root: new URL('.', import.meta.url).pathname,
  plugins: [tailwindcss()],
  base: "./",
  server: { fs: { allow: [new URL('..', import.meta.url).pathname] } },
});
