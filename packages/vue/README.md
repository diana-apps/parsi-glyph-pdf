# Vue Parsi Glyph PDF

Vue 3 adapter for the published Parsi Glyph PDF core. It exposes a composable
for reactive PDF generation and an iframe component for the resulting Blob URL.
The package has no stylesheet. Use your application components for actions,
loading, errors and the preview layout.

## Use in a Vue application

In a Vue component, pass a document, a ref, or a getter to `useParsiPdf`.
Rendering starts on mount. Input changes are debounced and stale renders are
discarded. Pass a null document for an empty preview.

```vue
<script setup lang="ts">
import { computed } from 'vue';
import { ParsiPdfPreview, useParsiPdf, type PdfDocument } from '@diana-apps/vue-parsi-glyph-pdf';

const props = defineProps<{ title: string }>();
const document = computed<PdfDocument>(() => ({
  title: props.title,
  blocks: [{ type: 'paragraph', text: 'گزارش بازدید میدانی' }],
}));
const { status, error, url } = useParsiPdf(document);
</script>

<template>
  <ParsiPdfPreview :url="url" title="گزارش بازدید" />
  <a v-if="url" :href="url" download="visit-report.pdf">دانلود PDF</a>
  <p v-if="status === 'error'">{{ error?.message }}</p>
</template>
```

For a manual action, use `{ auto: false }` and call `render()` after mounting.
It returns a PDF Blob when successful. The composable owns its object URL and
releases it on input changes and disposal. Pass `assets` if your application
hosts the core font or WASM bytes separately. Rendering runs in the browser
after Vue mounts, so a server-rendered page starts in the idle state.

## DiaFlow and Vite 6

Use `build: { target: 'es2022' }` in the Vite config when compiling the
published core. HarfBuzz uses top-level await while loading its WASM. Use
`useParsiPdf` with the existing DiaFlow actions and loading states, and
style the preview iframe through the component's class or style attribute.

## Property inspection example

The example uses fictional municipal data and the Vue/Vite versions verified
with DiaFlow. Editing the property title or findings rebuilds the PDF, which
contains a table of boundaries, page numbering and the inspection result.

```sh
npm ci
npm run demo
npm test
npm pack
```
