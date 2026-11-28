# Parsi Glyph PDF

A browser-first TypeScript prototype for making Persian and Arabic PDFs. The renderer accepts structured document data and returns PDF bytes. It supports A4 pages, RTL headings and paragraphs, repeated table headings and raster images. Browser builds load the compiler and Vazirmatn fonts from the application's origin.

**Status.** Chrome with PDF.js passes clipboard copy and search for the Persian, Arabic, and mixed-direction test phrases. Poppler 22.02 extracts the same text in logical order after stripping its direction markers. Poppler's native search still misses the full mixed-direction sentence containing parentheses, Latin, and Persian digits. The failing case remains in the release suite, and the package remains private.

## Build and test

```sh
npm ci
npm test
npm run test:browser
npm run test:release
```

The rendering test writes `artifacts/handover-demo.pdf`, a fictional property handover record with a drawing and a 70-row table. The browser check runs the PDF.js text layer and find controller in Chrome and verifies actual clipboard text. It defaults to `/usr/bin/google-chrome`. Use `CHROME_BIN` to select another executable.

The release check also requires Poppler's `pdftotext` on PATH, Python 3 and the Poppler GLib library for native search. Use `PDFTOTEXT` to select another Poppler executable. Test files cover multi-line paragraphs, Persian and Arabic diacritics, zero-width non-joiners, Latin-heavy pages and repeated table headings.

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

Build and pack the project. Install the tarball and the pinned version of `pdfjs-dist` in a clean npm project. Run `node test/browser.mjs /path/to/clean/project` from this repository to test the installed tarball in Chrome.

## Searchable text

Typst handles the visual layout and embedded fonts. A separate measurement render locates the spans of the source text. The output preserves Typst's drawing commands and adds invisible Unicode text aligned with each line. PDF.js reads the Unicode map and Poppler reads the marked replacement text. Highlight geometry follows line bounds, and character-level highlight precision and assistive technology behavior have not been verified.

The shaping tests reproduce HarfBuzz.js RTL and lam–alef, Unicode bidi levels for Latin and Persian digits, and static font subsetting at weight 400. The mixed-script subset is 11,720 bytes from a 241,328-byte variable Vazirmatn font, with identical shaping geometry for the test text.

## Direct HarfBuzz reconstruction

The private experimental entry point `parsi-glyph-pdf/harfbuzz` exposes
`createHarfBuzzPdfRenderer` for A4 text documents. It shapes directional runs
with HarfBuzz, positions them using Unicode bidi levels, subsets the embedded
TrueType fonts by glyph ID, and writes the PDF's CID and `ToUnicode` maps
directly. Separate CIDs preserve source strings that share a visible glyph.
The reconstructed logical stream order and an adjusted visual stream order
can be compared on identical glyph placement. The visual variant is the
default for this entry point and adapts Latin-heavy mixed lines for PDF.js.
The primary renderer continues to handle document elements such as tables
and images and is the existing entry point.

Run `npm test` to generate `artifacts/harfbuzz-logical.pdf` and
`artifacts/harfbuzz-visual.pdf`. `npm run test:direct` checks the browser
clipboard and PDF.js search, Poppler extraction, and Poppler native search.
Exact Poppler extraction passes for both stream orders. Poppler 22.02 still
misses the complete mixed-direction queries with `ABC-123` and `ABC Co.`.
Both cases remain required in the release suite.

To repeat the comparison with either original Claude PDF, run
`npm run test:reference -- "/path/to/L-line-logical-jump-ligrev.pdf"`.
The originals are external fixtures. The two downloaded versions under the
same original filename tested identically for search: both engines found the
date and email, and neither found the full clause containing `ABC Co.` and
the parenthesized Persian text. The later version retained the zero-width
non-joiner in Poppler extraction. A separate negative-control query is
intentionally absent from both original documents.

## Fixed-layout report comparison

Both renderers accept a `PositionedPdfDocument` through `renderPositioned`.
The layout uses PDF points from the top left and accepts text, rules, and PNG/JPEG images.
The visit-report template in `examples/visit-report/layout.mjs` supplies the same
one-page layout to both renderers. Build the package, then run the example with
a local directory holding `data.json`, `logo.png`, `map.png`, `signature.png`
and `footer.png`. The photographed report data and cropped images are local inputs.

```sh
npm run build
node examples/visit-report/generate.mjs /path/to/input /path/to/output
```
