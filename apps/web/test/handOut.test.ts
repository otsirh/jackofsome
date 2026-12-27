import { afterEach, describe, expect, test, vi } from 'vitest';
import { chosen, gone } from '../../../packages/kit/test/gone.ts';
import { handOut, type Given } from '../src/handOut.ts';

/** A file that begins like this. Each character is one byte. */
const file = (name: string, start = 'x', type = '') => new File([Uint8Array.from(start, (character) => character.charCodeAt(0))], name, { type, lastModified: 1_000_000 });
/** The home page's answer: the tools that take the files, or why none does. */
async function answer(...files: Given[]) {
  const { tools, problem } = await handOut(files);
  return tools.length > 0 ? tools.map(({ id }) => id).sort() : problem;
}

const PDF = '%PDF-1.7\n%\xe2\xe3\xcf\xd3\n';
const PNG = '\x89PNG\r\n\x1a\n\0\0\0\rIHDR';
const JPEG = '\xff\xd8\xff\xe0\0\x10JFIF\0';
const TIFF = 'II*\0\x08\0\0\0';
const SVG = '<svg xmlns="http://www.w3.org/2000/svg"/>';
const WORD = `PK\x03\x04${'\0'.repeat(22)}\x11\0\0\0word/document.xml`;
afterEach(() => void vi.useRealTimers());

const PDF_TOOLS = ['pdf-compress', 'pdf-pages', 'pdf-redact', 'pdf-sign'];
const IMAGE_TOOLS = ['annotate', 'resize'];

test('what was known by its name goes where it always went', async () => {
  expect(await answer(file('a.pdf', PDF))).toEqual(PDF_TOOLS);
  expect(await answer(file('a.PDF'))).toEqual(PDF_TOOLS);
  expect(await answer(file('a.png', PNG))).toEqual(IMAGE_TOOLS);
  expect(await answer(file('a.heic'))).toEqual(IMAGE_TOOLS);
  expect(await answer(file('a.txt'))).toEqual(['diff']);
  expect(await answer(file('a.csv', 'a,b', 'application/vnd.ms-excel'))).toEqual(['diff']);
  expect(await answer(file('a.json', '{}'))).toEqual(['json']);
  expect(await answer(file('a.pdf', PDF), file('b.pdf', PDF))).toEqual(['pdf-compress', 'pdf-pages']);
  expect(await answer(file('a.pdf', PDF), file('b.pdf', PDF), file('c.png', PNG))).toEqual(['pdf-pages']);
  expect(await answer(file('a.png', PNG), file('b.heic'))).toEqual(['pdf-pages', 'resize']);
});

test('a file that cannot be read any more goes to no tool, and of several it is named', async () => {
  for (const name of ['a.pdf', 'a.jpg', 'scan']) expect(await answer(gone(name)), name).toEqual({ reason: 'unreadable' });
  expect(await answer(file('a.pdf', PDF), gone('b.pdf'))).toEqual({ reason: 'unreadable', name: 'b.pdf' });
  // This is a folder on the disk, and has not gone anywhere.
  expect(await answer(gone('Letter.pages'))).toEqual({ reason: 'office' });
});

test('one of several that does not arrive goes by its name after ten seconds, and one alone is waited for, as is one with a name that says nothing', async () => {
  vi.useFakeTimers();
  const pass = (seconds: number) => vi.advanceTimersByTimeAsync(seconds * 1000);
  let letCome = () => {};
  const here = new Promise<ArrayBuffer>((resolve) => (letCome = () => resolve(new TextEncoder().encode(PDF.padEnd(5000)).buffer)));
  const far = (name: string) => chosen(name, () => here);
  const ask = (...files: File[]) => {
    const heard = vi.fn();
    void answer(...files).then(heard);
    return heard;
  };

  const several = ask(file('a.pdf', PDF), far('b.pdf'));
  await pass(9);
  expect(several).not.toHaveBeenCalled();
  await pass(1);
  expect(several).toHaveBeenCalledWith(['pdf-compress', 'pdf-pages']);
  const [alone, nameless] = [ask(far('a.pdf')), ask(file('a.pdf', PDF), far('scan'))];
  await pass(60);
  expect(alone).not.toHaveBeenCalled();
  expect(nameless).not.toHaveBeenCalled();
  letCome();
  await pass(1);
  expect(alone).toHaveBeenCalledWith(PDF_TOOLS);
  expect(nameless).toHaveBeenCalledWith(['pdf-compress', 'pdf-pages']);
});

