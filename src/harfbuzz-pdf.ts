import createBidi from 'bidi-js';
import * as hb from 'harfbuzzjs';
import { decodePDFRawStream, PDFDocument, PDFRawStream, PDFName, PDFString, type PDFImage, type PDFPage, type PDFRef } from 'pdf-lib';
import { validatePositioned, type PositionedElement, type PositionedPdfDocument } from './positioned.js';
import { pageBandElements, pageGeometry, type PdfPageOptions } from './page-options.js';
import { textForActualText } from './pdf-text.js';
import { createTrueTypeSubsetter } from './font-subset.js';

export type { PositionedPdfDocument, PositionedElement } from './positioned.js';
export { PAGE_SIZES, type PdfPageOptions, type PdfPageBand } from './page-options.js';

export interface HarfBuzzAssets {
  regular?: Uint8Array;
  bold?: Uint8Array;
  subsetWasm?: Uint8Array<ArrayBuffer>;
}

export type PdfBlock = {
  /** Additional space above the block, in PDF points. */
  spaceBefore?: number;
} & (
  | { type: 'heading'; text: string }
  | { type: 'paragraph'; text: string; align?: 'left' | 'center' | 'right' | 'justify'; kashida?: boolean }
  | { type: 'rule' }
  | { type: 'table'; headers: readonly string[]; rows: readonly (readonly string[])[];
      widthPercent?: number; align?: 'left' | 'center' | 'right'; columnWeights?: readonly number[] }
  | { type: 'image'; data: Uint8Array; format: 'png' | 'jpeg'; caption?: string;
      maxWidth?: number; maxHeight?: number; align?: 'left' | 'center' | 'right' }
);

/** Bounds in PDF points from the top left of a page. Page and block indexes are zero-based. */
export interface PdfBlockBox {
  pageIndex: number;
  blockIndex: number;
  x: number;
  y: number;
  width: number;
  height: number;
  contentLeft: number;
  contentWidth: number;
}

export interface HarfBuzzDocument {
  title: string;
  lang?: 'fa' | 'ar';
  page?: PdfPageOptions;
  blocks: readonly PdfBlock[];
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
  insertions: number[];
}

type FontSubsetter = Awaited<ReturnType<typeof createTrueTypeSubsetter>>;

const bidi = createBidi();
const subsetUrl = new URL('./assets/harfbuzz-subset.wasm', import.meta.url);
const regularUrl = new URL('./assets/Vazirmatn-Regular.ttf', import.meta.url);
const boldUrl = new URL('./assets/Vazirmatn-Bold.ttf', import.meta.url);

