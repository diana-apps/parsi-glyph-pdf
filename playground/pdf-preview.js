import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist/build/pdf.mjs';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

GlobalWorkerOptions.workerSrc = workerUrl;
const editingTypes = new Set(['heading', 'paragraph', 'table']);
const kinds = { heading: 'عنوان', paragraph: 'متن', table: 'جدول' };
const number = new Intl.NumberFormat('fa');
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const percent = (value, total) => (value / total * 100) + '%';

export function installPdfPreview(container, getBlocks, onSelect, onChange) {
  let current;
  let selected;
  let drag;
  let scrollFrame;

  function setSelected(block) {
    selected = block;
    for (const row of container.querySelectorAll('.pdf-object')) {
      const active = row.previewBlock === selected;
      row.toggleAttribute('data-selected', active);
      row.querySelector('.pdf-object-body')?.setAttribute('aria-pressed', String(active));
    }
  }

  function select(block) {
    if (!getBlocks().includes(block)) return;
    setSelected(block);
    onSelect(block);
  }

  function clearDrop() {
    container.querySelector('[data-pdf-drop]')?.removeAttribute('data-pdf-drop');
  }

  function endDrag(event) {
    if (drag?.pointer !== event.pointerId) return;
    const { row, block, action, value, target } = drag;
    drag = undefined;
    cancelAnimationFrame(scrollFrame);
    scrollFrame = undefined;
    delete row.dataset.dragging;
    row.style.removeProperty('--preview-shift');
    row.style.removeProperty('--preview-left');
    row.style.removeProperty('--preview-width');
    row.querySelector('.pdf-drag-value').hidden = true;
    clearDrop();
    const blocks = getBlocks();
    const index = blocks.indexOf(block);
    if (event.type !== 'pointerup' || index < 0) return;
    if (action === 'reorder') {
      const targetIndex = blocks.indexOf(target?.previewBlock);
      if (targetIndex < 0) return;
      const insertion = targetIndex + Number(target.previewAfter);
      const next = insertion - Number(insertion > index);
      if (next === index) return;
      blocks.splice(index, 1);
      blocks.splice(next, 0, block);
    } else if (action === 'spacing') {
      if (value === (block.spaceBefore ?? 0)) return;
      block.spaceBefore = value;
    } else {
      if (value === (block.widthPercent ?? 100)) return;
      block.widthPercent = value;
    }
    onChange(block);
  }

  function findDropTarget(x, y) {
    clearDrop();
    drag.target = undefined;
    const paper = document.elementFromPoint(x, y)?.closest('.pdf-paper');
    if (!paper || !container.contains(paper)) return;
    const rows = [...paper.querySelectorAll('.pdf-object')];
    const hit = rows.find(target => target.getBoundingClientRect().bottom >= y) ?? rows.at(-1);
    if (!hit || hit.previewBlock === drag.block) return;
    const bounds = hit.getBoundingClientRect();
    hit.previewAfter = y >= bounds.top + bounds.height / 2;
    hit.dataset.pdfDrop = hit.previewAfter ? 'after' : 'before';
    drag.target = hit;
  }

  function scrollWhileDragging() {
    scrollFrame = undefined;
    if (drag?.action !== 'reorder') return;
    const bounds = container.getBoundingClientRect();
    const x = drag.lastX;
    const y = drag.lastY;
    if (x < bounds.left || x > bounds.right || y < bounds.top || y > bounds.bottom) return;
    const edge = 35;
    const delta = y < bounds.top + edge ? -7 : y > bounds.bottom - edge ? 7 : 0;
    const previous = container.scrollTop;
    container.scrollTop += delta;
    if (container.scrollTop === previous) return;
    findDropTarget(x, y);
    scrollFrame = requestAnimationFrame(scrollWhileDragging);
  }

  container.addEventListener('pointermove', event => {
    if (drag?.pointer !== event.pointerId) return;
    const { row, action, block, scale, box } = drag;
    if (action === 'reorder') {
      drag.lastX = event.clientX;
      drag.lastY = event.clientY;
      findDropTarget(drag.lastX, drag.lastY);
      if (!scrollFrame) scrollFrame = requestAnimationFrame(scrollWhileDragging);
      return;
    }

    const output = row.querySelector('.pdf-drag-value');
    if (action === 'spacing') {
      const previous = block.spaceBefore ?? 0;
      drag.value = clamp(Math.round(previous + (event.clientY - drag.y) / scale), 0, Math.max(144, previous));
      row.style.setProperty('--preview-shift', (drag.value - previous) * scale + 'px');
      output.textContent = number.format(drag.value) + ' پوینت';
    } else {
      const align = block.align ?? 'right';
      const delta = (event.clientX - drag.x) / scale * (align === 'left' ? 1 : align === 'center' ? -2 : -1);
      const weights = block.columnWeights ?? block.headers.map(() => 1);
      // Each column needs a glyph plus both insets used by the flowing PDF table.
      const minimum = 22 * weights.reduce((sum, weight) => sum + weight, 0) / Math.min(...weights);
      const lower = Math.min(100, Math.ceil(minimum / box.contentWidth * 100));
      drag.value = clamp(Math.round((box.width + delta) / box.contentWidth * 100), lower, 100);
      const width = drag.value * box.contentWidth / 100;
      const adjustment = (box.width - width) * (align === 'left' ? 0 : align === 'center' ? 0.5 : 1);
      row.style.setProperty('--preview-left', adjustment * scale + 'px');
      row.style.setProperty('--preview-width', width * scale + 'px');
      output.textContent = number.format(drag.value) + '٪';
    }
    output.hidden = false;
  });
  for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    container.addEventListener(event, endDrag);
  }

  function makeObject(box, block, pageWidth, pageHeight) {
    const row = document.createElement('div');
    row.className = 'pdf-object';
    row.previewBlock = block;
    row.style.left = percent(box.x, pageWidth);
    row.style.top = percent(box.y, pageHeight);
    row.style.width = percent(box.width, pageWidth);
    row.style.height = percent(box.height, pageHeight);
    if (!editingTypes.has(block.type)) return row;
    row.dataset.editable = '';
    if (block.align === 'left') row.dataset.alignLeft = '';

    function handle(action, label, text = '') {
      const control = document.createElement('button');
      control.type = 'button';
      control.className = 'pdf-object-' + action;
      control.textContent = text;
      control.setAttribute('aria-label', label);
      control.title = label;
      control.addEventListener('click', () => select(block));
      control.addEventListener('pointerdown', event => {
        if (event.button !== 0 || drag || !getBlocks().includes(block)) return;
        event.preventDefault();
        select(block);
        control.focus({ preventScroll: true });
        control.setPointerCapture(event.pointerId);
        row.dataset.dragging = action;
        drag = { row, block, box, action, pointer: event.pointerId, x: event.clientX, y: event.clientY,
          scale: row.closest('.pdf-paper').getBoundingClientRect().width / pageWidth,
          value: action === 'spacing' ? block.spaceBefore ?? 0 : block.widthPercent ?? 100 };
      });
      return control;
    }
    const body = handle('reorder', 'انتخاب و جابه‌جایی ' + kinds[block.type]);
    body.classList.add('pdf-object-body');
    row.append(body, handle('spacing', 'کشیدن فاصلهٔ بالای بخش', '↕'));
    if (block.type === 'table') row.append(handle('width', 'کشیدن عرض جدول', '↔'));
    const value = document.createElement('output');
    value.className = 'pdf-drag-value';
    value.hidden = true;
    row.append(value);
    return row;
  }

  async function stage(bytes, boxes, sourceBlocks) {
    const task = getDocument({ data: bytes.slice(), useSystemFonts: false });
    let observer;
    async function dispose() {
      observer?.disconnect();
      await task.destroy().catch(() => {});
    }
    try {
      const pdf = await task.promise;
      const first = await pdf.getPage(1);
      const { width, height } = first.getViewport({ scale: 1 });
      const papers = [];
      for (let index = 0; index < pdf.numPages; index++) {
        const paper = document.createElement('section');
        paper.className = 'pdf-paper';
        paper.setAttribute('aria-label', 'صفحه ' + number.format(index + 1));
        paper.style.aspectRatio = width + ' / ' + height;
        paper.dataset.page = String(index + 1);
        papers.push(paper);
      }
      for (const box of boxes) {
        papers[box.pageIndex].append(makeObject(box, sourceBlocks[box.blockIndex], width, height));
      }

      async function paint(paper, page) {
        const viewport = page.getViewport({ scale: 1.35 });
        const canvas = document.createElement('canvas');
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        await page.render({ canvas, viewport }).promise;
        paper.prepend(canvas);
      }

      await paint(papers[0], first);
      return {
        dispose,
        commit(revision) {
          const scroll = container.scrollTop;
          void current?.dispose();
          container.replaceChildren(...papers);
          container.dataset.version = String(revision);
          container.scrollTop = scroll;
          setSelected(selected);
          observer = new IntersectionObserver(entries => {
            for (const entry of entries) {
              if (!entry.isIntersecting) continue;
              observer.unobserve(entry.target);
              void pdf.getPage(Number(entry.target.dataset.page))
                .then(page => paint(entry.target, page))
                .catch(() => {});
            }
          }, { root: container, rootMargin: '300px' });
          for (const paper of papers.slice(1)) observer.observe(paper);
          current = { dispose };
        },
      };
    } catch (error) {
      await dispose();
      throw error;
    }
  }

  function clear() {
    void current?.dispose();
    current = undefined;
    container.replaceChildren();
    delete container.dataset.version;
  }

  return { stage, clear, setSelected };
}