test('files that are opened with the installed site are fetched first, and what is gone by then is said as of any other', async () => {
  const handle = (file: File) => ({ name: file.name, getFile: async () => file });
  const lost = { name: 'b.pdf', getFile: () => Promise.reject(new DOMException('', 'NotFoundError')) };
  const [pdf, png] = [handle(file('a.pdf', PDF)), handle(file('a.png', PNG))];
  expect(await answer(pdf)).toEqual(PDF_TOOLS);
  expect(await answer(pdf, png)).toEqual(['pdf-pages']);
  expect((await handOut([pdf, png])).files.map(({ name, type }) => [name, type])).toEqual([['a.pdf', ''], ['a.png', '']]);
  expect(await answer(lost)).toEqual({ reason: 'unreadable' });
  expect(await answer(png, lost)).toEqual({ reason: 'unreadable', name: 'b.pdf' });
});

test('two texts of any kind are compared, and three are too many', async () => {
  expect(await answer(file('a.txt'), file('b.txt'))).toEqual(['diff']);
  expect(await answer(file('a.txt'), file('b.md'))).toEqual(['diff']);
  expect(await answer(file('a.json', '{"a":1}'), file('b.json', '{"a":2}'))).toEqual(['diff']);
  expect(await answer(file('a.yaml', 'a: 1'), file('answer', '{"a":1}'))).toEqual(['diff']);
  expect(await answer(file('a.txt'), file('b.txt'), file('c.txt'))).toEqual({ reason: 'unsupportedTogether' });
});

test('any text is taken where texts are compared, and any JSON where JSON is read', async () => {
  for (const name of ['a.xml', 'a.html', 'a.yaml', 'a.log', 'a.srt', 'a.tsv', 'a.ini', 'a.py', 'README', 'a.jsonl']) {
    expect(await answer(file(name)), name).toEqual(['diff']);
  }
  expect(await answer(file('a.ts', 'export {};', 'video/mp2t'))).toEqual(['diff']);
  expect(await answer(file('server.key', '-----BEGIN PRIVATE KEY-----\n'))).toEqual(['diff']);
  expect(await answer(file('map.geojson', '{"type":"Feature"}', 'application/geo+json'))).toEqual(['json']);
});

test('a name that says nothing, or something wrong, does not keep a file from its tools', async () => {
  expect(await answer(file('scan', PDF))).toEqual(PDF_TOOLS);
  expect(await answer(file('document.bin', PDF, 'application/octet-stream'))).toEqual(PDF_TOOLS);
  expect(await answer(file('photo', JPEG))).toEqual(IMAGE_TOOLS);
  expect(await answer(file('a.txt', PDF, 'text/plain'))).toEqual(PDF_TOOLS);
  expect(await answer(file('a.docx', PDF))).toEqual(PDF_TOOLS);
  expect(await answer(file('a.pdf', PNG, 'application/pdf'))).toEqual(IMAGE_TOOLS);
  expect(await answer(file('a.tiff', JPEG, 'image/tiff'))).toEqual(IMAGE_TOOLS);
  // Safari opens it, and the others say that they cannot.
  expect(await answer(file('a.jpg', TIFF, 'image/jpeg'))).toEqual(IMAGE_TOOLS);
  expect(await answer(file('a.pdf', PDF), file('b.pdf', PNG))).toEqual(['pdf-pages']);
});

