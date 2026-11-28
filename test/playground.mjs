import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, resolve, sep } from 'node:path';
import { chromium } from 'playwright';
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs';

const root = resolve('playground/dist');
const sitePath = '/parsi-glyph-pdf/';
const mime = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript',
  '.css': 'text/css', '.wasm': 'application/wasm', '.ttf': 'font/ttf',
};
const server = createServer(async (request, response) => {
  try {
    const url = new URL(request.url, 'http://localhost');
    if (!url.pathname.startsWith(sitePath)) return response.writeHead(404).end();
    const file = resolve(root, url.pathname.slice(sitePath.length) || 'index.html');
    if (!file.startsWith(root + sep)) return response.writeHead(404).end();
    const bytes = await readFile(file);
    response.writeHead(200, { 'Content-Type': mime[extname(file)] ?? 'application/octet-stream' }).end(bytes);
  } catch {
    response.writeHead(404).end();
  }
});
await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
const address = `http://127.0.0.1:${server.address().port}${sitePath}`;

let browser;
try {
  browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || '/usr/bin/google-chrome', chromiumSandbox: true });
  const page = await browser.newPage({ viewport: { width: 1280, height: 920 }, acceptDownloads: true });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(address);
  await page.waitForFunction(() => document.querySelector('#status').textContent === 'سند آماده است.');
  await page.getByRole('textbox', { name: 'عنوان ملک', exact: true }).fill('ملک نمونه تازه');
  await page.getByRole('button', { name: 'صفحه‌آرایی' }).click();
  await page.getByLabel('عنوان اصلی سند').fill('عنوان ویرایش‌شده');
  await page.getByLabel('متن سربرگ').fill('سربرگ آزمون');
  await page.getByLabel('متن پاورقی').fill('پاورقی آزمون');
  await page.getByLabel('جای شمارهٔ صفحه').selectOption('left');
  await page.getByLabel('الگوی شمارهٔ صفحه').fill('برگ {{page}} از {{pages}}');
  assert.equal(await page.locator('#number-example').textContent(), 'برگ ۲ از ۴');
  await page.getByLabel('اندازه کاغذ').selectOption('A5');
  await page.getByLabel('جهت صفحه').selectOption('landscape');
  await page.getByRole('button', { name: 'محتوای سند' }).click();
  await page.getByRole('button', { name: 'افزودن عنوان' }).click();
  await page.getByLabel('متن عنوان').fill('عنوان بخش تازه');
  await page.getByRole('button', { name: 'افزودن متن' }).click();
  await page.getByLabel('متن بخش', { exact: true }).fill('پاراگراف تازه');
  await page.getByRole('button', { name: 'انتقال به بالا' }).click();
  await page.getByRole('button', { name: 'افزودن خط جداکننده' }).click();
  const sections = page.locator('#document-blocks .block-row');
  const oldPreview = await page.locator('#preview').getAttribute('data-version');
  // Move a visible table above the first paragraph with a mouse drag.
  const tableRow = sections.filter({ hasText: 'عنوان ملک' }).filter({ hasText: 'مساحت' });
  const grip = await tableRow.locator('.block-drag').boundingBox();
  const firstRow = await sections.first().boundingBox();
  assert.ok(grip && firstRow);
  await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
  await page.mouse.down();
  await page.mouse.move(firstRow.x + firstRow.width / 2, firstRow.y + 4, { steps: 8 });
  await page.mouse.up();
  assert.match(await sections.first().locator('.block-kind').textContent(), /جدول/u);
  await page.waitForFunction(previous => document.querySelector('#preview').getAttribute('data-version') !== previous &&
    document.querySelector('#status').textContent === 'سند آماده است.', oldPreview);
  const beforeSpacing = await page.locator('#preview').getAttribute('data-version');
  const spacing = page.getByRole('slider', { name: 'فاصلهٔ اضافه پیش از بخش' });
  for (let step = 0; step < 12; step++) await spacing.press('ArrowUp');
  assert.equal(await spacing.inputValue(), '12');
  await page.waitForFunction(previous => document.querySelector('#preview').getAttribute('data-version') !== previous &&
    document.querySelector('#status').textContent === 'سند آماده است.', beforeSpacing);
  await page.getByRole('button', { name: 'مشخصات سند' }).click();
  const canvas = page.locator('#signature');
  await canvas.scrollIntoViewIfNeeded();
  const bounds = await canvas.boundingBox();
  assert.ok(bounds);
  const left = bounds.x + 30;
  const top = bounds.y + 38;
  await page.mouse.move(left, top);
  await page.mouse.down();
  await page.mouse.move(left + 36, top - 15);
  await page.mouse.move(left + 75, top + 17);
  await page.mouse.move(left + 124, top - 8);
  await page.mouse.up();
  await page.getByRole('button', { name: 'ساخت پیش‌نمایش' }).click();
  await page.waitForFunction(() => document.querySelector('#status').textContent === 'سند آماده است.');
  await page.getByRole('button', { name: 'جدول‌ها', exact: true }).click();
  await page.getByRole('button', { name: 'افزودن ستون' }).click();
  await page.getByLabel('عنوان ستون ۴').fill('یادداشت');
  await page.getByLabel('سلول ردیف ۱ ستون ۴').fill('تست سلول');
  await page.getByRole('button', { name: 'افزودن ردیف' }).click();
  await page.getByLabel('سلول ردیف ۲ ستون ۱').focus();
  await page.getByLabel('فیلد پیشنهادی برای سلول').selectOption('property');
  await page.getByRole('button', { name: 'درج فیلد' }).click();
  assert.equal(await page.getByLabel('سلول ردیف ۲ ستون ۱').inputValue(), '{{property}}');
  await page.getByRole('button', { name: 'چسباندن از اکسل' }).click();
  await page.getByLabel('ردیف‌ها را همراه با عنوان ستون‌ها کپی کنید').fill('نام\tوضعیت\nنقشه\tدریافت شد');
  await page.getByRole('button', { name: 'افزودن به سند' }).click();
  assert.equal(await page.getByLabel('سلول ردیف ۱ ستون ۱').inputValue(), 'نقشه');
  await page.getByText('اندازه و تراز جدول در PDF').click();
  await page.getByLabel('عرض جدول (درصد فضای چاپ)').fill('60');
  await page.getByLabel('تراز جدول').selectOption('center');
  await page.getByLabel('ستون ۱', { exact: true }).fill('2');
  await page.getByRole('button', { name: 'پیش‌نمایش PDF' }).click();
  await page.waitForFunction(() => document.querySelector('#document-form').hidden);
  await page.getByRole('button', { name: 'ویرایش سند' }).click();
  assert.equal(await page.getByLabel('سلول ردیف ۱ ستون ۱').inputValue(), 'نقشه');
  await page.getByRole('button', { name: 'ساخت پیش‌نمایش' }).click();
  await page.waitForFunction(() => document.querySelector('#status').textContent === 'سند آماده است.');
  const pendingDownload = page.waitForEvent('download');
  await page.getByRole('link', { name: 'دانلود PDF' }).click();
  const downloaded = await pendingDownload;
  const file = await downloaded.path();
  assert.ok(file);
  const bytes = await readFile(file);
  const task = getDocument({ data: new Uint8Array(bytes), useSystemFonts: false });
  try {
    const pdf = await task.promise;
    const documentPage = await pdf.getPage(1);
    const pages = await Promise.all(Array.from({ length: pdf.numPages }, (_, index) => pdf.getPage(index + 1)));
    const pageTexts = await Promise.all(pages.map(async entry =>
      (await entry.getTextContent()).items.map(item => item.str).join(' ')));
    const text = pageTexts.join(' ');
    assert.ok(text.includes('ملک نمونه تازه'));
    assert.ok(text.includes('تست سلول'));
    assert.ok(text.includes('دریافت شد'));
    const localNumber = new Intl.NumberFormat('fa');
    assert.ok(pageTexts[0].includes('برگ ۱ از ' + localNumber.format(pdf.numPages)));
    assert.ok(pageTexts.every(text => text.includes('سربرگ آزمون') && text.includes('پاورقی آزمون')));
    assert.ok(text.includes('عنوان ویرایش‌شده'));
    assert.ok(text.indexOf('پاراگراف تازه') < text.indexOf('عنوان بخش تازه'));
    assert.ok(text.indexOf('یادداشت') < text.indexOf('پاراگراف تازه'));
    const firstPageText = (await documentPage.getTextContent()).items;
    const number = firstPageText.find(item => item.str.startsWith('برگ'));
    assert.ok(number && Math.abs(number.transform[4] - 40) < 2);
    assert.deepEqual(documentPage.view.map(value => Math.round(value)), [0, 0, 595, 420]);
    const operators = await Promise.all(pages.map(entry => entry.getOperatorList()));
    assert.ok(operators.some(entry => entry.fnArray.includes(OPS.paintImageXObject)));
  } finally {
    await task.destroy();
  }
  assert.deepEqual(errors, []);
  await mkdir('artifacts', { recursive: true });
  await writeFile('artifacts/playground-demo.pdf', bytes);
  await page.evaluate(() => scrollTo(0, 0));
  await page.screenshot({ path: 'artifacts/playground-desktop.png' });

  await page.locator('#import-template').setInputFiles({
    name: 'template.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({
      version: 1, title: 'سند {{owner}}',
      stages: [{ id: 'register', title: 'مرحله ثبت', fields: [{ id: 'owner', type: 'text', label: 'مالک آزمایشی', required: true }] }],
      blocks: [{ type: 'paragraph', text: 'مالک {{owner}}' }],
    })),
  });
  await page.getByLabel('مالک آزمایشی').fill('مالک نمونه');
  await page.getByRole('button', { name: 'صفحه‌آرایی' }).click();
  assert.equal(await page.getByLabel('عنوان اصلی سند').inputValue(), 'سند {{owner}}');
  await page.getByLabel('متن پاورقی').fill('پاورقی قالب واردشده');
  await page.getByRole('button', { name: 'ساخت پیش‌نمایش' }).click();
  await page.waitForFunction(() => document.querySelector('#status').textContent === 'سند آماده است.');
  assert.ok(await page.getByRole('link', { name: 'دانلود PDF' }).isVisible());
  const direct = await browser.newPage({ viewport: { width: 1280, height: 920 }, acceptDownloads: true });
  await direct.goto(address);
  const directPreview = direct.locator('#preview');
  const previewObjects = directPreview.locator('.pdf-object');
  await directPreview.locator('canvas').first().waitFor();
  await direct.getByRole('button', { name: 'محتوای سند' }).click();
  const tableBody = direct.getByRole('button', { name: 'انتخاب و جابه‌جایی جدول' });
  const paragraphBody = direct.getByRole('button', { name: 'انتخاب و جابه‌جایی متن' });
  const tableOrigin = await tableBody.boundingBox();
  const paragraphTarget = await paragraphBody.boundingBox();
  assert.ok(tableOrigin && paragraphTarget);
  const doDrag = async (fromX, fromY, toX, toY) => {
    await direct.mouse.move(fromX, fromY);
    await direct.mouse.down();
    await direct.mouse.move(toX, toY, { steps: 8 });
    await direct.mouse.up();
  };
  async function changedPreview(action) {
    const version = await directPreview.getAttribute('data-version');
    await action();
    await direct.waitForFunction(previous => document.querySelector('#preview').dataset.version !== previous &&
      document.querySelector('#status').textContent === 'سند آماده است.', version);
  }
  await changedPreview(() => doDrag(tableOrigin.x + tableOrigin.width / 2, tableOrigin.y + tableOrigin.height / 2,
    paragraphTarget.x + paragraphTarget.width / 2, paragraphTarget.y + 2));
  assert.match(await previewObjects.first().locator('button').first().getAttribute('aria-label'), /جدول/u);
  const spacingHandle = direct.getByRole('button', { name: 'کشیدن فاصلهٔ بالای بخش' });
  const spacingBox = await spacingHandle.boundingBox();
  const tableBeforeGap = await tableBody.boundingBox();
  assert.ok(spacingBox && tableBeforeGap);
  await changedPreview(() => doDrag(spacingBox.x + spacingBox.width / 2, spacingBox.y + spacingBox.height / 2,
    spacingBox.x + spacingBox.width / 2, spacingBox.y + spacingBox.height / 2 + 33));
  const tableAfterGap = await tableBody.boundingBox();
  assert.ok(tableAfterGap.y - tableBeforeGap.y >= 30);
  const widthHandle = direct.getByRole('button', { name: 'کشیدن عرض جدول' });
  const widthBox = await widthHandle.boundingBox();
  assert.ok(widthBox);
  await changedPreview(() => doDrag(widthBox.x + widthBox.width / 2, widthBox.y + widthBox.height / 2,
    widthBox.x + widthBox.width / 2 + 140, widthBox.y + widthBox.height / 2));
  assert.ok((await tableBody.boundingBox()).width < tableAfterGap.width - 100);
  const templateDownload = direct.waitForEvent('download');
  await direct.getByRole('button', { name: 'ذخیره قالب' }).click();
  const editedTemplate = JSON.parse(await readFile(await (await templateDownload).path(), 'utf8'));
  assert.equal(editedTemplate.blocks[0].type, 'table');
  assert.ok(editedTemplate.blocks[0].spaceBefore > 0 && editedTemplate.blocks[0].widthPercent < 100);
  await direct.screenshot({ path: 'artifacts/playground-direct.png' });
  const mobile = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await mobile.goto(address);
  await mobile.waitForFunction(() => document.querySelector('#status').textContent === 'سند آماده است.');
  await mobile.getByRole('button', { name: 'محتوای سند' }).click();
  const mobileSections = mobile.locator('#document-blocks .block-row');
  const touchGrip = await mobileSections.nth(1).locator('.block-drag').boundingBox();
  const touchTarget = await mobileSections.first().boundingBox();
  assert.ok(touchGrip && touchTarget);
  const cdp = await mobile.context().newCDPSession(mobile);
  const touch = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
  await touch('touchStart', [{ x: touchGrip.x + touchGrip.width / 2, y: touchGrip.y + touchGrip.height / 2 }]);
  await touch('touchMove', [{ x: touchTarget.x + touchTarget.width / 2, y: touchTarget.y + 5 }]);
  await touch('touchEnd', []);
  assert.match(await mobileSections.first().locator('.block-kind').textContent(), /جدول/u);
  const mobileTable = mobile.getByRole('button', { name: 'انتخاب و جابه‌جایی جدول' });
  await mobileTable.scrollIntoViewIfNeeded();
  await mobileTable.tap();
  const mobileWidth = mobile.getByRole('button', { name: 'کشیدن عرض جدول' });
  const mobileWidthBox = await mobileWidth.boundingBox();
  assert.ok(mobileWidthBox);
  const mobileVersion = await mobile.locator('#preview').getAttribute('data-version');
  const mx = mobileWidthBox.x + mobileWidthBox.width / 2;
  const my = mobileWidthBox.y + mobileWidthBox.height / 2;
  await touch('touchStart', [{ x: mx, y: my }]);
  await touch('touchMove', [{ x: mx + 60, y: my }]);
  await touch('touchEnd', []);
  await mobile.waitForFunction(previous => document.querySelector('#preview').dataset.version !== previous &&
    document.querySelector('#status').textContent === 'سند آماده است.', mobileVersion);
  await mobile.getByRole('button', { name: 'جدول‌ها', exact: true }).click();
  await mobile.getByRole('button', { name: 'جدول چندصفحه‌ای' }).click();
  assert.equal(await mobile.locator('#table-body tr').count(), 70);
  assert.ok(await mobile.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await mobile.screenshot({ path: 'artifacts/playground-mobile.png' });
  console.log('Playground: direct PDF drag, resize, spacing, touch, download and template tests passed');
} finally {
  try { await browser?.close(); } finally { await new Promise(resolve => server.close(resolve)); }
}
