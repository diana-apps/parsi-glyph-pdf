import createBidi from 'bidi-js';
import {
  decodePDFRawStream, PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName,
  PDFNumber, PDFRawStream, PDFString,
} from 'pdf-lib';

const bidi = createBidi();
const markerOrigin = 'https://text.parsi-glyph.invalid/';
const name = PDFName.of;
const decoder = new TextDecoder('latin1');

export interface TextMarker {
  group: number;
  offset: number;
  value: string;
}

interface Bounds {
  left: number;
  right: number;
  bottom: number;
  top: number;
}

interface Fragment extends Bounds, TextMarker {}

interface Line extends Bounds {
  group: number;
  text: string;
}

export function markerUrl(index: number): string {
  return markerOrigin + index;
}

function readLines(measured: PDFDocument, markers: TextMarker[], groups: string[]): Line[][] {
  return measured.getPages().map(page => {
    const fragments = new Map<string, Fragment>();
    const annotations = page.node.Annots();
    for (let index = 0; annotations && index < annotations.size(); index++) {
      const annotation = annotations.lookupMaybe(index, PDFDict);
      const action = annotation?.lookupMaybe(name('A'), PDFDict);
      const uri = action?.lookupMaybe(name('URI'), PDFString, PDFHexString)?.decodeText();
      if (!uri?.startsWith(markerOrigin)) continue;
      const markerIndex = Number(uri.slice(markerOrigin.length));
      const marker = markers[markerIndex];
      const rect = annotation?.lookupMaybe(name('Rect'), PDFArray);
      if (!marker || !rect) throw new Error('Invalid PDF text measurement');
      const [left, bottom, right, top] = rect.asArray().map(value => (value as PDFNumber).asNumber());
      const key = `${markerIndex}:${bottom}`;
      const previous = fragments.get(key);
      if (previous) {
        previous.left = Math.min(previous.left, left);
        previous.right = Math.max(previous.right, right);
      } else if (right > left && top > bottom) {
        fragments.set(key, { ...marker, left, right, bottom, top });
      }
    }

    const byGroup = new Map<number, Map<number, Fragment[]>>();
    for (const fragment of fragments.values()) {
      let rows = byGroup.get(fragment.group);
      if (!rows) byGroup.set(fragment.group, rows = new Map());
      let row = rows.get(fragment.bottom);
      if (!row) rows.set(fragment.bottom, row = []);
      row.push(fragment);
    }
    const lines: Line[] = [];
    for (const [group, rows] of byGroup) {
      for (const row of rows.values()) {
        row.sort((a, b) => a.offset - b.offset);
        const first = row[0];
        const last = row[row.length - 1];
        lines.push({
          group,
          text: groups[group].slice(first.offset, last.offset + last.value.length),
          left: Math.min(...row.map(fragment => fragment.left)),
          right: Math.max(...row.map(fragment => fragment.right)),
          bottom: first.bottom,
          top: first.top,
        });
      }
    }
    return lines.sort((a, b) => b.bottom - a.bottom || b.right - a.right);
  });
}

function hex(value: string): string {
  let output = '';
  for (let index = 0; index < value.length; index++) {
    output += value.charCodeAt(index).toString(16).padStart(4, '0');
  }
  return output;
}

function cmap(entries: [string, string][]): string {
  const sections: string[] = [];
  for (let index = 0; index < entries.length; index += 100) {
    const batch = entries.slice(index, index + 100);
    sections.push(`${batch.length} beginbfchar`,
      ...batch.map(([code, text]) => `<${code}> <${hex(text)}>`), 'endbfchar');
  }
  return [
    '/CIDInit /ProcSet findresource begin 12 dict begin begincmap',
    '/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def',
    '/CMapName /ParsiText def /CMapType 2 def',
    '1 begincodespacerange <0000> <FFFF> endcodespacerange',
    ...sections,
    'endcmap CMapName currentdict /CMap defineresource pop end end',
  ].join('\n');
}

// PDF.js applies bidi reordering to each extracted text item. Feed it the visual order.
function visualForTextLayer(text: string): string {
  const chars = Array.from(text);
  const rtl = chars.filter(char => ['AL', 'R', 'AN'].includes(bidi.getBidiCharTypeName(char))).length;
  const levels = bidi.getEmbeddingLevels(text, text.length > 4 && rtl / chars.length < 0.3 ? 'ltr' : 'rtl');
  return bidi.getReorderedIndices(text, levels).map(index => text[index]).join('');
}

// Poppler reads marked replacement text in visual order and uses direction marks at run boundaries.
function textForActualText(text: string, pageRtl: boolean): string {
  const chars = Array.from(text);
  const direction = (char: string) => {
    const type = bidi.getBidiCharTypeName(char);
    if (type === 'R' || type === 'AL') return 'rtl';
    if (type === 'L' || type === 'EN' || type === 'AN') return 'ltr';
    return undefined;
  };
  const directions = chars.map(direction);
  let before: 'rtl' | 'ltr' | undefined;
  let after: typeof before;
  const nextDirection: (typeof before)[] = new Array(chars.length);
  for (let index = chars.length - 1; index >= 0; index--) {
    nextDirection[index] = after;
    after = directions[index] ?? after;
  }

  const runs: { rtl: boolean; chars: string[] }[] = [];
  const paragraph = pageRtl ? 'rtl' : 'ltr';
  for (const [index, char] of chars.entries()) {
    const strong = directions[index];
    const after = nextDirection[index];
    const resolved = strong ?? (/^\p{M}$/u.test(char) ? before : before === after ? before : undefined);
    const rtl = (resolved ?? paragraph) === 'rtl' && (pageRtl || !/[\p{P}\p{S}]/u.test(char));
    const previous = runs[runs.length - 1];
    if (!previous || previous.rtl !== rtl) runs.push({ rtl, chars: [char] });
    else previous.chars.push(char);
    before = strong ?? before;
  }

  if (pageRtl) runs.reverse();
  return runs.map(run => {
    if (!run.rtl) {
      const value = run.chars.join('');
      return pageRtl && runs.length > 1 ? `\u200f${value}\u200f` : value;
    }
    const reversed = run.chars.reverse();
    return pageRtl
      ? reversed.map(char => /[\p{P}\p{S}]/u.test(char) ? `\u200f${char}\u200f` : char).join('')
      : `\u200f${reversed.join('')}\u200e`;
  }).join('');
}

