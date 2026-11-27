import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import * as hb from 'harfbuzzjs';
import makeBidi from 'bidi-js';
import subsetFont from 'subset-font';

const variableFont = await readFile(new URL('../node_modules/vazirmatn/fonts/variable/Vazirmatn[wght].ttf', import.meta.url));
const bidi = makeBidi();

function shape(bytes, text, direction = hb.Direction.RTL) {
  const font = new hb.Font(new hb.Face(new hb.Blob(new Uint8Array(bytes).buffer)));
  const buffer = new hb.Buffer();
  buffer.addText(text);
  buffer.guessSegmentProperties();
  buffer.setDirection(direction);
  buffer.setScript('Arab');
  buffer.setLanguage('fa');
  hb.shape(font, buffer);
  return buffer.getGlyphInfos().map((glyph, index) => ({
    id: glyph.codepoint,
    cluster: glyph.cluster,
    ...buffer.getGlyphPositions()[index],
  }));
}

test('HarfBuzz uses RTL, lam-alef ligature, and contextual Persian shaping', () => {
  const lamAlef = shape(variableFont, 'لا');
  const salam = shape(variableFont, 'سلام');
  assert.equal(lamAlef.length, 1);
  assert.equal(salam.length, 3);
  assert.ok(salam.every((glyph, index) => !index || glyph.cluster < salam[index - 1].cluster));
  assert.notDeepEqual(shape(variableFont, 'لا', hb.Direction.LTR), lamAlef);
  assert.notDeepEqual(shape(variableFont, 'می‌شود').map(g => g.id), shape(variableFont, 'میشود').map(g => g.id));
  assert.ok(shape(variableFont, 'السَّلَامُ').some(glyph => glyph.xAdvance === 0));
});

test('Unicode bidi keeps both digit systems and Latin runs left-to-right inside Persian', () => {
  const text = 'پلاک ABC-123 شماره ۱۴۰۵';
  const { levels, paragraphs } = bidi.getEmbeddingLevels(text, 'rtl');
  assert.equal(paragraphs[0].level, 1);
  for (const token of ['ABC-123', '۱۴۰۵']) {
    const start = text.indexOf(token);
    assert.deepEqual(Array.from(levels.slice(start, start + token.length)), Array(token.length).fill(2));
  }
  const reordered = bidi.getReorderedString(text, { levels, paragraphs });
  assert.ok(reordered.includes('ABC-123') && reordered.includes('۱۴۰۵'));
});

test('Subset at wght 400 preserves shaping positions and drops the variable axes', async t => {
  const text = 'سلام لا می‌شود (ABC-123) ۱۴۰۵ السَّلَامُ';
  const subset = await subsetFont(variableFont, text, {
    targetFormat: 'truetype',
    variationAxes: { wght: 400 },
  });
  const normalized = bytes => shape(bytes, text).map(({ id, ...geometry }) => geometry);
  assert.deepEqual(normalized(subset), normalized(variableFont));
  assert.ok(subset.length < variableFont.length * 0.1);
  assert.equal(subset.includes(Buffer.from('fvar')), false);
  t.diagnostic(`Vazirmatn: ${variableFont.length} B → ${subset.length} B`);
});
