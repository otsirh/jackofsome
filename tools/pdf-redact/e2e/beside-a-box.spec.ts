import { deflateSync } from 'node:zlib';
import { expect, jpeg, pdf, rawPdf, stream, test, type Box, type Page, type Site, type Stream, type TestFile } from '@jackofsome/e2e';

/**
 * Covers parts of the first page, which is so many points wide, and saves it. Also says where the boxes really are:
 * they are drawn in whole pixels of the window, because Firefox and Safari give the mouse in those.
 */
async function redact(page: Page, site: Site, file: TestFile, width: number, boxes: Box[]) {
  await site.open('/pdf-redact');
  await site.drop(file);
  const paper = page.getByRole('region', { name: 'Page 1', exact: true });
  await paper.waitFor();
  const point = (await paper.boundingBox())!.width / width;
  const drawn: Box[] = [];
  for (const { x, y, width, height } of boxes) {
    // On a long page it has to come into the window first, with both of its corners.
    for (const [across, down] of [[x + width, y + height], [x, y]] as const) await paper.hover({ position: { x: across * point, y: down * point } });
    const place = (await paper.boundingBox())!;
    const [left, right] = [x, x + width].map((side) => Math.round(place.x + side * point)) as [number, number];
    const [top, bottom] = [y, y + height].map((side) => Math.round(place.y + side * point)) as [number, number];
    await page.mouse.move(left, top);
    await page.mouse.down();
    await page.mouse.move(right, bottom, { steps: 3 });
    await page.mouse.up();
    // On a phone the handles of this box are large enough to be in the way of the next.
    await page.keyboard.press('Escape');
    drawn.push({ x: (left - place.x) / point, y: (top - place.y) / point, width: (right - left) / point, height: (bottom - top) / point });
  }
  await expect(page.getByRole('application', { name: 'Box' })).toHaveCount(boxes.length);
  return { drawn, saved: await site.download(page.getByRole('button', { name: 'Download PDF' })) };
}

const isSame = (one: Pick<TestFile, 'bytes'>, other: Pick<TestFile, 'bytes'>) => Buffer.from(one.bytes).equals(Buffer.from(other.bytes));

test.beforeEach(async ({ page }) => {
  // A new file says when it was made.
  await page.clock.setFixedTime(new Date('2026-01-01T12:00:00Z'));
});

/** A strip of paper that was scanned, and how it comes onto the page. */
interface Scan {
  /** Dots for an inch. The page is drawn with 200. */
  dpi: number;
  /** The file asks for a smooth picture, however few dots there are. */
  isSmooth?: boolean;
  /** By how many degrees, because the paper lay like that in the scanner. */
  turned?: number;
  /** One bit for a dot, which says where the ink is. */
  isInkOnly?: boolean;
  isJpeg?: boolean;
  by?: 'soft mask' | 'group' | 'pattern' | 'isolated pattern';
}

/**
 * pdf.js brings each of these to the size of the page in a way of its own. How far it mixes the dots along a box depends on
 * how they lie to its edge, and with a strip that is a little turned there is a bit of everything along each edge.
 */
const SCANS: Record<string, Scan> = {
  'a little coarser than the page': { dpi: 150 },
  'finer': { dpi: 450 },
  'much finer': { dpi: 1200 },
  'coarse and smooth': { dpi: 40, isSmooth: true, turned: 3 },
  'ink only': { dpi: 600, isInkOnly: true },
  'ink only, coarse and smooth': { dpi: 50, isInkOnly: true, isSmooth: true, turned: 3 },
  'as a JPEG': { dpi: 150, isJpeg: true },
  'seen through a soft mask': { dpi: 40, isSmooth: true, turned: 3, by: 'soft mask' },
  'in a group': { dpi: 40, isSmooth: true, turned: 3, by: 'group' },
  'in an isolated pattern': { dpi: 40, isSmooth: true, turned: 3, by: 'isolated pattern' },
};

/**
 * These make a difference to all of their page, and have one of their own. What is painted with a pattern can be anywhere, so
 * every box is a little larger, and on account of the very coarse one the page is drawn a second time.
 */
