import { readFile } from 'node:fs/promises';

export const loadAssets = async () => {
  const [subsetWasm, regular, bold] = await Promise.all(
    ['harfbuzz-subset.wasm', 'Vazirmatn-Regular.ttf', 'Vazirmatn-Bold.ttf'].map(
      name => readFile(new URL(`../dist/assets/${name}`, import.meta.url))
    )
  );
  return { subsetWasm, regular, bold };
};

export const unicodeSamples = [
  'سلام دنیا',
  'این می‌شود (ABC-123) در سال ۱۴۰۵.',
  'السَّلَامُ عَلَيْكُمْ',
];

const diagram = await readFile(new URL('./diagram.png', import.meta.url));

export const handover = {
  title: 'صورت‌جلسه تحویل ملک',
  blocks: [
    { type: 'heading', text: 'مشخصات ملک آزمایشی' },
    ...unicodeSamples.map(text => ({ type: 'paragraph', text })),
    { type: 'image', format: 'png', data: diagram, caption: 'کروکی آزمایشی' },
    {
      type: 'table',
      headers: ['شماره', 'شرح'],
      rows: Array.from({ length: 70 }, (_, i) => [`ROW-${1000 + i}`, 'اقلام تحویل و بررسی شد.']),
    },
  ],
};
