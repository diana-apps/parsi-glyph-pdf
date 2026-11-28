# Parsi Glyph PDF

A browser-first TypeScript PDF library for Persian and Arabic. It shapes text with
HarfBuzz, embeds TrueType font subsets, and writes `ToUnicode` mappings for text
selection. The renderer supports A4 headings and paragraphs, right-to-left
tables with repeated headers on subsequent pages, and PNG/JPEG images.

## Use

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

The browser loads the packaged fonts and subsetting WASM from the application
origin. In Node, pass `regular`, `bold`, and `subsetWasm` bytes to the factory.
See `test/fixtures.mjs`. The `parsi-glyph-pdf/harfbuzz` import remains available.

`renderPositioned` accepts explicit page sizes and text, lines, and images at
coordinates in PDF points from the top left. Single-line text can be rotated by
90 degrees. The property visit template uses this interface. Its input directory
holds `data.json`, `logo.png`, `map.png`, `signature.png`, and `footer.png`.
Source photos and personal data are local inputs.

```sh
npm run build
node examples/visit-report/generate.mjs /path/to/input /path/to/output
```

## Verification

```sh
npm ci
npm test
npm run test:browser
npm run test:release
```

`npm test` writes a fictional property handover PDF with a drawing and a 70-row
table to `artifacts/handover-demo.pdf`. The browser test checks clipboard copy and
PDF.js search with Chrome. Set `CHROME_BIN` if Chrome is installed somewhere
other than `/usr/bin/google-chrome`.

The release check also uses Poppler's `pdftotext`, Python 3, and the Poppler GLib
library. Set `PDFTOTEXT` to select the executable. Clipboard copy and PDF.js
search pass on the tested phrases. Poppler 22.02 extracts those phrases correctly
after its directional markers are stripped, but its native search still misses
some full Persian/Latin sentences. Those cases remain required for release.

To compare the archived reference PDFs, use
`npm run test:reference -- /path/to/reference.pdf`.
