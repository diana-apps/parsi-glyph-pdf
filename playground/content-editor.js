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
  let drag;

  function moveBlock(block, to) {
    const blocks = getBlocks();
    const from = blocks.indexOf(block);
    if (from === -1 || from === to) return;
    blocks.splice(from, 1);
    blocks.splice(to, 0, block);
    selected = block;
    onChange();
    refresh(true);
  }

  function clearDropTarget() {
    list.querySelector('[data-drop]')?.removeAttribute('data-drop');
  }

  list.addEventListener('pointermove', event => {
    if (drag?.pointer !== event.pointerId) return;
    clearDropTarget();
    const row = document.elementFromPoint(event.clientX, event.clientY)?.closest('[data-block-index]');
    drag.target = undefined;
    if (!row || row.parentElement !== list || row === drag.row) return;
    const bounds = row.getBoundingClientRect();
    const after = event.clientY >= bounds.top + bounds.height / 2;
    const from = Number(drag.row.dataset.blockIndex);
    const insertion = Number(row.dataset.blockIndex) + Number(after);
    drag.target = insertion - Number(insertion > from);
    row.dataset.drop = after ? 'after' : 'before';
  });

  function finishDrag(event) {
    if (drag?.pointer !== event.pointerId) return;
    const { row, block, target } = drag;
    drag = undefined;
    row.removeAttribute('data-dragging');
    clearDropTarget();
    if (event.type === 'pointerup' && target !== undefined) moveBlock(block, target);
  }

  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    list.addEventListener(type, finishDrag);
  }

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

  function editSpacing() {
    const slider = document.createElement('input');
    slider.type = 'range';
    slider.className = 'range range-sm w-full';
    slider.min = '0';
    slider.max = String(Math.max(144, selected.spaceBefore ?? 0));
    slider.step = '1';
    slider.value = selected.spaceBefore ?? 0;
    const row = label('فاصلهٔ اضافه پیش از بخش', slider);
    const value = document.createElement('output');
    const showValue = () => {
      value.textContent = locale.format(Number(slider.value)) + ' پوینت';
      slider.setAttribute('aria-valuetext', value.textContent);
    };
    showValue();
    slider.addEventListener('input', () => {
      selected.spaceBefore = slider.valueAsNumber;
      showValue();
      onChange();
    });
    value.className = 'text-xs text-base-content/70';
    value.setAttribute('aria-hidden', 'true');
    row.append(value);
    settings.append(row);
  }

  function refresh(focus = false) {
    const blocks = getBlocks();
    if (!blocks.includes(selected)) selected = blocks[0];
    list.replaceChildren();
    settings.replaceChildren();
    settings.hidden = !selected;
    for (const [index, block] of blocks.entries()) {
      const item = document.createElement('li');
      item.className = 'block-row';
      item.dataset.blockIndex = index;
      const handle = document.createElement('span');
      handle.className = 'block-drag';
      handle.textContent = '⠿';
      handle.title = 'بکشید تا بخش جابه‌جا شود';
      handle.setAttribute('aria-hidden', 'true');
      handle.addEventListener('pointerdown', event => {
        if (event.button !== 0 || drag) return;
        event.preventDefault();
        handle.setPointerCapture(event.pointerId);
        item.dataset.dragging = '';
        drag = { pointer: event.pointerId, row: item, block };
      });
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
      item.append(handle, toggle);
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
    editSpacing();
    actions.append(button('انتقال به بالا', () => moveBlock(selected, index - 1), index === 0),
      button('انتقال به پایین', () => moveBlock(selected, index + 1), index === blocks.length - 1),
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
  return { refresh, select(block) { selected = block; refresh(); } };
}
