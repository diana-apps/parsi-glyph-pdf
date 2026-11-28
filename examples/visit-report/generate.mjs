import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createPdfRenderer } from '../../dist/index.js';
import { createHarfBuzzPdfRenderer } from '../../dist/harfbuzz-pdf.js';
import { visitReport } from './layout.mjs';

const [input, output] = process.argv.slice(2);
if (!input || !output) throw new Error('Usage: node examples/visit-report/generate.mjs INPUT_DIRECTORY OUTPUT_DIRECTORY');
const asset = name => readFile(new URL(`../../dist/assets/${name}`, import.meta.url));
const [data, logo, map, signature, footer, regular, bold, wasm, subsetWasm] = await Promise.all([
  readFile(join(input, 'data.json'), 'utf8').then(JSON.parse),
  readFile(join(input, 'logo.png')),
  readFile(join(input, 'map.png')),
  readFile(join(input, 'signature.png')),
  readFile(join(input, 'footer.png')),
  asset('Vazirmatn-Regular.ttf'),
  asset('Vazirmatn-Bold.ttf'),
  asset('typst-compiler.wasm'),
  asset('harfbuzz-subset.wasm'),
]);
const document = visitReport(data, { logo, map, signature, footer });
await mkdir(output, { recursive: true });
for (const [name, renderer] of [
  ['typst', await createPdfRenderer({ regular, bold, wasm })],
  ['harfbuzz', await createHarfBuzzPdfRenderer({ regular, bold, subsetWasm })],
]) {
  await writeFile(join(output, `visit-report-${name}.pdf`), await renderer.renderPositioned(document));
}
