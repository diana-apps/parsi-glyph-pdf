import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { contractPhrase, wrapped } from './direct-fixture.mjs';
import { unicodeSamples } from './fixtures.mjs';

const helper = fileURLToPath(new URL('./poppler-find.py', import.meta.url));
const normalize = text => text.normalize('NFC')
  .replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu, '')
  .replace(/\s+/gu, ' ');
const expected = [...unicodeSamples, contractPhrase, Array(7).fill(wrapped).join(' ')];
for (const order of ['logical', 'visual']) {
  const path = `artifacts/harfbuzz-${order}.pdf`;
  const text = normalize(execFileSync(process.env.PDFTOTEXT || 'pdftotext', [path, '-'], { encoding: 'utf8' }));
  for (const sample of expected) assert.ok(text.includes(sample.normalize('NFC')), `${order}: ${sample}`);
  console.log(`Poppler: exact extraction passed for the ${order} HarfBuzz variant`);
}

const queries = ['سلام دنیا', 'این می‌شود', 'السَّلَامُ عَلَيْكُمْ', 'ABC-123', '۱۴۰۵', unicodeSamples[1], contractPhrase];
const found = JSON.parse(execFileSync('python3', [helper, 'artifacts/harfbuzz-visual.pdf', ...queries], { encoding: 'utf8' }));
const failures = queries.filter((_, index) => !found[index]);
assert.deepEqual(failures, [], 'Poppler native search missed complete queries');
