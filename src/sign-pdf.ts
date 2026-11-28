import { PDFDocument, PDFHexString, PDFName, PDFSignature, PDFString } from 'pdf-lib';

export type PdfCmsSigner = (content: Uint8Array) => Uint8Array | Promise<Uint8Array>;

export interface PdfSignatureOptions {
  name?: string;
  reason?: string;
  date?: Date;
  reservedBytes?: number;
}

const zeroSlot = '9999999999';
const slots = [zeroSlot, '9999999998', '9999999997'];
const encoder = new TextEncoder();
const decoder = new TextDecoder('latin1');

function readDer(value: Uint8Array, offset: number, limit: number, tag: number) {
  if (offset + 2 > limit || value[offset] !== tag) return;
  let index = offset + 2;
  let length = value[offset + 1];
  if (length & 0x80) {
    const octets = length & 0x7f;
    if (octets === 0 || octets > 4 || index + octets > limit || value[index] === 0) return;
    length = 0;
    for (let byte = 0; byte < octets; byte++) length = length * 256 + value[index++];
    if (length < 128) return;
  }
  if (index + length <= limit) return { start: index, end: index + length };
}

function isDetachedCms(value: Uint8Array) {
  if (!(value instanceof Uint8Array)) return false;
  const outer = readDer(value, 0, value.length, 0x30);
  if (!outer || outer.end !== value.length) return false;
  const oid = readDer(value, outer.start, outer.end, 0x06);
  const signedDataOid = [0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x07, 0x02];
  if (!oid || oid.end - oid.start !== signedDataOid.length ||
      !signedDataOid.every((byte, offset) => value[oid.start + offset] === byte)) return false;
  const wrapper = readDer(value, oid.end, outer.end, 0xa0);
  if (!wrapper || wrapper.end !== outer.end) return false;
  const data = readDer(value, wrapper.start, wrapper.end, 0x30);
  if (!data || data.end !== wrapper.end) return false;
  const version = readDer(value, data.start, data.end, 0x02);
  const digests = version && readDer(value, version.end, data.end, 0x31);
  const content = digests && readDer(value, digests.end, data.end, 0x30);
  const contentOid = content && readDer(value, content.start, content.end, 0x06);
  if (!content || !contentOid || contentOid.end !== content.end) return false;
  let next = content.end;
  for (const tag of [0xa0, 0xa1]) {
    if (value[next] !== tag || next >= data.end) continue;
    const section = readDer(value, next, data.end, tag);
    if (!section) return false;
    next = section.end;
  }
  const signers = readDer(value, next, data.end, 0x31);
  return !!signers && signers.start < signers.end && signers.end === data.end;
}

/** Embed a detached DER CMS signature. The callback owns credentials and signs only the supplied byte ranges. */
export async function signPdf(
  input: Uint8Array, signer: PdfCmsSigner, options: PdfSignatureOptions = {},
): Promise<Uint8Array> {
  const pdf = await PDFDocument.load(input, { updateMetadata: false });
  const page = pdf.getPages()[0];
  if (!page) throw new RangeError('A PDF must have a page before signing');
  const form = pdf.getForm();
  if (form.getFields().some(field => field instanceof PDFSignature &&
      field.acroField.dict.has(PDFName.of('V')))) {
    throw new Error('This PDF already has a signature');
  }
  const capacity = options.reservedBytes ?? 16384;
  if (!Number.isSafeInteger(capacity) || capacity < 256 || capacity > 1048576) {
    throw new RangeError('Invalid CMS signature capacity');
  }

  const context = pdf.context;
  const placeholder = '00'.repeat(capacity);
  const sig = context.obj({
    Type: 'Sig', Filter: 'Adobe.PPKLite', SubFilter: 'adbe.pkcs7.detached',
    ByteRange: [0, ...slots.map(Number)],
    Contents: PDFHexString.of(placeholder),
    M: PDFString.fromDate(options.date ?? new Date()),
    Name: options.name === undefined ? undefined : PDFHexString.fromText(options.name),
    Reason: options.reason === undefined ? undefined : PDFHexString.fromText(options.reason),
  });
  const sigRef = context.register(sig);
  const fieldName = 'ParsiSignature';
  if (form.getFieldMaybe(fieldName)) throw new Error('The signature field already exists');
  const widget = context.register(context.obj({
    Type: 'Annot', Subtype: 'Widget', FT: 'Sig', T: PDFString.of(fieldName),
    V: sigRef, Rect: [0, 0, 0, 0], F: 132, P: page.ref,
  }));
  form.acroForm.addField(widget);
  form.acroForm.dict.set(PDFName.of('SigFlags'), context.obj(3));
  page.node.addAnnot(widget);

  const bytes = await pdf.save({ useObjectStreams: false, updateFieldAppearances: false });
  const source = decoder.decode(bytes);
  const object = source.indexOf(`\n${sigRef.objectNumber} 0 obj\n`);
  const endObject = source.indexOf('\nendobj', object);
  const slot = source.indexOf(`[ 0 ${slots.join(' ')} ]`, object);
  const contents = source.indexOf(`<${placeholder}>`, object);
  if (object < 0 || slot < object || contents < object || slot >= endObject || contents >= endObject) {
    throw new Error('Could not locate the signature placeholder');
  }
  const end = contents + placeholder.length + 2;
  const ranges = [contents, end, bytes.length - end];
  if (ranges.some(number => String(number).length > zeroSlot.length)) throw new RangeError('PDF is too large to sign');
  const byteRange = `[ 0 ${ranges.map(number => String(number).padEnd(zeroSlot.length)).join(' ')} ]`;
  bytes.set(encoder.encode(byteRange), slot);
  const toSign = new Uint8Array(contents + bytes.length - end);
  toSign.set(bytes.subarray(0, contents));
  toSign.set(bytes.subarray(end), contents);

  const cms = await signer(toSign);
  if (!isDetachedCms(cms)) throw new TypeError('The signer must return detached DER CMS SignedData');
  if (cms.length > capacity) throw new RangeError('The CMS signature exceeds the reserved space');
  const hex = Array.from(cms, byte => byte.toString(16).padStart(2, '0')).join('');
  bytes.set(encoder.encode(hex), contents + 1);
  return bytes;
}
