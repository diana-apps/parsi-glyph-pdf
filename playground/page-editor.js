const sampleNumber = { fa: 'صفحه {{page}} از {{pages}}', ar: 'صفحة {{page}} من {{pages}}' };
const bandSettings = { header: ['header-text', 22], footer: ['footer-text', 18] };

export function installPageEditor(field, paperSizes, onChange) {
  let base = { margin: 40 };
  let language = 'fa';
  const changes = new Set(Object.keys(bandSettings));

  function updateExample() {
    const format = new Intl.NumberFormat(language === 'ar' ? 'ar' : 'fa-IR');
    const output = field('number-example');
    output.textContent = (field('number-template').value || sampleNumber[language])
      .replace(/\{\{\s*(page|pages)\s*\}\}/gu, (_, key) => format.format(key === 'page' ? 2 : 4));
    const align = field('number-align').value;
    output.style.textAlign = align;
    field('number-options').hidden = !field('numbers').checked;
  }

  field('layout-settings').addEventListener('input', event => {
    const band = Object.keys(bandSettings).find(name => bandSettings[name][0] === event.target.id);
    if (band) changes.add(band);
    updateExample();
    onChange();
  });
  field('number-presets').addEventListener('click', event => {
    const preset = event.target.closest('[data-format]');
    if (!preset) return;
    field('number-template').value = preset.dataset.format;
    updateExample();
    onChange();
  });

  function load(source) {
    base = source.page ?? {};
    language = source.lang ?? 'fa';
    changes.clear();
    field('document-title').value = source.title;
    const custom = Array.isArray(base.size);
    field('paper').querySelector('[value="custom"]').hidden = !custom;
    field('paper').value = custom ? 'custom' : Object.hasOwn(paperSizes, base.size) ? base.size : 'A4';
    field('orientation').value = base.orientation ?? (custom && base.size[0] > base.size[1] ? 'landscape' : 'portrait');
    for (const [name, [input]] of Object.entries(bandSettings)) {
      field(input).value = base[name]?.elements.find(element => element.type === 'text')?.value ?? '';
    }
    field('numbers').checked = !!base.pageNumbers;
    field('number-align').value = base.pageNumbers?.align ?? 'center';
    field('number-template').value = base.pageNumbers?.template ?? sampleNumber[language];
    updateExample();
  }

  function read() {
    const selection = field('paper').value;
    const size = selection === 'custom' ? base.size : selection;
    const orientation = field('orientation').value;
    const paper = Array.isArray(size) ? size : paperSizes[size];
    const width = (orientation === 'landscape' ? Math.max(...paper) : Math.min(...paper)) - 2 * (base.margin ?? 48);
    const page = { ...base, size, orientation,
      pageNumbers: field('numbers').checked && { template: field('number-template').value || sampleNumber[language],
        align: field('number-align').value } };
    for (const [name, [input, minimumHeight]] of Object.entries(bandSettings)) {
      const previous = base[name];
      const value = field(input).value;
      if (!changes.has(name) && !previous) continue;
      const elements = [...(previous?.elements ?? [])];
      const index = elements.findIndex(element => element.type === 'text');
      const current = elements[index];
      const size = current?.size ?? 9;
      const height = Math.max(minimumHeight, (current?.y ?? 0) + value.split('\n').length * size * 1.6);
      if (changes.has(name)) {
        if (!value.trim() && index >= 0) elements.splice(index, 1);
        else if (value.trim()) {
          const box = { type: 'text', x: 0, y: 0, width, size };
          const text = { ...box, ...current, height: Math.max(current?.height ?? 0, height - (current?.y ?? 0)), value };
          if (index >= 0) elements[index] = text;
          else elements.unshift(text);
        }
      }
      page[name] = elements.length ? { height: Math.max(previous?.height ?? 0, height), elements } : undefined;
    }
    return { page, title: field('document-title').value };
  }

  field('paper').querySelector('[value="custom"]').hidden = true;
  updateExample();
  return { load, read };
}
