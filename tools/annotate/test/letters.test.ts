import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import type { TextShape } from '../src/shapes.ts';
import { open, pageWithRoomFor } from './page.ts';

let page: { lang: string };
let draw: typeof import('../src/draw.ts');
beforeAll(async () => {
  page = pageWithRoomFor(Infinity);
  draw = await import('../src/draw.ts'); // Asks the page for a canvas as soon as it is loaded.
});
afterAll(() => void vi.unstubAllGlobals());

const whole = { x: 0, y: 0, width: 200, height: 100 };
const photo = { ...whole, at: () => [255, 255, 255, 255] } as unknown as ImageBitmap;
const text: TextShape = { id: 'text', kind: 'text', color: '#e0261b', size: 4, unit: 1, x: 10, y: 10, text: '直\n骨' };

test('the finished image has the letters of the language that the page is in', async () => {
  for (const lang of ['ja', 'zh', 'bg']) {
    page.lang = lang;
    const { blob } = await draw.renderImage(photo, [text], whole, 'image/png');
    expect(open(blob).lines).toMatchObject([{ text: '直', lang }, { text: '骨', lang }]);
  }
});

test('a text is measured in the letters of that language, too', () => {
  const widths = ['ja', 'ko', 'ja'].map((lang) => {
    page.lang = lang;
    return draw.measureText({ ...text, text: '直骨' }).width;
  });
  expect(widths).toEqual([20, 18, 20]);
});
