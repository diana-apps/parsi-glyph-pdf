const X = 44;
const RIGHT = 553;
const W = RIGHT - X;

export function visitReport(data, illustrations) {
  const items = [];
  const txt = (value, x, y, width, height, options = {}) => {
    if (value) items.push({ type: 'text', value, x, y, width, height, size: 7.3, ...options });
  };
  const line = (x, y, x2, y2, weight = 0.65) => items.push({ type: 'line', x, y, x2, y2, weight });
  const box = (x, y, width, height, weight) => {
    line(x, y, x + width, y, weight);
    line(x + width, y, x + width, y + height, weight);
    line(x + width, y + height, x, y + height, weight);
    line(x, y + height, x, y, weight);
  };
  const image = (name, x, y, width, height) =>
    items.push({ type: 'image', format: 'png', data: illustrations[name], x, y, width, height });
  const centered = (value, x, y, width, height, options = {}) =>
    txt(value, x, y, width, height, { align: 'center', ...options });
  const labeled = (label, value, x, y, width, height, labelWidth, options = {}) => {
    const valueWidth = width - labelWidth - 5;
    txt(label, x + valueWidth + 2, y, labelWidth, height, { size: options.size ?? 7.3 });
    txt(value, x + 1, y, valueWidth, height, {
      size: options.size ?? 7.6, align: 'right', direction: options.direction,
    });
  };
  const row = (entries, x, y, w, height) => {
    const colWidth = w / entries.length;
    entries.forEach(([label, value, labelWidth], i) =>
      labeled(label, value, x + (entries.length - i - 1) * colWidth, y, colWidth, height, labelWidth));
  };
  const columns = (x, y, width, heights, weights, rows, size = 7) => {
    const sum = weights.reduce((total, weight) => total + weight, 0);
    let colRight = x + width;
    for (const [i, weight] of weights.entries()) {
      const colWidth = width * weight / sum;
      const colLeft = colRight - colWidth;
      if (i) line(colRight, y, colRight, y + heights.reduce((a, b) => a + b, 0), 0.55);
      let cellTop = y;
      for (const [j, height] of heights.entries()) {
        const entry = rows[j]?.[i];
        const value = typeof entry === 'object' ? entry.value : entry;
        const opts = typeof entry === 'object' ? entry : {};
        centered(value, colLeft + 1, cellTop, colWidth - 2, height, {
          size: opts.size ?? size, bold: j === 0 && heights.length > 1, direction: opts.direction,
        });
        cellTop += height;
      }
      colRight = colLeft;
    }
    let top = y;
    for (const height of heights.slice(0, -1)) {
      top += height;
      line(x, top, x + width, top, 0.55);
    }
  };
  const grouped = (x, y, w, title, headers, weights) => {
    box(x, y, w, 25);
    centered(title, x, y, w, 13, { size: 8.0, bold: true });
    line(x, y + 13, x + w, y + 13, 0.55);
    columns(x, y + 13, w, [12], weights, [headers], 6.6);
  };

  centered('سیستم یکپارچه شهرسازی، نوسازی و اصناف', 199, 53, 242, 21, { size: 12.3 });
  centered('گزارش بازدید ملک', 182, 83, 274, 26, { size: 16.8, bold: true });
  image('logo', 493, 49, 46, 55);
  box(X, 58, 160, 61);
  labeled('نام مامور بازدید:', data.inspector, X + 5, 59, 153, 15, 54);
  labeled('تاریخ بازدید:', data.visitDate, X + 5, 73, 153, 15, 54);
  labeled('شماره پیگیری:', data.requestNumber, X + 5, 87, 153, 15, 54);
  labeled('شماره صفحه:', '۱ از ۱', X + 5, 101, 153, 15, 54);

  box(X, 136, W, 111);
  box(X + 5, 140, 108, 91, 0.75);
  image('map', X + 6, 141, 85, 89);
  centered(data.printStamp, 26, 149, 13, 85, { size: 4.9 });
  labeled('نوع درخواست:', data.requestType, 391, 138, 158, 16, 53);
  labeled('شماره درخواست:', data.requestNumber, 285, 138, 101, 16, 59);
  labeled('تاریخ درخواست:', data.requestDate, 177, 138, 103, 16, 58, { direction: 'ltr' });
  labeled('کد نوسازی:', data.renewalCode, 366, 155, 183, 16, 62, { direction: 'ltr' });
  labeled('کد قدیم:', data.oldCode, 278, 155, 82, 16, 42);
  labeled('پلاک ثبتی:', data.registry, 404, 172, 145, 16, 61);
  labeled('بخش ثبتی:', data.registrySection, 349, 172, 59, 16, 38);
  labeled('نام مالک:', data.owner, 407, 189, 142, 16, 52);
  labeled('تلفن مالک:', data.phone, 230, 189, 126, 16, 48, { direction: 'ltr' });
  labeled('آدرس ملک:', data.address, 280, 205, 269, 18, 49, { size: 7.4 });

  const detailsHead = ['جهت\nمعبر', 'نوع\nمعبر', 'نام\nمعبر', 'طول ضلع\nطبق سند', 'طول ضلع\nموجود',
    'طول ضلع\nپس از اصلاح', 'طول بر', 'عرض معبر\nطبق سند', 'طول\nعقب‌نشینی', 'مساحت\nعقب‌نشینی'];
  const detailsHeights = [25, 13, 13, 13, 13];
  box(X, 247, W, 77);
  columns(X, 247, W, detailsHeights, [1, 1, .99, 1, 1, .99, 1, 1, 1, 1.04], [detailsHead, ...data.sides]);

  box(X, 327, W, 31);
  txt('مشخصات ملک:', X + 2, 328, W - 5, 14, { bold: true });
  line(X, 344, RIGHT, 344);
  row([['مساحت وضع موجود:', data.currentArea, 76], ['میزان در مسیر:', data.inPath, 70],
    ['مساحت باقیمانده:', data.remainingArea, 80]], X + 83, 344, W - 86, 14);

  box(X, 360, W, 58);
  line(RIGHT - 27, 360, RIGHT - 27, 418);
  centered('مشخصات سند', RIGHT - 26, 361, 25, 57, { size: 7.5, rotation: 90 });
  for (const y of [375, 389, 404]) line(X, y, RIGHT - 27, y);
  row([['مساحت طبق سند:', data.deedArea, 66], ['وضعیت سند:', data.deedStatus, 53],
    ['شماره سند اعیان:', data.buildingDeedNumber, 77]], X + 76, 360, W - 104, 15);
  row([['نوع سند:', data.deedType, 44], ['شماره قطعه:', data.parcelNumber, 58],
    ['تاریخ صدور سند:', data.deedDate, 76]], X + 76, 375, W - 104, 14);
  row([['مرجع صدور سند:', data.issuer, 67], ['شماره سند عرصه:', data.landDeedNumber, 77]],
    X + 154, 389, W - 182, 15);
  labeled('ملاحظات سند:', data.deedNotes, X + 6, 404, W - 35, 14, 54);

  box(X, 420, W, 86);
  line(RIGHT - 27, 420, RIGHT - 27, 506);
  centered('مشخصات فنی', RIGHT - 26, 421, 25, 84, { size: 7.5, rotation: 90 });
  const technical = [
    [['وضعیت ملک:', data.propertyStatus, 57], ['محدوده:', data.boundary, 37], ['نوع گلخانه:', data.greenhouseType, 54]],
    [['نوع مالکیت:', data.ownership, 54], ['نوع حصار:', data.fence, 47], ['مساحت گلخانه:', data.greenhouseArea, 57]],
    [['نوع ملک:', data.propertyType, 43], ['نوع استخر:', data.poolType, 46], ['تعداد چاه:', data.wellCount, 57]],
    [['موقعیت زمین:', data.position, 55], ['مساحت استخر:', data.poolArea, 60], ['نوع چاه:', data.wellType, 58]],
    [['مرحله ساختمانی:', data.construction, 64], ['حجم استخر:', data.poolVolume, 54], ['حق ممر:', data.passageRight, 58]],
  ];
  let techY = 420;
  technical.forEach((entries, i) => {
    const height = i === 0 ? 26 : 15;
    row(entries, X + 30, techY, W - 59, height);
    techY += height;
    if (i < technical.length - 1) line(X, techY, RIGHT - 27, techY);
  });

  grouped(X + 218, 508, W - 218, 'درها', ['نوع در', 'تعداد', 'عرض در', 'جهت', 'عمق در'], [1.17, .52, 1, .84, 1]);
  grouped(X + 81, 508, 134, 'مجاورین', ['نوع', 'سمت', 'مقدار'], [1.3, .65, .8]);
  grouped(X, 508, 78, 'عقب‌نشینی‌ها', ['نوع', 'مقدار'], [1.5, .8]);
  grouped(X + 389, 535, 120, 'فضای سبز', ['نوع فضای سبز', 'مقدار'], [2, .65]);
  grouped(X, 535, 387, 'سوابق شهرسازی',
    ['گروه', 'نوع', 'شماره گواهی', 'تاریخ گواهی', 'تاریخ اعتبار', 'شماره سریال', 'توضیحات'], [1, .9, .9, .9, .64, .62, 1.8]);
  grouped(X + 261, 562, W - 261, 'پخ‌ها', ['محل اجرای پخ', 'ابعاد پخ', 'نوع پخ', 'رعایت شده است؟'], [.8, 1.27, 1.15, .9]);
  grouped(X, 562, 259, 'دهانه‌ها', ['جهت', 'طول بر', 'مساحت حریم', 'عمق حریم', 'عرض دهانه'], [.76, 1, 1, .95, .68]);
  grouped(X, 589, W, 'امتیازات و انشعابات',
    ['نوع اشتراک', 'شماره اشتراک', 'وضعیت اشتراک', 'تاریخ نصب کنتور', 'فاز', 'آمپر'], [1.45, 1.4, 1.35, 1.36, .75, .78]);
  grouped(X, 616, W, 'سوابق کمیسیون‌ها',
    ['نوع کمیسیون', 'شماره ارسال', 'تاریخ ارسال', 'نوع رای', 'شماره رای', 'تاریخ رای', 'وضعیت رای'],
    [1.4, .9, .91, .91, .91, .91, .91]);

  box(X, 645, W, 29);
  line(X, 659, RIGHT, 659);
  row([['نوع طرح:', data.plan, 37], ['نوع کاربری:', data.landUse, 49],
    ['درصد تراکم:', data.density, 50], ['سطح اشغال:', data.coverage, 48]], X + 5, 645, W - 9, 14);
  txt(data.notes, X + 4, 659, W - 8, 15, { size: 7.55, bold: true });

  image('signature', 76, 701, 99, 64);
  txt('کارشناس بازدید:', 93, 770, 78, 13, { size: 8.15, bold: true });
  txt(data.inspector, 93, 784, 78, 13, { size: 8.15 });
  image('footer', 268, 791, 62, 48);

  return { title: 'گزارش بازدید ملک', width: 595.28, height: 841.89, lang: 'fa', pages: [items] };
}
