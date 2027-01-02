import { deflateSync } from 'node:zlib';
import { expect, jpeg, rawPdf, stream, test, type Page, type Place, type Site, type Stream, type TestFile } from '@jackofsome/e2e';

/** A box on a page that is so many points wide, from one place to another. That may lie beyond the edge: then the box ends there with the page. */
type Cover = [page: number, width: number, from: Place, to: Place];

/** Covers these places and saves the file. */
async function redact(page: Page, site: Site, file: TestFile, covers: Cover[]): Promise<TestFile> {
  await site.open('/pdf-redact');
  await site.drop(file);
  for (const [number, width, ...ends] of covers) {
    const paper = page.getByRole('region', { name: `Page ${number}`, exact: true });
    // All of the page has to be in the window, and to have come to rest there: only then does the mouse lie on it.
    await paper.evaluate((element) => element.scrollIntoView({ block: 'center' }));
    await paper.hover();
    const place = (await paper.boundingBox())!;
    const [from, to] = ends.map(([x, y]) => [place.x + (x * place.width) / width, place.y + (y * place.width) / width].map(Math.round)) as [Place, Place];
    await page.mouse.move(...from);
    await page.mouse.down();
    await page.mouse.move(...to, { steps: 3 });
    await page.mouse.up();
    await page.keyboard.press('Escape');
  }
  await expect(page.getByRole('application', { name: 'Box' })).toHaveCount(covers.length);
  return site.download(page.getByRole('button', { name: 'Download PDF' }));
}

const isSame = (one: TestFile, other: TestFile) => Buffer.from(one.bytes).equals(Buffer.from(other.bytes));

/** Pixels for a point, on every page that has become a picture. */
const SCALE = 200 / 72;
/** The grain of the paper, which is another one in every dot, up to 255. */
const grain = (dot: number) => Math.imul(dot + 1, 0x9e3779b1) >>> 24;

/** A picture in shades of gray, with ink where the test wants it. Each number gives it another grain: of two with the same bytes the tool knows that they are one. */
function picture(number: number, width: number, height: number, isInk: (x: number, y: number) => boolean, more = ''): Stream {
  const dots = Uint8Array.from({ length: width * height }, (_, at) => (isInk(at % width, Math.floor(at / width)) ? 0 : 100 + (grain(at + number) >> 1)));
  return stream(deflateSync(dots), `/Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode ${more}`);
}

test.beforeEach(async ({ page }) => {
  // A new file says when it was made.
  await page.clock.setFixedTime(new Date('2026-01-01T12:00:00Z'));
});

/** What is on a strip of paper as high as three pages, and how it comes onto them. */
interface Strip {
  /** Dots for an inch. The page is drawn with 200. */
  dpi: number;
  isSmooth?: boolean;
  /** By how many degrees. */
  turned?: number;
  /** One bit for a dot, which says where the ink is. */
  isInkOnly?: boolean;
  isJpeg?: boolean;
  isText?: boolean;
  by?: 'drawing' | 'group' | 'soft mask' | 'pattern';
}

const STRIPS: Record<string, Strip> = {
  'letters and lines': { dpi: 72, isText: true, by: 'drawing' },
  'as many dots as points': { dpi: 72 },
  'as on a screen, smooth': { dpi: 100, isSmooth: true },
  'a little coarser than the page, smooth': { dpi: 150, isSmooth: true },
  'as fine as the page': { dpi: 200 },
  'finer': { dpi: 300 },
  'twice as fine': { dpi: 400 },
  'much finer': { dpi: 600 },
  'coarse and smooth': { dpi: 40, isSmooth: true },
  'coarse and smooth, turned': { dpi: 40, isSmooth: true, turned: 3 },
  'very coarse and smooth': { dpi: 15, isSmooth: true },
  'ink only': { dpi: 600, isInkOnly: true },
  // So many dots that its blocks of eight by eight end where a page does.
  'as a JPEG': { dpi: 144, isJpeg: true },
  'in a drawing': { dpi: 170, by: 'drawing' },
  'in a group': { dpi: 170, by: 'group' },
  'seen through a soft mask': { dpi: 170, by: 'soft mask' },
  'in a pattern': { dpi: 170, by: 'pattern' },
};

