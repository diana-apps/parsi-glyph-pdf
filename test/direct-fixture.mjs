import { readFile } from 'node:fs/promises';
import { createHarfBuzzPdfRenderer } from '../dist/harfbuzz-pdf.js';
import { unicodeSamples } from './fixtures.mjs';

export const contractPhrase = 'میان شرکت ABC Co. و آقای حسین (کارفرما)';
export const wrapped = 'این متن چندخطی است و اعداد فارسی ۱۴۰۵ و Latin-001 دارد.';
export const document = {
  title: 'قرارداد نمونه',
  blocks: [
    ...unicodeSamples, contractPhrase, 'ضبط عَرَبِيّ و فارسی می‌خواهم، شماره؛ 123.45.',
    Array(7).fill(wrapped).join(' '),
  ].map(text => ({ type: 'paragraph', text })),
};

export async function createDirectRenderer() {
  const [regular, bold, subsetWasm] = await Promise.all(
    ['Vazirmatn-Regular.ttf', 'Vazirmatn-Bold.ttf', 'harfbuzz-subset.wasm'].map(name =>
      readFile(new URL(`../dist/assets/${name}`, import.meta.url)),
    ),
  );
  return createHarfBuzzPdfRenderer({ regular, bold, subsetWasm });
}
