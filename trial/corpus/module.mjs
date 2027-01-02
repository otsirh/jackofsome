// The time of the module itself for a large photo, after libheif: node module.mjs <file> [p3]
import { readFileSync } from 'node:fs'; import { createRequire } from 'node:module';
const R = process.env.R; const require = createRequire(`${R}/package.json`); const [file, space] = process.argv.slice(2);
const { showSignal } = await import(`${R}/packages/image/src/signal.ts`); const { heicSignal } = await import(`${R}/packages/image/src/sniff.ts`);
const lib = require('libheif-js/libheif-wasm/libheif.js')({ wasmBinary: readFileSync(require.resolve('libheif-js/libheif-wasm/libheif.wasm')) });
const bytes = new Uint8Array(readFileSync(file)); const signal = heicSignal(bytes); const decoder = new lib.HeifDecoder(); const image = decoder.decode(bytes).find((i) => i.is_primary()); const [width, height] = [image.get_width(), image.get_height()];
for (let n = 0; n < 3; n++) { const start = performance.now(); const decoded = lib.heif_js_decode_image2(image.handle, lib.heif_colorspace.heif_colorspace_RGB, lib.heif_chroma.heif_chroma_444); const mid = performance.now();
  const shown = { width, height, data: new Uint8ClampedArray(width * height * 4), colorSpace: space === 'p3' ? 'display-p3' : undefined }; showSignal(signal, decoded.channels, shown, space === 'p3' ? 'display-p3' : 'srgb'); const end = performance.now(); lib.heif_image_release(decoded.image);
  console.log(JSON.stringify(signal), `libheif ${(mid - start).toFixed(0)} ms, then ${(end - mid).toFixed(0)} ms = ${((end - mid) * 1e6 / width / height).toFixed(1)} ns each`, [...shown.data.subarray(4000, 4004)].join()); }
