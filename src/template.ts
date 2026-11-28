import type { HarfBuzzDocument, PdfBlock } from './harfbuzz-pdf.js';
import type { PdfPageOptions } from './page-options.js';
import type { PositionedElement } from './positioned.js';

export interface TemplateImage {
  data: Uint8Array;
  format: 'png' | 'jpeg';
}

export type TemplateValue = string | number | boolean | TemplateImage;
export type TemplateValues = Readonly<Record<string, TemplateValue>>;

export interface TemplateField {
  id: string;
  label: string;
  type: 'text' | 'number' | 'boolean' | 'image';
  required?: boolean;
}

export interface TemplateStage {
  id: string;
  title: string;
  fields: readonly TemplateField[];
}

type TemplateAsset<Shape> = Omit<Shape, 'data' | 'format'> & { field: string };
type TemplateBand = {
  height: number;
  elements: readonly (Exclude<PositionedElement, { type: 'image' }> |
    TemplateAsset<Extract<PositionedElement, { type: 'image' }>>)[];
};
export type TemplatePageOptions = Omit<PdfPageOptions, 'header' | 'footer'> & {
  header?: TemplateBand;
  footer?: TemplateBand;
};

export interface PdfTemplate {
  version: 1;
  title: string;
  lang?: 'fa' | 'ar';
  stages: readonly TemplateStage[];
  page?: TemplatePageOptions;
  blocks: readonly (Exclude<PdfBlock, { type: 'image' }> |
    TemplateAsset<Extract<PdfBlock, { type: 'image' }>>)[];
}

const token = /\{\{\s*([a-zA-Z][a-zA-Z0-9_-]*)\s*\}\}/gu;
const validId = /^[a-zA-Z][a-zA-Z0-9_-]*$/u;

function templateFields(template: PdfTemplate) {
  if (template.version !== 1) throw new TypeError('Unsupported PDF template version');
  const stages = new Set<string>();
  const fields = new Map<string, TemplateField>();
  for (const stage of template.stages) {
    if (!validId.test(stage.id) || stages.has(stage.id)) throw new TypeError(`Invalid or duplicate stage: ${stage.id}`);
    stages.add(stage.id);
    for (const field of stage.fields) {
      if (!validId.test(field.id) || fields.has(field.id)) throw new TypeError(`Invalid or duplicate field: ${field.id}`);
      fields.set(field.id, field);
    }
  }
  return fields;
}

function matches(field: TemplateField, value: TemplateValue | undefined): boolean {
  if (value === undefined) return !field.required;
  switch (field.type) {
    case 'text': return typeof value === 'string' && (!field.required || !!value.trim());
    case 'number': return typeof value === 'number' && Number.isFinite(value);
    case 'boolean': return typeof value === 'boolean';
    case 'image': return typeof value === 'object' && value !== null &&
      value.data instanceof Uint8Array && value.data.length > 0 &&
      (value.format === 'png' || value.format === 'jpeg');
    default: return false;
  }
}

export function applyTemplateStage(
  template: PdfTemplate, stageId: string, current: TemplateValues, update: TemplateValues,
): TemplateValues {
  templateFields(template);
  const stage = template.stages.find(item => item.id === stageId);
  if (!stage) throw new TypeError(`Unknown template stage: ${stageId}`);
  const allowed = new Map(stage.fields.map(field => [field.id, field]));
  for (const name of Object.keys(update)) {
    if (!allowed.has(name)) throw new TypeError(`Field ${name} does not belong to stage ${stageId}`);
  }
  const next = { ...current, ...update };
  for (const field of stage.fields) {
    if (!matches(field, Object.hasOwn(next, field.id) ? next[field.id] : undefined)) {
      throw new TypeError(`Missing or invalid field: ${field.id}`);
    }
  }
  return next;
}