const PATTERNS: Record<string, Scan> = {
  'a little coarser than the page, in a pattern': { dpi: 150, by: 'pattern' },
  'finer, in a pattern': { dpi: 450, by: 'pattern' },
  'coarse and smooth, in a pattern': { dpi: 72, isSmooth: true, turned: 3, by: 'pattern' },
  'ink only, in a pattern': { dpi: 600, isInkOnly: true, by: 'pattern' },
  'very coarse and smooth': { dpi: 15, isSmooth: true },
};

/** In points: the strips stand side by side, with some white between them. The page comes out in whole pixels. */
const [WIDE, HIGH, GAP] = [28, 80, 8];
const HEIGHT = HIGH + 10;
const SCALE = 200 / 72;

/** The strips on one page, with ink on every dot that lies under one of the boxes with all of its area. The rest is the same with any boxes. */
function sheet(scans: Scan[], boxes: Box[]): TestFile {
  const across = (WIDE + GAP) * scans.length;
  const objects: Record<number, string | Stream> = {};
  const page = { content: '', XObject: '', Pattern: '' };
  scans.forEach(({ dpi, isSmooth, turned = 0, isInkOnly, isJpeg, by }, index) => {
    const number = 10 + index * 2;
    const [width, height] = [WIDE, HIGH].map((side) => Math.round((side * dpi) / 72)) as [number, number];

    // Puts the strip in its place, turned about its middle.
    const [cos, sin] = [Math.cos((turned * Math.PI) / 180), Math.sin((turned * Math.PI) / 180)];
    const [a, b, c, d] = [WIDE * cos, WIDE * sin, -HIGH * sin, HIGH * cos];
    const [e, f] = [(WIDE + GAP) * (index + 0.5) - (a + c) / 2, (HEIGHT - b - d) / 2];
    const place = `${[a, b, c, d, e, f].map((value) => value.toFixed(6)).join(' ')} cm`;
    /** Whether so many dots across and down from this one are all under the box. */
    const isUnder = (x: number, y: number, dots = 1) => {
      const corners = [[x, y], [x + dots, y], [x, y + dots], [x + dots, y + dots]].map(([dotX, dotY]) => {
        const [across, up] = [dotX! / width, 1 - dotY! / height];
        return { x: a * across + c * up + e, y: HEIGHT - (b * across + d * up + f) };
      });
      return boxes.some((box) => corners.every((corner) => corner.x > box.x && corner.x < box.x + box.width && corner.y > box.y && corner.y < box.y + box.height));
    };
    /** The grain of the paper, which is another one in every dot, up to 255. */
    const grain = (x: number, y: number) => Math.imul(y * width + x + 1, 0x9e3779b1) >>> 24;

    const image = (width: number, height: number, data: Uint8Array, more: string) =>
      stream(data, `/Type /XObject /Subtype /Image /Width ${width} /Height ${height} ${more}${isSmooth ? ' /Interpolate true' : ''}`);
    let strip: Stream;
    if (isJpeg) {
      // A JPEG keeps its dots in blocks of eight by eight, and ink on one of them shows in the whole block.
      const paint = (x: number, y: number) => `#${(isUnder(x - (x % 8), y - (y % 8), 8) ? 0 : 100 + (grain(x, y) >> 1)).toString(16).padStart(2, '0').repeat(3)}`;
      strip = image(width, height, jpeg('strip.jpg', width, height, paint, { gray: true }).bytes, '/ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /DCTDecode');
    } else {
      const line = isInkOnly ? Math.ceil(width / 8) : width;
      const dots = new Uint8Array(line * height);
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          if (isInkOnly) dots[y * line + (x >> 3)]! |= (isUnder(x, y) || grain(x, y) < 80 ? 0 : 128) >> (x & 7);
          else dots[y * line + x] = isUnder(x, y) ? 0 : 100 + (grain(x, y) >> 1);
        }
      }
      strip = image(width, height, deflateSync(dots), `/Filter /FlateDecode ${isInkOnly ? '/ImageMask true /BitsPerComponent 1' : '/ColorSpace /DeviceGray /BitsPerComponent 8'}`);
    }
    objects[number] = strip;
    page.XObject += `/X${number} ${number} 0 R `;
    const draw = `q ${place} /X${number} Do Q\n`;
    const resources = `/Resources << /XObject << /X${number} ${number} 0 R >> >>`;
    if (by === 'soft mask') {
      objects[number] = image(1, 1, Uint8Array.of(0), `/ColorSpace /DeviceGray /BitsPerComponent 8 /SMask ${number + 1} 0 R`);
      objects[number + 1] = strip;
      page.content += draw;
    } else if (by === 'group') {
      objects[number + 1] = stream(draw, `/Type /XObject /Subtype /Form /BBox [0 0 ${across} ${HEIGHT}] /Group << /S /Transparency >> ${resources}`);
      page.XObject += `/X${number + 1} ${number + 1} 0 R `;
      page.content += `q /See gs /X${number + 1} Do Q\n`;
    } else if (by) {
      // The cell is a little narrower than what is painted with it, so another one begins there, and it is white. An isolated
      // one goes on a canvas of its own even if it is seen only once.
      const from = (WIDE + GAP) * index;
      const isIsolated = by === 'isolated pattern';
      objects[number + 1] = stream(`${isIsolated ? '/Dark gs ' : ''}${draw}`, `/Type /Pattern /PatternType 1 /PaintType 1 /TilingType 1
        /BBox [${from + 1} 0 ${from + WIDE + GAP - 1} ${HEIGHT}] /XStep ${isIsolated ? across : WIDE + GAP - 2} /YStep ${HEIGHT}
        /Resources << /XObject << /X${number} ${number} 0 R >> /ExtGState << /Dark << /BM /Multiply >> >> >>`);
      page.Pattern += `/P${number + 1} ${number + 1} 0 R `;
      page.content += `/Pattern cs /P${number + 1} scn ${from} 0 ${WIDE + GAP} ${HEIGHT} re f\n`;
    } else {
      page.content += draw;
    }
  });
  return rawPdf('scans.pdf', {
    1: '<< /Type /Catalog /Pages 2 0 R >>',
    2: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    3: `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${across} ${HEIGHT}] /Contents 4 0 R
      /Resources << /XObject << ${page.XObject}>> /Pattern << ${page.Pattern}>> /ExtGState << /See << /ca 0.8 >> >> >> >>`,
    4: stream(page.content),
    ...objects,
  });
}

