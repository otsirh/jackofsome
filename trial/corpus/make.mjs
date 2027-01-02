// Files as large as people have them on a phone: photos of some megabytes, and PDFs full of them.
import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const sharp = createRequire(import.meta.url)('sharp');
const out = process.argv[2];
const photo = async (mean, width, height, quality) => sharp({ create: { width, height, channels: 3, background: '#888888', noise: { type: 'gaussian', mean, sigma: 45 } } }).jpeg({ quality }).toBuffer();
const photos = [await photo(100, 3000, 2000, 85), await photo(130, 3000, 2000, 85), await photo(160, 3000, 2000, 85)];
function make(size) {
  const parts = []; let at = 0; const places = [];
  const put = (bytes) => { const data = typeof bytes === 'string' ? Buffer.from(bytes, 'latin1') : bytes; parts.push(data); at += data.length; };
  const object = (number, head, body) => { places[number] = at; put(`${number} 0 obj\n${head}\n`); if (body) { put('stream\n'); put(body); put('\nendstream\n'); } put('endobj\n'); };
  put('%PDF-1.5\n%\xe2\xe3\xcf\xd3\n'); const pages = []; let number = 3;
  while (at < size) {
    const one = photos[pages.length % photos.length]; const body = Buffer.concat([one.subarray(0, 2), Buffer.from([0xff, 0xfe, 0, 18]), randomBytes(16), one.subarray(2)]);
    object(number, `<< /Type /XObject /Subtype /Image /Width 3000 /Height 2000 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${body.length} >>`, body);
    const text = 'q 800 0 0 540 20 30 cm /I Do Q'; object(number + 1, `<< /Length ${text.length} >>`, Buffer.from(text));
    object(number + 2, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 842 595] /Resources << /XObject << /I ${number} 0 R >> >> /Contents ${number + 1} 0 R >>`);
    pages.push(number + 2); number += 3;
  }
  object(2, `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((one) => `${one} 0 R`).join(' ')}] >>`); object(1, '<< /Type /Catalog /Pages 2 0 R >>');
  const start = at; put(`xref\n0 ${number}\n0000000000 65535 f \n`); for (let i = 1; i < number; i++) put(`${String(places[i]).padStart(10, '0')} 00000 n \n`);
  put(`trailer\n<< /Size ${number} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`); return Buffer.concat(parts);
}
writeFileSync(`${out}/photos-20.pdf`, make(20e6)); writeFileSync(`${out}/photos-60.pdf`, make(60e6)); writeFileSync(`${out}/photo-12.jpg`, await photo(120, 4000, 3000, 92));
for (let n = 1; n <= 8; n++) writeFileSync(`${out}/photo-${n}.jpg`, await photo(90 + 10 * n, 4000, 3000, 82));
