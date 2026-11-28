import './style.css';
import { defaultTable, installTableEditor } from './table-editor.js';
import {
  applyTemplateStage, captureSignature, createPdfRenderer, PAGE_SIZES, resolvePdfTemplate,
} from '../dist/index.js';

const field = id => document.getElementById(id);
const form = field('document-form');
const canvas = field('signature');
const ink = canvas.getContext('2d');
ink.lineWidth = 3.5;
ink.lineCap = 'round';
ink.lineJoin = 'round';
ink.strokeStyle = '#17263b';
const renderer = createPdfRenderer();
let pointer = null;
let hasInk = false;
let previewUrl;
let imported;
const templateInputs = new Map();
const sampleTables = [defaultTable()];
let revision = 0;
function markDirty() {
  revision++;
  field('status').textContent = 'پیش‌نمایش نیاز به به‌روزرسانی دارد.';
  field('status').classList.remove('text-error');
  field('download').classList.add('hidden');
}
const refreshTables = installTableEditor(field, () => imported?.blocks ?? sampleTables,
  () => (imported ?? template()).stages.flatMap(stage => stage.fields), markDirty);

function setSection(tables) {
  field('document-settings').hidden = tables;
  field('table-settings').hidden = !tables;
  field('document-section').setAttribute('aria-pressed', String(!tables));
  field('table-section').setAttribute('aria-pressed', String(tables));
}
function setMode(preview) {
  field('workspace').dataset.mode = preview ? 'preview' : 'edit';
  form.hidden = preview;
  field('edit-mode').setAttribute('aria-pressed', String(!preview));
  field('preview-mode').setAttribute('aria-pressed', String(preview));
}
field('document-section').addEventListener('click', () => setSection(false));
field('table-section').addEventListener('click', () => setSection(true));
field('edit-mode').addEventListener('click', () => setMode(false));
field('preview-mode').addEventListener('click', () => {
  if (!form.reportValidity()) return;
  void generate().then(ready => { if (ready) setMode(true); });
});
form.addEventListener('invalid', () => {
  setMode(false);
  setSection(false);
}, true);
form.addEventListener('input', event => {
  if (field('document-settings').contains(event.target)) markDirty();
});

function position(event) {
  const rect = canvas.getBoundingClientRect();
  return [
    (event.clientX - rect.left) * canvas.width / rect.width,
    (event.clientY - rect.top) * canvas.height / rect.height,
  ];
}
canvas.addEventListener('pointerdown', event => {
  if (pointer !== null || event.button !== 0) return;
  pointer = event.pointerId;
  canvas.setPointerCapture(pointer);
  const [x, y] = position(event);
  ink.beginPath();
  ink.moveTo(x, y);
  ink.lineTo(x + 0.1, y + 0.1);
  ink.stroke();
  hasInk = true;
  markDirty();
  field('signature-file').value = '';
});
canvas.addEventListener('pointermove', event => {
  if (event.pointerId !== pointer) return;
  ink.lineTo(...position(event));
  ink.stroke();
});
for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
  canvas.addEventListener(type, event => {
    if (event.pointerId === pointer) pointer = null;
  });
}
function clearInk() {
  ink.clearRect(0, 0, canvas.width, canvas.height);
  hasInk = false;
  markDirty();
}
field('clear-signature').addEventListener('click', () => {
  clearInk();
  field('signature-file').value = '';
});
field('signature-file').addEventListener('change', clearInk);
field('justify').addEventListener('change', () => {
  field('kashida').disabled = !field('justify').checked;
});

function template() {
  const size = field('paper').value;
  const orientation = field('orientation').value;
  const width = PAGE_SIZES[size][orientation === 'landscape' ? 1 : 0] - 80;
  const band = (value, height) => ({
    height,
    elements: [{ type: 'text', x: 0, y: 0, width, height, size: 9, value }],
  });
  return {
    version: 1,
    title: 'گزارش بازدید {{property}}',
    stages: [
      { id: 'register', title: 'ثبت اولیه', fields: [
        { id: 'property', type: 'text', required: true, label: 'عنوان ملک' },
        { id: 'identifier', type: 'text', required: true, label: 'شماره پرونده' },
      ] },
      { id: 'inspection', title: 'بازدید', fields: [
        { id: 'area', type: 'number', required: true, label: 'مساحت' },
        { id: 'signature', type: 'image', label: 'امضا' },
      ] },
    ],
    page: { size, orientation, margin: 40, pageNumbers: field('numbers').checked,
      header: band('دبیرخانه شهرسازی · {{identifier}}', 22), footer: band('گزارش بازدید ملک', 18) },
    blocks: [
      { type: 'paragraph', text: field('body-text').value, align: field('justify').checked ? 'justify' : 'right',
        kashida: field('justify').checked && field('kashida').checked },
      ...sampleTables,
      { type: 'image', field: 'signature', caption: 'امضای بازدید', maxWidth: 140, maxHeight: 44 },
    ],
  };
}

