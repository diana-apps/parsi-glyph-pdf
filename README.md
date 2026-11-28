# Parsi Glyph PDF

A browser-first TypeScript PDF library for Persian and Arabic. It shapes text with
HarfBuzz, embeds TrueType font subsets, and writes `ToUnicode` mappings for text
selection. The renderer supports A4 headings and paragraphs, right-to-left
tables with repeated headers on subsequent pages, and PNG/JPEG images.

[Open the PDF playground](https://diana-apps.github.io/parsi-glyph-pdf/)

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

## Page settings and paragraph alignment

A flowing document can set `page.size` to A3, A4, A5, or a point-size pair,
and can set `page.orientation` and `page.margin`. Each `header` or `footer`
band declares its reserved height and positioned text, rules, or images.
Coordinates in each band start at its top-left corner and are relative to
the page margins. Enable `pageNumbers` for automatic numbering. Custom
band and numbering text can use `{{page}}` and `{{pages}}`.

A paragraph can set `align: 'justify'` and `kashida: true`. The default
last line stays aligned to the right. When the font marks safe joining
positions, the writer inserts decorative tatweel glyphs there and fills
any remaining space between words. Extraction still uses the input text.

## Templates and signatures

A version-1 template is a JSON object with a title, document blocks, and
named stages. Each stage declares its own typed fields. Pass previous
values and a stage's values to `applyTemplateStage`, then use
`resolvePdfTemplate(template, values)` as input to the renderer. Use
`{ draft: true }` to preview while required values are pending.
Text uses `{{fieldId}}`. Images can reference field IDs in the document
body and in page bands. Provide image bytes separately from the JSON.
Use `captureSignature(canvas)` to convert transparent canvas ink into
an image field.

`signPdf(pdfBytes, cmsSigner, options)` adds one detached DER CMS digital
signature. The callback signs the supplied PDF byte ranges and returns
CMS SignedData. The callback or signing service handles private keys and
certificates. The function rejects a previously signed input to preserve
its existing signature. The integration test uses a temporary certificate
via OpenSSL and verifies the signed bytes with `pdfsig` without asserting
certificate trust.

## Playground

Run `npm run playground` for the local browser UI. It previews the default
property template, captures or uploads a signature image, and downloads
a PDF. Export the template as JSON or import a version-1 JSON template to
enter the fields for each stage. Use `npm run test:playground` to exercise
the production build in Chrome and `npm run test:signature` to verify the
CMS integration.

The playground is a development example and is excluded from the npm tarball.

The playground includes a table editor for adding and deleting rows and columns,
pasting tab-separated data from a spreadsheet, and inserting template fields.
It can also demonstrate repeated headings with a 70-row sample. The edit and
PDF preview modes use the same template, and imported tables are editable.

The GitHub Pages workflow builds and tests the demo on pushes to
`codex/rtl-pdf-text` and publishes the static output. The npm release checks
run separately.

The playground's page layout panel edits the title, repeated margin text, and
the page number alignment and format. The content panel inserts and reorders
headings, paragraphs, tables, and horizontal separators. Flowing PDF tables
accept `widthPercent` (percentage of the printable width), `align`, and
`columnWeights` (relative widths in the same order as the header cells).

Drag the handles in the content list, or use the move buttons, to change
document order. Each block accepts `spaceBefore` for additional vertical
spacing in PDF points. The playground refreshes the preview after edits.

In edit mode the PDF preview shows handles for moving text and tables,
adjusting the space above a block and resizing a table. The document still
flows across pages. The separate PDF view uses the browser's PDF reader.

Call `renderer.render(document, 'visual', onLayout)` to receive the drawn
bounds of flow blocks in PDF points. A block that spans pages reports one
rectangle per page segment.

## Vue adapter

The [Vue package](packages/vue/README.md) uses the published core and includes
a property inspection example tested with the Vue and Vite versions used by DiaFlow.
