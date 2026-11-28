import type { PositionedElement } from './positioned.js';

export const PAGE_SIZES = {
  A3: [841.89, 1190.55],
  A4: [595.28, 841.89],
  A5: [419.53, 595.28],
} as const;

export interface PdfPageBand {
  height: number;
  /** Element coordinates are relative to the top left of the band, within the page margins. */
  elements: readonly PositionedElement[];
}

export interface PdfPageOptions {
  size?: keyof typeof PAGE_SIZES | readonly [number, number];
  orientation?: 'portrait' | 'landscape';
  margin?: number;
  header?: PdfPageBand;
  footer?: PdfPageBand;
  /** Also usable in band text as {{page}} and {{pages}}. */
  pageNumbers?: boolean | { template?: string; align?: 'left' | 'center' | 'right' };
}

export function pageGeometry(options: PdfPageOptions = {}) {
  const size = options.size ?? 'A4';
  if (typeof size === 'string' && !Object.hasOwn(PAGE_SIZES, size)) throw new RangeError('Unknown paper size');
  let [width, height] = typeof size === 'string' ? PAGE_SIZES[size] : size;
  if (options.orientation && (options.orientation === 'landscape') !== (width > height)) [width, height] = [height, width];
  const margin = options.margin ?? 48;
  const headerHeight = options.header?.height ?? 0;
  const footerHeight = options.footer?.height ?? 0;
  const numberingHeight = options.pageNumbers ? 17 : 0;
  if (![width, height, margin, headerHeight, footerHeight].every(Number.isFinite) ||
      margin < 0 || headerHeight < 0 || footerHeight < 0 ||
      width - margin * 2 < 40 || height - margin * 2 - headerHeight - footerHeight - numberingHeight < 40) {
    throw new RangeError('The paper must leave room for document content inside its margins and bands');
  }
  return { width, height, margin, headerHeight, footerHeight, numberingHeight };
}

export function pageBandElements(
  options: PdfPageOptions, geometry: ReturnType<typeof pageGeometry>, page: number, count: number, lang: 'fa' | 'ar',
): PositionedElement[] {
  const numeral = new Intl.NumberFormat(lang === 'fa' ? 'fa-IR' : 'ar', { useGrouping: false });
  const substitute = (text: string) => text.replace(/{{\s*(page|pages)\s*}}/g,
    (_, key) => numeral.format(key === 'page' ? page : count));
  const { width, height, margin, footerHeight, numberingHeight } = geometry;
  const result: PositionedElement[] = [];

  const append = (band: PdfPageBand | undefined, top: number) => {
    for (const element of band?.elements ?? []) {
      const x = margin + element.x;
      const y = top + element.y;
      if (element.type === 'line') {
        result.push({ ...element, x, y, x2: margin + element.x2, y2: top + element.y2 });
      } else if (element.type === 'text') {
        result.push({ ...element, x, y, value: substitute(element.value) });
      } else {
        result.push({ ...element, x, y });
      }
    }
  };

  append(options.header, margin);
  append(options.footer, height - margin - numberingHeight - footerHeight);
  if (options.pageNumbers) {
    const style = typeof options.pageNumbers === 'object' ? options.pageNumbers : {};
    result.push({
      type: 'text', value: substitute(style.template ?? (lang === 'fa' ? 'صفحه {{page}} از {{pages}}' : 'صفحة {{page}} من {{pages}}')),
      x: margin, y: height - margin - numberingHeight, width: width - 2 * margin, height: numberingHeight,
      size: 9, align: style.align ?? 'center',
    });
  }
  return result;
}
