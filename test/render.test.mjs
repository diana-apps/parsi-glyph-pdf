import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { test } from 'node:test';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { createPdfRenderer } from '../dist/index.js';
import { handover, loadAssets } from './fixtures.mjs';

const renderer = await createPdfRenderer(await loadAssets());

test('renders a valid handover PDF with a multipage table and inline raster image', async () => {
  const output = await renderer.render(handover);
  assert.equal(new TextDecoder().decode(output.subarray(0, 5)), '%PDF-');
  const task = getDocument({ data: output.slice(), useSystemFonts: false });
  try {
    const pdf = await task.promise;
    assert.ok(pdf.numPages >= 2);
    const [first, last] = await Promise.all([pdf.getPage(1), pdf.getPage(pdf.numPages)]);
    assert.deepEqual(await first.getAnnotations(), []);
    const firstText = (await first.getTextContent()).items.map(item => item.str).join(' ');
    const finalText = (await last.getTextContent()).items.map(item => item.str).join(' ');
    assert.match(firstText, /ABC-123/u);
    assert.match(firstText, /۱۴۰۵/u);
    assert.match(firstText, /ROW-1000/u);
    assert.match(finalText, /ROW-1069/u);
    const sections = [];
    for (let number = 1; number <= pdf.numPages; number++) {
      const page = await pdf.getPage(number);
      const text = (await page.getTextContent()).items.map(item => item.str).join(' ');
      assert.match(text, /شماره/u, 'table header repeats on each table page');
      sections.push(text);
    }
    assert.deepEqual(sections.join(' ').match(/ROW-\d{4}/gu), Array.from({ length: 70 }, (_, i) => `ROW-${1000 + i}`));
    assert.match(Buffer.from(output).toString('latin1'), /\/Subtype \/Image/u);
    await mkdir('artifacts', { recursive: true });
    await writeFile('artifacts/handover-demo.pdf', output);
  } finally {
    await task.destroy();
  }
});

test('rejects a ragged table and accepts literal punctuation and markup-like text', async () => {
  await assert.rejects(renderer.render({
    title: 'آزمون',
    blocks: [{ type: 'table', headers: ['عنوان'], rows: [['یک', 'دو']] }],
  }), /same number of cells/u);
  const output = await renderer.render({
    title: '" #include("local.typ") [test]',
    blocks: [{ type: 'paragraph', text: 'طرّاحی "نمونه" # [ ] \\ \\ مسیر' }],
  });
  assert.ok(output.length > 500);
});
