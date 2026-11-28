import { copyFile, mkdir } from 'node:fs/promises';

const dest = new URL('../dist/assets/', import.meta.url);
await mkdir(dest, { recursive: true });
await Promise.all([
  ['vazirmatn/fonts/ttf/Vazirmatn-Regular.ttf', 'Vazirmatn-Regular.ttf'],
  ['vazirmatn/fonts/ttf/Vazirmatn-Bold.ttf', 'Vazirmatn-Bold.ttf'],
  ['vazirmatn/OFL.txt', 'Vazirmatn-OFL.txt'],
  ['harfbuzzjs/dist/harfbuzz-subset.wasm', 'harfbuzz-subset.wasm'],
  ['harfbuzzjs/LICENSE', 'HarfBuzzjs-LICENSE.txt'],
  ['@myriaddreamin/typst-ts-web-compiler/pkg/typst_ts_web_compiler_bg.wasm', 'typst-compiler.wasm'],
].map(([source, target]) => copyFile(new URL(`../node_modules/${source}`, import.meta.url), new URL(target, dest))));
await copyFile(new URL('../licenses/typst-ts.txt', import.meta.url), new URL('Typst-ts-LICENSE.txt', dest));
