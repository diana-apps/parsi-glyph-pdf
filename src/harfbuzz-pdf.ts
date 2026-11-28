import createBidi from 'bidi-js';
import * as hb from 'harfbuzzjs';
import { decodePDFRawStream, PDFDocument, PDFRawStream, PDFName, PDFString, type PDFImage, type PDFRef } from 'pdf-lib';
import { validatePositioned, type PositionedPdfDocument } from './positioned.js';
import { textForActualText } from './pdf-text.js';
import { createTrueTypeSubsetter } from './font-subset.js';

export type { PositionedPdfDocument, PositionedElement } from './positioned.js';

export interface HarfBuzzAssets {
  regular?: Uint8Array;
  bold?: Uint8Array;
  subsetWasm?: Uint8Array<ArrayBuffer>;
}

export interface HarfBuzzDocument {
  title: string;
  lang?: 'fa' | 'ar';
  blocks: readonly { type: 'heading' | 'paragraph'; text: string }[];
}

interface PositionedGlyph {
  gid: number;
  unicode: string;
  x: number;
  y: number;
}

interface Run {
  level: number;
  text: string;
  glyphs: PositionedGlyph[];
  advance: number;
}

type FontSubsetter = Awaited<ReturnType<typeof createTrueTypeSubsetter>>;

const bidi = createBidi();
const layout = { width: 595.28, height: 841.89, padding: 48 };
const subsetUrl = new URL('./assets/harfbuzz-subset.wasm', import.meta.url);
const regularUrl = new URL('./assets/Vazirmatn-Regular.ttf', import.meta.url);
const boldUrl = new URL('./assets/Vazirmatn-Bold.ttf', import.meta.url);