/** Add a model-derived Unicode text layer aligned with the original, visually shaped lines. */
export async function reattachText(
  rendered: Uint8Array, measurement: Uint8Array, markers: TextMarker[], groups: string[],
): Promise<Uint8Array> {
  const [pdf, measured] = await Promise.all([PDFDocument.load(rendered, { updateMetadata: false }), PDFDocument.load(measurement, { updateMetadata: false })]);
  const lines = readLines(measured, markers, groups);
  const pages = pdf.getPages();
  if (pages.length !== lines.length) throw new Error('Text measurement changed PDF pagination');

  const originals = new Set<PDFDict>();
  for (const [index, page] of pages.entries()) {
    if (!lines[index].length) continue;
    const fonts = page.node.Resources()?.lookupMaybe(name('Font'), PDFDict);
    const visibleFonts = fonts?.values().map(ref => pdf.context.lookupMaybe(ref, PDFDict));
    if (!fonts || !visibleFonts?.length || visibleFonts.some(font => !font)) {
      throw new Error('Unable to locate the PDF text font');
    }
    for (const font of visibleFonts) originals.add(font!);

    const base = visibleFonts[0]!;
    const font = base.clone(pdf.context);
    const descendants = base.lookup(name('DescendantFonts'), PDFArray);
    const descendant = descendants.lookup(0, PDFDict).clone(pdf.context);
    descendant.delete(name('W'));
    descendant.set(name('DW'), PDFNumber.of(1000));
    font.set(name('DescendantFonts'), pdf.context.obj([pdf.context.register(descendant)]));

    const entries: [string, string][] = [];
    // Suppress the original extraction while retaining drawing commands and glyph placement.
    const originalContents = page.node.Contents();
    const streams = originalContents instanceof PDFArray
      ? originalContents.asArray().map(ref => pdf.context.lookup(ref) as PDFRawStream)
      : originalContents instanceof PDFRawStream ? [originalContents] : [];
    const content = streams.map(stream => decoder.decode(decodePDFRawStream(stream).decode()))
      .join('\n').replace(/\/ActualText\s*<[0-9a-fA-F\s]*>/g, '');

    const directions = lines[index].flatMap(line => Array.from(line.text, char => bidi.getBidiCharTypeName(char)));
    const rtl = directions.filter(direction => direction === 'R' || direction === 'AL').length;
    const ltr = directions.filter(direction => direction === 'L').length;
    const layer = lines[index].map(line => {
      const visual = visualForTextLayer(line.text);
      // Keep UTF-16 destinations short for readers with fixed CMap token buffers.
      const codes = Array.from(visual).reduce<string[]>((chunks, char) => {
        let i = chunks.length - 1;
        if (i < 0 || chunks[i].length + char.length > 30) i = chunks.push('') - 1;
        chunks[i] += char;
        return chunks;
      }, []).map(part => {
        if (entries.length >= 65535) throw new Error('Too many text spans on one PDF page');
        const code = (entries.length + 1).toString(16).padStart(4, '0');
        entries.push([code, part]);
        return code;
      });

      const actual = hex(textForActualText(line.text, rtl >= ltr));
      const fontSize = (line.top - line.bottom) * 0.69;
      const span = (line.right - line.left) / (fontSize * codes.length) * 100;
      return `/Span << /ActualText <FEFF${actual}> >> BDC BT /ParsiText ${fontSize.toFixed(4)} Tf ${span.toFixed(4)} Tz 3 Tr 1 0 0 1 ${line.left.toFixed(4)} ${(line.bottom + 0.32 * fontSize).toFixed(4)} Tm <${codes.join('')}> Tj ET EMC`;
    }).join('\n');
    font.set(name('ToUnicode'), pdf.context.register(pdf.context.flateStream(cmap(entries))));
    fonts.set(name('ParsiText'), pdf.context.register(font));
    page.node.set(name('Contents'), pdf.context.register(pdf.context.flateStream(
      `/Span << /ActualText <FEFF> >> BDC\n${content}\nEMC\n${layer}\n`,
    )));
  }

  for (const font of originals) {
    const descendant = font.lookup(name('DescendantFonts'), PDFArray).lookup(0, PDFDict);
    const descriptor = descendant.lookup(name('FontDescriptor'), PDFDict);
    const cidSet = descriptor.lookup(name('CIDSet'));
    if (!(cidSet instanceof PDFRawStream)) throw new Error('Unexpected Typst CID font');
    const cids = decodePDFRawStream(cidSet).decode();
    const entries: [string, string][] = [];
    for (const [index, byte] of cids.entries()) {
      for (let bit = 0; bit < 8; bit++) {
        if (byte & (128 >> bit)) entries.push([(index * 8 + bit).toString(16).padStart(4, '0'), '\u200b']);
      }
    }
    if (entries[0]?.[0] !== '0000') entries.unshift(['0000', '\u200b']);
    font.set(name('ToUnicode'), pdf.context.register(pdf.context.flateStream(cmap(entries))));
  }

  return pdf.save({ updateFieldAppearances: false });
}
