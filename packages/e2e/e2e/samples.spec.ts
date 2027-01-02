import { deflateSync } from 'node:zlib';
import { expect, grain, heic, jpeg, pdf, png, quarters, rawPdf, stream, test } from '@jackofsome/e2e';

// What each browser makes of the samples. What needs no browser is in `test/samples.test.ts`.

const RED = '#d03020';
const GREEN = '#20a040';
const BLUE = '#2040c0';
const WHITE = '#ffffff';

test.describe('pictures', () => {
  test('a PNG has the size and the colours it was given', async ({ looks }) => {
    const look = await looks.picture(png('a.png', 40, 30, (x) => (x < 10 ? RED : x < 20 ? '#20a04080' : '#00000000')));
    expect([look.width, look.height]).toEqual([40, 30]);
    expect(look.at(9, 0)).toBe(RED);
    // A browser keeps colours multiplied by how solid they are, and loses a little of what is half there.
    expect(look.at(10, 29)).toBeColor('#20a04080', 1);
    expect(look.at(39, 15)).toBe('#00000000');
    expect(look.find(RED, 0)).toEqual({ x: 0, y: 0, width: 10, height: 30 });
    expect(look.find('#123456', 0)).toBeNull();
    // Node often hands out bytes in a form of its own.
    expect(await looks.picture({ bytes: Buffer.from(png('a.png', 2, 2, RED).bytes) })).toLookLike(RED);
  });

  test('a JPEG looks the same however the camera was held', async ({ looks }) => {
    for (let orientation = 1; orientation <= 8; orientation++) {
      const photo = jpeg('a.jpg', 64, 48, quarters(RED, GREEN, BLUE, WHITE), { orientation });
      const look = await looks.picture(photo);
      expect([look.width, look.height], `orientation ${orientation}`).toEqual([64, 48]);
      expect([look.at(8, 8), look.at(56, 8), look.at(8, 40), look.at(56, 40)].map((color, index) => expect(color).toBeColor([RED, GREEN, BLUE, WHITE][index]!, 4))).toHaveLength(4);
    }
  });

  test('a JPEG keeps detail, in colour and in grey, at any size', async ({ looks }) => {
    // 61 by 35 does not divide into blocks of 8.
    for (const [name, paint, gray] of [['colour', grain, false], ['grey', (x: number, y: number) => (x + y) % 5 < 2 ? '#404040' : '#c8c8c8', true]] as const) {
      const [plain, photo] = await Promise.all([looks.picture(png('a.png', 61, 35, paint)), looks.picture(jpeg('a.jpg', 61, 35, paint, { quality: 1, gray }))]);
      expect(photo, name).toLookLike(plain, { within: 6 });
    }
  });

  test('a photo in Display P3 keeps its colours, as in the browsers people have', async ({ looks, page }, { project }) => {
    test.skip(project.name === 'chrome109', 'It has no such colour for a page to ask for');
    // What the browser itself makes of the same colour when a page asks for it.
    const expected = await page.evaluate(() => {
      const context = new OffscreenCanvas(1, 1).getContext('2d')!;
      context.fillStyle = 'color(display-p3 0.8 0.4 0.2)';
      context.fillRect(0, 0, 1, 1);
      return `#${[...context.getImageData(0, 0, 1, 1).data.slice(0, 3)].map((channel) => channel.toString(16).padStart(2, '0')).join('')}`;
    });
    expect(expected).not.toBeColor('#cc6633', 8);
    expect((await looks.picture(png('a.png', 8, 8, '#cc6633', { displayP3: true }))).at(4, 4)).toBeColor(expected, 2);
    expect((await looks.picture(jpeg('a.jpg', 8, 8, '#cc6633', { displayP3: true, quality: 1 }))).at(4, 4)).toBeColor(expected, 4);
  });

  test('a HEIC looks like the same picture in any other format', async ({ looks, browserName }) => {
    test.skip(browserName !== 'webkit' || process.platform !== 'darwin', 'Only Safari on a Mac or an iPhone reads HEIC by itself');
    // More than one block across and down, and not a whole number of them. A colour spreads by a pixel, as in a JPEG.
    const paint = quarters(RED, GREEN, BLUE, WHITE);
    const [plain, photo] = await Promise.all([looks.picture(png('a.png', 180, 140, paint)), looks.picture(heic('a.heic', 180, 140, paint))]);
    expect(photo).toLookLike(plain, { within: 4, except: 0.03 });
  });

  test('two looks are told apart', async ({ looks }) => {
    const [plain, spotted, larger] = await Promise.all([
      looks.picture(png('a.png', 20, 20, WHITE)),
      looks.picture(png('a.png', 20, 20, (x, y) => (x === 3 && y === 4 ? '#000000' : WHITE))),
      looks.picture(png('a.png', 21, 20, WHITE)),
    ]);
    expect(plain).toLookLike(plain, { within: 0 });
    expect(spotted).not.toLookLike(plain);
    expect(spotted).toLookLike(plain, { except: 1 / 400 });
    expect(larger).not.toLookLike(plain, { except: 1 });
    expect(plain).toLookLike(WHITE);
    expect(spotted).not.toLookLike(WHITE);
    expect(spotted.part({ x: 3, y: 4, width: 1, height: 1 })).toLookLike('#000000');
    expect(spotted.part({ x: 4, y: 4, width: 16, height: 16 })).toLookLike(WHITE, { within: 0 });
  });
});