async function loadAsset(url: URL): Promise<Uint8Array<ArrayBuffer>> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Failed to load ${url.pathname} (HTTP ${response.status})`);
  return new Uint8Array(await response.arrayBuffer());
}

function shapeRun(text: string, level: number, lang: string, font: hb.Font): Run {
  const buffer = new hb.Buffer();
  buffer.addText(text);
  buffer.guessSegmentProperties();
  buffer.setLanguage(lang);
  buffer.setDirection(level % 2 ? hb.Direction.RTL : hb.Direction.LTR);
  buffer.setFlags(hb.BufferFlag.PRESERVE_DEFAULT_IGNORABLES);
  buffer.setClusterLevel(hb.ClusterLevel.MONOTONE_GRAPHEMES);
  hb.shape(font, buffer);

  const infos = buffer.getGlyphInfos();
  const positions = buffer.getGlyphPositions();
  const indexes = new Map<number, number>();
  for (const [index, glyph] of infos.entries()) {
    const previous = indexes.get(glyph.cluster);
    if (previous === undefined || positions[index].xAdvance > positions[previous].xAdvance) {
      indexes.set(glyph.cluster, index);
    }
  }

  const clusters = [...indexes.keys()].sort((a, b) => a - b);
  const unicode = new Map<number, string>();
  for (const [index, start] of clusters.entries()) {
    const source = text.slice(start, clusters[index + 1] ?? text.length);
    unicode.set(indexes.get(start)!, level % 2 ? Array.from(source).reverse().join('') : source);
  }

  let advance = 0;
  const glyphs = infos.map((glyph, index) => {
    const { xAdvance, xOffset, yOffset } = positions[index];
    const result = {
      gid: glyph.codepoint,
      unicode: unicode.get(index) ?? '\u200b',
      x: advance + xOffset,
      y: yOffset,
    };
    advance += xAdvance;
    return result;
  });
  for (let index = 0; index < glyphs.length; index++) {
    const glyph = glyphs[index];
    if (glyph.unicode !== '\u200c' && glyph.unicode !== '\u200d') continue;
    const next = glyphs.slice(index + 1).find(candidate => /[^\p{Cf}]/u.test(candidate.unicode));
    const previous = glyphs.slice(0, index).reverse().find(candidate => /[^\p{Cf}]/u.test(candidate.unicode));
    if (next) next.unicode = glyph.unicode + next.unicode;
    else if (previous) previous.unicode += glyph.unicode;
    else continue;
    glyph.unicode = '\u200b';
  }

  return { level, text, glyphs, advance };
}

function shapeLine(
  text: string, lang: string, font: hb.Font, contentOrder: 'logical' | 'visual', direction: 'rtl' | 'ltr' = 'rtl',
) {
  const { levels } = bidi.getEmbeddingLevels(text, direction);
  const runs: Run[] = [];
  for (const token of text.matchAll(/\S+|\s+/gu)) {
    const offset = token.index;
    const word = token[0];
    let start = 0;
    for (let index = 1; index <= word.length; index++) {
      if (index < word.length && levels[offset + index] === levels[offset + start]) continue;
      const level = levels[offset + start];
      runs.push(shapeRun(word.slice(start, index), level, lang, font));
      start = index;
    }
  }
  // UAX #9 L2 determines placement. Content stream order can differ from placement.
  const order = runs.map((_, index) => index);
  const max = runs.reduce((highest, run) => Math.max(highest, run.level), 0);
  for (let level = max; level >= 1; level--) {
    for (let start = 0; start < order.length;) {
      if (runs[order[start]].level < level) {
        start++;
        continue;
      }
      let end = start + 1;
      while (end < order.length && runs[order[end]].level >= level) end++;
      order.splice(start, end - start, ...order.slice(start, end).reverse());
      start = end;
    }
  }

  const x = new Array<number>(runs.length);
  let advance = 0;
  for (const index of order) {
    x[index] = advance;
    advance += runs[index].advance;
  }
  const chars = Array.from(text);
  const rtlChars = chars.filter(char => ['R', 'AL', 'AN'].includes(bidi.getBidiCharTypeName(char))).length;
  // PDF.js may infer an LTR base for a visually ordered line whose Latin text dominates.
  // Emit runs in reading order on those mixed lines and keep spaces in the preceding run.
  const logical = contentOrder === 'logical' || (rtlChars > 0 && rtlChars / chars.length < 0.3);
  if (logical) {
    let prior: Run | undefined;
    for (const run of runs) {
      if (!/^\s+$/u.test(run.text)) {
        prior = run;
        continue;
      }
      if (!prior) continue;
      const rtl = Boolean(prior.level % 2);
      const index = rtl ? 0 : prior.glyphs.length - 1;
      const glyph = prior.glyphs[index];
      if (!glyph) continue;
      glyph.unicode = rtl ? run.text + glyph.unicode : glyph.unicode + run.text;
      for (const space of run.glyphs) space.unicode = '\u200b';
    }
  }

  return {
    text,
    advance,
    glyphs: (logical ? runs.map((_, index) => index) : order)
      .flatMap(index => runs[index].glyphs.map(glyph => ({ ...glyph, x: glyph.x + x[index] }))),
  };
}

function wrap(text: string, maxUnits: number, shape: (text: string) => ReturnType<typeof shapeLine>) {
  return text.split(/\r\n|[\n\r]/u).flatMap(paragraph => {
    const lines: ReturnType<typeof shapeLine>[] = [];
    let pending = '';
    let shaped = shape('');
    for (const part of paragraph.match(/\S+|\s+/gu) ?? []) {
      const candidate = shape(pending + part);
      if (pending.trim() && part.trim() && candidate.advance > maxUnits) {
        lines.push(shape(pending.trimEnd()));
        pending = part;
        shaped = shape(part);
      } else {
        pending += part;
        shaped = candidate;
      }
    }
    lines.push(pending.endsWith(' ') ? shape(pending.trimEnd()) : shaped);
    return lines;
  });
}

function hexCode(value: number) {
  return value.toString(16).padStart(4, '0');
}

function unicodeHex(value: string) {
  return Array.from({ length: value.length }, (_, index) => hexCode(value.charCodeAt(index))).join('');
}

function createFontEncoding(fontBytes: Uint8Array, fontName: string, resource: string, subset: FontSubsetter) {
  const binary = Uint8Array.from(fontBytes).buffer;
  const face = new hb.Face(new hb.Blob(binary));
  const font = new hb.Font(face);
  const entries = [{ gid: 0, unicode: '\u200b' }];
  const codes = new Map<string, number>();
  const normalize = (units: number) => units * 1000 / face.upem;

  return {
    font,
    resource,
    code(glyph: PositionedGlyph): number {
      const key = `${glyph.gid}:${glyph.unicode}`;
      let code = codes.get(key);
      if (code === undefined) {
        code = entries.length;
        if (code > 65535) throw new Error('PDF font exceeds the 16-bit character range');
        codes.set(key, code);
        entries.push({ gid: glyph.gid, unicode: glyph.unicode });
      }
      return code;
    },
    width(gid: number) {
      return normalize(font.glyphHAdvance(gid));
    },
    embed(pdf: PDFDocument): PDFRef {
      const { context } = pdf;
      const gids = new Set(entries.map(entry => entry.gid));
      const subsetBytes = subset(fontBytes, gids);
      const fontFile = context.register(context.flateStream(subsetBytes, { Length1: subsetBytes.length }));
      const ascent = normalize(font.hExtents().ascender);
      const descent = normalize(font.hExtents().descender);
      const extents = [...gids].map(gid => font.glyphExtents(gid)).filter(value => value !== undefined);
      const minX = Math.min(0, ...extents.map(value => value.xBearing));
      const maxX = Math.max(0, ...extents.map(value => value.xBearing + value.width));
      const maxY = Math.max(0, ...extents.map(value => value.yBearing));
      const minY = Math.min(0, ...extents.map(value => value.yBearing + value.height));
      const descriptor = context.register(context.obj({
        Type: 'FontDescriptor', FontName: fontName, Flags: 4,
        FontBBox: [minX, minY, maxX, maxY].map(normalize),
        ItalicAngle: 0, Ascent: ascent, Descent: descent, CapHeight: ascent * 0.75, StemV: 80,
        FontFile2: fontFile,
      }));

      const gidMap = new Uint8Array(entries.length * 2);
      const mapping = new DataView(gidMap.buffer);
      for (const [code, entry] of entries.entries()) mapping.setUint16(code * 2, entry.gid);
      const descendant = context.register(context.obj({
        Type: 'Font', Subtype: 'CIDFontType2', BaseFont: fontName, FontDescriptor: descriptor,
        CIDSystemInfo: { Registry: PDFString.of('Adobe'), Ordering: PDFString.of('Identity'), Supplement: 0 },
        CIDToGIDMap: context.register(context.flateStream(gidMap)),
        W: [0, entries.map(entry => normalize(font.glyphHAdvance(entry.gid)))],
      }));

      const cmap = [
        '/CIDInit /ProcSet findresource begin 12 dict begin begincmap',
        '/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def',
        '/CMapName /Parsi-UTF16 def /CMapType 2 def',
        '1 begincodespacerange <0000> <FFFF> endcodespacerange',
      ];
      for (let offset = 0; offset < entries.length; offset += 100) {
        const batch = entries.slice(offset, offset + 100);
        cmap.push(`${batch.length} beginbfchar`);
        for (const [index, entry] of batch.entries()) {
          cmap.push(`<${hexCode(offset + index)}> <${unicodeHex(entry.unicode)}>`);
        }
        cmap.push('endbfchar');
      }
      cmap.push('endcmap CMapName currentdict /CMap defineresource pop end end');
      return context.register(context.obj({
        Type: 'Font', Subtype: 'Type0', Encoding: 'Identity-H', BaseFont: fontName,
        DescendantFonts: [descendant],
        ToUnicode: context.register(context.flateStream(cmap.join('\n'))),
      }));
    },
  };
}

interface RenderedLine {
  text: string;
  glyphs: PositionedGlyph[];
  x: number;
  y: number;
  size: number;
  encoding: ReturnType<typeof createFontEncoding>;
  rotateAbout?: { x: number; y: number };
}

function emitLine({ text, glyphs, x, y, size, encoding, rotateAbout }: RenderedLine, pageRtl: boolean) {
  const scale = size / encoding.font.face.upem;
  const main = glyphs.filter(glyph => glyph.unicode !== '\u200b');
  const marks = glyphs.filter(glyph => glyph.gid && glyph.unicode === '\u200b');
  const commands: string[] = [];
  const format = (number: number) => number.toFixed(5);
  let row: string[] = [];
  let cursor = 0;
  let lastY = Number.NaN;
  for (const glyph of main) {
    const nextX = x + glyph.x * scale;
    const nextY = y + glyph.y * scale;
    if (nextY !== lastY) {
      if (row.length) commands.push(`[${row.join(' ')}] TJ`);
      commands.push(`1 0 0 1 ${format(nextX)} ${format(nextY)} Tm`);
      row = [];
      cursor = nextX;
      lastY = nextY;
    }
    const shift = (cursor - nextX) * 1000 / size;
    if (Math.abs(shift) >= 0.00001) row.push(format(shift));
    row.push(`<${hexCode(encoding.code(glyph))}>`);
    cursor = nextX + encoding.width(glyph.gid) * size / 1000;
  }
  if (row.length) commands.push(`[${row.join(' ')}] TJ`);
  const paintMarks = marks.map(glyph =>
    `1 0 0 1 ${format(x + glyph.x * scale)} ${format(y + glyph.y * scale)} Tm <${hexCode(encoding.code(glyph))}> Tj`,
  ).join('\n');
  const decoration = paintMarks
    ? `/Span << /ActualText <FEFF> >> BDC BT /${encoding.resource} ${size} Tf ${paintMarks} ET EMC\n`
    : '';
  const unicode = unicodeHex(textForActualText(text, pageRtl));
  const content = `${decoration}/Span << /ActualText <FEFF${unicode}> >> BDC\nBT /${encoding.resource} ${size} Tf ${commands.join('\n')} ET\nEMC`;
  if (!rotateAbout) return content;
  return `q 0 1 -1 0 ${format(rotateAbout.x + rotateAbout.y)} ${format(rotateAbout.y - rotateAbout.x)} cm\n${content}\nQ`;
}

async function embedPng(pdf: PDFDocument, data: Uint8Array): Promise<PDFImage> {
  const image = await pdf.embedPng(data);
  // PNG IHDR color types 0 and 4 are grayscale, with type 4 including alpha.
  if (data[25] !== 0 && data[25] !== 4) return image;

  await image.embed();
  const stream = pdf.context.lookup(image.ref);
  if (!(stream instanceof PDFRawStream)) return image;
  const rgb = decodePDFRawStream(stream).decode();
  if (rgb.length !== image.width * image.height * 3) return image;
  const grayscale = new Uint8Array(rgb.length / 3);
  for (let pixel = 0; pixel < grayscale.length; pixel++) {
    const i = pixel * 3;
    if (rgb[i] !== rgb[i + 1] || rgb[i] !== rgb[i + 2]) return image;
    grayscale[pixel] = rgb[i];
  }

  const grayStream = pdf.context.flateStream(grayscale, {
    Type: 'XObject', Subtype: 'Image', Width: image.width, Height: image.height,
    ColorSpace: 'DeviceGray', BitsPerComponent: 8,
    SMask: stream.dict.get(PDFName.of('SMask')),
  });
  pdf.context.assign(image.ref, grayStream);
  return image;
}

/** A direct TrueType/ToUnicode writer for evaluating the reconstructed Claude approach. */
export async function createHarfBuzzPdfRenderer(assets: HarfBuzzAssets = {}) {
  const [regularBytes, boldBytes, subsetWasm] = await Promise.all([
    assets.regular ?? loadAsset(regularUrl),
    assets.bold ?? loadAsset(boldUrl),
    assets.subsetWasm ?? loadAsset(subsetUrl),
  ]);
  const subset = await createTrueTypeSubsetter(subsetWasm);
  function fonts() {
    return {
      regular: createFontEncoding(regularBytes, 'PRSGPH+Vazirmatn-Regular', 'PR', subset),
      bold: createFontEncoding(boldBytes, 'PRSGPB+Vazirmatn-Bold', 'PB', subset),
    };
  }

  function lineStream(lines: RenderedLine[]) {
    const directions = lines.flatMap(line => Array.from(line.text, char => bidi.getBidiCharTypeName(char)));
    const rtl = directions.filter(direction => direction === 'R' || direction === 'AL').length;
    const ltr = directions.filter(direction => direction === 'L').length;
    return lines.map(line => emitLine(line, rtl >= ltr)).join('\n');
  }

  return {
    async renderPositioned(document: PositionedPdfDocument): Promise<Uint8Array> {
      validatePositioned(document);
      const { width, height, lang = 'fa' } = document;
      if (lang !== 'fa' && lang !== 'ar') throw new TypeError('lang must be fa or ar');

      const pdf = await PDFDocument.create();
      pdf.setTitle(document.title);
      const { regular, bold } = fonts();
      const images = new Map<Uint8Array, PDFImage>();
      const outputPages = [];
      for (const elements of document.pages) {
        const page = pdf.addPage([width, height]);
        const lines: RenderedLine[] = [];
        for (const item of elements) {
          if (item.type === 'line') {
            page.drawLine({
              start: { x: item.x, y: height - item.y },
              end: { x: item.x2, y: height - item.y2 },
              thickness: item.weight,
            });
            continue;
          }
          if (item.type === 'image') {
            let img = images.get(item.data);
            if (!img) {
              img = await (item.format === 'png' ? embedPng(pdf, item.data) : pdf.embedJpg(item.data));
              images.set(item.data, img);
            }
            page.drawImage(img, { x: item.x, y: height - item.y - item.height, width: item.width, height: item.height });
            continue;
          }

          const textLines = item.value.split('\n');
          const encoding = item.bold ? bold : regular;
          const { font } = encoding;
          const lineHeight = item.size * 1.2;
          const vertical = item.rotation === 90;
          const center = { x: item.x + item.width / 2, y: item.y + item.height / 2 };
          const boxWidth = vertical ? item.height : item.width;
          const top = center.y - textLines.length * lineHeight / 2;
          const left = center.x - boxWidth / 2;
          for (const [index, value] of textLines.entries()) {
            if (!value) continue;
            const line = shapeLine(value, lang, font, 'visual', item.direction);
            const width = line.advance * item.size / font.face.upem;
            const offset = item.align === 'left' ? 0 : (boxWidth - width) * (item.align === 'center' ? 0.5 : 1);
            lines.push({
              ...line, x: left + offset, y: height - (top + index * lineHeight + item.size * 0.91),
              rotateAbout: vertical ? { x: center.x, y: height - center.y } : undefined,
              size: item.size, encoding,
            });
          }
        }
        outputPages.push({ page, stream: lineStream(lines) });
      }

      const fixedFonts = [regular, bold].map(font => [PDFName.of(font.resource), font.embed(pdf)] as const);
      for (const { page, stream } of outputPages) {
        for (const [resource, ref] of fixedFonts) page.node.setFontDictionary(resource, ref);
        page.node.addContentStream(pdf.context.register(pdf.context.flateStream(stream)));
      }
      return pdf.save({ updateFieldAppearances: false });
    },

    async render(document: HarfBuzzDocument, contentOrder: 'logical' | 'visual' = 'visual'): Promise<Uint8Array> {
      const lang = document.lang ?? 'fa';
      if (lang !== 'fa' && lang !== 'ar') throw new TypeError('lang must be fa or ar');
      const pdf = await PDFDocument.create();
      pdf.setTitle(document.title);
      const { regular, bold } = fonts();
      const pages: RenderedLine[][] = [[]];
      let y = layout.height - layout.padding;
      const blocks = [{ type: 'heading', text: document.title }, ...document.blocks];

      for (const [index, block] of blocks.entries()) {
        if (block.type !== 'heading' && block.type !== 'paragraph') throw new TypeError('Expected a text block');
        const encoding = block.type === 'heading' ? bold : regular;
        const size = index === 0 ? 20 : block.type === 'heading' ? 15 : 12;
        const shape = (line: string) => shapeLine(line, lang, encoding.font, contentOrder);
        const maxUnits = (layout.width - layout.padding * 2) * encoding.font.face.upem / size;
        for (const line of wrap(block.text, maxUnits, shape)) {
          if (y < layout.padding + size) {
            pages.push([]);
            y = layout.height - layout.padding;
          }
          if (line.glyphs.length) {
            const x = layout.width - layout.padding - line.advance * size / encoding.font.face.upem;
            pages.at(-1)!.push({ ...line, x, y, size, encoding });
          }
          y -= size * 1.6;
        }
        y -= size * 0.45;
      }

      const streams = pages.map(lineStream);
      const resources = pdf.context.obj({ PR: regular.embed(pdf), PB: bold.embed(pdf) });
      for (const contents of streams) {
        const page = pdf.addPage([layout.width, layout.height]);
        page.node.set(PDFName.of('Resources'), pdf.context.obj({ Font: resources }));
        page.node.set(PDFName.of('Contents'), pdf.context.register(pdf.context.flateStream(contents)));
      }
      return pdf.save({ updateFieldAppearances: false });
    },
  };
}