/** In points. The strips stand side by side on three pages, one below the other, with some white between them. */
const [WIDE, GAP, HIGH] = [22, 6, 200];
const ACROSS = (WIDE + GAP) * Object.keys(STRIPS).length;
/**
 * What is covered on the second page: a part of the first strip, all the others and a part of the last, at its head and at its foot.
 * In the first, the box begins between two digits of a number. On a phone the page is so small that a pixel there is more than
 * a point, and a digit covered only in part would keep the file from being saved.
 */
const [LEFT, RIGHT, DEEP] = [GAP / 2 + 5, ACROSS - GAP / 2 - 5, 20];
const HEAD_AND_FOOT: Cover[] = [[2, ACROSS, [LEFT, DEEP], [RIGHT, -5]], [2, ACROSS, [LEFT, HIGH - DEEP], [RIGHT, HIGH + 5]]];

/**
 * All of them, with ink or without on every dot that the boxes cover. A dot of up to a point that lies across the edge of the
 * page is under the box as well, and on the next page nobody would notice what there is of it.
 */
function document(hasInk: boolean): TestFile {
  const objects: Record<number, string | Stream> = {};
  const resources = { XObject: '', Pattern: ['', '', ''] };
  let content = '';
  Object.values(STRIPS).forEach(({ dpi, isSmooth, turned = 0, isInkOnly, isJpeg, isText, by }, index) => {
    const number = 20 + index * 5;
    const dot = 72 / dpi;
    const [width, height] = [WIDE, 3 * HIGH].map((side) => Math.round(side / dot)) as [number, number];
    // Puts it in its place, turned about its middle. All is measured from the foot of the last page.
    const [cos, sin] = [Math.cos((turned * Math.PI) / 180), Math.sin((turned * Math.PI) / 180)];
    const [a, b, c, d] = [WIDE * cos, WIDE * sin, -3 * HIGH * sin, 3 * HIGH * cos];
    const [e, f] = [(WIDE + GAP) * (index + 0.5) - (a + c) / 2, (3 * HIGH - b - d) / 2];
    const over = dot > 1 ? 0 : dot;
    /** How far a corner of a dot is from the left, and how far beyond the edge of the second page. */
    const placeOf = (x: number, y: number): Place => {
      const [across, up] = [x / width, 1 - y / height];
      return [a * across + c * up + e, Math.abs(b * across + d * up + f - 1.5 * HIGH) - HIGH / 2];
    };
    /** Whether so many dots across and down from this one are under one of the boxes, some way in from its other edges. */
    const isInk = (x: number, y: number, dots = 1) => {
      const isUnder = (atX: number, beyond: number) => atX > LEFT + 2 && atX < RIGHT - 2 && beyond > 2 - DEEP && beyond < over + 1e-6;
      if (!hasInk || !isUnder(...placeOf(x, y))) return false;
      const corners = [placeOf(x, y), placeOf(x + dots, y), placeOf(x, y + dots), placeOf(x + dots, y + dots)];
      return corners.every((corner) => isUnder(...corner)) && corners.some(([, beyond]) => beyond < -1e-6);
    };
    const more = isSmooth ? '/Interpolate true' : '';

    if (isText) {
      // One letter stands on the edge of the page and one hangs from it, and a line runs along each. Every number is there only
      // once: one that can still be read somewhere else would keep the file from being saved.
      const ends = [[HIGH, HIGH], [2 * HIGH, 2 * HIGH - 8.6]].map(([line, foot]) => `BT /F1 12 Tf ${LEFT + 3} ${foot} Td (H) Tj ET ${LEFT + 3} ${line} m ${LEFT + 12} ${line} l S`);
      objects[number] = stream(`${Array.from({ length: 60 }, (_, line) => `BT .5 g /F1 9 Tf ${GAP / 2} ${line * 10 + 3} Td (${1000 + line}) Tj ET`).join('\n')} 0 g 0 w ${hasInk ? ends.join(' ') : ''}`,
        `/Type /XObject /Subtype /Form /BBox [0 0 ${ACROSS} ${3 * HIGH}] /Resources << /Font << /F1 4 0 R >> >>`);
      resources.XObject += `/X${number} ${number} 0 R `;
      content += `/X${number} Do\n`;
      return;
    }
    if (isJpeg) {
      const paint = (x: number, y: number) => `#${(isInk(x - (x % 8), y - (y % 8), 8) ? 0 : 100 + (grain(y * width + x) >> 1)).toString(16).padStart(2, '0').repeat(3)}`;
      objects[number] = stream(jpeg('strip.jpg', width, height, paint, { gray: true }).bytes, `/Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /DCTDecode`);
    } else if (isInkOnly) {
      const line = Math.ceil(width / 8);
      const dots = new Uint8Array(line * height);
      for (let at = 0; at < width * height; at++) {
        const [x, y] = [at % width, Math.floor(at / width)];
        dots[y * line + (x >> 3)]! |= (isInk(x, y) || grain(at) < 80 ? 0 : 128) >> (x & 7);
      }
      objects[number] = stream(deflateSync(dots), `/Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ImageMask true /BitsPerComponent 1 /Filter /FlateDecode`);
    } else {
      objects[number] = picture(number, width, height, isInk, more);
    }

    const own = `/Resources << /XObject << /X${number} ${number} 0 R >> >>`;
    const draw = `q ${[a, b, c, d, e, f].map((value) => value.toFixed(6)).join(' ')} cm /X${number} Do Q\n`;
    resources.XObject += `/X${number} ${number} 0 R `;
    if (by === 'soft mask') {
      objects[number + 1] = objects[number]!;
      objects[number] = stream(Uint8Array.of(0), `/Type /XObject /Subtype /Image /Width 1 /Height 1 /ColorSpace /DeviceGray /BitsPerComponent 8 /SMask ${number + 1} 0 R`);
      content += draw;
    } else if (by === 'pattern') {
      // A pattern does not move with what is painted with it, so every page has one of its own.
      [2, 1, 0].forEach((below, on) => {
        objects[number + 1 + on] = stream(draw, `/Type /Pattern /PatternType 1 /PaintType 1 /TilingType 1 /BBox [0 0 ${ACROSS} ${3 * HIGH}] /XStep ${ACROSS} /YStep ${3 * HIGH} /Matrix [1 0 0 1 0 ${-below * HIGH}] ${own}`);
        resources.Pattern[on] += `/P${number} ${number + 1 + on} 0 R `;
      });
      content += `/Pattern cs /P${number} scn ${(WIDE + GAP) * index} 0 ${WIDE + GAP} ${3 * HIGH} re f\n`;
    } else if (by) {
      objects[number + 1] = stream(draw, `/Type /XObject /Subtype /Form /BBox [0 0 ${ACROSS} ${3 * HIGH}] ${by === 'group' ? '/Group << /S /Transparency >>' : ''} ${own}`);
      resources.XObject += `/X${number + 1} ${number + 1} 0 R `;
      content += `q ${by === 'group' ? '/See gs' : ''} /X${number + 1} Do Q\n`;
    } else {
      content += draw;
    }
  });
  return rawPdf('tall.pdf', {
    1: '<< /Type /Catalog /Pages 2 0 R >>',
    2: `<< /Type /Pages /Kids [10 0 R 11 0 R 12 0 R] /Count 3 /MediaBox [0 0 ${ACROSS} ${HIGH}] >>`,
    4: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    ...Object.fromEntries([2, 1, 0].flatMap((below, index) => [
      [10 + index, `<< /Type /Page /Parent 2 0 R /Contents ${13 + index} 0 R /Resources << /XObject << ${resources.XObject}>> /Pattern << ${resources.Pattern[index]}>> /ExtGState << /See << /ca 0.8 >> >> >> >>`],
      [13 + index, stream(`1 0 0 1 0 ${-below * HIGH} cm\n${content}`)],
    ])),
    ...objects,
  });
}