export function resolvePdfTemplate(
  template: PdfTemplate, values: TemplateValues, options: { draft?: boolean } = {},
): HarfBuzzDocument {
  const fields = templateFields(template);
  const { draft = false } = options;
  for (const name of Object.keys(values)) {
    const field = fields.get(name);
    if (!field || !matches(field, values[name])) throw new TypeError(`Unknown or invalid template field: ${name}`);
  }
  if (!draft) {
    for (const [name, field] of fields) {
      if (field.required && !Object.hasOwn(values, name)) throw new TypeError(`Missing required field: ${name}`);
    }
  }
  const resolveText = (value: string, inBand = false) => value.replace(token, (match, name: string) => {
    if (inBand && (name === 'page' || name === 'pages')) return match;
    const field = fields.get(name);
    if (!field || field.type === 'image') throw new TypeError(`Invalid text placeholder: ${name}`);
    const entry = Object.hasOwn(values, name) ? values[name] : undefined;
    return entry === undefined ? (draft ? match : '') : String(entry);
  });

  const resolveImage = (name: string) => {
    if (fields.get(name)?.type !== 'image') throw new TypeError(`Invalid image placeholder: ${name}`);
    const value = Object.hasOwn(values, name) ? values[name] : undefined;
    return typeof value === 'object' ? value : undefined;
  };
  const blocks: PdfBlock[] = template.blocks.flatMap<PdfBlock>(block => {
    if (block.type === 'table') {
      return [{ ...block, headers: block.headers.map(text => resolveText(text)),
        rows: block.rows.map(row => row.map(text => resolveText(text))) }];
    }
    if (block.type === 'image') {
      const { field, caption, ...layout } = block;
      const image = resolveImage(field);
      return image ? [{ ...layout, ...image, caption: caption === undefined ? undefined : resolveText(caption) }] : [];
    }
    return block.type === 'rule' ? [block] : [{ ...block, text: resolveText(block.text) }];
  });
  let page: PdfPageOptions | undefined;
  if (template.page) {
    const { header, footer, ...options } = template.page;
    page = options;
    for (const [name, band] of [['header', header], ['footer', footer]] as const) {
      if (!band) continue;
      page[name] = { ...band, elements: band.elements.flatMap<PositionedElement>(element => {
        if (element.type === 'text') return [{ ...element, value: resolveText(element.value, true) }];
        if (element.type === 'image') {
          const { field, ...layout } = element;
          const image = resolveImage(field);
          return image ? [{ ...layout, ...image }] : [];
        }
        return [element];
      }) };
    }
    if (typeof page.pageNumbers === 'object' && page.pageNumbers.template) {
      page.pageNumbers = { ...page.pageNumbers, template: resolveText(page.pageNumbers.template, true) };
    }
  }
  return { title: resolveText(template.title), lang: template.lang, page, blocks };
}

/** Copy the drawn ink from a transparent canvas into a PNG template field. */
export async function captureSignature(canvas: HTMLCanvasElement): Promise<TemplateImage> {
  const context = canvas.getContext('2d');
  if (!context || !canvas.width || !canvas.height) throw new TypeError('A nonempty signature canvas is required');
  const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
  let left = canvas.width;
  let top = canvas.height;
  let right = -1;
  let bottom = -1;
  for (let index = 3; index < data.length; index += 4) {
    if (data[index] === 0) continue;
    const pixel = (index - 3) / 4;
    const x = pixel % canvas.width;
    const y = Math.floor(pixel / canvas.width);
    left = Math.min(left, x);
    top = Math.min(top, y);
    right = Math.max(right, x);
    bottom = Math.max(bottom, y);
  }
  if (right < 0) throw new Error('The signature canvas is blank');
  const cropped = canvas.ownerDocument.createElement('canvas');
  cropped.width = right - left + 1;
  cropped.height = bottom - top + 1;
  cropped.getContext('2d')!.drawImage(canvas, left, top, cropped.width, cropped.height, 0, 0, cropped.width, cropped.height);
  const blob = await new Promise<Blob>((resolve, reject) => cropped.toBlob(result =>
    result ? resolve(result) : reject(new Error('Unable to encode the signature')), 'image/png'));
  return { format: 'png', data: new Uint8Array(await blob.arrayBuffer()) };
}
