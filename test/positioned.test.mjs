import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { decodePDFRawStream, PDFDocument, PDFName, PDFRawStream } from 'pdf-lib';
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
        { type: 'text', x: 320, y: 45, width: 25, height: 60, size: 8, value: 'مشخصات سند', rotation: 90 },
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
      const items = (await first.getTextContent()).items;
      const firstText = items.map(item => item.str).join('');
      const verticalLabel = items.find(item => item.str === 'مشخصات سند');
      assert.ok(verticalLabel && Math.abs(verticalLabel.transform[1]) > 0);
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

test('the direct renderer preserves grayscale PNG pixels in a single-channel PDF image', async () => {
  const data = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAAAAABX3VL4AAAADklEQVR4nGPkL2A4+R8ABKgCScKtpBUAAAAASUVORK5CYII=',
    'base64',
  );
  const renderer = await createDirectRenderer();
  const bytes = await renderer.renderPositioned({
    title: 'کروکی', width: 100, height: 100,
    pages: [[{ type: 'image', x: 10, y: 10, width: 60, height: 60, format: 'png', data }]],
  });
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  const image = doc.context.enumerateIndirectObjects().map(pair => pair[1])
    .find(value => value instanceof PDFRawStream && value.dict.get(PDFName.of('Subtype')) === PDFName.of('Image'));
  assert.ok(image);
  assert.equal(image.dict.get(PDFName.of('ColorSpace')), PDFName.of('DeviceGray'));
  assert.deepEqual([...decodePDFRawStream(image).decode()], [15, 127, 201, 255]);
});
