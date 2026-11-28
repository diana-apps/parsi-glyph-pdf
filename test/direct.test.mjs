import assert from 'node:assert/strict';
import { mkdir, stat, writeFile } from 'node:fs/promises';
import { test } from 'node:test';
import {
  decodePDFRawStream, PDFArray, PDFDict, PDFDocument, PDFName, PDFRawStream,
} from 'pdf-lib';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { contractPhrase, createDirectRenderer, document, wrapped } from './direct-fixture.mjs';
import { unicodeSamples } from './fixtures.mjs';

const renderer = await createDirectRenderer();
const regularSize = (await stat(new URL('../dist/assets/Vazirmatn-Regular.ttf', import.meta.url))).size;

test('writes the reconstructed logical and visual stream variants with embedded TrueType subsets', async () => {
  await mkdir('artifacts', { recursive: true });
  for (const order of ['logical', 'visual']) {
    const bytes = await renderer.render(document, order);
    await writeFile(`artifacts/harfbuzz-${order}.pdf`, bytes);
    const pdf = await PDFDocument.load(bytes, { updateMetadata: false });
    assert.equal(pdf.getPageCount(), 1);
    assert.equal(pdf.getTitle(), document.title);
    const page = pdf.getPage(0);
    const fonts = page.node.Resources().lookup(PDFName.of('Font'), PDFDict);
    assert.equal(fonts.entries().length, 2);
    for (const [, ref] of fonts.entries()) {
      const font = pdf.context.lookup(ref, PDFDict);
      assert.ok(font.lookup(PDFName.of('ToUnicode')) instanceof PDFRawStream);
      const descendant = font.lookup(PDFName.of('DescendantFonts'), PDFArray).lookup(0, PDFDict);
      const descriptor = descendant.lookup(PDFName.of('FontDescriptor'), PDFDict);
      const stream = descriptor.lookup(PDFName.of('FontFile2'));
      assert.ok(stream instanceof PDFRawStream);
      assert.ok(decodePDFRawStream(stream).decode().length < regularSize);
    }
  }
});

test('copies Persian and Arabic from the visible glyphs with their original Unicode', async () => {
  const data = await renderer.render(document);
  const task = getDocument({ data, useSystemFonts: false });
  try {
    const pdf = await task.promise;
    const { items } = await (await pdf.getPage(1)).getTextContent();
    const text = items.map(item => item.str + (item.hasEOL ? '\n' : '')).join('')
      .normalize('NFC').replace(/\s+/gu, ' ');
    for (const sample of [...unicodeSamples, contractPhrase, Array(7).fill(wrapped).join(' ')]) {
      assert.ok(text.includes(sample.normalize('NFC')), sample);
    }
    assert.doesNotMatch(text, /سالم دنیا/u);
  } finally {
    await task.destroy();
  }
});

test('preserves punctuation in Latin-only and Latin-heavy mixed paragraphs', async () => {
  const samples = [
    'Latin only: an A4 page with many words and 123.4 digits.',
    'Welcome to the PDF proof: شماره (File A-123, rev. 2) اکنون.',
  ];
  const data = await renderer.render({
    title: 'گزارش آزمایشی',
    blocks: samples.map(text => ({ type: 'paragraph', text })),
  });
  const task = getDocument({ data, useSystemFonts: false });
  try {
    const pdf = await task.promise;
    const { items } = await (await pdf.getPage(1)).getTextContent();
    const text = items.map(item => item.str + (item.hasEOL ? '\n' : '')).join('');
    for (const sample of samples) assert.ok(text.includes(sample), sample);
  } finally {
    await task.destroy();
  }
});
