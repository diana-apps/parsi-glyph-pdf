import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, resolve, sep } from 'node:path';
import { chromium } from 'playwright';

const reference = process.env.PARSI_REFERENCE_PDF;
const queries = process.env.PARSI_REFERENCE_QUERIES
  ? JSON.parse(process.env.PARSI_REFERENCE_QUERIES)
  : [];
const installed = process.argv[2];
const root = resolve(installed ?? '.');
const fixture = new URL('./browser-smoke.html', import.meta.url);
const contentTypes = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.wasm': 'application/wasm',
};

const server = createServer(async (request, response) => {
  try {
    const path = new URL(request.url, 'http://localhost').pathname;
    if (reference && path === '/reference.pdf') {
      response.writeHead(200, { 'Content-Type': 'application/pdf' }).end(await readFile(reference));
      return;
    }
    if (reference && path === '/reference-queries.json') {
      response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(queries));
      return;
    }
    const source = !installed && path.startsWith('/node_modules/parsi-glyph-pdf/dist/')
      ? path.replace('/node_modules/parsi-glyph-pdf', '')
      : path;
    const file = resolve(root, '.' + source);
    if (!file.startsWith(root + sep) && path !== '/') {
      response.writeHead(404).end();
      return;
    }
    const bytes = await readFile(path === '/' ? fixture : file);
    response.writeHead(200, {
      'Content-Type': contentTypes[path === '/' ? '.html' : extname(file)] ?? 'application/octet-stream',
    }).end(bytes);
  } catch {
    response.writeHead(404).end();
  }
});

await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));

let browser;
try {
  browser = await chromium.launch({
    executablePath: process.env.CHROME_BIN || '/usr/bin/google-chrome',
    chromiumSandbox: true,
  });
  const page = await browser.newPage({ permissions: ['clipboard-read', 'clipboard-write'] });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(`http://127.0.0.1:${server.address().port}/${reference ? '?reference' : process.env.PARSI_DIRECT === '1' ? '?direct' : ''}`);
  await page.waitForFunction(() => document.querySelector('#result').textContent !== 'pending', null,
    { timeout: 15000 }).catch(error => { throw new Error([error.message, ...errors].join('\n')); });
  const result = await page.locator('#result').textContent();
  if (reference) {
    assert.match(result, /^PDF_REFERENCE /u);
    assert.deepEqual(errors, []);
    console.log(result.slice('PDF_REFERENCE '.length));
  } else {
    assert.match(result, /^PDF_OK \d+$/u);
    await page.evaluate(() => getSelection().selectAllChildren(document.querySelector('#copy-test')));
    await page.keyboard.press('Control+c');
    const clipboard = await page.evaluate(() => navigator.clipboard.readText());
    const samples = ['سلام دنیا', 'این می‌شود (ABC-123) در سال ۱۴۰۵.', 'السَّلَامُ عَلَيْكُمْ'];
    if (process.env.PARSI_DIRECT === '1') samples.push('میان شرکت ABC Co. و آقای حسین (کارفرما)');
    for (const sample of samples) {
      assert.ok(clipboard.normalize('NFC').includes(sample.normalize('NFC')), `Clipboard missed: ${sample}`);
    }
    assert.deepEqual(errors, []);
    console.log('Chrome / PDF.js: text selection, clipboard copy and search passed');
  }
} finally {
  try {
    await browser?.close();
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
}