test('the pages before and after one with boxes at its edges tell nothing of what is under them', async ({ page, site, looks }) => {
  // The last page has a box of its own besides.
  const covers: Cover[] = [...HEAD_AND_FOOT, [3, ACROSS, [40, 100], [90, 130]]];
  const [plain, secret] = [await redact(page, site, document(false), covers), await redact(page, site, document(true), covers)];

  // First strip by strip, to say which of them give something away.
  const differ: string[] = [];
  for (const number of [1, 2, 3]) {
    const [one, other] = [await looks.pdf(plain, { page: number, scale: SCALE }), await looks.pdf(secret, { page: number, scale: SCALE })];
    for (const [index, name] of Object.keys(STRIPS).entries()) {
      const strip = { x: Math.round((WIDE + GAP) * SCALE * index), y: 0, width: Math.floor((WIDE + GAP) * SCALE), height: one.height };
      if (!Buffer.from(one.part(strip).pixels).equals(Buffer.from(other.part(strip).pixels))) differ.push(`${name}, page ${number}`);
      // The strip is there, with its grain: something that is all white would be the same too.
      expect(new Set(one.part({ x: strip.x + 25, y: 150, width: 25, height: 30 }).pixels).size, `${name}, page ${number}`).toBeGreaterThan(5);
    }
  }
  expect(differ, 'strips that look different').toEqual([]);
  expect(isSame(plain, secret), 'the same to the byte').toBe(true);
});

