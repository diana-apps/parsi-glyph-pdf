export type PositionedElement =
  | { type: 'text'; value: string; x: number; y: number; width: number; height: number;
      size: number; align?: 'left' | 'center' | 'right'; bold?: boolean; direction?: 'rtl' | 'ltr'; rotation?: 90 }
  | { type: 'line'; x: number; y: number; x2: number; y2: number; weight: number }
  | { type: 'image'; data: Uint8Array; format: 'png' | 'jpeg'; x: number; y: number;
      width: number; height: number };

export interface PositionedPdfDocument {
  title: string;
  lang?: 'fa' | 'ar';
  width: number;
  height: number;
  /** Coordinates in PDF points, from the top-left of each page. */
  pages: readonly (readonly PositionedElement[])[];
}

export function validatePositioned(document: PositionedPdfDocument): void {
  const { width, height, pages } = document;
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0 || !pages.length) {
    throw new RangeError('Expected positive page dimensions and at least one page');
  }
  for (const page of pages) {
    for (const item of page) {
      if (!Number.isFinite(item.x) || !Number.isFinite(item.y)) throw new RangeError('Invalid element position');
      if (item.type === 'line') {
        if (![item.x2, item.y2, item.weight].every(Number.isFinite) || item.weight <= 0) {
          throw new RangeError('Invalid line geometry');
        }
        continue;
      }
      if (![item.width, item.height].every(value => Number.isFinite(value) && value > 0)) {
        throw new RangeError('Invalid element size');
      }
      if (item.type === 'image' && item.format !== 'png' && item.format !== 'jpeg') {
        throw new TypeError('Unsupported image format');
      }
      if (item.type === 'text') {
        if (!Number.isFinite(item.size) || item.size <= 0) throw new RangeError('Invalid font size');
        if (item.rotation !== undefined && (item.rotation !== 90 || item.value.includes('\n'))) {
          throw new RangeError('Rotated text must be a single line rotated by 90 degrees');
        }
      }
    }
  }
}