for (const [title, scans] of [['two pages of scans', SCANS], ['two pages of scans in patterns', PATTERNS]] as const) {
  test(`${title} that differ only under the boxes give the same file`, async ({ page, site, looks }) => {
    const names = Object.keys(scans);
    // Each strip has a box of its own, somewhere else between its dots, and shows on all four sides of it.
    const boxes = names.map((_, index) => ({ x: (WIDE + GAP) * index + 9 + index / 7, y: 15 + index * 1.3, width: 16.6, height: 38.8 }));
    const across = (WIDE + GAP) * names.length;
    const plain = await redact(page, site, sheet(Object.values(scans), []), across, boxes);
    const secret = await redact(page, site, sheet(Object.values(scans), plain.drawn), across, boxes);
    expect(secret.drawn).toEqual(plain.drawn);

    // First strip by strip, to say which of them give something away.
    const [one, other] = [await looks.pdf(plain.saved, { scale: SCALE }), await looks.pdf(secret.saved, { scale: SCALE })];
    const strip = (index: number) => ({ x: (WIDE + GAP) * SCALE * index, y: 0, width: (WIDE + GAP) * SCALE, height: HEIGHT * SCALE });
    const pixels = names.map((_, index) => [one, other].map((look) => Buffer.from(look.part(strip(index)).pixels)) as [Buffer, Buffer]);
    expect(names.filter((_, index) => !pixels[index]![0].equals(pixels[index]![1])), 'strips that look different').toEqual([]);
    expect(isSame(plain.saved, secret.saved), 'the same to the byte').toBe(true);
    for (const [index, name] of names.entries()) {
      // The strip is there, with its grain: something that is all white, or all black, would be the same too.
      const { x } = strip(index);
      expect(new Set(one.part({ x: x + 25, y: 200, width: 50, height: 30 }).pixels).size, name).toBeGreaterThan(5);
      // And its box is no larger than it takes: by up to four pixels on each side, which is less than a point and a half.
      const box = plain.drawn[index]!;
      const black = one.part({ x: x + 10, y: 30, width: 80, height: 170 }).find('#000000', 0);
      if (!scans[name]!.isInkOnly) expect(black, name).toBeNear({ x: box.x * SCALE - x - 10 - 2.7, y: box.y * SCALE - 30 - 2.7, width: box.width * SCALE + 5.4, height: box.height * SCALE + 5.4 }, 2.7);
    }
  });
}