async function fileImage(file) {
  if (file.type !== 'image/png' && file.type !== 'image/jpeg') throw new Error('تصویر باید PNG یا JPEG باشد.');
  return { data: new Uint8Array(await file.arrayBuffer()), format: file.type === 'image/png' ? 'png' : 'jpeg' };
}

async function readValues(source) {
  if (imported) {
    let values = {};
    for (const stage of source.stages) {
      const update = {};
      for (const definition of stage.fields) {
        const input = templateInputs.get(definition.id);
        if (definition.type === 'image') {
          if (input.files[0]) update[definition.id] = await fileImage(input.files[0]);
        } else if (definition.type === 'boolean') {
          update[definition.id] = input.checked;
        } else if (input.value !== '') {
          update[definition.id] = definition.type === 'number' ? input.valueAsNumber : input.value;
        }
      }
      values = applyTemplateStage(source, stage.id, values, update);
    }
    return values;
  }
  const registered = applyTemplateStage(source, 'register', {}, {
    property: field('property').value.trim(),
    identifier: field('identifier').value.trim(),
  });
  const info = { area: field('area').valueAsNumber };
  const upload = field('signature-file').files[0];
  if (upload) info.signature = await fileImage(upload);
  else if (hasInk) info.signature = await captureSignature(canvas);
  return applyTemplateStage(source, 'inspection', registered, info);
}

const templateFile = field('import-template');
templateFile.addEventListener('change', async () => {
  const file = templateFile.files[0];
  if (!file) return;
  const status = field('status');
  try {
    const source = JSON.parse(await file.text());
    resolvePdfTemplate(source, {}, { draft: true });
    const target = field('template-settings');
    const groups = document.createDocumentFragment();
    templateInputs.clear();
    for (const stage of source.stages) {
      const group = document.createElement('fieldset');
      group.className = 'grid gap-3 border-t border-base-300 pt-3';
      const title = document.createElement('legend');
      title.className = 'px-1 font-bold';
      title.textContent = stage.title;
      group.append(title);
      for (const definition of stage.fields) {
        const label = document.createElement('label');
        label.className = 'grid gap-1 text-sm';
        label.textContent = definition.label;
        const input = document.createElement('input');
        input.required = !!definition.required && definition.type !== 'boolean';
        input.type = { text: 'text', number: 'number', boolean: 'checkbox', image: 'file' }[definition.type];
        input.className = { text: 'input w-full', number: 'input w-full', boolean: 'checkbox', image: 'file-input w-full' }[definition.type];
        if (definition.type === 'number') input.step = 'any';
        if (definition.type === 'image') input.accept = 'image/png,image/jpeg';
        label.append(input);
        group.append(label);
        templateInputs.set(definition.id, input);
      }
      groups.append(group);
    }
    target.replaceChildren(groups);
    target.classList.remove('hidden');
    const sample = field('sample-settings');
    sample.classList.add('hidden');
    for (const input of sample.querySelectorAll('input, select, textarea')) input.disabled = true;
    imported = source;
    revision++;
    refreshTables();
    setMode(false);
    setSection(false);
    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
      previewUrl = undefined;
      field('preview').removeAttribute('src');
      field('download').classList.add('hidden');
    }
    status.classList.remove('text-error');
    status.textContent = 'قالب باز شد. اطلاعات مراحل را وارد کنید.';
  } catch {
    status.classList.add('text-error');
    status.textContent = 'فایل قالب نامعتبر است.';
  } finally {
    templateFile.value = '';
  }
});

async function generate() {
  const status = field('status');
  const button = field('generate');
  if (button.disabled) return false;
  button.disabled = true;
  const startedAt = revision;
  status.textContent = 'در حال ساخت سند…';
  status.classList.remove('text-error');
  try {
    const source = imported ?? template();
    const values = await readValues(source);
    const resolved = resolvePdfTemplate(source, values);
    const bytes = await (await renderer).render(resolved);
    if (startedAt !== revision) return false;
    const size = resolved.page?.size ?? 'A4';
    const label = typeof size === 'string' ? size : size.join(' × ') + ' pt';
    field('paper-label').textContent = label + (resolved.page?.orientation === 'landscape' ? ' · افقی' : ' · عمودی');
    const previous = previewUrl;
    previewUrl = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
    field('preview').src = previewUrl + '#toolbar=0&navpanes=0&view=FitH';
    field('download').href = previewUrl;
    field('download').classList.remove('hidden');
    if (previous) URL.revokeObjectURL(previous);
    status.textContent = 'سند آماده است.';
    return true;
  } catch (error) {
    if (startedAt !== revision) return false;
    status.classList.add('text-error');
    status.textContent = 'ساخت سند انجام نشد. ' + error.message;
    return false;
  } finally {
    button.disabled = false;
  }
}

form.addEventListener('submit', event => {
  event.preventDefault();
  void generate();
});
field('export-template').addEventListener('click', () => {
  const url = URL.createObjectURL(new Blob([JSON.stringify(imported ?? template(), null, 2)], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'property-visit-template.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});
window.addEventListener('pagehide', () => {
  if (previewUrl) URL.revokeObjectURL(previewUrl);
});
void generate();
