import { PDFDict, PDFNumber, type PDFDocument, type PDFPage } from '@cantoo/pdf-lib';
import { describe, expect, test } from 'vitest';
import { unitOnSheet } from '../../../packages/pdf/src/sheet.ts';
import { codec, jpeg, make, n, page, run } from './helpers.ts';

type Size = [number, number];
const A4: Size = [595, 842];

/** What is left of the first picture in a file at the mildest level, and what at the harshest: how wide it is, and how high. */
async function leftOf(build: (doc: PDFDocument) => void): Promise<[mildest: Size, harshest: Size]> {
  const source = await make(build);
  const at = async (limit: number): Promise<Size> => {
    const { recode, calls } = codec();
    await run(source, limit, recode);
    return [calls[0]!.width, calls[0]!.height];
  };
  // With no room at all only the harshest is tried.
  return [await at(source.length * 0.9), await at(1)];
}

/** A page of this size in points that is all one picture, with so many pixels. */
const filled = (doc: PDFDocument, [width, height]: Size, pixels: Size): PDFPage =>
  page(doc, [width, height], `q ${width} 0 0 ${height} 0 0 cm /Im0 Do Q`, { Im0: jpeg(doc, ...pixels, 2_500_000) });

describe('a picture that fills a page', () => {
  test.each<[string, Size, Size, Size, Size]>([
    // As wide as Letter when it is read, however long it is: 300 pixels to an inch of that, and 72 at the least.
    ['a chat that was saved as one page', [810, 18_000], [1080, 24_000], [1080, 24_000], [612, 13_600]],
    ['a long web page, finer than anybody sees', [810, 8100], [4050, 40_500], [2550, 25_500], [612, 6120]],
    ['a receipt', [227, 850], [1800, 6740], [1800, 6740], [612, 2292]],
    ['a plan that is as wide as a wall', [18_000, 810], [24_000, 1080], [24_000, 1080], [13_600, 612]],
    // These are seen whole, and fitted onto the sheet.
    ['a slide', [960, 540], [3840, 2160], [3508, 1973], [842, 474]],
    ['a slide on its side', [540, 960], [2160, 3840], [1973, 3508], [474, 842]],
    ['Legal', [612, 1008], [2550, 4200], [2130, 3508], [511, 842]],
    ['A4', A4, [2480, 3508], [2480, 3508], [595, 842]],
    ['a square', [1000, 1000], [4000, 4000], [2550, 2550], [612, 612]],
  ])('%s', async (_, size, pixels, mildest, harshest) => {
    expect(await leftOf((doc) => void filled(doc, size, pixels))).toEqual([mildest, harshest]);
  });

  test('a page that is turned, or measured in larger units, is as long as before', async () => {
    const left = (change: (page: PDFPage) => void) => leftOf((doc) => change(filled(doc, [202.5, 4500], [1080, 24_000])));
    expect(await left((added) => added.node.set(n('Rotate'), PDFNumber.of(90)))).toEqual([[1080, 24_000], [612, 13_600]]);
    expect(await left((added) => added.node.set(n('UserUnit'), PDFNumber.of(4)))).toEqual([[1080, 24_000], [612, 13_600]]);
  });

  test('a page shows nothing beyond its sheet, whatever the file says', async () => {
    const left = (box: number[]) => leftOf((doc) => filled(doc, A4, [1654, 2339]).node.set(n('CropBox'), doc.context.obj(box)));
    // Much larger than the sheet, and with its corners the other way round.
    expect(await left([-3000, -3000, 3595, 3842])).toEqual([[1654, 2339], [595, 842]]);
    expect(await left([3595, 3842, -3000, -3000])).toEqual([[1654, 2339], [595, 842]]);
    // Nowhere near the sheet. Then it does not count.
    expect(await left([5000, 5000, 9000, 9000])).toEqual([[1654, 2339], [595, 842]]);
  });
});

test('from two sheets on the width of a page counts, and a page that is hardly shorter is hardly different', () => {
  const [short, long] = [612, 842];
  /** How wide a page of one by `length` is measured, in points. */
  const width = (length: number) => unitOnSheet(1, length) * 72;
  let before = width(1);
  for (let length = 1; length < 60; length *= 1.01) {
    // Never narrower than if it were all fitted onto one sheet.
    expect(width(length)).toBeGreaterThanOrEqual(Math.min(short, long / length) - 1e-9);
    // And never so narrow that small print is lost.
    expect(width(length)).toBeGreaterThan(short * 0.7);
    // A hundredth more of length changes no more than that, either way.
    expect(Math.abs(width(length) / before - 1)).toBeLessThan(0.0101);
    expect(unitOnSheet(length, 1)).toBe(unitOnSheet(1, length));
    before = width(length);
  }
  expect(width((2 * long) / short)).toBeCloseTo(short);
  expect(width(1000)).toBe(short);
  // Whatever is no longer than a slide is measured whole.
  for (const length of [1, 4 / 3, Math.SQRT2, 14 / 8.5, 16 / 9]) expect(width(length)).toBeCloseTo(Math.min(short, long / length));
});

