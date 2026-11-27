import { readFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { unicodeSamples } from './fixtures.mjs';

const file = 'artifacts/handover-demo.pdf';
const poppler = spawnSync('pdftotext', [file, '-'], { encoding: 'utf8' });
if (poppler.error || poppler.status !== 0) {
  throw new Error('Release verification requires a working Poppler pdftotext');
}
const task = getDocument({ data: new Uint8Array(await readFile(file)), useSystemFonts: false });
let pdfjs;
try {
  const pdf = await task.promise;
  const page = await pdf.getPage(1);
  pdfjs = (await page.getTextContent()).items.map(item => item.str).join('');
} finally {
  await task.destroy();
}

const normalize = value => value.normalize('NFC').replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu, '');
const failures = [];
for (const [reader, text] of [['Poppler', poppler.stdout], ['PDF.js', pdfjs]]) {
  for (const sample of unicodeSamples) {
    if (!normalize(text).includes(normalize(sample))) {
      failures.push(`${reader}: phrase missing in extracted text: ${sample}`);
    }
  }
}
if (failures.length) throw new Error(failures.join('\n'));