test('a drawing (SVG) is a picture, although it is written as text', async () => {
  expect(await answer(file('logo.svg', SVG, 'image/svg+xml'))).toEqual(IMAGE_TOOLS);
  expect(await answer(file('logo.svgz', '\x1f\x8b\x08\0'))).toEqual(IMAGE_TOOLS);
  expect(await answer(file('logo', `<?xml version="1.0"?>\n<!-- made by hand -->\n${SVG}`))).toEqual(IMAGE_TOOLS);
  expect(await answer(file('a.svg', SVG), file('b.svg', SVG))).toEqual(['pdf-pages', 'resize']);
  expect(await answer(file('a.svg', SVG), file('b.pdf', PDF), file('c.jpg', JPEG))).toEqual(['pdf-pages']);
  // Whoever calls it a text wants to see its letters.
  expect(await answer(file('logo.txt', SVG, 'text/plain'))).toEqual(['diff']);
});

describe('what the tools are given', () => {
  test('a file with a name that says nothing brings along what was found inside', async () => {
    const { files } = await handOut([file('photo', JPEG)]);
    expect(files.map(({ name, type, size, lastModified }) => ({ name, type, size, lastModified }))).toEqual([
      { name: 'photo', type: 'image/jpeg', size: JPEG.length, lastModified: 1_000_000 },
    ]);
  });

  test('any other file is handed over as it came', async () => {
    const given = [file('a.pdf', PDF), file('b.png', PNG)];
    const { files } = await handOut(given);
    expect(files[0]).toBe(given[0]);
    expect(files[1]).toBe(given[1]);
  });
});

test('what nothing here opens comes with advice, if there is any', async () => {
  expect(await answer(file('a.docx', WORD))).toEqual({ reason: 'word' });
  for (const name of ['a.xls', 'a.xlsx', 'a.ppt', 'a.pptx', 'a.odt', 'a.ods', 'a.odp', 'a.rtf']) {
    expect(await answer(file(name)), name).toEqual({ reason: 'office' });
  }
  for (const name of ['a.pages', 'a.numbers', 'a.key']) expect(await answer(file(name, 'PK\x03\x04\x14\0')), name).toEqual({ reason: 'office' });
  for (const name of ['a.tif', 'a.tiff', 'a.jxl']) expect(await answer(file(name)), name).toEqual({ reason: 'image' });
  expect(await answer(file('IMG_0042.CR2', TIFF, 'image/x-canon-cr2'))).toEqual({ reason: 'image' });
  expect(await answer(file('drawing.psd', '8BPS\0\x01', 'image/vnd.adobe.photoshop'))).toEqual({ reason: 'image' });
  // Giving a file another name does not turn it into a PDF.
  expect(await answer(file('letter.pdf', WORD, 'application/pdf'))).toEqual({ reason: 'word' });

  expect(await answer(file('film.mp4', '\0\0\0\x18ftypisom', 'video/mp4'))).toEqual({ reason: 'unsupported' });
  expect(await answer(file('photos.zip', 'PK\x03\x04\x14\0', 'application/zip'))).toEqual({ reason: 'unsupported' });
  expect(await answer(file('a.constructor', '\0'))).toEqual({ reason: 'unsupported' });
});

test('of several files, the one that stands in the way is named', async () => {
  expect(await answer(file('a.pdf', PDF), file('b.docx', WORD))).toEqual({ reason: 'word', name: 'b.docx' });
  expect(await answer(file('a.png', PNG), file('b.tiff', TIFF), file('c.xlsx'))).toEqual({ reason: 'image', name: 'b.tiff' });
  // Each of them could be opened alone.
  expect(await answer(file('a.pdf', PDF), file('b.txt'))).toEqual({ reason: 'unsupportedTogether' });
  expect(await answer(file('a.png', PNG), file('film.mp4', '\0', 'video/mp4'))).toEqual({ reason: 'unsupportedTogether' });
});
