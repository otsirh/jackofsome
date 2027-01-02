// node cost.mjs <file> <chroma>: how long libheif takes for a picture in this form, and how large its memory grows.
import { readFileSync } from 'node:fs'; import { createRequire } from 'node:module';
const require = createRequire(`${process.env.R}/package.json`);
const [file, form] = process.argv.slice(2);
const wasm = readFileSync(require.resolve('libheif-js/libheif-wasm/libheif.wasm'));
const lib = require('libheif-js/libheif-wasm/libheif.js')({ wasmBinary: wasm });
const bytes = new Uint8Array(readFileSync(file));
const decoder = new lib.HeifDecoder(); const images = decoder.decode(bytes); const image = images.find((i) => i.is_primary());
const forms = { rgba: ['RGB', 'interleaved_RGBA'], deep: ['RGB', 'interleaved_RRGGBBAA_LE'], planes: ['RGB', '444'], own: ['undefined', 'undefined'], ycc444: ['YCbCr', '444'] };
const [space, chroma] = forms[form];
const before = lib.HEAPU8.length; const start = performance.now();
const decoded = lib.heif_js_decode_image2(image.handle, lib.heif_colorspace[`heif_colorspace_${space}`], lib.heif_chroma[`heif_chroma_${chroma}`]);
const took = performance.now() - start;
if (!decoded || decoded.code) { console.log(form, 'FAILS', decoded?.message, decoded?.code); process.exit(); }
console.log(form.padEnd(7), `${took.toFixed(0)} ms`, `heap ${(before / 1e6).toFixed(0)} -> ${(lib.HEAPU8.length / 1e6).toFixed(0)} MB`, decoded.channels.map((c) => `${Object.entries(lib.heif_channel).find(([k, v]) => v === c.id || v.value === c.id?.value)?.[0]} ${c.width}x${c.height} stride ${c.stride} bits ${c.bits_per_pixel} [${[...c.data.slice(0, 4)]}]`).join(' | '));
const touched = () => { const words = new Uint32Array(lib.HEAPU8.buffer); let at = words.length - 1; while (at > 0 && words[at] === 0) at--; return at * 4 / 1e6; }; console.log("        touched up to", touched().toFixed(0), "MB, data at", decoded.channels.map((c) => `${(c.data.byteOffset / 1e6).toFixed(0)}..${((c.data.byteOffset + c.data.length) / 1e6).toFixed(0)}`).join(" "));
lib.heif_image_release(decoded.image);