/** Another way to show one part of a picture on one page and the next part somewhere else. The picture is two pages wide and two high. */
interface Cut {
  /** What each page draws, and what else is said about it. */
  pages: [content: string, more: string][];
  /** On the first of them. */
  cover: [width: number, from: Place, to: Place];
  /** Every dot that has a part in this place has ink on it. It is measured from the lower left corner of the picture. */
  ink: [left: number, bottom: number, right: number, top: number];
}

test('nor does what is cut in two in another way', async ({ page, site, looks }) => {
  const [width, height] = [300, 200];
  const DOT = 72 / 170;
  /** All of the picture, with its lower left corner here. */
  const at = (x: number, y: number) => `q ${2 * width} 0 0 ${2 * height} ${x} ${y} cm /I Do Q`;
  const cut = (box: number[], draw: string) => `q ${box.join(' ')} re W n ${draw} Q`;
  const ways: Record<string, Cut> = {
    'the halves of a double page': {
      pages: [0, 300].map((left) => [at(0, 0), `/MediaBox [0 0 600 400] /CropBox [${left} 0 ${left + width} ${height}]`]),
      cover: [300, [280, 60], [306, 100]], ink: [282, 102, 300, 138],
    },
    'the halves of a double page that lies on its side': {
      pages: [0, 200].map((bottom) => [at(0, 0), `/MediaBox [0 0 600 400] /CropBox [100 ${bottom} 300 ${bottom + height}] /Rotate 90`]),
      cover: [200, [180, 60], [206, 100]], ink: [162, 182, 198, 200],
    },
    // Chrome prints white around a long page, and cuts the picture between two pixels.
    'a long page with white around it': {
      pages: [40.4, 209.2].map((bottom) => [cut([20.3, 15.7, 259.3, 168.8], at(0, bottom - 209.2)), '']),
      cover: [300, [100, 160], [150, 190]], ink: [102, 184.5, 148, 202],
    },
    'two columns on one page': {
      pages: [[`${cut([0, 0, 140, 200], at(0, -200))} ${cut([160, 0, 140, 200], at(160, 0))}`, '']],
      cover: [300, [60, 180], [100, 206]], ink: [62, 200, 98, 218],
    },
  };

  const all = Object.values(ways).flatMap(({ pages }, way) => pages.map(([content, more]) => ({ way, content, more })));
  const covers = Object.values(ways).map(({ cover }, way): Cover => [all.findIndex((one) => one.way === way) + 1, ...cover]);
  const file = (hasInk: boolean) => rawPdf('cut.pdf', {
    1: '<< /Type /Catalog /Pages 2 0 R >>',
    2: `<< /Type /Pages /Kids [${all.map((_, index) => `${20 + index} 0 R`).join(' ')}] /Count ${all.length} /MediaBox [0 0 ${width} ${height}] >>`,
    ...Object.fromEntries(Object.values(ways).map(({ ink: [left, bottom, right, top] }, way) => [10 + way, picture(way, Math.round((2 * width) / DOT), Math.round((2 * height) / DOT), (x, y) =>
      hasInk && (x + 1) * DOT > left && x * DOT < right && 2 * height - y * DOT > bottom && 2 * height - (y + 1) * DOT < top)])),
    ...Object.fromEntries(all.flatMap(({ way, content, more }, index) => [
      [20 + index, `<< /Type /Page /Parent 2 0 R /Contents ${40 + index} 0 R /Resources << /XObject << /I ${10 + way} 0 R >> >> ${more} >>`],
      [40 + index, stream(content)],
    ])),
  });
  const [plain, secret] = [await redact(page, site, file(false), covers), await redact(page, site, file(true), covers)];
  const differ: string[] = [];
  for (const [index, { way }] of all.entries()) {
    const [one, other] = [await looks.pdf(plain, { page: index + 1, scale: SCALE }), await looks.pdf(secret, { page: index + 1, scale: SCALE })];
    if (!Buffer.from(one.pixels).equals(Buffer.from(other.pixels))) differ.push(`${Object.keys(ways)[way]}, page ${index + 1}`);
  }
  expect(differ, 'pages that look different').toEqual([]);
  expect(isSame(plain, secret), 'the same to the byte').toBe(true);
});

