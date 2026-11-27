import init, { TypstCompilerBuilder } from '@myriaddreamin/typst-ts-web-compiler';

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

  return {
    async render(document: PdfDocument): Promise<Uint8Array> {
      const lang = document.lang ?? 'fa';
      if (lang !== 'fa' && lang !== 'ar') throw new TypeError('lang must be fa or ar');

      const images = new Map<string, Uint8Array>();
      const body = document.blocks.map((block, index) => {
        switch (block.type) {
          case 'heading':
            return `#heading(${text(block.text)})`;
          case 'paragraph':
            return `#${text(block.text)}`;
          case 'table': {
            const width = block.headers.length;
            if (!width || block.rows.some(row => row.length !== width)) {
              throw new TypeError('Every row must have the same number of cells as the header');
            }
            return `#table(columns: ${width}, inset: 6pt, table.header(${block.headers.map(text).join(', ')}), ${block.rows.flat().map(text).join(', ')})`;
          }
          case 'image': {
            if (block.format !== 'png' && block.format !== 'jpeg') throw new TypeError('Unsupported image format');
            const path = `/figure-${index}.${block.format}`;
            images.set(path, block.data);
            const caption = block.caption === undefined ? '' : `, caption: ${text(block.caption)}`;
            return `#figure(image("${path}", width: 75%)${caption})`;
          }
          default:
            throw new TypeError('Unsupported PDF block');
        }
      });

      const source = [
        `#set document(title: ${JSON.stringify(document.title)})`,
        '#set page("a4", margin: 2cm)',
        `#set text(font: "Vazirmatn", lang: "${lang}", dir: rtl, size: 11pt)`,
        `#heading(level: 1, ${text(document.title)})`,
        ...body,
      ].join('\n\n');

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
        compiler.add_source('/document.typ', source);
        for (const [path, bytes] of images) compiler.map_shadow(path, bytes);
        const { result, diagnostics } = compiler.compile('/document.typ', null, 'pdf', 2);
        if (!(result instanceof Uint8Array)) {
          throw new Error(`PDF generation failed: ${JSON.stringify(diagnostics ?? [])}`);
        }
        return result;
      } finally {
        compiler.free();
      }
    },
  };
}
