<script setup lang="ts">
import { computed, ref } from 'vue';
import { ParsiPdfPreview, useParsiPdf, type PdfDocument } from '@diana-apps/vue-parsi-glyph-pdf';

const property = ref('قطعهٔ نمونهٔ فرهنگیان');
const findings = ref('حدود ملک با مدارک موجود تطبیق داده شد. ضلع شرقی نیاز به بررسی نقشه‌بردار دارد.');
const document = computed<PdfDocument | null>(() => {
  if (!property.value.trim() || !findings.value.trim()) return null;
  return {
    title: 'گزارش بازدید ' + property.value.trim(),
    page: {
      size: 'A4', margin: 42, pageNumbers: true,
      header: { height: 22, elements: [
        { type: 'text', value: 'واحد شهرسازی · پروندهٔ آزمایشی MUN-1042', x: 0, y: 0, width: 470, height: 18, size: 9 },
      ] },
      footer: { height: 18, elements: [
        { type: 'text', value: 'نسخهٔ نمونه برای بررسی گردش‌کار', x: 0, y: 0, width: 470, height: 16, size: 9 },
      ] },
    },
    blocks: [
      { type: 'heading', text: 'مشخصات بازدید' },
      { type: 'paragraph', text: 'کد نوسازی ۱۰۲۴ · بازدید میدانی · نوع ملک زمین مسکونی' },
      { type: 'table', headers: ['جهت', 'طول طبق سند', 'طول برداشت‌شده', 'مجاور'],
        rows: [['شمال', '۱۲ متر', '۱۲ متر', 'قطعهٔ مجاور'], ['شرق', '۱۸ متر', '۱۷٫۹ متر', 'گذر'], ['جنوب', '۱۲ متر', '۱۲ متر', 'قطعهٔ مجاور'], ['غرب', '۱۸ متر', '۱۸ متر', 'گذر']] },
      { type: 'heading', text: 'نتیجهٔ کارشناسی', spaceBefore: 14 },
      { type: 'paragraph', text: findings.value.trim(), align: 'justify', kashida: true },
    ],
  };
});
const { url, status } = useParsiPdf(document);
const previewUrl = computed(() => url.value && url.value + '#navpanes=0&view=FitH');
</script>

<template>
  <main class="min-h-screen bg-base-200 text-base-content">
    <div class="mx-auto max-w-7xl px-4 py-8 md:px-8">
      <header class="mb-6 flex flex-wrap items-center justify-between gap-4 border-b border-base-300 pb-5">
        <div>
          <h1 class="text-2xl font-bold">گزارش بازدید ملک</h1>
          <p class="mt-1 text-sm text-base-content/70">پروندهٔ آزمایشی <bdi>MUN-1042</bdi></p>
        </div>
        <a v-if="url" class="btn btn-primary" :href="url" download="visit-report-MUN-1042.pdf">دانلود PDF</a>
      </header>
      <div class="grid gap-5 lg:grid-cols-[22rem_minmax(0,1fr)]">
        <section class="grid h-fit gap-4 rounded-box border border-base-300 bg-base-100 p-5" aria-labelledby="report-details">
          <h2 id="report-details" class="text-lg font-semibold">اطلاعات گزارش</h2>
          <label class="grid gap-2 text-sm" for="property">عنوان ملک
            <input id="property" v-model="property" class="input w-full">
          </label>
          <label class="grid gap-2 text-sm" for="findings">نتیجهٔ بازدید
            <textarea id="findings" v-model="findings" class="textarea min-h-28 w-full"></textarea>
          </label>
          <p class="min-h-6 text-sm" role="status">
            <template v-if="status === 'rendering'">در حال ساخت PDF…</template>
            <template v-else-if="status === 'ready'">گزارش آماده است.</template>
            <template v-else-if="status === 'error'">ساخت گزارش انجام نشد.</template>
            <template v-else>عنوان ملک و نتیجهٔ بازدید را وارد کنید.</template>
          </p>
        </section>
        <section class="overflow-hidden rounded-box border border-base-300 bg-base-100" aria-labelledby="report-preview">
          <h2 id="report-preview" class="border-b border-base-300 px-5 py-4 font-semibold">پیش‌نمایش گزارش</h2>
          <ParsiPdfPreview :url="previewUrl" class="block min-h-[32rem] w-full md:min-h-[42rem]" title="پیش‌نمایش گزارش بازدید" />
        </section>
      </div>
    </div>
  </main>
</template>
