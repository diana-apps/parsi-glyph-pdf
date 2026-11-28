interface SubsetExports extends WebAssembly.Exports {
  memory: WebAssembly.Memory;
  malloc(size: number): number;
  free(pointer: number): void;
  hb_blob_create(data: number, length: number, mode: number, userData: number, destroy: number): number;
  hb_blob_get_data(blob: number, length: number): number;
  hb_blob_get_length(blob: number): number;
  hb_blob_destroy(blob: number): void;
  hb_face_create(blob: number, index: number): number;
  hb_face_destroy(face: number): void;
  hb_face_reference_blob(face: number): number;
  hb_subset_input_create_or_fail(): number;
  hb_subset_input_destroy(input: number): void;
  hb_subset_input_set_flags(input: number, flags: number): void;
  hb_subset_input_glyph_set(input: number): number;
  hb_set_add(set: number, value: number): void;
  hb_subset_or_fail(face: number, input: number): number;
}

const RETAIN_GIDS = 0x00000002;
const READONLY = 1;

export async function createTrueTypeSubsetter(binary: Uint8Array<ArrayBuffer>) {
  const { instance } = await WebAssembly.instantiate(binary);
  const wasm = instance.exports as SubsetExports;
  return (font: Uint8Array, glyphs: Set<number>): Uint8Array => {
    const data = wasm.malloc(font.length);
    if (!data) throw new Error('Unable to allocate memory for the font');
    let blob = 0;
    let face = 0;
    let input = 0;
    let subset = 0;
    let output = 0;
    try {
      new Uint8Array(wasm.memory.buffer).set(font, data);
      blob = wasm.hb_blob_create(data, font.length, READONLY, 0, 0);
      face = wasm.hb_face_create(blob, 0);
      input = wasm.hb_subset_input_create_or_fail();
      if (!input) throw new Error('Unable to initialize font subsetting');
      wasm.hb_subset_input_set_flags(input, RETAIN_GIDS);
      const set = wasm.hb_subset_input_glyph_set(input);
      for (const glyph of glyphs) wasm.hb_set_add(set, glyph);
      subset = wasm.hb_subset_or_fail(face, input);
      if (!subset) throw new Error('Unable to subset the embedded TrueType font');
      output = wasm.hb_face_reference_blob(subset);
      const bytes = wasm.hb_blob_get_data(output, 0);
      const length = wasm.hb_blob_get_length(output);
      if (!bytes || !length) throw new Error('HarfBuzz returned an empty font subset');
      return new Uint8Array(wasm.memory.buffer, bytes, length).slice();
    } finally {
      if (output) wasm.hb_blob_destroy(output);
      if (subset) wasm.hb_face_destroy(subset);
      if (input) wasm.hb_subset_input_destroy(input);
      if (face) wasm.hb_face_destroy(face);
      if (blob) wasm.hb_blob_destroy(blob);
      wasm.free(data);
    }
  };
}
