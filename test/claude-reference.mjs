import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const [, , ...files] = process.argv;
if (!files.length) throw new Error('Pass one or more downloaded Claude PDFs');
const browser = fileURLToPath(new URL('./browser.mjs', import.meta.url));
const poppler = fileURLToPath(new URL('./poppler-find.py', import.meta.url));
const queries = [
  ['قرارداد نمونه', 'present'],
  ['سلام دنیا', 'present'],
  ['میان شرکت ABC Co. و آقای حسین (کارفرما)', 'present'],
  ['قرارداد شماره ۱۲۳ در تاریخ ۱۴۰۵/۰۷/۱۹ میان شرکت ABC Co. و آقای حسین (کارفرما) منعقد شد و مبلغ ۱۲۰٬۰۰۰٬۰۰۰ ریال پرداخت گردید.', 'present'],
  ['ABC Co.', 'present'],
  ['۱۴۰۵/۰۷/۱۹', 'present'],
  ['example@mail.com', 'present'],
  ['این می‌شود (ABC-123) در سال ۱۴۰۵.', 'absent'],
];
const text = queries.map(([query]) => query);

for (const arg of files) {
  const file = resolve(arg);
  const foundByPoppler = JSON.parse(execFileSync('python3', [poppler, file, ...text], { encoding: 'utf8' }));
  const foundByPdfJs = JSON.parse(execFileSync(process.execPath, [browser], {
    encoding: 'utf8',
    env: { ...process.env, PARSI_REFERENCE_PDF: file, PARSI_REFERENCE_QUERIES: JSON.stringify(text) },
  }));
  console.log(file);
  console.table(queries.map(([query, source], index) => ({
    query, source, poppler: foundByPoppler[index], pdfjs: foundByPdfJs[index],
  })));
}
