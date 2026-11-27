import { readFile, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { createPdfRenderer } from '../dist/index.js';
import { loadAssets, unicodeSamples } from './fixtures.mjs';

const renderer = await createPdfRenderer(await loadAssets());
const extended = [
  'Welcome to the PDF proof: شماره (File A-123, rev. 2) اکنون.',
  'شماره پرونده: ۱۲۳-۴۵۶ و انگلیسی A-123/B.',
  'این متن چند فاصله دارد. و یک\nخط دیگر.',
  'ضبط عَرَبِيّ و فارسی می‌خواهم، شماره؛ 123.45.',
  'قرار است ABC [کد ۱۲] نسخهٔ ۲ و عدد ٣٤ پایان باشد.',
];
const wrapped = 'این متن چندخطی است و اعداد فارسی ۱۴۰۵ و Latin-001 دارد.';
const latin = 'Latin only: an A4 page with many words and 123.4 digits.';
const arabic = ['لَا إِلٰهَ إِلَّا اللَّهُ', 'انتقل إلى (ABC-123) في عام ١٤٤٧.'];

async function renderFixture(file, samples, lang = 'fa') {
  await writeFile(file, await renderer.render({
    title: 'گزارش آزمایشی',
    lang,
    blocks: samples.map(text => ({ type: 'paragraph', text })),
  }));
}

const handover = 'artifacts/handover-demo.pdf';
const paragraphs = 'artifacts/rtl-copy.pdf';
const ltrMajority = 'artifacts/mixed-copy.pdf';
const arabicFile = 'artifacts/arabic-copy.pdf';
await renderFixture(paragraphs, [...extended, Array(10).fill(wrapped).join(' ')]);
await renderFixture(ltrMajority, [...Array(12).fill(latin), ...extended.slice(0, 3)]);
await renderFixture(arabicFile, arabic, 'ar');

function run(executable, args) {
  const result = spawnSync(executable, args, { encoding: 'utf8' });
  if (result.error || result.status !== 0) throw new Error(`${executable}: ${result.error ?? result.stderr}`);
  if (result.stderr) throw new Error(result.stderr);
  return result.stdout;
}

async function extractPdfJs(file) {
  const task = getDocument({ data: new Uint8Array(await readFile(file)), useSystemFonts: false });
  try {
    const pdf = await task.promise;
    const pages = [];
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
      const page = await pdf.getPage(pageNumber);
      pages.push((await page.getTextContent()).items.map(item => item.str + (item.hasEOL ? '\n' : ' ')).join(''));
    }
    return pages.join('\n');
  } finally {
    await task.destroy();
  }
}

const normalize = value => value.normalize('NFC')
  .replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu, '')
  .replace(/\s+/gu, ' ')
  .trim();
const failures = [];
for (const [file, samples] of [
  [handover, [...unicodeSamples, 'کروکی آزمایشی', 'اقلام تحویل و بررسی شد.', 'ROW-1069']],
  [paragraphs, [...extended, Array(10).fill(wrapped).join(' ')]],
  [ltrMajority, [latin, ...extended.slice(0, 3)]],
  [arabicFile, arabic],
]) {
  const poppler = run(process.env.PDFTOTEXT || 'pdftotext', [file, '-']);
  const pdfjs = await extractPdfJs(file);
  for (const [reader, text] of [['Poppler', poppler], ['PDF.js', pdfjs]]) {
    for (const sample of samples) {
      if (!normalize(text).includes(normalize(sample))) {
        failures.push(`${reader} did not copy the original text from ${file}: ${sample}`);
      }
    }
    if (normalize(text).includes('سالم دنیا')) failures.push(`${reader} returned a corrupted lam-alef`);
  }
}
if (!failures.length) console.log('Poppler / PDF.js: logical extraction passed for all document fixtures');

const popplerHelper = fileURLToPath(new URL('./poppler-find.py', import.meta.url));
const found = [
  'سلام دنیا', 'این می‌شود', 'ABC-123', '۱۴۰۵', 'السَّلَامُ عَلَيْكُمْ', unicodeSamples[1],
];
const absent = ['سالم دنیا'];
const results = JSON.parse(run('python3', [popplerHelper, handover, ...found, ...absent]));
for (const [i, query] of found.entries()) {
  if (!results[i]) failures.push(`Poppler native search did not find: ${query}`);
}
for (const [i, query] of absent.entries()) {
  if (results[found.length + i]) failures.push(`Poppler native search unexpectedly found: ${query}`);
}
if (failures.length) throw new Error(failures.join('\n'));
console.log('Poppler native search passed');
