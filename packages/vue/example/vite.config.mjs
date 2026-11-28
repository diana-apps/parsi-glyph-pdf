import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import tailwind from '@tailwindcss/postcss';

export default defineConfig({
  base: './',
  build: { target: 'es2022' },
  plugins: [vue()],
  css: {
    postcss: { plugins: [tailwind()] },
  },
  // Build the adapter first, then test its published exports via package self-reference.
});