async function loadAsset(url: URL): Promise<Uint8Array<ArrayBuffer>> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Failed to load ${url.pathname} (HTTP ${response.status})`);
  return new Uint8Array(await response.arrayBuffer());
}

function shapeRun(text: string, level: number, lang: string, font: hb.Font, start: number): Run {
  const buffer = new hb.Buffer();
  buffer.addText(text);
  buffer.guessSegmentProperties();
  buffer.setLanguage(lang);
  buffer.setDirection(level % 2 ? hb.Direction.RTL : hb.Direction.LTR);
  buffer.setFlags(hb.BufferFlag.PRESERVE_DEFAULT_IGNORABLES | hb.BufferFlag.PRODUCE_SAFE_TO_INSERT_TATWEEL);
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

  const insertions = level % 2
    ? [...new Set(infos
      .filter(glyph => (glyph.flags & hb.GlyphFlag.SAFE_TO_INSERT_TATWEEL) && glyph.cluster > 0)
      .map(glyph => start + glyph.cluster))]
    : [];
  return { level, text, glyphs, advance, insertions };
}

function shapeLine(
  text: string, lang: string, font: hb.Font, contentOrder: 'logical' | 'visual', direction: 'rtl' | 'ltr' = 'rtl',
) {
  const chars = Array.from(text);
  const rtlChars = chars.filter(char => ['R', 'AL', 'AN'].includes(bidi.getBidiCharTypeName(char))).length;
  const naturalDirection = rtlChars || !/\p{Script=Latin}/u.test(text) ? direction : 'ltr';
  const { levels } = bidi.getEmbeddingLevels(text, naturalDirection);
  const runs: Run[] = [];
  for (const token of text.matchAll(/\S+|\s+/gu)) {
    const offset = token.index;
    const word = token[0];
    let start = 0;
    for (let index = 1; index <= word.length; index++) {
      if (index < word.length && levels[offset + index] === levels[offset + start]) continue;
      const level = levels[offset + start];
      runs.push(shapeRun(word.slice(start, index), level, lang, font, offset + start));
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
  const logical = contentOrder === 'logical';
  // PDF.js infers an LTR base for Latin-heavy mixed text. Its extraction order can differ from the layout.
  const copyAsSpan = !logical && naturalDirection === 'rtl' && chars.length > 4 &&
    rtlChars > 0 && rtlChars / chars.length < 0.3;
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
    copyAsSpan,
    spaces: runs.flatMap((run, index) => /^ +$/u.test(run.text) ? [x[index] + run.advance] : []),
    insertions: runs.flatMap(run => run.insertions).sort((first, second) => first - second),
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
    return lines.map((line, index) => ({ ...line, last: index === lines.length - 1 }));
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

type FontEncoding = ReturnType<typeof createFontEncoding>;
type ShapedLine = ReturnType<typeof shapeLine>;

interface RenderedLine {
  text: string;
  glyphs: PositionedGlyph[];
  x: number;
  y: number;
  size: number;
  advance: number;
  copyAsSpan: boolean;
  encoding: FontEncoding;
  rotateAbout?: { x: number; y: number };
}

function emitLine(
  { text, glyphs, x, y, size, advance, copyAsSpan: preferSpan, encoding, rotateAbout }: RenderedLine, pageRtl: boolean,
) {
  const scale = size / encoding.font.face.upem;
  const main = glyphs.filter(glyph => glyph.unicode !== '\u200b');
  const spanGlyph = preferSpan ? main.find(glyph => encoding.width(glyph.gid) > 0) : undefined;
  const copyAsSpan = spanGlyph !== undefined;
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
    const visibleGlyph = copyAsSpan ? { ...glyph, unicode: '\u200b' } : glyph;
    row.push(`<${hexCode(encoding.code(visibleGlyph))}>`);
    cursor = nextX + encoding.width(glyph.gid) * size / 1000;
  }
  if (row.length) commands.push(`[${row.join(' ')}] TJ`);
  const paintMarks = marks.map(glyph =>
    `1 0 0 1 ${format(x + glyph.x * scale)} ${format(y + glyph.y * scale)} Tm <${hexCode(encoding.code(glyph))}> Tj`,
  ).join('\n');
  const paint = `BT /${encoding.resource} ${size} Tf ${paintMarks} ${commands.join('\n')} ET`;
  const unicode = unicodeHex(textForActualText(text, pageRtl));
  let content;
  if (spanGlyph) {
    const chars = Array.from(text);
    const rtl = chars.filter(char => ['R', 'AL', 'AN'].includes(bidi.getBidiCharTypeName(char))).length;
    const levels = bidi.getEmbeddingLevels(text, chars.length > 4 && rtl / chars.length < 0.3 ? 'ltr' : 'rtl');
    const visual = bidi.getReorderedIndices(text, levels).map(index => text[index]).join('');
    const chunks: string[] = [];
    for (const char of Array.from(visual)) {
      let index = chunks.length - 1;
      if (index < 0 || chunks[index].length + char.length > 30) index = chunks.push('') - 1;
      chunks[index] += char;
    }
    const codes = chunks.map(unicode => hexCode(encoding.code({ ...spanGlyph, unicode }))).join('');
    const glyphWidth = encoding.width(spanGlyph.gid) * size / 1000;
    const scaleX = format(100 * advance * scale / (glyphWidth * chunks.length));
    content = `/Span << /ActualText <FEFF> >> BDC\n${paint}\nEMC