describe('a picture that is small on a page, and is shown somewhere else too', () => {
  const SMALL = 'q 60 0 0 85 0 0 cm /Im0 Do Q';
  /** What is left of it, if `build` puts it somewhere else as well. Alone on its page it would come out 250 by 354 at the mildest. */
  const left = (build: (doc: PDFDocument, photo: ReturnType<typeof jpeg>, small: PDFPage) => void) => leftOf((doc) => {
    const photo = jpeg(doc, 1654, 2339, 800_000);
    build(doc, photo, page(doc, A4, SMALL, { Im0: photo }));
  });
  const FULL = 'q 595 0 0 842 0 0 cm /I Do Q';
  const drawing = (doc: PDFDocument, content: string, entries: Record<string, unknown>) =>
    doc.context.register(doc.context.stream(content, { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, ...A4], ...entries } as never));
  const AS_A_SHEET = [[1654, 2339], [595, 842]];

  test('nowhere else', async () => {
    expect(await left(() => {})).toEqual([[250, 354], [60, 85]]);
  });

  test('in a stamp', async () => {
    const annotated = (looks: (look: unknown) => unknown) => left((doc, photo, small) => {
      const look = drawing(doc, FULL, { Resources: { XObject: { I: photo } } });
      small.node.set(n('Annots'), doc.context.obj([{ Type: 'Annot', Subtype: 'Stamp', Rect: [0, 0, ...A4], F: 4, AP: looks(look) as never }]));
    });
    expect(await annotated((look) => ({ N: look }))).toEqual(AS_A_SHEET);
    // A button while it is pressed, in one of its states.
    expect(await annotated((look) => ({ D: { On: look } }))).toEqual(AS_A_SHEET);
  });

  test('in a stamp that is drawn on a page as well, but small', async () => {
    expect(await left((doc, photo, small) => {
      const look = drawing(doc, FULL, { Resources: { XObject: { I: photo } } });
      small.node.Resources()!.lookup(n('XObject'), PDFDict).set(n('Look'), look);
      small.node.set(n('Contents'), doc.context.register(doc.context.stream('q 0.1 0 0 0.1 0 0 cm /Look Do Q')));
      small.node.set(n('Annots'), doc.context.obj([{ Type: 'Annot', Subtype: 'Stamp', Rect: [0, 0, ...A4], F: 4, AP: { N: look } }]));
    })).toEqual(AS_A_SHEET);
  });

  test('in a pattern', async () => {
    expect(await left((doc, photo, small) => {
      const pattern = doc.context.register(doc.context.stream(FULL, {
        Type: 'Pattern', PatternType: 1, PaintType: 1, TilingType: 1, BBox: [0, 0, ...A4], XStep: 595, YStep: 842, Resources: { XObject: { I: photo } },
      }));
      small.node.Resources()!.set(n('Pattern'), doc.context.obj({ P: pattern }));
      small.node.set(n('Contents'), doc.context.register(doc.context.stream(`${SMALL} /Pattern cs /P scn 0 0 595 842 re f`)));
    })).toEqual(AS_A_SHEET);
  });

  test('in a letter of a font', async () => {
    expect(await left((doc, photo, small) => {
      const letter = doc.context.register(doc.context.stream('1000 0 d0 1000 0 0 1000 0 0 cm /I Do'));
      small.node.Resources()!.set(n('Font'), doc.context.obj({ F: {
        Type: 'Font', Subtype: 'Type3', FontBBox: [0, 0, 1000, 1000], FontMatrix: [0.001, 0, 0, 0.001, 0, 0], CharProcs: { a: letter },
        Encoding: { Differences: [97, 'a'] }, FirstChar: 97, LastChar: 97, Widths: [1000], Resources: { XObject: { I: photo } },
      } }));
      small.node.set(n('Contents'), doc.context.register(doc.context.stream(`${SMALL} BT /F 800 Tf (a) Tj ET`)));
    })).toEqual(AS_A_SHEET);
  });

  test('in a drawing that only such a place shows', async () => {
    expect(await left((doc, photo, small) => {
      const inner = drawing(doc, FULL, { Resources: { XObject: { I: photo } } });
      const look = drawing(doc, '/Inner Do', { Resources: { XObject: { Inner: inner } } });
      small.node.set(n('Annots'), doc.context.obj([{ Type: 'Annot', Subtype: 'Stamp', Rect: [0, 0, ...A4], F: 4, AP: { N: look } }]));
    })).toEqual(AS_A_SHEET);
  });

  test('on a page that cannot be read', async () => {
    expect(await left((doc, photo) => {
      const broken = page(doc, A4, '', { Im0: photo });
      broken.node.set(n('Contents'), doc.context.register(doc.context.stream(FULL, { Filter: 'JBIG2Decode' })));
    })).toEqual(AS_A_SHEET);
  });

  test('on a page that is never reached among so many drawings', async () => {
    expect(await left((doc, photo) => {
      const nothing = drawing(doc, '', { Resources: { XObject: { I: photo } } });
      for (let pages = 0; pages < 2; pages++) page(doc, A4, '/N Do '.repeat(12_000), { N: nothing });
      page(doc, A4, FULL, { I: photo });
    })).toEqual(AS_A_SHEET);
  });

  test('in a stamp, and on a page even larger than a sheet', async () => {
    expect(await leftOf((doc) => {
      const photo = jpeg(doc, 1654, 2339, 800_000);
      const look = drawing(doc, FULL, { Resources: { XObject: { I: photo } } });
      const added = page(doc, A4, 'q 1190 0 0 1684 0 0 cm /Im0 Do Q', { Im0: photo });
      added.node.set(n('Annots'), doc.context.obj([{ Type: 'Annot', Subtype: 'Stamp', Rect: [0, 0, ...A4], F: 4, AP: { N: look } }]));
    })).toEqual([[1654, 2339], [1191, 1684]]);
  });
});
