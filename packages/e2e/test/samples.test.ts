import { deflateSync } from 'node:zlib';
import '../../pdf/test/ownWorker.ts';
import { describe, expect, test } from 'vitest';
import { textOf } from '../src/files.ts';
import { readCameraNotes } from '../src/readCameraNotes.ts';
import { readPdf, unpackPdf } from '../src/readPdf.ts';
import { readZip } from '../src/readZip.ts';
import { pdf } from '../src/samples/pdf.ts';
import { jpeg } from '../src/samples/pictures.ts';
import { rawPages, rawPdf, stream } from '../src/samples/rawPdf.ts';

// Samples and readers are tested against each other. How the browsers see them is in `e2e/samples.spec.ts`.

test('a JPEG has the notes of its camera', async () => {
  const notes = { orientation: 6, camera: 'Sample 1', taken: '2026:12:25 10:30:00', location: [-33.8568, 151.2153] satisfies [number, number] };
  expect(readCameraNotes(jpeg('a.jpg', 8, 8, '#ffffff', notes))).toEqual(notes);
  expect(readCameraNotes(jpeg('a.jpg', 8, 8))).toEqual({});
});

test('an archive made by another program is read, and a damaged one is not', () => {
  // Written by Python, the first file packed and the second as it is.
  const bytes = Buffer.from(
    'UEsDBBQAAAgIAAAAmV2p168wGQAAAE8AAAAOAAAA0L/RitGA0LLQuC50eHS7sOXC1ouNQNykcGH/xa6LTRd2KFwgXwwAUEsDBBQAAAAAAAAAmV2jAgacBgAAAAYAAAAFAAAAYi50eHTQtNCy0LVQSwECFAMUAAAICAAAAJldqdev' +
    'MBkAAABPAAAADgAAAAAAAAAAAAAAgAEAAAAA0L/RitGA0LLQuC50eHRQSwECFAMUAAAAAAAAAJldowIGnAYAAAAGAAAABQAAAAAAAAAAAAAAgAFFAAAAYi50eHRQSwUGAAAAAAIAAgBvAAAAbgAAAA4AbWFkZSBlbHNld2hlcmU=', 'base64');
  expect(readZip({ bytes }).map((file) => [file.name, textOf(file)])).toEqual([['първи.txt', 'десет пъти десет пъти десет пъти десет пъти'], ['b.txt', 'две']]);
  bytes[bytes.indexOf('две')]! ^= 1;
  expect(() => readZip({ bytes })).toThrow('b.txt is damaged');
});

describe('a PDF from a description', () => {
  const lines = [{ text: 'Договор за наем', x: 72, y: 100, size: 18 }, { text: 'between Mr Smith and Mr Jones', x: 72, y: 130, size: 11 }];

  test('has its text where it was put', async () => {
    const { pages, info, isLocked } = await readPdf(await pdf('a.pdf', [{ text: lines }, 'Second page\nand its second line'], { title: 'Наем' }));
    expect(pages.map(({ width, height, rotate }) => [width, height, rotate])).toEqual([[595, 842, 0], [595, 842, 0]]);
    expect(pages[0]!.items).toEqual(lines.map((line) => expect.objectContaining({ ...line, angle: 0 })));
    expect(pages[1]!.text).toBe('Second page\nand its second line');
    expect(info.Title).toBe('Наем');
    expect(isLocked).toBe(false);
  });

  test('is read the way a person sees a turned page', async () => {
    const [page] = (await readPdf(await pdf('a.pdf', [{ size: [300, 200], rotate: 90, text: [{ text: 'Turned', x: 20, y: 50 }] }]))).pages;
    expect(page).toMatchObject({ width: 200, height: 300, rotate: 90 });
    expect(page!.items).toEqual([expect.objectContaining({ text: 'Turned', x: 150, y: 20, angle: 90 })]);
  });

  test('is the same file every time', async () => {
    const [first, second] = [await pdf('a.pdf', ['Same']), await pdf('a.pdf', ['Same'])];
    expect(Buffer.compare(first.bytes, second.bytes)).toBe(0);
  });

  test('opens only with its password', async () => {
    const locked = await pdf('a.pdf', ['Secret'], { password: 'тайна' });
    await expect(readPdf(locked)).rejects.toThrow(/password/i);
    const { pages, isLocked } = await readPdf(locked, { password: 'тайна' });
    expect(pages[0]!.text).toBe('Secret');
    expect(isLocked).toBe(true);
  });

  test('can have anything else drawn by pdf-lib, and its fields are read', async () => {
    const file = await pdf('a.pdf', [{
      draw: (page, { doc, font }) => {
        const field = doc.getForm().createTextField('име');
        field.setText('Мария');
        field.addToPage(page, { x: 100, y: 642, width: 200, height: 20, font });
        field.updateAppearances(font);
      },
    }]);
    // pdf-lib draws the border half outside of the box it is given.
    const [annotation] = (await readPdf(file)).pages[0]!.annotations;
    expect(annotation).toMatchObject({ type: 'Widget', field: 'име', value: 'Мария' });
    expect(annotation!.x).toBeCloseTo(100, -1);
    expect(annotation!.y).toBeCloseTo(180, -1);
  });
});

