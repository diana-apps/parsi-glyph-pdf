const number = new Intl.NumberFormat('fa');
const makeTable = (headers, rows) => ({ type: 'table', headers, rows });
const presets = [
  ['خلاصه پرونده', () => makeTable(['شماره پرونده', 'عنوان ملک', 'مساحت'], [['{{identifier}}', '{{property}}', '{{area}}']])],
  ['ابعاد و حدود', () => makeTable(['جهت', 'طول ضلع (متر)', 'مجاور'], [
    ['شمال', '۶٫۵', 'ملک مجاور'], ['شرق', '۳۳٫۵', 'گذر'], ['جنوب', '۶٫۵', 'ملک مجاور'], ['غرب', '۳۳٫۵', 'ملک مجاور'],
  ])],
  ['فهرست اقلام', () => makeTable(['شرح', 'تعداد', 'وضعیت'], [
    ['کلید ورودی', '۲', 'تحویل شد'], ['مدارک', '۱', 'در انتظار بررسی'],
  ])],
  ['جدول چندصفحه‌ای', () => makeTable(['ردیف', 'شرح بازدید', 'وضعیت'], Array.from({ length: 70 }, (_, i) =>
    [number.format(i + 1), 'بررسی و ثبت وضعیت ملک', 'انجام شد']))],
];

export const defaultTable = presets[0][1];

