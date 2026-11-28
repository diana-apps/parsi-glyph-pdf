import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, resolve, sep } from 'node:path';
import { chromium } from 'playwright';
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs';

const root = resolve('playground/dist');
const sitePath = '/parsi-glyph-pdf/';
const mime = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript',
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
  await page.getByLabel('اندازه کاغذ').selectOption('A5');
  await page.getByLabel('جهت صفحه').selectOption('landscape');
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
    assert.ok(pageTexts[0].includes('صفحه ۱ از ' + localNumber.format(pdf.numPages)));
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
  await page.getByRole('button', { name: 'ساخت پیش‌نمایش' }).click();
  await page.waitForFunction(() => document.querySelector('#status').textContent === 'سند آماده است.');
  assert.ok(await page.getByRole('link', { name: 'دانلود PDF' }).isVisible());
  const mobile = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true });
  await mobile.goto(address);
  await mobile.waitForFunction(() => document.querySelector('#status').textContent === 'سند آماده است.');
  await mobile.getByRole('button', { name: 'جدول‌ها', exact: true }).click();
  await mobile.getByRole('button', { name: 'جدول چندصفحه‌ای' }).click();
  assert.equal(await mobile.locator('#table-body tr').count(), 70);
  assert.ok(await mobile.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await mobile.screenshot({ path: 'artifacts/playground-mobile.png' });
  console.log('Playground: production build, template, signature capture, PDF download and mobile layout passed');
} finally {
  try { await browser?.close(); } finally { await new Promise(resolve => server.close(resolve)); }
}