/** Where the outline of a letter ends, in the font of the samples: left, down, right and up from where it starts, in parts of its size. */
const OUTLINES = { H: [168, 0, 1312, 1409], O: [97, -20, 1495, 1430], 4: [47, 0, 1079, 1409], 7: [105, 0, 1036, 1409] };
const PARTS = 2048;

test('letters and lines that end where a box does leave nothing beside it', async ({ page, site, looks }) => {
  const boxes = [{ x: 25, y: 20, width: 80, height: 60 }, { x: 156.3, y: 90.4, width: 77.7, height: 59.1 }, { x: 290.8, y: 30.7, width: 83.2, height: 61.6 }];
  const [width, height, size] = [396, 180, 13];
  const sheet = (boxes: Box[]) => pdf('sheet.pdf', [{
    size: [width, height],
    draw: (page, { font }) => {
      for (const { x, y, width: across, height: down } of boxes) {
        const [right, bottom] = [x + across, y + down];
        Object.entries(OUTLINES).forEach(([letter, outline], index) => {
          const [toLeft, toFoot, toRight, toTop] = outline.map((part) => (part / PARTS) * size) as [number, number, number, number];
          const write = (from: number, foot: number) => page.drawText(letter, { x: from, y: height - foot, size, font });
          // Along each side, and with its outline on the very edge.
          write(x - toLeft, y + 4 + index * 12 + toTop);
          write(right - toRight, y + 4 + index * 12 + toTop);
          write(x + 14 + index * 14, y + toTop);
          write(x + 14 + index * 14, bottom + toFoot);
        });
        // As thin as a line can be, which on the screen is still a whole pixel.
        const corners = [{ x, y: height - y }, { x: right, y: height - y }, { x: right, y: height - bottom }, { x, y: height - bottom }];
        corners.forEach((start, index) => page.drawLine({ start, end: corners[(index + 1) % 4]!, thickness: 0 }));
      }
    },
  }]);
  const plain = await redact(page, site, await sheet([]), width, boxes);
  const secret = await redact(page, site, await sheet(plain.drawn), width, boxes);
  expect(secret.drawn).toEqual(plain.drawn);

  const [one, other] = [await looks.pdf(plain.saved, { scale: SCALE }), await looks.pdf(secret.saved, { scale: SCALE })];
  expect(other).toLookLike(one, { within: 0 });
  expect(isSame(plain.saved, secret.saved), 'the same to the byte').toBe(true);
  // The boxes are there, and no larger than it takes to be sure: by one to two and a half pixels on each side.
  const first = one.part({ x: 0, y: 0, width: 360, height: 240 }).find('#000000', 0);
  const [{ x, y, width: across, height: down }] = plain.drawn as [Box];
  expect(first).toBeNear({ x: x * SCALE - 1.85, y: y * SCALE - 1.85, width: across * SCALE + 3.7, height: down * SCALE + 3.7 }, 1.01);
});