test('and nobody sees that there was something', async ({ page, site, looks }) => {
  // In points that come out in whole pixels. So the page that is saved can be compared with the one in the file.
  const [width, height] = [288, 180];
  const sheet = (hasInk: boolean) => rawPdf('sheet.pdf', {
    1: '<< /Type /Catalog /Pages 2 0 R >>',
    2: `<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 /MediaBox [0 0 ${width} ${height}] /Resources << /XObject << /Back 7 0 R /Front 8 0 R >> >> >>`,
    ...Object.fromEntries([0, 1].flatMap((index) => [
      [3 + index, `<< /Type /Page /Parent 2 0 R /Contents ${5 + index} 0 R >>`],
      // The second page has a bar of its own, ten pixels below its upper edge.
      [5 + index, stream(`q 1 0 0 1 0 ${(index - 1) * height} cm q ${width} 0 0 ${2 * height} 0 0 cm /Back Do Q q 144 0 0 ${2 * height} 72 0 cm /Front Do Q Q ${index ? `0 g 36 90 216 ${90 - 3.6} re f` : ''}`)],
    ])),
    // Behind it all a colour that gets darker from the first page to the end of the second. One dot is enough for a row of that.
    7: stream(Uint8Array.from({ length: 1000 }, (_, row) => 250 - Math.floor(row / 20)), '/Type /XObject /Subtype /Image /Width 1 /Height 1000 /ColorSpace /DeviceGray /BitsPerComponent 8 /Interpolate true'),
    8: stream(deflateSync(Uint8Array.from({ length: 300 * 750 }, (_, at) => (hasInk && at >= 300 * 340 && at < 300 * 375 && at % 300 > 50 && at % 300 < 250 ? 0 : 240))),
      '/Type /XObject /Subtype /Image /Width 300 /Height 750 /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode /Interpolate true'),
  });
  const saved = await redact(page, site, sheet(true), [[1, width, [54, 150], [234, 186]]]);
  await expect(page.getByRole('status')).toContainText('1 more page is now a picture');
  const [first, second] = [await looks.pdf(saved, { page: 1, scale: SCALE }), await looks.pdf(saved, { page: 2, scale: SCALE })];
  expect(second).toLookLike(await looks.pdf(sheet(false), { page: 2, scale: SCALE }));
  // And the box is as large as it was drawn, give or take the pixels of the window and those that it takes to be sure.
  expect(first.find('#000000', 0)).toBeNear({ x: 54 * SCALE, y: 150 * SCALE, width: 180 * SCALE, height: 30 * SCALE }, 8);
});