describe('a PDF by hand', () => {
  const objects = {
    1: '<< /Type /Catalog /Pages 2 0 R >>',
    2: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    3: '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Contents 4 0 R /Resources << /Font << /F1 6 0 R >> >> >>',
    4: stream('BT /F1 24 Tf 40 100 Td (Hello) Tj ET'),
    6: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    7: '<< /Title (Brackets \\(one\\), (two) and \\101) /Author <4d6172696120506574726f7661> >>',
  };
  const described = { Title: 'Brackets (one), (two) and A', Author: 'Maria Petrova' };

  test('is read like any other', async () => {
    const { pages, info } = await readPdf(rawPdf('a.pdf', objects, { trailer: '/Info 7 0 R' }));
    expect(pages).toEqual([expect.objectContaining({ width: 300, height: 200, text: 'Hello', items: [expect.objectContaining({ x: 40, y: 100, size: 24 })] })]);
    expect(info).toMatchObject(described);
  });

  test('shows only what its crop box lets through', async () => {
    const cropped = { ...objects, 3: objects[3].replace('/MediaBox [0 0 300 200]', '/MediaBox [0 0 300 200] /CropBox [30 50 230 150]') };
    const [page] = (await readPdf(rawPdf('a.pdf', cropped))).pages;
    expect(page).toMatchObject({ width: 200, height: 100, box: [30, 50, 230, 150], items: [expect.objectContaining({ text: 'Hello', x: 10, y: 50 })] });
  });

  test('has a page for each text, whose objects can be replaced, or no page at all', async () => {
    const { pages } = await readPdf(rawPdf('a.pdf', { ...rawPages(['First', 'Second', 'Third'], '/Rotate 90'), 7: stream('BT /F1 9 Tf (Another) Tj ET') }));
    expect(pages.map(({ text, rotate }) => [text, rotate])).toEqual([['First', 90], ['Another', 90], ['Third', 90]]);
    const [upright] = (await readPdf(rawPdf('a.pdf', rawPages(['First'])))).pages;
    expect(upright).toMatchObject({ width: 595, height: 842, rotate: 0, items: [expect.objectContaining({ x: 60, y: 100, size: 20 })] });
    expect((await readPdf(rawPdf('a.pdf', rawPages([])))).pages).toEqual([]);
  });

  test('may have as many objects as a long report', async () => {
    const many = Object.fromEntries(Array.from({ length: 200_000 }, (_, index) => [8 + index, '<< >>']));
    const { pages } = await readPdf(rawPdf('a.pdf', { ...objects, ...many }));
    expect(pages[0]!.text).toBe('Hello');
  });

  for (const revision of [2, 3, 4, 5] as const) {
    test(`is locked as in revision ${revision}`, async () => {
      for (const metadata of revision < 4 ? [true] : [true, false]) {
        const locked = rawPdf('a.pdf', objects, { trailer: '/Info 7 0 R', lock: { revision, user: 'secret', owner: 'master', metadata } });
        expect(unpackPdf(locked)).not.toContain('Hello');
        // In hex no byte means anything, and a tool that mixes up the brackets in a text would not be found out.
        expect(unpackPdf(locked)).toMatch(/\/Title \([^]*\/Author \(/);
        await expect(readPdf(locked, { password: 'wrong' })).rejects.toThrow(/password/i);
        for (const password of ['secret', 'master']) {
          const { pages, info, isLocked } = await readPdf(locked, { password });
          expect(pages[0]!.text).toBe('Hello');
          expect(info).toMatchObject(described);
          expect(isLocked).toBe(true);
        }
      }
    });
  }

  test('is searched whole, also what is packed twice, and a gray picture in it does not make that slow', () => {
    // Some programs pack what they keep for themselves once more. The gray looks almost like the beginning of something packed.
    const twice = deflateSync(Buffer.concat([Buffer.from('of its own '), deflateSync(Buffer.from('Maria Petrova'))]));
    const gray = Buffer.alloc(600 * 600, 0xf8);
    const whole = unpackPdf(rawPdf('a.pdf', { ...objects, 8: stream(twice), 9: stream(deflateSync(gray)) }));
    expect(whole).toContain('Maria Petrova');
    expect(whole).toContain(gray.toString('latin1'));
  }, 10_000);

  test.each([4, 5] as const)('with only its attached files locked, it opens without a password, and they do not (revision %i)', async (revision) => {
    const file = rawPdf('a.pdf', {
      ...objects, 1: objects[1].replace('>>', '/Names << /EmbeddedFiles << /Names [(1) << /F (a.txt) /EF << /F 8 0 R >> >>] >> >> >>'), 8: stream('attached', '/Type /EmbeddedFile'),
    }, { trailer: '/Info 7 0 R', lock: { revision, user: 'secret', onlyFiles: true } });
    expect(unpackPdf(file)).not.toContain('attached');
    await expect(readPdf(file)).rejects.toThrow('No password given');
    await expect(readPdf(file, { password: 'secret' })).resolves.toMatchObject({ pages: [{ text: 'Hello' }], info: described, isLocked: true, attached: { 'a.txt': 'attached' } });
  });

  test('locked only against changes, it opens without a password', async () => {
    const { pages, isLocked } = await readPdf(rawPdf('a.pdf', objects, { lock: { revision: 4, user: '' } }));
    expect(pages[0]!.text).toBe('Hello');
    expect(isLocked).toBe(true);
  });
});

