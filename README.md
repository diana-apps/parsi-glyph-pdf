# Parsi Glyph PDF

A browser-first TypeScript prototype for making Persian and Arabic PDFs. The renderer accepts structured document data and returns PDF bytes. It supports A4 pages, RTL headings and paragraphs, repeated table headings and raster images. Browser builds load the compiler and Vazirmatn fonts from the application's origin.

**Status.** The prototype renders correctly in visual inspection. RTL text extraction is a release blocker. The npm package is marked private.

## Build and test

```sh
npm ci
npm test
npm run test:release
```

The rendering test produces `artifacts/handover-demo.pdf`, a fictional property handover record with a drawing and a 70-row table. The release check requires Poppler's `pdftotext` on PATH and checks the same PDF with PDF.js. The release check currently fails: Poppler and PDF.js do not extract the original Persian/Arabic phrases. A simple case is `سلام`, which can be extracted as `سالم`.

## API

```ts
import { createPdfRenderer } from 'parsi-glyph-pdf';

const renderer = await createPdfRenderer();
const bytes = await renderer.render({
  title: 'صورت‌جلسه تحویل ملک',
  blocks: [
    { type: 'paragraph', text: 'ملک آزمایشی تحویل داده شد.' },
    { type: 'table', headers: ['شماره', 'شرح'], rows: [['۱', 'کلید ورودی']] },
  ],
});
```

For Node or custom asset hosting, pass the WASM and font bytes through the `createPdfRenderer` options. See `test/fixtures.mjs`.

## Installed package smoke test

Build and pack the project. Install the tarball in a clean npm project, copy `test/browser-smoke.html` to its root as `index.html`, serve the root over local HTTP, then open it in Chrome. The page should display `PDF_OK` with the byte count.

## Shaping experiments

The tests reproduce the HarfBuzz.js RTL and lam–alef experiment, Unicode bidi levels for Latin and Persian digits, and static font subsetting at weight 400. The mixed-script subset is 11,720 bytes from a 241,328-byte variable Vazirmatn font, with identical shaping geometry for the test text. The runtime prototype uses the Typst WASM compiler. The shaping experiments are independent checks and do not replace PDF text extraction tests.