export function installTableEditor(field, getBlocks, getFields, onChange) {
  const select = field('table-select');
  const tools = field('table-tools');
  const placeholders = field('table-field');
  const insert = field('insert-field');
  const dialog = field('paste-dialog');
  const pasteData = field('paste-data');
  let selected = 0;
  let cell;
  const tables = () => getBlocks().filter(block => block.type === 'table');
  const table = () => tables()[selected];

  function focusCell(input) {
    cell = input;
    insert.disabled = !cell || !placeholders.value;
  }

  function button(label, text, action, disabled = false) {
    const result = document.createElement('button');
    result.type = 'button';
    result.className = 'btn btn-ghost btn-xs';
    result.setAttribute('aria-label', label);
    result.title = label;
    result.textContent = text;
    result.disabled = disabled;
    result.addEventListener('click', action);
    return result;
  }

  function refresh(show = undefined) {
    const available = tables();
    if (show) selected = available.indexOf(show);
    selected = Math.max(0, Math.min(selected, available.length - 1));
    select.replaceChildren(...available.map((entry, i) => new Option(
      'جدول ' + number.format(i + 1) + (entry.headers[0] ? ' · ' + entry.headers[0] : ''), String(i),
    )));
    select.value = String(selected);
    select.disabled = available.length === 0;
    placeholders.replaceChildren(...getFields().filter(def => def.type !== 'image')
      .map(def => new Option(def.label, def.id)));
    placeholders.disabled = !placeholders.length;
    focusCell(undefined);
    for (const candidate of field('table-presets').children) {
      candidate.hidden = candidate.dataset.requiresFields === 'true' &&
        !['identifier', 'property', 'area'].every(id => [...placeholders.options].some(option => option.value === id));
    }
    tools.hidden = !table();
    field('table-head').replaceChildren();
    field('table-body').replaceChildren();
    if (!table()) {
      select.append(new Option('جدولی در سند نیست', ''));
      return;
    }
    const current = table();
    field('table-width').value = current.widthPercent ?? 100;
    field('table-align').value = current.align ?? 'right';
    const weights = current.columnWeights ?? current.headers.map(() => 1);
    field('column-weights').replaceChildren(...weights.map((weight, index) => {
      const wrapper = document.createElement('label');
      wrapper.className = 'grid gap-1 text-xs';
      const input = document.createElement('input');
      input.className = 'input input-sm w-full';
      input.type = 'number';
      input.min = '0.01';
      input.step = 'any';
      input.value = weight;
      input.addEventListener('input', () => {
        weights[index] = input.valueAsNumber || 1;
        current.columnWeights = weights;
        onChange();
      });
      wrapper.append('ستون ' + number.format(index + 1), input);
      return wrapper;
    }));
    const renderRow = (values, rowIndex) => {
      const row = document.createElement('tr');
      const heading = rowIndex === undefined;
      const action = document.createElement('th');
      if (!heading) {
        action.scope = 'row';
        const label = number.format(rowIndex + 1);
        action.append(button('حذف ردیف ' + label, '×', () => {
          current.rows.splice(rowIndex, 1);
          changed(field('add-row'));
        }), document.createTextNode(label));
      }
      row.append(action);
      for (const [column, value] of values.entries()) {
        const cellLabel = number.format(column + 1);
        const td = document.createElement(heading ? 'th' : 'td');
        if (heading) td.scope = 'col';
        const input = document.createElement('input');
        input.className = 'input input-sm';
        input.dir = 'auto';
        input.value = value;
        input.addEventListener('focus', () => focusCell(input));
        input.addEventListener('input', () => {
          values[column] = input.value;
          onChange();
        });
        input.setAttribute('aria-label', heading ? 'عنوان ستون ' + cellLabel
          : 'سلول ردیف ' + number.format(rowIndex + 1) + ' ستون ' + cellLabel);
        td.append(input);
        if (heading) td.append(button('حذف ستون ' + cellLabel, '×', () => {
          current.headers.splice(column, 1);
          current.columnWeights?.splice(column, 1);
          for (const entry of current.rows) entry.splice(column, 1);
          changed(field('add-column'));
        }, values.length === 1));
        row.append(td);
      }
      return row;
    };
    field('table-head').append(renderRow(current.headers));
    field('table-body').append(...current.rows.map(renderRow));
  }

  function changed(target) {
    refresh();
    onChange();
    target?.focus();
  }

  function add(block) {
    getBlocks().push(block);
    selected = tables().length - 1;
    changed(select);
  }

  function insertText(input, value) {
    input.setRangeText(value, input.selectionStart, input.selectionEnd, 'end');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.focus();
  }

  for (const [index, [label, getTable]] of presets.entries()) {
    const preset = button(label, label, () => add(getTable()));
    preset.className = 'btn btn-sm btn-soft';
    preset.dataset.requiresFields = String(index === 0);
    field('table-presets').append(preset);
  }

  select.addEventListener('change', () => {
    selected = Number(select.value);
    refresh();
  });
  field('add-table').addEventListener('click', () => add(makeTable(['عنوان ستون'], [['']])));
  field('remove-table').addEventListener('click', () => {
    const blocks = getBlocks();
    blocks.splice(blocks.indexOf(table()), 1);
    changed(field('add-table'));
  });
  field('add-row').addEventListener('click', () => {
    table().rows.push(table().headers.map(() => ''));
    changed();
    field('table-body').querySelector('tr:last-child input')?.focus();
  });
  field('add-column').addEventListener('click', () => {
    table().headers.push('عنوان ستون');
    table().columnWeights?.push(1);
    for (const row of table().rows) row.push('');
    changed();
    field('table-head').querySelector('th:last-child input')?.focus();
  });
  field('table-width').addEventListener('input', event => {
    table().widthPercent = event.target.valueAsNumber || 100;
    onChange();
  });
  field('table-align').addEventListener('change', event => {
    table().align = event.target.value;
    onChange();
  });
  insert.addEventListener('click', () => insertText(cell, '{{' + placeholders.value + '}}'));
  field('paste-table').addEventListener('click', () => {
    pasteData.value = '';
    field('paste-error').textContent = '';
    dialog.showModal();
  });
  dialog.querySelector('form').addEventListener('submit', event => {
    if (event.submitter?.value !== 'apply') return;
    event.preventDefault();
    const rows = pasteData.value.replace(/\r\n?/gu, '\n').replace(/\n+$/u, '').split('\n').map(row => row.split('\t'));
    const columns = Math.max(...rows.map(row => row.length));
    if (rows.length > 501 || columns > 16) {
      field('paste-error').textContent = 'تا ۵۰۰ ردیف و ۱۶ ستون وارد کنید.';
      return;
    }
    const [headers, ...values] = rows.map(row => Array.from({ length: columns }, (_, i) => row[i] ?? ''));
    dialog.close();
    add(makeTable(headers, values));
  });

  refresh();
  return refresh;
}
