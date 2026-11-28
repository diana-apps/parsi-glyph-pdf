import init, { TypstCompilerBuilder } from '@myriaddreamin/typst-ts-web-compiler';
import { validatePositioned, type PositionedPdfDocument } from './positioned.js';
import { markerUrl, reattachText, type TextMarker } from './semantic.js';

export type { PositionedPdfDocument, PositionedElement } from './positioned.js';

export type PdfBlock =
  | { type: 'heading' | 'paragraph'; text: string }
  | { type: 'table'; headers: readonly string[]; rows: readonly (readonly string[])[] }
  | { type: 'image'; data: Uint8Array; format: 'png' | 'jpeg'; caption?: string };

export interface PdfDocument {
  title: string;
  lang?: 'fa' | 'ar';
  blocks: readonly PdfBlock[];
}

export interface PdfAssets {
  wasm?: Uint8Array<ArrayBuffer>;
  regular?: Uint8Array;
  bold?: Uint8Array;
}

const assetUrls = {
  wasm: new URL('./assets/typst-compiler.wasm', import.meta.url),
  regular: new URL('./assets/Vazirmatn-Regular.ttf', import.meta.url),
  bold: new URL('./assets/Vazirmatn-Bold.ttf', import.meta.url),
};

async function fetchAsset(url: URL): Promise<Uint8Array<ArrayBuffer>> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Failed to load PDF asset ${url.pathname} (HTTP ${response.status})`);
  return new Uint8Array(await response.arrayBuffer());
}

function text(value: string): string {
  return `text(${JSON.stringify(value)})`;
}

/**
 * Loads the compiler and fonts from the module's origin by default.
 * Pass bytes explicitly when hosting assets separately or running in Node.
 */
export async function createPdfRenderer(assets: PdfAssets = {}) {
  const [wasm, regular, bold] = await Promise.all([
    assets.wasm ?? fetchAsset(assetUrls.wasm),
    assets.regular ?? fetchAsset(assetUrls.regular),
    assets.bold ?? fetchAsset(assetUrls.bold),
  ]);
  await init({ module_or_path: wasm });

  async function compileDocument(
    source: (mark: boolean) => string,
    images: Map<string, Uint8Array>,
    markers: TextMarker[],
    groups: string[],
  ) {
  const builder = new TypstCompilerBuilder();
  try {
    builder.set_dummy_access_model();
    await builder.add_raw_font(regular);
    await builder.add_raw_font(bold);
  } catch (error) {
    builder.free();
    throw error;
  }

  // The WASM implementation consumes the builder when build() is called.
  const compiler = await builder.build();
  try {
    const compile = (mark: boolean) => {
      compiler.add_source('/document.typ', source(mark));
      for (const [path, bytes] of images) compiler.map_shadow(path, bytes);
      const { result, diagnostics } = compiler.compile('/document.typ', null, 'pdf', 2);
      if (!(result instanceof Uint8Array)) {
        throw new Error(`PDF generation failed: ${JSON.stringify(diagnostics ?? [])}`);
      }
      return result;
    };
    const rendered = compile(false);
    const measurement = compile(true);
    return await reattachText(rendered, measurement, markers, groups);
  } finally {
    compiler.free();
  }
  }

  function markedText(value: string, markers: TextMarker[], groups: string[]) {
    const group = groups.push(value) - 1;
    const parts = [...value.matchAll(/\S+|\s+/gu)].map(match => {
      const word = match[0];
      if (/^\s/u.test(word)) return `#${text(word)}`;
      const index = markers.push({ group, offset: match.index, value: word }) - 1;
      return `#link("${markerUrl(index)}", ${text(word)})`;
    });
    return `[${parts.join('')}]`;
  }

  return {
    renderPositioned(document: PositionedPdfDocument): Promise<Uint8Array> {
      validatePositioned(document);
      const { width, height, lang = 'fa' } = document;
      if (lang !== 'fa' && lang !== 'ar') throw new TypeError('lang must be fa or ar');

      const images = new Map<string, Uint8Array>();
      const markers: TextMarker[] = [];
      const groups: string[] = [];
      function source(mark: boolean): string {
        const pages = document.pages.map((page, pageIndex) => page.map((item, itemIndex) => {
          const at = `#place(left + top, dx: ${item.x}pt, dy: ${item.y}pt,`;
          if (item.type === 'line') {
            return `${at} line(end: (${item.x2 - item.x}pt, ${item.y2 - item.y}pt), stroke: ${item.weight}pt))`;
          }
          if (item.type === 'image') {
            const path = `/positioned-${pageIndex}-${itemIndex}.${item.format}`;
            images.set(path, item.data);
            return `${at} image("${path}", width: ${item.width}pt, height: ${item.height}pt, fit: "stretch"))`;
          }
          const vertical = item.rotation === 90;
          let value = text(item.value);
          if (mark && vertical && item.value.trim()) {
            const group = groups.push(item.value) - 1;
            const index = markers.push({ group, offset: 0, value: item.value, vertical: true }) - 1;
            value = `link("${markerUrl(index)}", ${value})`;
          } else if (mark) {
            value = markedText(item.value, markers, groups);
          }
          const align = item.align === 'left' ? 'left' : item.align === 'center' ? 'center' : 'right';
          const direction = item.direction === 'ltr' ? 'ltr' : 'rtl';
          const weight = item.bold ? 'bold' : 'regular';
          const boxWidth = vertical ? item.height : item.width;
          const boxHeight = vertical ? item.width : item.height;
          const box = `block(width: ${boxWidth}pt, height: ${boxHeight}pt, spacing: 0pt,
  align(${align} + horizon, text(size: ${item.size}pt, weight: "${weight}", dir: ${direction}, ${value})))`;
          return `${at} ${vertical ? `rotate(-90deg, reflow: true, ${box})` : box})`;
        }).join('\n')).join('\n#pagebreak()\n');
        return [
          `#set document(title: ${JSON.stringify(document.title)})`,
          `#set page(width: ${width}pt, height: ${height}pt, margin: 0pt)`,
          `#set text(font: "Vazirmatn", lang: "${lang}", dir: rtl)`,
          pages,
        ].join('\n');
      }

      return compileDocument(source, images, markers, groups);
    },

    async render(document: PdfDocument): Promise<Uint8Array> {
      const lang = document.lang ?? 'fa';
      if (lang !== 'fa' && lang !== 'ar') throw new TypeError('lang must be fa or ar');

      const images = new Map<string, Uint8Array>();
      const markers: TextMarker[] = [];
      const groups: string[] = [];
      function source(mark: boolean): string {
        const renderText = mark ? (value: string) => markedText(value, markers, groups) : text;
        let imageNumber = 0;
        const body = document.blocks.map((block, index) => {
          switch (block.type) {
            case 'heading':
              return `#heading(${renderText(block.text)})`;
            case 'paragraph':
              return `#${renderText(block.text)}`;
            case 'table': {
              const width = block.headers.length;
              if (!width || block.rows.some(row => row.length !== width)) {
                throw new TypeError('Every row must have the same number of cells as the header');
              }
              return `#table(columns: ${width}, inset: 6pt, table.header(${block.headers.map(renderText).join(', ')}), ${block.rows.flat().map(renderText).join(', ')})`;
            }
            case 'image': {
              if (block.format !== 'png' && block.format !== 'jpeg') throw new TypeError('Unsupported image format');
              const path = `/figure-${index}.${block.format}`;
              images.set(path, block.data);
              imageNumber++;
              const image = `image("${path}", width: 75%)`;
              if (block.caption === undefined) return `#figure(${image})`;
              if (!mark) return `#figure(${image}, caption: ${text(block.caption)})`;
              // The measurement-only figure includes Typst's default label in the marked text.
              const caption = renderText(`شكل ${imageNumber}: ${block.caption}`);
              return `#figure(${image}, supplement: none, numbering: none, caption: ${caption})`;
            }
            default:
              throw new TypeError('Unsupported PDF block');
          }
        });

        return [
          `#set document(title: ${JSON.stringify(document.title)})`,
          '#set page("a4", margin: 2cm)',
          `#set text(font: "Vazirmatn", lang: "${lang}", dir: rtl, size: 11pt)`,
          `#heading(level: 1, ${renderText(document.title)})`,
          ...body,
        ].join('\n\n');
      }

      return compileDocument(source, images, markers, groups);
    },
  };
}
