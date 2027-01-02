// Puts the pictures that photos.mts saved side by side: the photo, what was left of it before, what is left now.
import { createRequire } from 'node:module';
import { readdirSync } from 'node:fs';
const sharp = createRequire(`${process.env.ROOT}/package.json`)('sharp'); const { createCanvas } = await import(`${process.env.ROOT}/node_modules/@napi-rs/canvas/index.js`);
const OUT = process.env.OUT; const names = readdirSync(OUT).filter((one) => one.endsWith('-photo.png')).map((one) => one.slice(0, -'-photo.png'.length)).sort();
const [w, h, label] = [300, 225, 20]; const across = 2, rows = 7;
for (let at = 0, page = 1; at < names.length; at += across * rows, page++) {
  const some = names.slice(at, at + across * rows); const pieces = [];
  for (const [n, name] of some.entries()) {
    const [left, top] = [(n % across) * (3 * w + 20), Math.floor(n / across) * (h + label + 6)];
    const text = createCanvas(3 * w, label); const context = text.getContext('2d'); context.fillStyle = '#000'; context.font = '15px "DejaVu Sans"'; context.fillText(name, 4, 15); pieces.push({ input: text.toBuffer('image/png'), left, top });
    for (const [k, which] of ['photo', 'before', 'now'].entries()) pieces.push({ input: await sharp(`${OUT}/${name}-${which}.png`).resize(w - 4, h - 4, { fit: 'fill' }).toBuffer(), left: left + k * w, top: top + label });
  }
  await sharp({ create: { width: across * (3 * w + 20), height: Math.ceil(some.length / across) * (h + label + 6), channels: 3, background: '#c8d4e6' } }).composite(pieces).jpeg({ quality: 82 }).toFile(`${OUT}/sheet-${page}.jpg`);
}
