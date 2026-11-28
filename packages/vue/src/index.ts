import {
  defineComponent, h, onMounted, onScopeDispose, readonly, shallowRef, toValue, watch,
  type MaybeRefOrGetter,
} from 'vue';
import type { createPdfRenderer, PdfAssets, PdfDocument } from '@diana-apps/parsi-glyph-pdf';

export type { PdfDocument, PdfAssets, PdfBlock } from '@diana-apps/parsi-glyph-pdf';

export interface ParsiPdfOptions {
  /** Optional font and subsetting WASM bytes for custom asset hosting. */
  assets?: PdfAssets;
  /** Render after mounting and when the input changes. Defaults to true. */
  auto?: boolean;
  /** Debounce automatic input changes. Defaults to 180 ms. */
  debounceMs?: number;
}

export type ParsiPdfStatus = 'idle' | 'rendering' | 'ready' | 'error';

export function useParsiPdf(source: MaybeRefOrGetter<PdfDocument | null | undefined>, options: ParsiPdfOptions = {}) {
  const blob = shallowRef<Blob | null>(null);
  const url = shallowRef<string | null>(null);
  const error = shallowRef<Error | null>(null);
  const status = shallowRef<ParsiPdfStatus>('idle');
  const debounceMs = options.debounceMs ?? 180;
  if (!Number.isFinite(debounceMs) || debounceMs < 0) throw new RangeError('debounceMs must be nonnegative');

  let mounted = false;
  let revision = 0;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  let renderer: ReturnType<typeof createPdfRenderer> | undefined;

  function replacePreview(pdf: Blob | null) {
    if (url.value) URL.revokeObjectURL(url.value);
    blob.value = pdf;
    url.value = pdf ? URL.createObjectURL(pdf) : null;
  }

  async function render(): Promise<Blob | null> {
    clearTimeout(timeout);
    if (!mounted) return null;

    const document = toValue(source);
    const request = ++revision;
    error.value = null;
    replacePreview(null);
    status.value = document ? 'rendering' : 'idle';
    if (!document) return null;

    try {
      renderer ??= import('@diana-apps/parsi-glyph-pdf')
        .then(core => core.createPdfRenderer(options.assets))
        .catch(cause => {
          renderer = undefined;
          throw cause;
        });
      const engine = await renderer;
      if (request !== revision) return null;
      const bytes = await engine.render(document);
      if (request !== revision) return null;
      const pdf = new Blob([new Uint8Array(bytes)], { type: 'application/pdf' });
      replacePreview(pdf);
      status.value = 'ready';
      return pdf;
    } catch (cause) {
      if (request !== revision) return null;
      error.value = cause instanceof Error ? cause : new Error(String(cause));
      status.value = 'error';
      return null;
    }
  }

  watch(() => toValue(source), () => {
    if (!mounted) return;
    revision++;
    clearTimeout(timeout);
    replacePreview(null);
    error.value = null;
    status.value = 'idle';
    if (options.auto !== false && toValue(source)) {
      status.value = 'rendering';
      timeout = setTimeout(() => { void render(); }, debounceMs);
    }
  }, { deep: true, flush: 'sync' });

  onMounted(() => {
    mounted = true;
    if (options.auto !== false && toValue(source)) void render();
  });
  onScopeDispose(() => {
    mounted = false;
    revision++;
    clearTimeout(timeout);
    replacePreview(null);
  });

  return { blob: readonly(blob), url: readonly(url), error: readonly(error), status: readonly(status), render };
}

export const ParsiPdfPreview = defineComponent({
  name: 'ParsiPdfPreview',
  props: {
    url: { type: String, default: null },
    title: { type: String, default: 'پیش‌نمایش PDF' },
  },
  setup(props) {
    return () => props.url ? h('iframe', { src: props.url, title: props.title }) : null;
  },
});