/Span << /ActualText <FEFF${unicode}> >> BDC\nq BT /${encoding.resource} ${size} Tf 3 Tr ${scaleX} Tz 1 0 0 1 ${format(x)} ${format(y)} Tm <${codes}> Tj ET Q\nEMC`;
  } else {
    const decoration = paintMarks
      ? `/Span << /ActualText <FEFF> >> BDC BT /${encoding.resource} ${size} Tf ${paintMarks} ET EMC\n`
      : '';
    content = `${decoration}/Span << /ActualText <FEFF${unicode}> >> BDC\nBT /${encoding.resource} ${size} Tf ${commands.join('\n')} ET\nEMC`;
  }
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

function imageLoader(pdf: PDFDocument) {
  const images = new Map<string, Map<Uint8Array, PDFImage>>();
  return async (data: Uint8Array, format: 'png' | 'jpeg') => {
    if (format !== 'png' && format !== 'jpeg') throw new TypeError('Unsupported image format');
    let byData = images.get(format);
    if (!byData) images.set(format, byData = new Map());
    let image = byData.get(data);
    if (!image) {
      image = await (format === 'png' ? embedPng(pdf, data) : pdf.embedJpg(data));
      byData.set(data, image);
    }
    return image;
  };
}

/** Create a browser-first PDF renderer with HarfBuzz shaping and embedded TrueType subsets. */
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

  function finishDocument(
    pdf: PDFDocument, pages: { page: PDFPage; lines: RenderedLine[] }[], encodings: FontEncoding[],
  ) {
    const streams = pages.map(({ lines }) => lineStream(lines));
    const resources = encodings.map(font => [PDFName.of(font.resource), font.embed(pdf)] as const);
    for (const [index, { page }] of pages.entries()) {
      for (const [name, ref] of resources) page.node.setFontDictionary(name, ref);
      page.node.addContentStream(pdf.context.register(pdf.context.flateStream(streams[index])));
    }
    return pdf.save({ updateFieldAppearances: false });
  }

  async function drawPositioned(
    elements: readonly PositionedElement[], page: PDFPage, lines: RenderedLine[], height: number,
    lang: 'fa' | 'ar', regular: FontEncoding, bold: FontEncoding, getImage: ReturnType<typeof imageLoader>,
  ) {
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
        const img = await getImage(item.data, item.format);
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
  }

  return {
    async renderPositioned(document: PositionedPdfDocument): Promise<Uint8Array> {
      validatePositioned(document);
      const { width, height, lang = 'fa' } = document;
      if (lang !== 'fa' && lang !== 'ar') throw new TypeError('lang must be fa or ar');

      const pdf = await PDFDocument.create();
      pdf.setTitle(document.title);
      const { regular, bold } = fonts();
      const getImage = imageLoader(pdf);
      const outputPages = [];
      for (const elements of document.pages) {
        const page = pdf.addPage([width, height]);
        const lines: RenderedLine[] = [];
        await drawPositioned(elements, page, lines, height, lang, regular, bold, getImage);
        outputPages.push({ page, lines });
      }

      return finishDocument(pdf, outputPages, [regular, bold]);
    },

    async render(
      document: HarfBuzzDocument, contentOrder: 'logical' | 'visual' = 'visual',
      onLayout?: (boxes: readonly PdfBlockBox[]) => void,
    ): Promise<Uint8Array> {
      const lang = document.lang ?? 'fa';
      if (lang !== 'fa' && lang !== 'ar') throw new TypeError('lang must be fa or ar');
      const pdf = await PDFDocument.create();
      pdf.setTitle(document.title);
      const { regular, bold } = fonts();
      const getImage = imageLoader(pdf);
      const options = document.page ?? {};
      const geometry = pageGeometry(options);
      const { width, height, margin, headerHeight, footerHeight, numberingHeight } = geometry;
      const contentWidth = width - margin * 2;
      const pageTop = height - margin - headerHeight;
      const pageBottom = margin + footerHeight + numberingHeight;
      const pages: { page: PDFPage; lines: RenderedLine[] }[] = [];
      let page: PDFPage;
      let lines: RenderedLine[];
      let y: number;
      let blockIndex = -1;
      const boxes: PdfBlockBox[] = [];

      function recordBox(left: number, bottom: number, boxWidth: number, boxHeight: number) {
        if (!onLayout || blockIndex < 0 || boxWidth <= 0) return;
        const pageIndex = pages.length - 1;
        const top = height - bottom - boxHeight;
        const previous = boxes[boxes.length - 1];
        if (previous?.pageIndex === pageIndex && previous.blockIndex === blockIndex) {
          const right = Math.max(previous.x + previous.width, left + boxWidth);
          const lower = Math.max(previous.y + previous.height, top + boxHeight);
          previous.x = Math.min(left, previous.x);
          previous.y = Math.min(top, previous.y);
          previous.width = right - previous.x;
          previous.height = lower - previous.y;
        } else {
          boxes.push({ pageIndex, blockIndex, x: left, y: top, width: boxWidth, height: boxHeight,
            contentLeft: margin, contentWidth });
        }
      }

      function addPage() {
        page = pdf.addPage([width, height]);
        lines = [];
        pages.push({ page, lines });
        y = pageTop;
      }

      function shapeText(value: string, available: number, size: number, encoding: FontEncoding) {
        const { font } = encoding;
        const shape = (text: string) => shapeLine(text, lang, font, contentOrder);
        return wrap(value, available * font.face.upem / size, shape);
      }

      function placeText(line: ShapedLine, right: number, baseline: number, size: number, encoding: FontEncoding) {
        if (!line.glyphs.length) return;
        const x = right - line.advance * size / encoding.font.face.upem;
        lines.push({ ...line, x, y: baseline, size, encoding });
        if (document.blocks[blockIndex]?.type !== 'table') {
          recordBox(x, baseline - size * 0.25, right - x, size * 1.3);
        }
      }

      function paragraph(
        text: string, size: number, encoding: FontEncoding,
        settings: Pick<Extract<PdfBlock, { type: 'paragraph' }>, 'align' | 'kashida'> = {},
      ) {
        const { font } = encoding;
        const maxUnits = contentWidth * font.face.upem / size;
        for (const original of shapeText(text, contentWidth, size, encoding)) {
          if (y < pageBottom + size) addPage();
          if (headerHeight && y === pageTop) y -= size;
          let line: ShapedLine = original;
          if (settings.align === 'justify' && !original.last && original.advance < maxUnits) {
            if (settings.kashida && original.insertions.length) {
              let proposed = original.text;
              for (const index of [...original.insertions].reverse()) {
                const candidateText = proposed.slice(0, index) + 'ـ' + proposed.slice(index);
                const candidate = shapeLine(candidateText, lang, font, contentOrder);
                if (candidate.advance > line.advance && candidate.advance <= maxUnits) {
                  proposed = candidateText;
                  line = { ...candidate, text: original.text, copyAsSpan: true };
                }
              }
            }
            if (line.spaces.length) {
              const gap = (maxUnits - line.advance) / line.spaces.length;
              line = {
                ...line,
                advance: maxUnits,
                copyAsSpan: gap > 0 || line.copyAsSpan,
                glyphs: line.glyphs.map(glyph => ({
                  ...glyph, x: glyph.x + gap * line.spaces.filter(end => glyph.x >= end).length,
                })),
              };
            }
          }
          const advance = line.advance * size / font.face.upem;
          const right = settings.align === 'center' ? (width + advance) / 2
            : settings.align === 'left' ? margin + advance : width - margin;
          placeText(line, right, y, size, encoding);
          y -= size * 1.6;
        }
        y -= size * 0.45;
      }

      function table({
        headers, rows, widthPercent = 100, align = 'right', columnWeights = headers.map(() => 1),
      }: Extract<PdfBlock, { type: 'table' }>) {
        if (!headers.length || rows.some(row => row.length !== headers.length)) {
          throw new TypeError('Every row must have the same number of cells as the header');
        }

        const size = 10;
        const leading = 14;
        const inset = 6;
        if (!Number.isFinite(widthPercent) || widthPercent <= 0 || widthPercent > 100 ||
            columnWeights.length !== headers.length || columnWeights.some(value => !Number.isFinite(value) || value <= 0)) {
          throw new RangeError('Invalid table width or column weights');
        }
        const tableWidth = contentWidth * widthPercent / 100;
        const totalWeight = columnWeights.reduce((total, value) => total + value, 0);
        if (!Number.isFinite(totalWeight)) throw new RangeError('Invalid total column weight');
        const widths = columnWeights.map(weight => weight / totalWeight * tableWidth);
        if (widths.some(column => column - inset * 2 < size)) {
          throw new RangeError('A table column is too narrow for the selected page and width');
        }
        const left = margin + (contentWidth - tableWidth) * (align === 'left' ? 0 : align === 'center' ? 0.5 : 1);
        const right = left + tableWidth;
        const edges = [right];
        for (const column of widths) edges.push(edges[edges.length - 1] - column);
        const segmenter = new Intl.Segmenter(lang, { granularity: 'grapheme' });

        function shapeCells(row: readonly string[], encoding: FontEncoding) {
          const shape = (text: string) => shapeLine(text, lang, encoding.font, contentOrder);
          return row.map((value, index) => {
            const innerWidth = widths[index] - inset * 2;
            const maxUnits = innerWidth * encoding.font.face.upem / size;
            return shapeText(value, innerWidth, size, encoding).flatMap(line => {
              if (line.advance <= maxUnits) return [line];
              // Break unspaced identifiers at grapheme boundaries inside the cell.
              const parts: ShapedLine[] = [];
              let current = shape('');
              for (const { segment } of segmenter.segment(line.text)) {
                const candidate = shape(current.text + segment);
                if (current.text && candidate.advance > maxUnits) {
                  parts.push(current);
                  current = shape(segment);
                } else {
                  current = candidate;
                }
              }
              return [...parts, current];
            });
          });
        }

        function numberOfLines(cells: ShapedLine[][]) {
          return Math.max(1, ...cells.map(cell => cell.length));
        }

        function drawRow(cells: ShapedLine[][], encoding: FontEncoding, start: number, count: number) {
          const bottom = y - (inset * 2 + count * leading);
          recordBox(left, bottom, tableWidth, y - bottom);
          for (const edge of [y, bottom]) {
            page.drawLine({ start: { x: left, y: edge }, end: { x: right, y: edge }, thickness: 0.5 });
          }
          for (const x of edges) {
            page.drawLine({ start: { x, y }, end: { x, y: bottom }, thickness: 0.5 });
          }
          // Preserve reading order across aligned cells on each baseline.
          for (let offset = 0; offset < count; offset++) {
            for (const [index, cell] of cells.entries()) {
              const line = cell[start + offset];
              if (line) placeText(line, edges[index] - inset, y - inset - size - leading * offset, size, encoding);
            }
          }
          y = bottom;
        }

        const head = shapeCells(headers, bold);
        const headCount = numberOfLines(head);
        const headHeight = headCount * leading + inset * 2;
        const firstRowHeight = rows.length ? leading + inset * 2 : 0;
        if (headHeight + firstRowHeight > pageTop - pageBottom) {
          throw new RangeError('Table header is too tall for the page');
        }

        if (y - pageBottom < headHeight + firstRowHeight) addPage();
        drawRow(head, bold, 0, headCount);
        for (const row of rows) {
          const cells = shapeCells(row, regular);
          const total = numberOfLines(cells);
          for (let offset = 0; offset < total;) {
            let capacity = Math.floor((y - pageBottom - inset * 2) / leading);
            if (capacity < 1) {
              addPage();
              drawRow(head, bold, 0, headCount);
              capacity = Math.floor((y - pageBottom - inset * 2) / leading);
            }
            const count = Math.min(capacity, total - offset);
            drawRow(cells, regular, offset, count);
            offset += count;
          }
        }
        y -= 10;
      }

      function spaceBeforeBlock(space: number) {
        if (!Number.isFinite(space) || space < 0) throw new RangeError('Block spacing must be a nonnegative number');
        y = Math.max(pageBottom, y - space);
      }

      function rule() {
        const height = 30;
        if (y - height < pageBottom) addPage();
        const baseline = y - 7;
        page.drawLine({ start: { x: margin, y: baseline }, end: { x: width - margin, y: baseline }, thickness: 0.5 });
        recordBox(margin, baseline - 3, contentWidth, 6);
        y -= height;
      }

      let imageNumber = 0;
      async function figure(block: Extract<PdfBlock, { type: 'image' }>) {
        const image = await getImage(block.data, block.format);
        imageNumber++;
        const caption = block.caption === undefined
          ? undefined
          : `${lang === 'fa' ? 'شکل' : 'شكل'} ${imageNumber}: ${block.caption}`;
        const captionSize = 10;
        const captionReserve = caption === undefined ? 0 : Math.min(
          shapeText(caption, contentWidth, captionSize, regular).length * 16 + 12,
          (pageTop - pageBottom) / 2,
        );
        if ([block.maxWidth, block.maxHeight].some(limit => limit !== undefined && (!Number.isFinite(limit) || limit <= 0))) {
          throw new RangeError('Image size limits must be positive');
        }
        const scale = Math.min(
          Math.min(contentWidth, block.maxWidth ?? contentWidth * 0.75) / image.width,
          Math.min(pageTop - pageBottom - captionReserve, block.maxHeight ?? Infinity) / image.height,
        );
        const imageWidth = image.width * scale;
        const imageHeight = image.height * scale;
        if (y - pageBottom < imageHeight + captionReserve) addPage();
        const x = block.align === 'left' ? margin : block.align === 'right' ? width - margin - imageWidth : (width - imageWidth) / 2;
        page.drawImage(image, { x, y: y - imageHeight, width: imageWidth, height: imageHeight });
        recordBox(x, y - imageHeight, imageWidth, imageHeight);
        y -= imageHeight + 12;
        if (caption !== undefined) paragraph(caption, captionSize, regular, { align: 'center' });
      }

      addPage();
      paragraph(document.title, 20, bold);
      for (const [index, block] of document.blocks.entries()) {
        blockIndex = index;
        if (block.spaceBefore !== undefined) spaceBeforeBlock(block.spaceBefore);
        switch (block.type) {
          case 'heading':
            paragraph(block.text, 15, bold);
            break;
          case 'paragraph':
            paragraph(block.text, 12, regular, block);
            break;
          case 'rule':
            rule();
            break;
          case 'table':
            table(block);
            break;
          case 'image':
            await figure(block);
            break;
          default:
            throw new TypeError('Unsupported PDF block');
        }
      }

      if (options.header || options.footer || options.pageNumbers) {
        const bands = pages.map((_, index) => pageBandElements(options, geometry, index + 1, pages.length, lang));
        validatePositioned({ title: document.title, width, height, pages: bands });
        for (const [index, { page, lines }] of pages.entries()) {
          await drawPositioned(bands[index], page, lines, height, lang, regular, bold, getImage);
          lines.sort((first, second) => second.y - first.y);
        }
      }

      const bytes = await finishDocument(pdf, pages, [regular, bold]);
      onLayout?.(boxes);
      return bytes;
    },
  };
}
