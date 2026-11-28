import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { createSSRApp, h } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { ParsiPdfPreview, useParsiPdf } from '@diana-apps/vue-parsi-glyph-pdf';

test('SSR starts idle without browser assets or a PDF iframe', async () => {
  const app = createSSRApp({
    setup() {
      const { status, url } = useParsiPdf({ title: 'آزمایش SSR', blocks: [] });
      return () => h('main', [status.value, h(ParsiPdfPreview, { url: url.value })]);
    },
  });
  const html = await renderToString(app);
  assert.match(html, /idle/u);
  assert.doesNotMatch(html, /<iframe/u);
});

test('Vue shows the latest visit report, downloads its PDF and revokes old previews', async () => {
  const root = resolve('example/dist');
  const mime = {
    '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css',
    '.wasm': 'application/wasm', '.ttf': 'font/ttf',
  };
  const base = '/vue-example/';
  const server = createServer(async (request, response) => {
    const path = new URL(request.url, 'http://localhost').pathname;
    const target = resolve(root, path.slice(base.length) || 'index.html');
    if (!path.startsWith(base) || !target.startsWith(root + sep)) return response.writeHead(404).end();
    try {
      const bytes = await readFile(target);
      response.writeHead(200, { 'Content-Type': mime[extname(target)] ?? 'application/octet-stream' }).end(bytes);
    } catch {
      response.writeHead(404).end();
    }
  });
  await new Promise((ready, fail) => server.once('error', fail).listen(0, '127.0.0.1', ready));
  const address = 'http://127.0.0.1:' + server.address().port + base;
  let browser;
  try {
    browser = await chromium.launch({ executablePath: process.env.CHROME_BIN ?? '/usr/bin/google-chrome', chromiumSandbox: true });
    const page = await browser.newPage({ viewport: { width: 1280, height: 920 }, acceptDownloads: true });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(address);
    const preview = page.locator('iframe[title="پیش‌نمایش گزارش بازدید"]');
    await preview.waitFor();
    const first = await preview.getAttribute('src');
    const firstBlob = first.split('#')[0];
    assert.ok(await page.evaluate(async url => (await fetch(url)).ok, firstBlob));
    await page.getByLabel('عنوان ملک').fill('');
    await preview.waitFor({ state: 'detached' });
    assert.ok(await page.evaluate(async url => {
      try { await fetch(url); return false; } catch { return true; }
    }, firstBlob));

    await page.getByLabel('عنوان ملک').fill('عنوان موقت');
    await page.getByLabel('عنوان ملک').fill('قطعهٔ آزمایشی میدان فرهنگ');
    await page.getByLabel('نتیجهٔ بازدید').fill('وضعیت گذر شرقی با گزارش بازدید تطبیق داده شد.');
    await preview.waitFor();
    assert.notEqual(await preview.getAttribute('src'), first);
    const downloading = page.waitForEvent('download');
    await page.getByRole('link', { name: 'دانلود PDF' }).click();
    const file = await (await downloading).path();
    assert.ok(file);
    const bytes = await readFile(file);
    const task = getDocument({ data: new Uint8Array(bytes), useSystemFonts: false });
    try {
      const pdf = await task.promise;
      const pdfPage = await pdf.getPage(1);
      const text = (await pdfPage.getTextContent()).items.map(item => item.str).join(' ');
      for (const phrase of [
        'قطعهٔ آزمایشی میدان فرهنگ', 'وضعیت گذر شرقی با گزارش بازدید تطبیق داده شد.',
        'طول برداشت‌شده', '۱۷٫۹ متر', 'MUN-1042', 'صفحه ۱ از ۱',
      ]) assert.ok(text.includes(phrase), phrase);
      assert.ok(!text.includes('عنوان موقت'));
    } finally {
      await task.destroy();
    }
    assert.deepEqual(errors, []);
    await mkdir('artifacts', { recursive: true });
    await writeFile('artifacts/vue-visit-report.pdf', bytes);
    await page.screenshot({ path: 'artifacts/vue-visit-report.png' });

    const mobile = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true });
    await mobile.goto(address);
    await mobile.locator('iframe').waitFor();
    assert.ok(await mobile.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  } finally {
    try { await browser?.close(); } finally { await new Promise(done => server.close(done)); }
  }
});