test('neither the size of a box nor the colours of the page tell what is under it', async ({ page, site }) => {
  const [width, height] = [300, 120];
  // Only together do the last two cover what is there. The last begins above the one next to it: a press on that would take hold of it.
  const boxes = [{ x: 20.3, y: 30, width: 70, height: 50 }, { x: 110.6, y: 28.4, width: 60.2, height: 40.3 }, { x: 205.1, y: 33.7, width: 40, height: 44.4 }, { x: 240, y: 29, width: 36, height: 52 }];
  // So few dots, and to be smooth: if one of them lay across the edge of a box, that would have to be much larger. A letter would not ask for it.
  const dots = stream(Uint8Array.from({ length: 35 * 24 }, (_, at) => (at * 97) % 251), '/Type /XObject /Subtype /Image /Width 35 /Height 24 /ColorSpace /DeviceGray /BitsPerComponent 8 /Interpolate true');
  // Two layers of paint that can be seen through: the sum is rounded, and there is more than one way to do it.
  const pale = [1, 37].map((step) => Array.from({ length: 100 }, (_, at) => `${((at * step) % 100) / 100} g ${10 + at * 2.8} 100 3 10 re f`).join('\n')).join('\n');
  const sheet = (under: Box[]) => rawPdf('sheet.pdf', {
    1: '<< /Type /Catalog /Pages 2 0 R >>',
    2: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    3: `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] /Contents 4 0 R
      /Resources << /XObject << /Dots 5 0 R /Group 6 0 R >> /ExtGState << /See << /ca 0.5 >> ${under.length > 0 ? '/Dark << /BM /Multiply >>' : ''} >> >> >>`,
    4: stream(`q /See gs ${pale} Q\n${under.map((box, index) => `q ${box.width} 0 0 ${box.height} ${box.x} ${height - box.y - box.height} cm ${['/Dots Do', '/See gs /Group Do', '/Dark gs /Dots Do'][index]} Q\n`).join('')}`),
    5: dots,
    6: stream('/Dots Do', '/Type /XObject /Subtype /Form /BBox [0 0 1 1] /Group << /S /Transparency >> /Resources << /XObject << /Dots 5 0 R >> >>'),
  });
  const plain = await redact(page, site, sheet([]), width, boxes);
  const [first, second, third, last] = plain.drawn as [Box, Box, Box, Box];
  const secret = await redact(page, site, sheet([first, second, { ...third, width: last.x + last.width - third.x }]), width, boxes);
  expect(secret.drawn).toEqual(plain.drawn);
  expect(isSame(plain.saved, secret.saved), 'the same to the byte').toBe(true);
});

test('two long pages that differ only under boxes next to where their pictures meet give the same file', async ({ page, site }) => {
  // So long that it is saved in several pictures, one below the other. This is where the second begins and ends.
  const [width, height] = [100, 6100];
  const [begins, ends] = [2800 / SCALE, (2 * 2800 + 64) / SCALE];
  // One box ends a point above it, and one begins a point below. So there is nothing to be seen of them in that picture.
  const boxes = [{ x: 25, y: begins - 21, width: 50, height: 20 }, { x: 25, y: ends + 1, width: 50, height: 20 }];
  // Under each lies a picture of few dots, which is to be smooth. A row of them ends just inside the edge of the box.
  const [left, across, down, columns, rows] = [10, 5, 3, 16, 14];
  const tops = [begins - 1.2 - 10 * down, ends + 1.2 - 4 * down];
  const shows = tops.map((top, index) => `q ${columns * across} 0 0 ${rows * down} ${left} ${height - top - rows * down} cm /X${index} Do Q`).join('\n');
  const pictures = '/XObject << /X0 5 0 R /X1 6 0 R >>';
  const sheet = (content: string, under: Box[]) => rawPdf('sheet.pdf', {
    1: '<< /Type /Catalog /Pages 2 0 R >>',
    2: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    3: `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] /Contents 4 0 R /Resources << ${pictures} /Pattern << /P 7 0 R >> >> >>`,
    4: stream(content),
    ...Object.fromEntries(tops.map((top, index) => [5 + index, stream(Uint8Array.from({ length: columns * rows }, (_, at) => {
      const [x, y] = [left + (at % columns) * across, top + Math.floor(at / columns) * down];
      return under.some((box) => x >= box.x && x + across <= box.x + box.width && y >= box.y && y + down <= box.y + box.height) ? 0 : 200;
    }), `/Type /XObject /Subtype /Image /Width ${columns} /Height ${rows} /ColorSpace /DeviceGray /BitsPerComponent 8 /Interpolate true`)])),
    7: stream(shows, `/Type /Pattern /PatternType 1 /PaintType 1 /TilingType 1 /BBox [0 0 ${width} ${height}] /XStep ${width} /YStep ${height} /Resources << ${pictures} >>`),
  });
  // On the page itself, and in a pattern as large as the page, with which a line as wide is drawn.
  for (const content of [shows, `/Pattern CS /P SCN ${width} w ${width / 2} 0 m ${width / 2} ${height} l S`]) {
    const plain = await redact(page, site, sheet(content, []), width, boxes);
    const secret = await redact(page, site, sheet(content, plain.drawn), width, boxes);
    expect(secret.drawn).toEqual(plain.drawn);
    expect(isSame(plain.saved, secret.saved), `the same to the byte: ${content}`).toBe(true);
    expect(/\/Width 278\s+\/Height 2864\b/.test(Buffer.from(plain.saved.bytes).toString('latin1')), 'the pictures meet where the boxes are').toBe(true);
  }
});