// A check that has to be waited for, and is not, would be forgotten together with the test it is in.
test('two looks are compared on the spot', async ({ looks }) => {
  const [plain, larger] = await Promise.all([looks.picture(png('a.png', 20, 20, WHITE)), looks.picture(png('a.png', 21, 20, WHITE))]);
  expect(() => expect(plain).toLookLike(RED)).toThrow('400 pixels out of 400 differ by more than 8, the first at 0, 0');
  expect(() => expect(plain).not.toLookLike(plain)).toThrow('Expected two pictures that differ');
  expect(() => expect(larger).toLookLike(plain)).toThrow('Expected a picture of 20 by 20, and it is 21 by 20');
});

test('a part of the screen has the colours it was given', async ({ page, looks }) => {
  await page.setContent(`<div style="width: 40px; height: 30px; background: ${RED}; border-right: 10px solid ${BLUE}"></div>`);
  const look = await looks.screen(page.locator('div'));
  expect([look.width, look.height]).toEqual([50, 30]);
  expect(look.part({ x: 0, y: 0, width: 40, height: 30 })).toLookLike(RED, { within: 2 });
  expect(look.part({ x: 40, y: 0, width: 10, height: 30 })).toLookLike(BLUE, { within: 2 });
});

test('a page of a PDF is drawn as a person sees it', async ({ looks }) => {
  const file = await pdf('a.pdf', [
    'First',
    { size: [300, 200], rotate: 90, draw: async (page) => page.drawRectangle({ x: 0, y: 150, width: 50, height: 50, color: (await import('@cantoo/pdf-lib')).rgb(1, 0, 0) }) },
  ]);
  const first = await looks.pdf(file);
  expect([first.width, first.height]).toEqual([595, 842]);
  expect(first.at(0, 0)).toBe(WHITE);
  // The word stands on its line, 80 points from the top.
  const word = first.find('#000000', 40)!;
  expect(word.y + word.height).toBeCloseTo(80, -1);
  expect(word.x).toBeCloseTo(60, -1);
  // What was at the top left comes to the top right.
  const second = await looks.pdf(file, { page: 2, scale: 2 });
  expect([second.width, second.height]).toEqual([400, 600]);
  expect(second.find('#ff0000')).toEqual({ x: 300, y: 0, width: 100, height: 100 });
});

test('a text is found wherever a PDF holds it', async () => {
  const hidden = (content: string | Buffer) => stream(deflateSync(content), '/Filter /FlateDecode');
  const file = rawPdf('a.pdf', {
    1: '<< /Type /Catalog /Pages 2 0 R >>',
    2: '<< /Type /Pages /Kids [] /Count 0 >>',
    3: hidden('(in a packed stream) Tj'),
    4: '<< /Title <FEFF041C043004400438044F> /Author (in a string) >>',
    5: hidden(Buffer.concat([Buffer.from('packed by a program:'), deflateSync('packed twice')])),
  });
  for (const text of ['in a packed stream', 'in a string', 'Мария', 'packed twice']) expect(file).toHold(text);
  expect(file).not.toHold('Петрова');
});
