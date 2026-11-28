import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { applyTemplateStage, createPdfRenderer, resolvePdfTemplate } from '../dist/index.js';
import { loadAssets } from './fixtures.mjs';

const renderer = await createPdfRenderer(await loadAssets());

async function inspect(bytes, fn) {
  const task = getDocument({ data: bytes, useSystemFonts: false });
  try {
    return await fn(await task.promise);
  } finally {
    await task.destroy();
  }
}

test('applies stage values and repeats the configured page bands and numbering after pagination', async () => {
  const template = {
    version: 1, title: 'پرونده {{property}}',
    stages: [
      { id: 'register', title: 'ثبت ملک', fields: [{ id: 'property', type: 'text', label: 'ملک', required: true }] },
      { id: 'inspection', title: 'بازدید', fields: [{ id: 'area', type: 'number', label: 'مساحت', required: true }] },
    ],
    blocks: [{ type: 'table', headers: ['کد', 'مساحت'], rows:
      Array.from({ length: 30 }, (_, index) => ['ملک ' + index, '{{area}}']) }],
    page: {
      size: 'A5', orientation: 'landscape', margin: 24,
      header: { height: 26, elements: [{ type: 'text', x: 0, y: 0, width: 420, height: 18, size: 9, value: 'ملک {{property}}' }] },
      footer: { height: 20, elements: [{ type: 'text', x: 0, y: 0, width: 420, height: 15, size: 9, value: 'واحد شهرسازی' }] },
      pageNumbers: true,
    },
  };
  const partial = applyTemplateStage(template, 'register', {}, { property: 'فرهنگیان' });
  assert.throws(() => applyTemplateStage(template, 'register', partial, { area: 125 }), /does not belong/);
  assert.throws(() => resolvePdfTemplate(template, partial), /Missing required field: area/);
  assert.equal(resolvePdfTemplate(template, partial, { draft: true }).blocks[0].rows[0][1], '{{area}}');
  const values = applyTemplateStage(template, 'inspection', partial, { area: 0 });
  assert.equal(partial.area, undefined);
  const bytes = await renderer.render(resolvePdfTemplate(template, values));
  await inspect(bytes, async pdf => {
    assert.ok(pdf.numPages > 1);
    for (let index = 1; index <= pdf.numPages; index++) {
      const page = await pdf.getPage(index);
      assert.deepEqual(page.view.map(number => Math.round(number)), [0, 0, 595, 420]);
      const text = (await page.getTextContent()).items.map(item => item.str).join(' ');
      const persian = number => new Intl.NumberFormat('fa-IR').format(number);
      assert.ok(text.includes('ملک فرهنگیان'));
      assert.ok(text.includes('واحد شهرسازی'));
      assert.ok(text.includes(`صفحه ${persian(index)} از ${persian(pdf.numPages)}`));
      assert.ok(text.includes('مساحت'));
      if (index === 1) {
        const { items } = await page.getTextContent();
        const heading = items.find(item => item.str === 'پرونده فرهنگیان');
        const header = items.find(item => item.str === 'ملک فرهنگیان');
        assert.ok(header.transform[5] - (heading.transform[5] + heading.height) >= 0, 'headline should clear the header');
      }
    }
  });
});

test('stretches justified lines with safe kashida while preserving original copied text', async () => {
  const text = 'سیستم شهرسازی و مدیریت اطلاعات ملکی کشور به شکل یکپارچه توسعه پیدا می‌کند.';
  const source = {
    title: 'آزمون', page: { size: [240, 360], margin: 24 },
    blocks: [{ type: 'paragraph', text, align: 'justify' }],
  };
  const countGlyphs = async (bytes, wantCopy = false) => inspect(bytes, async pdf => {
    const page = await pdf.getPage(1);
    if (wantCopy) {
      const copy = (await page.getTextContent()).items.map(item => item.str).join(' ').replace(/\s+/gu, ' ');
      assert.ok(copy.includes(text), copy);
      assert.ok(!copy.includes('ـ'));
    }
    const ops = await page.getOperatorList();
    return ops.fnArray.reduce((count, op, index) =>
      op === OPS.showText ? count + ops.argsArray[index][0].filter(item => typeof item === 'object').length : count, 0);
  });
  const spaced = await renderer.render(source);
  const stretched = await renderer.render({ ...source, blocks: [{ ...source.blocks[0], kashida: true }] });
  assert.ok(await countGlyphs(stretched, true) > await countGlyphs(spaced), 'kashida should add drawn glyphs');
});

test('positions weighted table columns and preserves a separator in a JSON template', async () => {
  const table = { type: 'table', headers: ['اول', 'دوم'], rows: [['گل', 'آب']],
    widthPercent: 60, align: 'left', columnWeights: [2, 1] };
  const template = { version: 1, title: 'آزمایش', stages: [], page: { size: [400, 500], margin: 30 },
    blocks: [{ type: 'rule' }, table] };
  const bytes = await renderer.render(resolvePdfTemplate(template, {}));
  await inspect(bytes, async pdf => {
    const page = await pdf.getPage(1);
    const { items } = await page.getTextContent();
    const headerX = text => {
      const item = items.find(item => item.str === text);
      assert.ok(item);
      return item.transform[4] + item.width;
    };
    assert.ok(Math.abs(headerX('اول') - 228) < 2);
    assert.ok(Math.abs(headerX('دوم') - 92) < 2);
  });
  await assert.rejects(renderer.render({ ...template, blocks: [{ ...table, widthPercent: 2 }] }), /too narrow/);
  await assert.rejects(renderer.render({ ...template, blocks: [{ ...table, columnWeights: [1] }] }), /column weights/);
});
