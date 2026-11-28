import { createHarfBuzzPdfRenderer } from '../dist/harfbuzz-pdf.js';
import { loadAssets, unicodeSamples } from './fixtures.mjs';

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
  return createHarfBuzzPdfRenderer(await loadAssets());
}
