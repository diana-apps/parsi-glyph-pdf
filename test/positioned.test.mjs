import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { createPdfRenderer } from '../dist/index.js';
import { createDirectRenderer } from './direct-fixture.mjs';
import { loadAssets } from './fixtures.mjs';

test('both positioned renderers preserve text, rules, images, and explicit page breaks', async () => {
  const image = await readFile(new URL('./diagram.png', import.meta.url));
  const label = 'گزارش بازدید ملک';
  const document = {
    title: label, width: 595.28, height: 841.89,
    pages: [
      [
        { type: 'line', x: 20, y: 50, x2: 300, y2: 50, weight: 0.75 },
        { type: 'image', x: 20, y: 55, width: 120, height: 45, data: image, format: 'png' },
        { type: 'text', x: 170, y: 55, width: 150, height: 30, size: 13, value: label },
      ],
      [{ type: 'text', x: 20, y: 30, width: 180, height: 28, size: 12, value: 'مساحت باقیمانده' }],
    ],
  };
  const renderers = [await createPdfRenderer(await loadAssets()), await createDirectRenderer()];
  for (const renderer of renderers) {
    const data = await renderer.renderPositioned(document);
    const task = getDocument({ data, useSystemFonts: false });
    try {
      const pdf = await task.promise;
      assert.equal(pdf.numPages, 2);
      const first = await pdf.getPage(1);
      const second = await pdf.getPage(2);
      const firstText = (await first.getTextContent()).items.map(item => item.str).join('');
      const secondText = (await second.getTextContent()).items.map(item => item.str).join('');
      assert.ok(firstText.includes(label));
      assert.ok(secondText.includes('مساحت باقیمانده'));
      const operators = (await first.getOperatorList()).fnArray;
      assert.ok(operators.some(op => [OPS.paintImageXObject, OPS.paintInlineImageXObject].includes(op)));
      assert.ok(operators.includes(OPS.constructPath));
    } finally {
      await task.destroy();
    }
  }
});
