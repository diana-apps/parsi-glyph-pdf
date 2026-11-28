const labels = { paragraph: 'متن', heading: 'عنوان', table: 'جدول', rule: 'خط جداکننده', image: 'تصویر' };
const factories = {
  paragraph: () => ({ type: 'paragraph', text: '', align: 'right', kashida: false }),
  heading: () => ({ type: 'heading', text: '' }),
  table: () => ({ type: 'table', headers: ['عنوان ستون'], rows: [['']] }),
  rule: () => ({ type: 'rule' }),
};

export function installContentEditor(field, getBlocks, onChange, openTable) {
  const list = field('document-blocks');
  const settings = field('block-settings');
  const locale = new Intl.NumberFormat('fa');
  let selected;

  function label(text, element) {
    const wrapper = document.createElement('label');
    wrapper.className = 'grid gap-1 text-sm';
    wrapper.append(text, element);
    return wrapper;
  }

  function button(title, action, disabled = false) {
    const control = document.createElement('button');
    control.type = 'button';
    control.className = 'btn btn-sm';
    control.textContent = title;
    control.disabled = disabled;
    control.addEventListener('click', action);
    return control;
  }

  function updateCaption() {
    const toggle = list.querySelector('[aria-pressed="true"]');
    if (!toggle) return;
    const value = selected.text || selected.headers?.join(' · ') || selected.caption || '';
    toggle.querySelector('.block-name').textContent = value.trim().slice(0, 54);
  }

  function editText() {
    const isParagraph = selected.type === 'paragraph';
    const input = document.createElement(isParagraph ? 'textarea' : 'input');
    input.className = isParagraph ? 'textarea w-full min-h-28' : 'input w-full';
    input.dir = 'auto';
    input.value = selected.text;
    input.addEventListener('input', () => {
      selected.text = input.value;
      updateCaption();
      onChange();
    });
    settings.append(label(isParagraph ? 'متن بخش' : 'متن عنوان', input));
    if (!isParagraph) return;
    const align = document.createElement('select');
    align.className = 'select select-sm w-full';
    align.replaceChildren(...[['راست', 'right'], ['وسط', 'center'], ['چپ', 'left'], ['دوطرفه', 'justify']]
      .map(([name, value]) => new Option(name, value)));
    align.value = selected.align ?? 'right';
    const kashida = document.createElement('input');
    kashida.type = 'checkbox';
    kashida.className = 'checkbox checkbox-sm';
    kashida.disabled = align.value !== 'justify';
    kashida.checked = !!selected.kashida;
    align.addEventListener('change', () => {
      selected.align = align.value;
      kashida.disabled = align.value !== 'justify';
      onChange();
    });
    kashida.addEventListener('change', () => {
      selected.kashida = kashida.checked;
      onChange();
    });
    const option = document.createElement('label');
    option.className = 'flex items-center gap-2 text-sm';
    option.append(kashida, 'کشیده‌نویسی');
    settings.append(label('تراز متن بخش', align), option);
  }

  function refresh(focus = false) {
    const blocks = getBlocks();
    if (!blocks.includes(selected)) selected = blocks[0];
    list.replaceChildren();
    settings.replaceChildren();
    settings.hidden = !selected;
    for (const [index, block] of blocks.entries()) {
      const item = document.createElement('li');
      const toggle = button('', () => {
        selected = block;
        refresh(true);
      });
      toggle.className = 'btn block-select';
      toggle.setAttribute('aria-pressed', String(block === selected));
      const kind = document.createElement('span');
      kind.className = 'block-kind';
      kind.textContent = locale.format(index + 1) + ' · ' + labels[block.type];
      const name = document.createElement('span');
      name.className = 'block-name';
      name.textContent = (block.text || block.headers?.join(' · ') || block.caption || '').trim().slice(0, 54);
      toggle.append(kind, name);
      item.append(toggle);
      list.append(item);
      if (focus && block === selected) toggle.focus();
    }
    if (!selected) {
      const empty = document.createElement('li');
      empty.className = 'text-sm text-base-content/70';
      empty.textContent = 'برای شروع، یک بخش به سند اضافه کنید.';
      list.append(empty);
      return;
    }
    if (selected.type === 'heading' || selected.type === 'paragraph') editText();
    if (selected.type === 'table') settings.append(button('ویرایش سلول‌ها و اندازهٔ جدول', () => openTable(selected)));
    const actions = document.createElement('div');
    actions.className = 'flex flex-wrap gap-2';
    const index = blocks.indexOf(selected);
    function move(offset) {
      blocks.splice(index, 1);
      blocks.splice(index + offset, 0, selected);
      onChange();
      refresh(true);
    }
    actions.append(button('انتقال به بالا', () => move(-1), index === 0),
      button('انتقال به پایین', () => move(1), index === blocks.length - 1),
      button('حذف بخش', () => {
        blocks.splice(index, 1);
        selected = blocks[Math.min(index, blocks.length - 1)];
        onChange();
        refresh(true);
        if (!selected) field('block-toolbar').querySelector('button').focus();
      }));
    settings.append(actions);
  }

  field('block-toolbar').addEventListener('click', event => {
    const control = event.target.closest('[data-block]');
    if (!control) return;
    const blocks = getBlocks();
    const index = blocks.indexOf(selected);
    selected = factories[control.dataset.block]();
    blocks.splice(index + 1, 0, selected);
    onChange();
    refresh(true);
    settings.querySelector('textarea, input, button:not(:disabled)')?.focus();
  });
  return refresh;
}
